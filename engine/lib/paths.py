"""仓库路径与书目解析：根目录、schema 目录、书目录枚举、slug 解析。"""
from __future__ import annotations

from pathlib import Path

from ..config import get
from .io import read_json

ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / "engine"
SCHEMA_DIR = ENGINE / "schemas"
WEB = ROOT / get("paths.web")
DATA = WEB / "data"
BOOKS_INDEX = DATA / "books.json"


def data_dir_for(book_dir: Path) -> Path:
    """构建产物统一落在 web/data/<slug>/，与站点同根，不再依赖仓库根。"""
    return ROOT / "web/data" / read_json(book_dir / "book.json")["slug"]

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
