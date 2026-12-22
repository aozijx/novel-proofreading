"""产物排版：统计、章分片、对照、索引、清单与封面，都只负责把已有数据写成文件。"""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..lib.buildmeta import BUILD_VERSION
from ..lib.const import SCHEMA_VERSION
from ..lib.cover import cover_text_of, find_cover
from ..lib.io import read_json, write_cover_webp, write_json
from ..lib.paths import DATA
from ..lib.text import line_gaps


def build_stats(
    events: list[dict[str, Any]],
    chapters: list[dict[str, Any]],
    volumes: list[dict[str, Any]],
    compares: dict[str, dict[str, Any]],
    issues: list[dict[str, Any]],
) -> dict[str, Any]:
    """统计只从最终事件对象数出来，不另立口径。"""
    statuses = Counter(event["location"]["status"] for event in events)
    return {
        "events": len(events),
        "chapters": len(chapters),
        "volumes": len(volumes),
        "compares": len(compares),
        "located": statuses["located"],
        "unresolved": statuses["unresolved"],
        "chapter_only": statuses["chapter_only"],
        "revised": statuses["revised"],
        "unassigned": statuses["unassigned"],
        "conflicts": sum(event["conflict"] is not None for event in events),
        "needs_review": len(issues),
        "sensitive": sum(event["compliance"] is not None for event in events),
        "by_review_status": dict(sorted(Counter(event["review"]["status"] for event in events).items())),
        "by_execution_status": dict(sorted(Counter(event["execution"]["status"] for event in events).items())),
    }


def write_volumes(
    temp_dir: Path, book: dict[str, Any], volumes: list[dict[str, Any]], only_with_events: bool
) -> list[dict[str, Any]]:
    """每章一个分片，再按卷汇总章节引用；返回 index 用的卷目录。"""
    volume_refs = []
    for volume in volumes:
        chapter_refs = []
        for chapter in volume["chapters"]:
            relative_file = f"volumes/{volume['id']}/{chapter['id']}.json"
            payload = {
                "schema_version": SCHEMA_VERSION,
                "book_slug": book["slug"],
                "chapter": {
                    **{key: chapter[key] for key in ("id", "title", "volume_id", "source_line")},
                    "paragraph_count": len(chapter["paragraphs"]),
                    "line_gaps": line_gaps(chapter),
                },
                "paragraphs": [] if only_with_events and not chapter["events"] else [
                    {"pid": paragraph["pid"], "text": paragraph["text"]}
                    for paragraph in chapter["paragraphs"]
                ],
                "events": sorted(
                    chapter["events"],
                    key=lambda event: ((event["location"].get("span") or [10**9, 0])[0], event["eid"]),
                ),
            }
            write_json(temp_dir / relative_file, payload)
            chapter_refs.append({
                "id": chapter["id"],
                "title": chapter["title"],
                "file": relative_file,
                "event_count": len(chapter["events"]),
            })
        volume_refs.append({
            "id": volume["id"],
            "title": volume["title"],
            "chapters": chapter_refs,
            "chapter_count": len(chapter_refs),
            "event_count": sum(ref["event_count"] for ref in chapter_refs),
        })
    return volume_refs


def write_compares(temp_dir: Path, compares: dict[str, dict[str, Any]]) -> None:
    for compare in compares.values():
        write_json(temp_dir / f"compares/{compare['compare_id']}.json", compare)


def write_index(
    temp_dir: Path,
    book: dict[str, Any],
    book_dir: Path,
    data_version: str,
    volume_refs: list[dict[str, Any]],
    stats: dict[str, Any],
    unassigned: list[dict[str, Any]],
) -> dict[str, Any]:
    """index.json：书目元数据、卷目录、统计与未定位事件；返回同一份内容给调用方。"""
    book_metadata = {key: book[key] for key in ("slug", "title", "author", "visibility")}
    book_metadata["cover_text"] = cover_text_of(book["title"])
    if find_cover(book, book_dir):
        book_metadata["cover"] = "cover.webp"
    index = {
        "schema_version": SCHEMA_VERSION,
        "data_version": data_version,
        "book": book_metadata,
        "volumes": volume_refs,
        "stats": stats,
        "unassigned_events": sorted(unassigned, key=lambda event: event["eid"]),
    }
    write_json(temp_dir / "index.json", index)
    return index


def write_manifest(
    temp_dir: Path,
    book: dict[str, Any],
    sources: dict[str, Any],
    data_version: str,
    stats: dict[str, Any],
    only_with_events: bool,
) -> None:
    """manifest.json：数据没变就沿用上次的生成时间，避免无意义抖动。"""
    old_path = DATA / book["slug"] / "manifest.json"
    old_manifest = read_json(old_path) if old_path.is_file() else None
    generated_at = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    if old_manifest and old_manifest.get("data_version") == data_version:
        generated_at = old_manifest["generated_at"]
    write_json(temp_dir / "manifest.json", {
        "schema_version": SCHEMA_VERSION,
        "build_version": BUILD_VERSION,
        "data_version": data_version,
        "generated_at": generated_at,
        "build_flags": {"only_with_events": only_with_events},
        "sources": sources,
        "stats": stats,
    })


def write_cover(temp_dir: Path, book: dict[str, Any], book_dir: Path) -> None:
    cover_file = find_cover(book, book_dir)
    if cover_file:
        write_cover_webp(cover_file, temp_dir / "cover.webp")
