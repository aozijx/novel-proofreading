"""构建编排：输入 → 定位 → 对照 → 排盘 → 校验 → 同步，每一步交给对应模块。"""
from __future__ import annotations

from pathlib import Path
from typing import Any
import shutil
import tempfile

from ..check.products import validate_book
from ..lib.compare import attach_compare, collect_compares, mark_conflicts
from ..lib.cover import cover_text_of
from ..lib.events import assemble_events, labels_of
from ..lib.io import read_json, sync_directory, write_json, write_needs_review
from ..lib.locate import place_events
from ..lib.manifest import source_manifest
from ..lib.paths import BOOKS_INDEX, ROOT, discover_books, resolve_book
from .inputs import load_book, load_chapters, load_event_rows
from .payload import build_stats, write_compares, write_cover, write_index, write_manifest, write_volumes


def build_book(book_dir: Path, only_with_events: bool = False) -> dict[str, Any]:
    book = load_book(book_dir)
    labels = labels_of(read_json(ROOT / "engine/category_map.json"))
    sources, data_version = source_manifest(book_dir, book, only_with_events)
    volumes, chapters, chapter_by_id = load_chapters(book_dir, book)
    decisions, rows = load_event_rows(book_dir, book)

    issues: list[dict[str, Any]] = []

    def add_issue(event: dict[str, Any], field: str, reason: str) -> None:
        chapter = chapter_by_id.get(event["location"]["chapter_id"])
        issues.append({
            "eid": event["eid"],
            "章节": chapter["title"] if chapter else "",
            "问题": field,
            "说明": reason,
        })

    events = assemble_events(rows, decisions, labels, book, chapter_by_id, add_issue)
    unassigned = place_events(events, chapter_by_id, add_issue)
    for event in events:
        attach_compare(event, chapter_by_id)
    mark_conflicts(events, add_issue)
    compares = collect_compares(events)
    stats = build_stats(events, chapters, volumes, compares, issues)

    temp_dir = Path(tempfile.mkdtemp(prefix=".data-build-", dir=book_dir))
    try:
        volume_refs = write_volumes(temp_dir, book, volumes, only_with_events)
        write_compares(temp_dir, compares)
        index = write_index(temp_dir, book, book_dir, data_version, volume_refs, stats, unassigned)
        write_needs_review(temp_dir / "needs_review.csv", issues)
        write_cover(temp_dir, book, book_dir)
        write_manifest(temp_dir, book, sources, data_version, stats, only_with_events)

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
