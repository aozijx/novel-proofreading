"""封面：书目录里找图，给单页/索引提供占位字。"""
from __future__ import annotations

from pathlib import Path
from typing import Any

COVER_NAMES = ("cover.webp", "cover.jpg", "cover.jpeg", "cover.png", "image.webp", "image.jpg", "image.png")


def cover_text_of(title: str) -> str:
    """封面占位用的首字：从书名自动取，书名带书名号或空格也照取第一个字。"""
    for char in title:
        if "\u4e00" <= char <= "\u9fff" or char.isalnum():
            return char
    return "书"


def find_cover(book: dict[str, Any], book_dir: Path) -> Path | None:
    """书目录里有图就用：book.json 写了 cover 以它为准，没写就按常见文件名自动认。"""
    declared = book.get("cover")
    if declared and (book_dir / declared).is_file():
        return book_dir / declared
    for name in COVER_NAMES:
        if (book_dir / name).is_file():
            return book_dir / name
    return None
