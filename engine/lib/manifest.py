"""源摘要：三表 + 正文的 sha256 清单，决定 data_version。"""
from __future__ import annotations

from pathlib import Path
from typing import Any
import hashlib
import json

from .const import SCHEMA_VERSION
from .buildmeta import BUILD_VERSION

def source_manifest(
    book_dir: Path,
    book: dict[str, Any],
    only_with_events: bool = False,
) -> tuple[dict[str, Any], str]:
    sources: dict[str, Any] = {}
    for logical_name, relative_path in sorted(book["sources"].items()):
        path = book_dir / relative_path
        if not path.is_file():
            continue
        payload = path.read_bytes()
        sources[logical_name] = {
            "path": relative_path,
            "bytes": len(payload),
            "sha256": hashlib.sha256(payload).hexdigest(),
        }
    data_version = hashlib.sha256(json.dumps({
        "schema_version": SCHEMA_VERSION,
        "build_version": BUILD_VERSION,
        # 构建开关也进指纹：全量与瘦身版的章节分片内容不同，不能共用缓存版本号
        "build_flags": {"only_with_events": only_with_events},
        "book": book,
        "sources": sources,
    }, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[:20]
    return sources, data_version
