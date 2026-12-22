"""正文解析：分卷分章分段、章内行号偏移。"""
from __future__ import annotations

from typing import Any
import re

from .const import CHAPTER_RE, VOLUME_RE
from .const import PARA_BREAK

def line_gaps(chapter: dict[str, Any]) -> list[list[int]]:
    """段落行号默认是「章起始行 + 序号 + 1」，个别段之间夹了空行才会偏。

    只把偏掉的那几段落成 [段落下标, 累计偏移]，前端拿它算行号：
    省掉每段一个 source_line —— 一部书五十多万字，这个字段能占全文一成。
    """
    base = chapter["source_line"]
    gaps: list[list[int]] = []
    shifted = 0
    for index, paragraph in enumerate(chapter["paragraphs"]):
        actual = paragraph.get("source_line")
        if not isinstance(actual, int):
            continue
        delta = actual - (base + index + 1)
        if delta != shifted:
            gaps.append([index, delta])
            shifted = delta
    return gaps


def parse_main_text(book: dict[str, Any], text: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    extra_re = re.compile(book["extra_chapter_pattern"]) if book.get("extra_chapter_pattern") else None
    volume_re = re.compile(book["volume_pattern"]) if book.get("volume_pattern") else VOLUME_RE
    volumes: list[dict[str, Any]] = []
    chapters: list[dict[str, Any]] = []
    current_volume: dict[str, Any] | None = None
    current_chapter: dict[str, Any] | None = None
    virtual_config = book.get("virtual_volume", {"max_chapters": 50, "max_characters": 100000})

    def new_volume(title: str) -> dict[str, Any]:
        volume = {"id": f"vol{len(volumes) + 1:02d}", "title": title, "chapters": [], "explicit": title != "自动分卷"}
        volumes.append(volume)
        return volume

    for line_number, line in enumerate(text.splitlines(), 1):
        if volume_re.match(line):
            current_volume = new_volume(line)
            current_chapter = None
            continue
        if CHAPTER_RE.match(line) or (extra_re and extra_re.search(line)):
            if current_volume is None:
                current_volume = new_volume("自动分卷")
            if not current_volume["explicit"]:
                chapter_count = len(current_volume["chapters"])
                character_count = sum(entry["character_count"] for entry in current_volume["chapters"])
                if chapter_count >= virtual_config["max_chapters"] or character_count >= virtual_config["max_characters"]:
                    current_volume = new_volume("自动分卷")
            current_chapter = {
                "id": f"ch{len(chapters) + 1:03d}",
                "title": line,
                "volume_id": current_volume["id"],
                "source_line": line_number,
                "paragraphs": [],
                "events": [],
                "character_count": 0,
            }
            chapters.append(current_chapter)
            current_volume["chapters"].append(current_chapter)
            continue
        if current_chapter is not None and line.strip():
            paragraph = {
                "pid": f"{current_chapter['id']}-p{len(current_chapter['paragraphs']) + 1:03d}",
                "text": line,
                "source_line": line_number,
            }
            current_chapter["paragraphs"].append(paragraph)
            current_chapter["character_count"] += len(line)

    if not chapters:
        raise ValueError("正文未解析出任何章节")
    if any(not volume["chapters"] for volume in volumes):
        raise ValueError("存在没有章节的卷，请检查卷标题位置")
    return volumes, chapters


def split_segments(text: str) -> list[str]:
    """按 ⏎ 切段：CSV 里用它表示「这几句分别落在相邻的几段」。"""
    return [segment.strip() for segment in (text or "").split(PARA_BREAK) if segment.strip()]
