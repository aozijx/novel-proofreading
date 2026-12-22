"""参照来源：book.json 里 reference_sources 的唯一读取口，认标签、认正版、按路径猜来源。"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from ..config import get
from .io import read_json


def sources_of(book: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """来源 ID → {source_id, label, official}，缺 label 时退回 ID。"""
    return {
        source_id: {
            "source_id": source_id,
            "label": config.get("label", source_id),
            "official": bool(config.get("official")),
        }
        for source_id, config in (book.get("reference_sources") or {}).items()
    }


def label_of(book: dict[str, Any], source_id: str) -> str:
    config = (book.get("reference_sources") or {}).get(source_id) or {}
    return config.get("label", source_id)


def official_of(book: dict[str, Any], source_id: str) -> bool:
    config = (book.get("reference_sources") or {}).get(source_id) or {}
    return bool(config.get("official"))


def guess_source(book_dir: Path, path: Path | str) -> str:
    """从路径猜参照来源：先按 reference_sources 键匹配，再看配置里的提示。

    扫描件的目录名里通常就带来源（`zhuhai/ocr/...`），所以先看键名；键名对不上时
    才用 `config.reference.source_hints` 里登记的别名，都认不出就返回空串，由调用方报错。
    """
    haystack = str(path)
    keys = list((read_json(book_dir / "book.json").get("reference_sources") or {}))
    hits = [key for key in keys if key in haystack]
    if hits:
        return max(hits, key=len)
    for needle, source in (get("reference.source_hints") or {}).items():
        if needle in haystack:
            return source
    return ""
