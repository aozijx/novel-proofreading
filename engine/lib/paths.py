"""仓库路径与书目解析：根目录、站点源码与输出、书目录枚举、slug 解析。"""
from __future__ import annotations

from pathlib import Path

from ..config import get
from .io import read_json

ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / "engine"
SCHEMA_DIR = ENGINE / "schemas"
WEB = ROOT / get("paths.web")
OUT = ROOT / get("paths.out")
DATA = OUT / "data"


def display_path(path: Path) -> str:
    try:
        return path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return path.as_posix()


def output_dir(value: str | Path | None = None) -> Path:
    """构建输出根：空值用 config.paths.out；相对路径按仓库根解析。

    数据只写入输出目录下的 data/，不清空前端构建产物；仍不能是仓库根、它的父目录，也不能与站点源码目录互相包含。
    """
    path = Path(value) if value not in (None, "") else OUT
    if not path.is_absolute():
        path = ROOT / path
    resolved, root, web = path.resolve(), ROOT.resolve(), WEB.resolve()
    if resolved == root or resolved in root.parents:
        raise SystemExit(f"输出目录不能是仓库根或它的父目录：{path}")
    if resolved == web or web in resolved.parents or resolved in web.parents:
        raise SystemExit(f"输出目录不能是站点源目录 {display_path(WEB)} 的子目录或父目录：{path}")
    return path


def data_dir_for(book_dir: Path, out_dir: Path | None = None) -> Path:
    """构建产物落在 <out>/data/<slug>/；默认输出根见 config.paths.out。"""
    return (out_dir or OUT) / "data" / read_json(book_dir / "book.json")["slug"]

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
