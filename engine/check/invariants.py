#!/usr/bin/env python3
"""自测：构建产物的不变量检查。

跑完 cli.py build 之后用它兜底——不比对某一版的具体数字（那会天天要改），
只检查产物必须成立的关系。定位、收窄、删字这些逻辑一改，这里立刻能报警。

    python3 engine/cli.py check invariants            # 检查 dist/data 现状
    python3 engine/cli.py check invariants --build    # 先重建再检查
"""
from __future__ import annotations

from pathlib import Path
import argparse
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]

from ..config import get
from ..lib.io import read_json
from ..lib.paths import output_dir


INDEX_BUDGET = 120 * 1024
COVER_BUDGET = 24 * 1024


class Checker:
    def __init__(self) -> None:
        self.errors: list[str] = []

    def check(self, condition: bool, message: str) -> None:
        if not condition:
            self.errors.append(message)


def check_book(slug: str, data_root: Path, checker: Checker) -> dict[str, int]:
    book_dir = data_root / slug
    index = read_json(book_dir / "index.json")
    manifest = read_json(book_dir / "manifest.json")
    stats = index["stats"]

    checker.check(index["data_version"] == manifest["data_version"], f"{slug}: index 与 manifest 版本不一致")
    checker.check(stats == manifest["stats"], f"{slug}: 统计与 manifest 不一致")

    # 体积预算：首屏要下的东西别悄悄长胖，超了先想想是不是又把没用的东西塞进产物
    index_size = (book_dir / "index.json").stat().st_size
    checker.check(index_size < INDEX_BUDGET, f"{slug}: index.json {index_size / 1024:.0f} KB，超出 {INDEX_BUDGET / 1024:.0f} KB 预算")
    cover = book_dir / "cover.webp"
    if cover.is_file():
        cover_size = cover.stat().st_size
        checker.check(cover_size < COVER_BUDGET, f"{slug}: cover.webp {cover_size / 1024:.0f} KB，超出 {COVER_BUDGET / 1024:.0f} KB 预算")
    for volume in index["volumes"]:
        for chapter_ref in volume["chapters"]:
            chapter_payload = read_json(book_dir / chapter_ref["file"])
            text_payload = read_json(book_dir / chapter_ref["text_file"])
            # 有事件的章必须带正文（详情里的「正文上下文」全靠它）；空事件章可以只留章节信息
            if chapter_payload["events"] and not text_payload["paragraphs"]:
                checker.check(False, f"{slug}: {chapter_ref['id']} 有事件却没有正文段落")
            # 正文单独成片后章节引用必须同时给出两个文件；事件分片里不许再藏 paragraphs
            checker.check(
                "text_file" in chapter_ref and "file" in chapter_ref,
                f"{slug}: {chapter_ref['id']} 的章节引用缺少 file 或 text_file",
            )
            checker.check(
                "paragraphs" not in chapter_payload,
                f"{slug}: {chapter_ref['id']} 的事件分片里混进了 paragraphs（正文应只在 texts/ 分片）",
            )

            checker.check("paragraph_count" not in chapter_ref, f"{slug}: {chapter_ref['id']} 又带上了没人读的 paragraph_count")

    seen: set[str] = set()
    located = unresolved = chapter_only = revised = 0

    events = list(index.get("unassigned_events") or [])
    for volume in index["volumes"]:
        for chapter_ref in volume["chapters"]:
            chapter = read_json(book_dir / chapter_ref["file"])
            text = read_json(book_dir / chapter_ref["text_file"])
            paragraphs = {paragraph["pid"]: paragraph["text"] for paragraph in text["paragraphs"]}
            events.extend(chapter["events"])
            checker.check(
                len(chapter["events"]) == chapter_ref["event_count"],
                f"{slug}: 章 {chapter_ref['id']} 事件数与卷目录不符",
            )
            for event in chapter["events"]:
                check_event(slug, event, paragraphs, checker, seen)
                status = event["location"]["status"]
                located += status == "located"
                unresolved += status == "unresolved"
                chapter_only += status == "chapter_only"
                revised += status == "revised"

    for event in index.get("unassigned_events") or []:
        check_event(slug, event, {}, checker, seen, allow_missing_paragraph=True)
        revised += event["location"]["status"] == "revised"

    checker.check(len(seen) == stats["events"], f"{slug}: 事件去重后 {len(seen)} ≠ 统计 {stats['events']}")
    checker.check(located == stats["located"], f"{slug}: located {located} ≠ 统计 {stats['located']}")
    checker.check(unresolved == stats["unresolved"], f"{slug}: unresolved {unresolved} ≠ 统计 {stats['unresolved']}")
    checker.check(chapter_only == stats["chapter_only"], f"{slug}: chapter_only {chapter_only} ≠ 统计 {stats['chapter_only']}")
    checker.check(revised == stats["revised"], f"{slug}: revised {revised} ≠ 统计 {stats['revised']}")
    return {"events": stats["events"], "located": located, "chapter_only": chapter_only}


def check_event(
    slug: str,
    event: dict,
    paragraphs: dict[str, str],
    checker: Checker,
    seen: set[str],
    allow_missing_paragraph: bool = False,
) -> None:
    eid = event["eid"]
    checker.check(eid not in seen, f"{slug}: 事件 {eid} 重复出现")
    seen.add(eid)

    location = event["location"]
    span = location.get("span")
    pid = location.get("pid")
    if location["status"] == "located" and span and not allow_missing_paragraph:
        text = paragraphs.get(pid)
        checker.check(text is not None, f"{slug}/{eid}: located 但段落 {pid} 不在本章")
        if text is not None:
            checker.check(
                0 <= span[0] < span[1] <= len(text),
                f"{slug}/{eid}: span {span} 越界（段落 {len(text)} 字）",
            )
            deletion = location.get("deletion")
            if deletion:
                checker.check(0 <= deletion["at"] <= len(text), f"{slug}/{eid}: 删除点 {deletion['at']} 越界")
    parts = location.get("parts")
    if parts:
        change = event.get("change", {})
        segments = [
            segment for segment in (change.get("after") or change.get("before") or "").split("⏎")
            if segment.strip()
        ]
        checker.check(
            len(parts) == len(segments),
            f"{slug}/{eid}: parts {len(parts)} 段与 ⏎ 切出的 {len(segments)} 段对不上",
        )
        for part in parts:
            part_text = paragraphs.get(part["pid"])
            checker.check(part_text is not None, f"{slug}/{eid}: parts 段落 {part['pid']} 不在本章")
            if part_text is not None:
                start, end = part["span"]
                checker.check(
                    0 <= start < end <= len(part_text),
                    f"{slug}/{eid}: parts 区间 {part['span']} 越界（段落 {len(part_text)} 字）",
                )
    if location.get("occurrence") is not None:
        checker.check(location["occurrence"] >= 1, f"{slug}/{eid}: occurrence 必须 ≥ 1")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="检查构建产物不变量")
    parser.add_argument("--build", action="store_true", help="先跑一遍构建再检查")
    parser.add_argument("-o", "--out", default=get("paths.out"), help="产物根目录（默认 config.paths.out=dist）")
    args = parser.parse_args(argv)
    data_root = output_dir(args.out) / "data"

    if args.build:
        command = [sys.executable, str(ROOT / "engine/cli.py"), "build", "--out", str(args.out)]
        result = subprocess.run(command, cwd=ROOT)
        if result.returncode != 0:
            print("[失败] 构建未通过，先修构建")
            return 1

    catalog = read_json(data_root / "books.json")
    checker = Checker()
    summary = []
    for entry in catalog["books"]:
        summary.append((entry["slug"], check_book(entry["slug"], data_root, checker)))

    for slug, counts in summary:
        print(f"[自测] {slug}：events={counts['events']} located={counts['located']} chapter_only={counts['chapter_only']}")
    if checker.errors:
        print(f"[失败] {len(checker.errors)} 项不成立：")
        for message in checker.errors[:40]:
            print("  -", message)
        return 1
    print("[通过] 产物不变量全部成立")
    return 0
