"""构建：三表 + 正文 → web/data/<slug>/ 分片，并写 books.json。"""
from __future__ import annotations

from collections import Counter
from datetime import datetime
from datetime import timezone
from jsonschema import Draft202012Validator
from pathlib import Path
from typing import Any
import shutil
import tempfile

from ..check.products import validate_book
from ..lib.compare import align_base_window, make_compare, mark_conflicts, split_elision
from ..lib.const import REQUIRED_FIELDS, SCHEMA_VERSION
from ..lib.events import labels_of, make_event
from ..lib.io import chapter_hash, check_headers, read_csv, sync_directory, write_cover_webp, write_json, write_needs_review
from ..lib.locate import place_events
from ..lib.manifest import source_manifest
from ..lib.paths import (BOOKS_INDEX, BUILD_VERSION, ROOT, cover_text_of, discover_books, find_cover, read_json,
                         resolve_book)
from ..lib.text import line_gaps, parse_main_text

def build_book(book_dir: Path, only_with_events: bool = False) -> dict[str, Any]:
    book = read_json(book_dir / "book.json")
    Draft202012Validator(read_json(ROOT / "engine/schemas/book.schema.json")).validate(book)
    if book.get("volume_mode") != "auto":
        raise ValueError("当前仅支持 auto 分卷：卷由正文标题决定，章节归属写在 chapters.csv")

    category_map = read_json(ROOT / "engine/category_map.json")
    labels = labels_of(category_map)
    sources, data_version = source_manifest(book_dir, book, only_with_events)

    chapters_path = book_dir / book["sources"]["chapters_csv"]
    events_path = book_dir / book["sources"]["events_csv"]
    review_path = book_dir / book["sources"]["review_csv"]
    check_headers(chapters_path, REQUIRED_FIELDS["chapters"])
    check_headers(events_path, REQUIRED_FIELDS["events"])
    check_headers(review_path, REQUIRED_FIELDS["decisions"])

    main_text = (book_dir / book["sources"]["main_text"]).read_text(encoding="utf-8-sig")
    volumes, chapters = parse_main_text(book, main_text)
    chapter_rows = read_csv(chapters_path)
    if len(chapter_rows) != len(chapters):
        raise ValueError(f"chapters.csv {len(chapter_rows)} 行，正文解析出 {len(chapters)} 章")
    chapter_by_id: dict[str, dict[str, Any]] = {}
    for index, (row, chapter) in enumerate(zip(chapter_rows, chapters), start=1):
        if int(row["chapter_no"]) != index:
            raise ValueError(f"chapters.csv 第 {index} 章节序号为 {row['chapter_no']}，与正文顺序不符")
        if row["volume_id"] != chapter["volume_id"]:
            raise ValueError(f"{row['chapter_id']} 的卷 {row['volume_id']} 与正文 {chapter['volume_id']} 不符")
        if chapter_hash(chapter) != row["content_hash"]:
            raise ValueError(f"{row['chapter_id']} 的 content_hash 与正文不一致，正文被改过？")
        old_prefix = f"ch{index:03d}-p"
        chapter["id"] = row["chapter_id"]
        chapter["title"] = row["title"]
        for paragraph in chapter["paragraphs"]:
            if paragraph["pid"].startswith(old_prefix):
                paragraph["pid"] = row["chapter_id"] + "-p" + paragraph["pid"][len(old_prefix):]
        chapter_by_id[row["chapter_id"]] = chapter

    issues: list[dict[str, Any]] = []

    def add_issue(event: dict[str, Any], field: str, reason: str) -> None:
        chapter = chapter_by_id.get(event["location"]["chapter_id"])
        issues.append({
            "eid": event["eid"],
            "章节": chapter["title"] if chapter else "",
            "问题": field,
            "说明": reason,
        })

    decisions = {row["event_id"]: row for row in read_csv(review_path)}
    events: list[dict[str, Any]] = []
    for row_number, row in enumerate(read_csv(events_path), start=2):
        decision = decisions.get(row["event_id"])
        if decision is None:
            raise ValueError(f"events.csv 第 {row_number} 行的事件 {row['event_id']} 没有对应决策")
        event = make_event(row, decision, labels)
        source_chapter = chapter_by_id.get(row["chapter_id"] or "", {})
        # 记录时的卷与章名原样留存：章节改了归属或拆并，事件仍能追回当时的写法
        event["location"]["volume_id"] = source_chapter.get("volume_id", "")
        event["source"] = {
            "origin": "events.csv",
            "row": row_number,
            "chapter": source_chapter.get("title", ""),
            "raw_type": event["problem"]["category"]["primary"] + "·" + event["problem"]["category"]["secondary"],
        }
        reference_source = row["reference_source"]
        if reference_source:
            event["reference_source_id"] = reference_source
            reference = (book.get("reference_sources") or {}).get(reference_source) or {}
            event["reference_label"] = reference.get("label", reference_source)
            event["reference_official"] = bool(reference.get("official"))
        if not decision.get("status"):
            add_issue(event, "status", "决策状态为空")
        events.append(event)

    orphans = set(decisions) - {event["eid"] for event in events}
    if orphans:
        raise ValueError(f"review_decisions.csv 有 {len(orphans)} 条决策找不到事件：{sorted(orphans)[:5]}")

    unassigned = place_events(events, chapter_by_id, add_issue)
    for event in events:
        # 作者改稿：改前文本只存在于旧稿，正文已是改稿后的样子，不该记成「没定位到」
        if event["change"].get("origin") == "author_revision" and event["location"]["status"] in ("chapter_only", "unassigned"):
            event["location"]["status"] = "revised"
    for event in events:
        if event["type"] != "short" and event["reference_text"] and event["reference_text"] != event["change"]["before"]:
            # 补入类事件改前为空，本地侧取改后，避免对照出现「本地空、起点有全文」
            local_side = event["change"]["before"] or event["change"]["after"]
            # 「修改前后」只留改动本身，长段对照要的是整段：本地侧优先用这一段的正文，
            # 否则会拿八个字去对起点一整段，报出「新增 29 字」这种假差异
            place = event.get("location") or {}
            paragraph_owner = chapter_by_id.get(place.get("chapter_id") or "")
            if place.get("pid") and paragraph_owner:
                whole = next((item["text"] for item in paragraph_owner["paragraphs"] if item["pid"] == place["pid"]), "")
                if len(whole) > len(local_side):
                    local_side = whole
            # 摘录两端的「…」是省略记号：剥掉后再比对，本地段收到对应的窗口，
            # 否则一个「…」报「新增 1 字」，省略掉的前后半段全被算成删除
            head_elided, reference_core, tail_elided = split_elision(event["reference_text"])
            span = (event.get("location") or {}).get("span")
            local_side = align_base_window(
                local_side,
                reference_core,
                head_elided,
                tail_elided,
                span[0] if span else None,
            )
            if reference_core.strip() == local_side.strip():
                continue  # 参照与本地这段一模一样：只剩缩进/空白的差别不算差异，不留空对照
            compare = make_compare(
                event,
                local_side,
                reference_core or event["reference_text"],
                {"head": head_elided, "tail": tail_elided},
            )
            event["compares"] = compare
    mark_conflicts(events, add_issue)

    compares: dict[str, dict[str, Any]] = {}
    for event in events:
        compare = event.pop("compares", None)
        if compare:
            compares[compare["compare_id"]] = compare

    temp_dir = Path(tempfile.mkdtemp(prefix=".data-build-", dir=book_dir))
    try:
        volume_refs = []
        for volume in volumes:
            chapter_refs = []
            for chapter in volume["chapters"]:
                relative_file = f"volumes/{volume['id']}/{chapter['id']}.json"
                payload = {
                    "schema_version": SCHEMA_VERSION,
                    "book_slug": book["slug"],
                    "chapter": {
                        **{key: chapter[key] for key in ("id", "title", "volume_id", "source_line")},
                        "paragraph_count": len(chapter["paragraphs"]),
                        "line_gaps": line_gaps(chapter),
                    },
                    "paragraphs": [] if only_with_events and not chapter["events"] else [
                        {"pid": paragraph["pid"], "text": paragraph["text"]}
                        for paragraph in chapter["paragraphs"]
                    ],
                    "events": sorted(
                        chapter["events"],
                        key=lambda event: ((event["location"].get("span") or [10**9, 0])[0], event["eid"]),
                    ),
                }
                write_json(temp_dir / relative_file, payload)
                chapter_refs.append({
                    "id": chapter["id"],
                    "title": chapter["title"],
                    "file": relative_file,
                    "event_count": len(chapter["events"]),
                })
            volume_refs.append({
                "id": volume["id"],
                "title": volume["title"],
                "chapters": chapter_refs,
                "chapter_count": len(chapter_refs),
                "event_count": sum(ref["event_count"] for ref in chapter_refs),
            })

        for compare in compares.values():
            write_json(temp_dir / f"compares/{compare['compare_id']}.json", compare)

        stats = {
            "events": len(events),
            "chapters": len(chapters),
            "volumes": len(volumes),
            "compares": len(compares),
            "located": sum(event["location"]["status"] == "located" for event in events),
            "unresolved": sum(event["location"]["status"] == "unresolved" for event in events),
            "chapter_only": sum(event["location"]["status"] == "chapter_only" for event in events),
            "revised": sum(event["location"]["status"] == "revised" for event in events),
            "unassigned": sum(event["location"]["status"] == "unassigned" for event in events),
            "conflicts": sum(event["conflict"] is not None for event in events),
            "needs_review": len(issues),
            "sensitive": sum(event["compliance"] is not None for event in events),
            "by_review_status": dict(sorted(Counter(event["review"]["status"] for event in events).items())),
            "by_execution_status": dict(sorted(Counter(event["execution"]["status"] for event in events).items())),
        }
        book_metadata = {key: book[key] for key in ("slug", "title", "author", "visibility")}
        cover_file = find_cover(book, book_dir)
        book_metadata["cover_text"] = cover_text_of(book["title"])
        if cover_file:
            book_metadata["cover"] = "cover.webp"
        index = {
            "schema_version": SCHEMA_VERSION,
            "data_version": data_version,
            "book": book_metadata,
            "volumes": volume_refs,
            "stats": stats,
            "unassigned_events": sorted(unassigned, key=lambda event: event["eid"]),
        }
        write_json(temp_dir / "index.json", index)
        write_needs_review(temp_dir / "needs_review.csv", issues)
        if cover_file:
            write_cover_webp(cover_file, temp_dir / "cover.webp")

        old_manifest_path = ROOT / "web/data" / book["slug"] / "manifest.json"
        old_manifest = read_json(old_manifest_path) if old_manifest_path.is_file() else None
        generated_at = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        if old_manifest and old_manifest.get("data_version") == data_version:
            generated_at = old_manifest["generated_at"]
        write_json(temp_dir / "manifest.json", {
            "schema_version": SCHEMA_VERSION,
            "build_version": BUILD_VERSION,
            "data_version": data_version,
            "generated_at": generated_at,
            "build_flags": {"only_with_events": only_with_events},
            "sources": sources,
            "stats": stats,
        })

        errors, _ = validate_book(book_dir, temp_dir)
        if errors:
            raise ValueError("构建校验失败：\n" + "\n".join(errors[:50]))
        target_dir = ROOT / "web/data" / book["slug"]
        written, removed = sync_directory(temp_dir, target_dir)
        print(f"[同步] web/data/{book['slug']}：写入 {written} 个文件，删除 {removed} 个")
    finally:
        if temp_dir.exists():
            shutil.rmtree(temp_dir)

    print(f"[构建完成] {book['title']}：" + "，".join(f"{key}={value}" for key, value in stats.items() if isinstance(value, int)))
    return index


def write_books_index() -> None:
    books = []
    for book_dir in discover_books():
        book = read_json(book_dir / "book.json")
        index_path = ROOT / "web/data" / book["slug"] / "index.json"
        if not index_path.is_file():
            continue
        entry = {
            "slug": book["slug"],
            "title": book["title"],
            "author": book["author"],
            "visibility": book["visibility"],
            "data_path": f"data/{book['slug']}/index.json",
            "data_version": read_json(index_path).get("data_version", ""),
            "cover_text": cover_text_of(book["title"]),
        }
        if (index_path.parent / "cover.webp").is_file():
            entry["cover"] = f"data/{book['slug']}/cover.webp"
        books.append(entry)
    write_json(BOOKS_INDEX, {"books": sorted(books, key=lambda item: item["title"])})


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="cli.py build", description="三表 + 正文 → web/data/<slug>/ 分片")
    parser.add_argument("book", nargs="?", help="书目目录名或 slug，留空构建全部")
    parser.add_argument(
        "--only-with-events",
        action="store_true",
        help="没有事件的章节只留章节信息、不写正文段落（校对台不展示这些正文，省流量）",
    )
    args = parser.parse_args(argv)
    targets = [resolve_book(args.book)] if args.book else discover_books()
    for book_dir in targets:
        build_book(book_dir, only_with_events=args.only_with_events)
    write_books_index()
    return 0
