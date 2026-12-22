"""产物校验：book/manifest/索引/章节分片/事件定位/统计，各部分单独校验，validate_book 只做编排。"""
from __future__ import annotations

from jsonschema import Draft202012Validator
from pathlib import Path
from typing import Any
import csv
import hashlib
import json

from ..config import get
from ..lib.buildmeta import build_fingerprint
from ..lib.cover import find_cover
from ..lib.io import read_json
from ..lib.paths import SCHEMA_DIR, WEB, data_dir_for, discover_books, output_dir, resolve_book
from ..lib.reference import sources_of
from .frontend import validate_web


def _validate_book_schema(book: dict[str, Any], errors: list[str]) -> None:
    for error in Draft202012Validator(read_json(SCHEMA_DIR / "book.schema.json")).iter_errors(book):
        errors.append(f"book.json {list(error.path)}: {error.message}")


def _validate_manifest(
    book_dir: Path, data_dir: Path, book: dict[str, Any], manifest: dict[str, Any], index: dict[str, Any], errors: list[str]
) -> None:
    """版本与源摘要：工具指纹、data_version 重算、index/manifest 对账、源文件未改。"""
    current_fingerprint = build_fingerprint()
    if manifest.get("build_version") != current_fingerprint:
        errors.append(
            f"构建工具已变：产物记的是 {manifest.get('build_version')}，当前指纹是 {current_fingerprint}，需要重建"
        )
    expected_data_version = hashlib.sha256(json.dumps({
        "schema_version": manifest.get("schema_version"),
        "build_version": manifest.get("build_version"),
        "build_flags": manifest.get("build_flags", {}),
        "book": book,
        "sources": manifest.get("sources", {}),
    }, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[:20]
    if manifest.get("data_version") != expected_data_version:
        errors.append("manifest.json 的 data_version 与源摘要重算结果不一致（构建产物过期）")
    if index.get("data_version") != manifest.get("data_version"):
        errors.append("index.json 与 manifest.json 的 data_version 不一致")
    if index.get("stats") != manifest.get("stats"):
        errors.append("index.json 与 manifest.json 的 stats 不一致")
    for source in manifest.get("sources", {}).values():
        source_path = book_dir / source["path"]
        if not source_path.is_file():
            errors.append(f"源文件不存在：{source_path}")
            continue
        if hashlib.sha256(source_path.read_bytes()).hexdigest() != source["sha256"]:
            errors.append(f"源文件摘要已变化：{source_path.name}")


def _validate_cover(book: dict[str, Any], book_dir: Path, data_dir: Path, index: dict[str, Any], errors: list[str]) -> None:
    indexed_cover = index.get("book", {}).get("cover")
    cover_file = find_cover(book, book_dir)
    if cover_file:
        if indexed_cover != "cover.webp":
            errors.append("index.json 未正确索引书籍 WebP 封面")
        elif not (data_dir / indexed_cover).is_file():
            errors.append("缺少构建后的 cover.webp")
        else:
            header = (data_dir / indexed_cover).read_bytes()[:12]
            if header[:4] != b"RIFF" or header[8:12] != b"WEBP":
                errors.append("cover.webp 不是有效的 WebP 文件")
    elif indexed_cover is not None:
        errors.append("书目录里没有可用封面图，index.json 却索引了封面")


def _validate_compares(
    data_dir: Path, reference_sources: dict[str, dict[str, Any]], errors: list[str]
) -> dict[str, dict[str, Any]]:
    """对照文件：必备字段齐全，来源标签/正版标记与 book.json 一致。"""
    compares: dict[str, dict[str, Any]] = {}
    required = ("type", "reference_source_id", "reference_label", "reference_official", "base_text", "reference_text")
    for path in sorted(data_dir.glob("compares/*.json")):
        compare = read_json(path)
        compare_id = compare.get("compare_id")
        if not compare_id:
            errors.append(f"{path}: 缺少 compare_id")
            continue
        compares[compare_id] = compare
        for field in required:
            if field not in compare:
                errors.append(f"{path}: 缺少 {field}")
        source_id = compare.get("reference_source_id")
        if source_id is None:
            continue
        if source_id not in reference_sources:
            errors.append(f"{path}: 未配置的参照来源 {source_id}")
        elif compare.get("reference_label") != reference_sources[source_id]["label"]:
            errors.append(f"{path}: reference_label 与来源配置不一致")
        elif compare.get("reference_official") != reference_sources[source_id]["official"]:
            errors.append(f"{path}: reference_official 与来源配置不一致")
    return compares


def _check_reference(
    event: dict[str, Any],
    name: str,
    reference_sources: dict[str, dict[str, Any]],
    compares: dict[str, dict[str, Any]],
    errors: list[str],
) -> None:
    compare_id = event.get("compare_id")
    if compare_id and compare_id not in compares:
        errors.append(f"{name}: 无效 compare_id {compare_id}")
    source_id = event.get("reference_source_id")
    if source_id is not None:
        if source_id not in reference_sources:
            errors.append(f"{name}: 未配置的参照来源 {source_id}")
        elif event.get("reference_label") != reference_sources[source_id]["label"]:
            errors.append(f"{name}: reference_label 与来源配置不一致")
        elif bool(event.get("reference_official")) != reference_sources[source_id]["official"]:
            errors.append(f"{name}: reference_official 与来源配置不一致")
    if compare_id in compares:
        compare = compares[compare_id]
        for field in ("reference_source_id", "reference_label", "reference_official"):
            if event.get(field) != compare.get(field):
                errors.append(f"{name}: {field} 与关联对照不一致")


def _check_span(
    event: dict[str, Any], name: str, paragraphs: dict[str, str], pid: str, span: list[Any], errors: list[str]
) -> int:
    """区间落在段内、片段与改前/改后能对上；返回起点供后续校验，-1 表示无法继续。"""
    if not isinstance(span, list) or len(span) != 2:
        errors.append(f"{name}: 已定位事件缺少二元 span")
        return -1
    start, end = span
    text = paragraphs[pid]
    if not (0 <= start < end <= len(text)):
        errors.append(f"{name}: span 越界 {span}")
        return -1
    fragment = text[start:end]
    change = event.get("change", {})
    # 改前/改后可能是整句，span 只框改动本身：允许片段落在句子内部
    candidates = [value for value in (change.get("after"), change.get("before")) if isinstance(value, str) and value]
    # 段首缩进（全角空格）不算差异：比较前统一去掉空白
    fragment_c = fragment.strip(" \t　")
    candidates = [value.strip(" \t　") for value in candidates]
    # 只有一侧有文本时（纯删字 / 纯补入）片段本来就可能不含被删的字，跳过这条检查
    if len(candidates) == 2 and not any(
        fragment_c == value or fragment_c in value or value in fragment_c for value in candidates
    ):
        errors.append(f"{name}: span 文本 {fragment!r} 与 before/after 均不一致")
    return start


def _check_parts(
    event: dict[str, Any], name: str, paragraphs: dict[str, str], pid: str, span: list[Any], order: dict[str, int], errors: list[str]
) -> None:
    parts = event.get("location", {}).get("parts")
    if parts is None:
        return
    if not isinstance(parts, list) or len(parts) < 2:
        errors.append(f"{name}: parts 至少两段，跨段才用它")
        return
    previous: int | None = None
    for part in parts:
        part_pid = part.get("pid")
        part_span = part.get("span")
        if part_pid not in paragraphs:
            errors.append(f"{name}: parts 里的段落 {part_pid} 不在本章")
            continue
        if not (isinstance(part_span, list) and len(part_span) == 2
                and 0 <= part_span[0] < part_span[1] <= len(paragraphs[part_pid])):
            errors.append(f"{name}: parts 区间越界 {part_span}")
            continue
        index = order.get(part_pid, -1)
        if previous is not None and index <= previous:
            errors.append(f"{name}: parts 必须按正文顺序递增，{part_pid} 位置不对")
        previous = index
    if (parts[0].get("pid"), parts[0].get("span")) != (pid, list(span or [])):
        errors.append(f"{name}: pid/span 应当与 parts[0] 相同")


def _check_context(
    event: dict[str, Any], name: str, text: str, start: int, end: int, fragment: str, errors: list[str]
) -> None:
    """prefix/suffix/occurrence 与正文对账。"""
    location = event.get("location", {})
    prefix = location.get("prefix")
    suffix = location.get("suffix")
    if prefix is not None and text[max(0, start - len(prefix)):start] != prefix:
        errors.append(f"{name}: prefix 与正文不一致")
    if suffix is not None and text[end:end + len(suffix)] != suffix:
        errors.append(f"{name}: suffix 与正文不一致")
    if location.get("occurrence") is not None and fragment:
        occurrence = 0
        cursor = 0
        while True:
            found = text.find(fragment, cursor)
            if found < 0 or found > start:
                break
            occurrence += 1
            cursor = found + 1
        if occurrence != location["occurrence"]:
            errors.append(f"{name}: occurrence 应为 {occurrence}，实际为 {location['occurrence']}")


def _check_deletion(event: dict[str, Any], name: str, text: str, errors: list[str]) -> None:
    """纯删字：只剩删除点。点越界、字还在、缺 text 都算错位。"""
    deletion = event.get("location", {}).get("deletion")
    if deletion is None:
        return
    at = deletion.get("at")
    deleted = deletion.get("text") or ""
    if not isinstance(at, int) or not 0 <= at <= len(text):
        errors.append(f"{name}: deletion.at 越界：{at}（段落 {len(text)} 字）")
    elif deleted and deleted in text:
        errors.append(f"{name}: deletion.text「{deleted}」仍出现在正文里，删字没落实")
    elif not deleted:
        errors.append(f"{name}: deletion 缺少 text，退不回原文")
    elif event.get("change", {}).get("after"):
        errors.append(f"{name}: 有 deletion 但 after 非空，不是纯删字")


class EventChecker:
    """逐事件校验：schema、参照一致性、定位区间与统计计数。"""

    def __init__(self, reference_sources: dict[str, dict[str, Any]], compares: dict[str, dict[str, Any]], errors: list[str]):
        self.reference_sources = reference_sources
        self.compares = compares
        self.errors = errors
        self.validator = Draft202012Validator(read_json(SCHEMA_DIR / "event.schema.json"))
        self.located = 0
        self.unresolved = 0
        self.revised = 0

    def check(
        self,
        event: dict[str, Any],
        paragraphs: dict[str, str] | None,
        location_name: str,
        order: dict[str, int] | None = None,
    ) -> None:
        for error in self.validator.iter_errors(event):
            self.errors.append(f"{location_name} {list(error.path)}: {error.message}")
        _check_reference(event, location_name, self.reference_sources, self.compares, self.errors)
        status = event.get("location", {}).get("status")
        if status == "located":
            self.located += 1
        elif status == "unresolved":
            self.unresolved += 1
        elif status == "revised":
            self.revised += 1
        location = event.get("location", {})
        pid = location.get("pid")
        span = location.get("span")
        if pid is None and span is None:
            return
        if paragraphs is None or pid not in paragraphs:
            self.errors.append(f"{location_name}: pid 无法解析：{pid}")
            return
        start = _check_span(event, location_name, paragraphs, pid, span, self.errors)
        if start < 0:
            return
        text = paragraphs[pid]
        _check_parts(event, location_name, paragraphs, pid, span, order or {}, self.errors)
        _check_context(event, location_name, text, start, span[1], text[start:span[1]], self.errors)
        _check_deletion(event, location_name, text, self.errors)


def _load_chapters(
    index: dict[str, Any],
    data_dir: Path,
    checker: EventChecker,
    errors: list[str],
) -> tuple[list[dict[str, Any]], set[str]]:
    """按索引遍历章节分片，收集事件、校验章卷归属与失效分片。"""
    events: list[dict[str, Any]] = []
    chapter_ids: set[str] = set()
    expected_files: set[Path] = set()
    for volume_ref in index.get("volumes", []):
        volume_chapter_ids: set[str] = set()
        for chapter_ref in volume_ref.get("chapters", []):
            chapter_id = chapter_ref["id"]
            if chapter_id in chapter_ids:
                errors.append(f"章节重复归属：{chapter_id}")
            chapter_ids.add(chapter_id)
            volume_chapter_ids.add(chapter_id)
            chapter_path = data_dir / chapter_ref["file"]
            expected_files.add(chapter_path.resolve())
            chapter = read_json(chapter_path)
            if chapter["chapter"]["id"] != chapter_id or chapter["chapter"]["volume_id"] != volume_ref["id"]:
                errors.append(f"{chapter_path}: 章节或卷 ID 不一致")
            paragraphs = {paragraph["pid"]: paragraph["text"] for paragraph in chapter.get("paragraphs", [])}
            if len(paragraphs) != len(chapter.get("paragraphs", [])):
                errors.append(f"{chapter_path}: pid 重复")
            order = {paragraph["pid"]: index for index, paragraph in enumerate(chapter.get("paragraphs", []))}
            for event in chapter.get("events", []):
                events.append(event)
                checker.check(event, paragraphs, f"{chapter_path} {event.get('eid')}", order)
        if volume_ref.get("chapter_count") != len(volume_chapter_ids):
            errors.append(f"index.json 卷 {volume_ref['id']}: chapter_count 与章节数不一致")
    actual_files = {path.resolve() for path in data_dir.glob("volumes/*/ch*.json")}
    for path in sorted(actual_files - expected_files):
        errors.append(f"失效或未被索引的章节分片：{path}")
    return events, chapter_ids


def _validate_event_graph(
    events: list[dict[str, Any]], index: dict[str, Any], checker: EventChecker, errors: list[str]
) -> None:
    """unassigned 事件也要过校验；eid 唯一、冲突引用存在。"""
    for event in index.get("unassigned_events", []):
        events.append(event)
        checker.check(event, None, f"index.json {event.get('eid')}")
    eids = [event.get("eid") for event in events]
    if len(eids) != len(set(eids)):
        errors.append("事件 eid 存在重复")
    known_eids = set(eids)
    for event in events:
        conflict = event.get("conflict")
        if conflict:
            for related_eid in conflict["related_event_ids"]:
                if related_eid not in known_eids:
                    errors.append(f"{event['eid']}: 冲突引用了不存在的事件 {related_eid}")


def _validate_stats(
    index: dict[str, Any],
    events: list[dict[str, Any]],
    chapter_ids: set[str],
    compares: dict[str, dict[str, Any]],
    checker: EventChecker,
    errors: list[str],
) -> dict[str, int]:
    expected = {
        "events": len(events),
        "chapters": len(chapter_ids),
        "volumes": len(index.get("volumes", [])),
        "compares": len(compares),
        "located": checker.located,
        "unresolved": checker.unresolved,
        "revised": checker.revised,
        "unassigned": sum(event["location"]["status"] == "unassigned" for event in index.get("unassigned_events", [])),
        "conflicts": sum(bool(event.get("conflict")) for event in events),
    }
    for key, value in expected.items():
        if index.get("stats", {}).get(key) != value:
            errors.append(f"index.json stats.{key} 应为 {value}，实际为 {index.get('stats', {}).get(key)}")
    return expected


def _validate_needs_review(data_dir: Path, index: dict[str, Any], expected: dict[str, int], errors: list[str]) -> None:
    path = data_dir / "needs_review.csv"
    if not path.is_file():
        errors.append("缺少 needs_review.csv")
        return
    with path.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if index.get("stats", {}).get("needs_review") != len(rows):
        errors.append("index.json stats.needs_review 与 CSV 行数不一致")
    expected["needs_review"] = len(rows)


def validate_book(book_dir: Path, data_dir: Path | None = None) -> tuple[list[str], dict[str, int]]:
    data_dir = data_dir or data_dir_for(book_dir)
    errors: list[str] = []
    book = read_json(book_dir / "book.json")
    _validate_book_schema(book, errors)
    try:
        manifest = read_json(data_dir / "manifest.json")
        index = read_json(data_dir / "index.json")
    except (OSError, json.JSONDecodeError) as exc:
        return [f"{book_dir.name}: 无法读取构建产物：{exc}"], {}

    _validate_manifest(book_dir, data_dir, book, manifest, index, errors)
    _validate_cover(book, book_dir, data_dir, index, errors)
    reference_sources = sources_of(book)
    compares = _validate_compares(data_dir, reference_sources, errors)
    checker = EventChecker(reference_sources, compares, errors)
    events, chapter_ids = _load_chapters(index, data_dir, checker, errors)
    _validate_event_graph(events, index, checker, errors)
    expected = _validate_stats(index, events, chapter_ids, compares, checker, errors)
    _validate_needs_review(data_dir, index, expected, errors)
    return errors, expected


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="cli.py check products", description="校验产物、源摘要与前端护栏")
    parser.add_argument("book", nargs="?", help="书目目录名或 slug，留空校验全部")
    parser.add_argument("-o", "--out", default=get("paths.out"), help="产物根目录（默认 config.paths.out=dist）")
    args = parser.parse_args(argv)
    books = [resolve_book(args.book)] if args.book else discover_books()
    data_root = output_dir(args.out) / "data"
    failed = False
    web_errors = validate_web(WEB)
    if web_errors:
        failed = True
        print(f"[失败] 前端：{len(web_errors)} 项")
        for error in web_errors[:100]:
            print("  " + error)
    else:
        print("[通过] 前端：变量完整，布局文件无裸色值，字号无 px，依赖齐备")
    for book_dir in books:
        errors, stats = validate_book(book_dir, data_root / read_json(book_dir / "book.json")["slug"])
        if errors:
            failed = True
            print(f"[失败] {book_dir.name}：{len(errors)} 项")
            for error in errors[:100]:
                print("  " + error)
            if len(errors) > 100:
                print(f"  ……另有 {len(errors) - 100} 项")
        else:
            print(f"[通过] {book_dir.name}：" + "，".join(f"{key}={value}" for key, value in stats.items()))
    return 1 if failed else 0
