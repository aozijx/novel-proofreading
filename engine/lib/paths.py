"""路径与书籍解析：仓库根、schema 目录、书目录枚举、封面查找、构建指纹。"""
from __future__ import annotations

from pathlib import Path
from typing import Any
import hashlib
import json

from ..config import get

ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / "engine"
SCHEMA_DIR = ENGINE / "schemas"
WEB = ROOT / get("paths.web")
DATA = WEB / "data"
BOOKS_INDEX = DATA / "books.json"


def build_fingerprint() -> str:
    """构建工具本身的指纹：构建代码、schema、类别映射的内容哈希。

    这三处一改，同一份源就可能产出不同的分片，版本号应当跟着变。
    所以它由内容算出来，不靠人记着提一个数字；忘了提也不会串缓存。
    """
    inputs = [ENGINE / "category_map.json", ENGINE / "config.py"]
    inputs += sorted(SCHEMA_DIR.glob("*.json"))
    inputs += sorted((ENGINE / "lib").glob("*.py"))
    inputs += sorted((ENGINE / "build").glob("*.py"))
    digest = hashlib.sha256()
    for path in inputs:
        digest.update(path.relative_to(ROOT).as_posix().encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()[:8]


# 构建工具指纹：改一行构建代码，产物版本就变
BUILD_VERSION = build_fingerprint()


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def cover_text_of(title: str) -> str:
    """封面占位用的首字：从书名自动取，书名带书名号或空格也照取第一个字。"""
    for char in title:
        if "\u4e00" <= char <= "\u9fff" or char.isalnum():
            return char
    return "书"


COVER_NAMES = ("cover.webp", "cover.jpg", "cover.jpeg", "cover.png", "image.webp", "image.jpg", "image.png")


def find_cover(book: dict[str, Any], book_dir: Path) -> Path | None:
    """书目录里有图就用：book.json 写了 cover 以它为准，没写就按常见文件名自动认。"""
    declared = book.get("cover")
    if declared and (book_dir / declared).is_file():
        return book_dir / declared
    for name in COVER_NAMES:
        if (book_dir / name).is_file():
            return book_dir / name
    return None


def data_dir_for(book_dir: Path) -> Path:
    """构建产物统一落在 web/data/<slug>/，与站点同根，不再依赖仓库根。"""
    return ROOT / "web/data" / read_json(book_dir / "book.json")["slug"]

def guess_reference_source(book_dir: Path, path: Path | str) -> str:
    """从路径猜参照来源：先按 book.json 的 reference_sources 键匹配，再看配置里的提示。

    扫描件的目录名里通常就带来源（`zhuhai/ocr/...`），所以先看键名；键名对不上时
    才用 `config.reference.source_hints` 里登记的别名，都认不出就返回空串，由调用方报错。
    """
    from ..config import get

    haystack = str(path)
    keys = list((read_json(book_dir / "book.json").get("reference_sources") or {}))
    hits = [key for key in keys if key in haystack]
    if hits:
        return max(hits, key=len)
    for needle, source in (get("reference.source_hints") or {}).items():
        if needle in haystack:
            return source
    return ""


def discover_books() -> list[Path]:
    return sorted((path.parent for path in ROOT.glob("*/book.json")), key=lambda path: path.name)


def resolve_book(value: str) -> Path:
    direct = ROOT / value
    if direct.is_dir() and (direct / "book.json").is_file():
        return direct
    matches = [path for path in discover_books() if read_json(path / "book.json")["slug"] == value]
    if len(matches) != 1:
        raise ValueError(f"找不到唯一书籍：{value}")
    return matches[0]
