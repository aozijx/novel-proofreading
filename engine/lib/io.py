"""文件与序列化：CSV 读写、JSON 紧凑写盘、摘要、封面转换、目录同步。"""
from __future__ import annotations

from pathlib import Path
from typing import Any
import csv
import hashlib
import json
import shutil

def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def read_csv_fields(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    """连表头一起读：需要整表重写时用，列序保持文件原样。"""
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        return list(reader.fieldnames or []), list(reader)


def write_csv(path: Path, fields: list[str], rows: list[dict[str, str]]) -> None:
    """整表覆写：UTF-8 BOM、LF，与台账现有格式一致。"""
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def append_csv(path: Path, fields: list[str], rows: list[dict[str, str]]) -> None:
    """追加：文件已存在就不再写表头，避免中途多出一行列名。"""
    exists = path.exists()
    with path.open("a", encoding="utf-8-sig" if not exists else "utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        if not exists:
            writer.writeheader()
        writer.writerows(rows)


def read_header(path: Path) -> list[str]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return next(csv.reader(handle))


def write_json(path: Path, value: Any) -> None:
    # 产物只给浏览器读，不进 git（dist/ 已忽略），没必要缩进：
    # 紧凑写法让 data 少两成体积、少两成 dumps 时间，gzip 之后也略小
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
        newline="\n",
    )


def write_needs_review(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["eid", "章节", "问题", "说明"], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def canonical_hash(value: Any) -> str:
    payload = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def chapter_hash(chapter: dict[str, Any]) -> str:
    body = "\n".join(paragraph["text"] for paragraph in chapter["paragraphs"])
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


COVER_MAX_HEIGHT = 168  # 页面按 56px 高显示，留 3 倍屏；再大就是纯白流量


def write_cover_webp(source: Path, target: Path) -> None:
    """把封面转成 data 目录里的 webp 副本，顺手缩到显示尺寸。

    原图留在书目录里不动：源素材可能有别的用途，这里只管浏览器要下载的那一份。
    """
    try:
        from PIL import Image
    except ImportError:  # pragma: no cover
        shutil.copyfile(source, target if source.suffix.lower() == ".webp" else target.with_suffix(source.suffix))
        return
    with Image.open(source) as image:
        image = image.convert("RGB")
        if image.height > COVER_MAX_HEIGHT:
            width = max(1, round(image.width * COVER_MAX_HEIGHT / image.height))
            image = image.resize((width, COVER_MAX_HEIGHT), Image.LANCZOS)
        image.save(target, "WEBP", quality=82, method=6)


def check_headers(path: Path, required: list[str]) -> None:
    """只要求字段齐备，允许表里多出列：加类型、加备注不会打断构建。"""
    actual = read_header(path)
    missing = [name for name in required if name not in actual]
    if missing:
        raise ValueError(f"{path.name} 缺列：{missing}")


def sync_directory(source: Path, target: Path) -> tuple[int, int]:
    written = 0
    target.mkdir(parents=True, exist_ok=True)
    for path in source.rglob("*"):
        if path.is_dir():
            continue
        relative = path.relative_to(source)
        destination = target / relative
        if destination.is_file() and destination.read_bytes() == path.read_bytes():
            continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, destination)
        written += 1
    removed = 0
    for path in sorted(target.rglob("*"), reverse=True):
        if path.is_file() and not (source / path.relative_to(target)).is_file():
            path.unlink()
            removed += 1
        elif path.is_dir() and not any(path.iterdir()):
            path.rmdir()
    return written, removed


def reset_directory(path: Path) -> None:
    """整个清空并重建目录：输出目录只放构建产物，每次构建从空目录开始。"""
    if path.is_dir():
        shutil.rmtree(path)
    elif path.exists():
        path.unlink()
    path.mkdir(parents=True, exist_ok=True)


def copy_directory(source: Path, target: Path, skip: tuple[str, ...] = ()) -> int:
    """把 source 下的文件逐字节复制到 target；不删除 target 里多出的文件。skip 是 source 顶层排除项。"""
    written = 0
    for path in sorted(source.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(source)
        if relative.parts and relative.parts[0] in skip:
            continue
        destination = target / relative
        if destination.is_file() and destination.read_bytes() == path.read_bytes():
            continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, destination)
        written += 1
    return written
