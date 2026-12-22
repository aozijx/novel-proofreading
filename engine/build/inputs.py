"""构建输入：读 book.json、正文与三表，只做读取、表头与对齐，不铸造事件也不写产物。"""
from __future__ import annotations

from jsonschema import Draft202012Validator
from pathlib import Path
from typing import Any

from ..lib.const import REQUIRED_FIELDS
from ..lib.io import chapter_hash, check_headers, read_csv, read_json
from ..lib.paths import ROOT
from ..lib.text import parse_main_text


def load_book(book_dir: Path) -> dict[str, Any]:
    """book.json 读进来并过 schema；分卷方式只支持 auto。"""
    book = read_json(book_dir / "book.json")
    Draft202012Validator(read_json(ROOT / "engine/schemas/book.schema.json")).validate(book)
    if book.get("volume_mode") != "auto":
        raise ValueError("当前仅支持 auto 分卷：卷由正文标题决定，章节归属写在 chapters.csv")
    return book


def load_chapters(
    book_dir: Path, book: dict[str, Any]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """正文解析出的章节与 chapters.csv 对齐：序号、卷、摘要、章 ID、段 ID 必须一致。"""
    chapters_path = book_dir / book["sources"]["chapters_csv"]
    check_headers(chapters_path, REQUIRED_FIELDS["chapters"])
    main_text = (book_dir / book["sources"]["main_text"]).read_text(encoding="utf-8-sig")
    volumes, chapters = parse_main_text(book, main_text)
    rows = read_csv(chapters_path)
    if len(rows) != len(chapters):
        raise ValueError(f"chapters.csv {len(rows)} 行，正文解析出 {len(chapters)} 章")
    chapter_by_id: dict[str, dict[str, Any]] = {}
    for index, (row, chapter) in enumerate(zip(rows, chapters), start=1):
        if int(row["chapter_no"]) != index:
            raise ValueError(f"chapters.csv 第 {index} 章节序号为 {row['chapter_no']}，与正文顺序不符")
        if row["volume_id"] != chapter["volume_id"]:
            raise ValueError(f"{row['chapter_id']} 的卷 {row['volume_id']} 与正文 {chapter['volume_id']} 不符")
        if chapter_hash(chapter) != row["content_hash"]:
            raise ValueError(f"{row['chapter_id']} 的 content_hash 与正文不一致，正文被改过？")
        old_prefix = f"ch{index:03d}-p"
        chapter["id"] = row["chapter_id"]
        chapter["title"] = row["title"]
        chapter["chapter_no"] = row["chapter_no"]
        for paragraph in chapter["paragraphs"]:
            if paragraph["pid"].startswith(old_prefix):
                paragraph["pid"] = row["chapter_id"] + "-p" + paragraph["pid"][len(old_prefix):]
        chapter_by_id[row["chapter_id"]] = chapter
    return volumes, chapters, chapter_by_id


def load_event_rows(
    book_dir: Path, book: dict[str, Any]
) -> tuple[dict[str, dict[str, str]], list[dict[str, str]]]:
    """事件表与决策表：校验表头，决策按 event_id 建索引。"""
    events_path = book_dir / book["sources"]["events_csv"]
    review_path = book_dir / book["sources"]["review_csv"]
    check_headers(events_path, REQUIRED_FIELDS["events"])
    check_headers(review_path, REQUIRED_FIELDS["decisions"])
    decisions = {row["event_id"]: row for row in read_csv(review_path)}
    return decisions, read_csv(events_path)
