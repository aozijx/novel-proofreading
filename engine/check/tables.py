#!/usr/bin/env python3
"""校验三表（chapters / events / review_decisions）自身的一致性。

只管 CSV，不看构建产物：表能过这里，cli.py build 才有意义。
    python3 engine/cli.py check tables
"""
from __future__ import annotations

from collections import Counter
from pathlib import Path

from ..lib.io import read_json
from ..lib.paths import ENGINE, discover_books
from ..schemas import ChapterRow, DecisionRow, EventRow, load_csv_rows

REGISTRY = ENGINE / "category_map.json"
REFERENCE_STATUSES = {"matched", "also_wrong", "unavailable", "none", "editorial"}


def load_vocabulary() -> tuple[set[str], set[str], dict[str, str]]:
    """类型词表来自 category_map.json：新增类型只改数据文件。"""
    registry = read_json(REGISTRY)
    labels = registry.get("labels", {})
    return (
        set(labels.get("primary", {})),
        set(labels.get("secondary", {})),
        registry.get("secondary_parent", {}),
    )


def check_registry() -> list[str]:
    """词表自身先自洽：每个二级分类有且只有一个在册的一级归属。"""
    primaries, secondaries, parents = load_vocabulary()
    errors: list[str] = []
    for code in sorted(secondaries):
        parent = parents.get(code)
        if not parent:
            errors.append(f"category_map.json: 二级分类 {code} 没有一级归属")
        elif parent not in primaries:
            errors.append(f"category_map.json: 二级分类 {code} 归属 {parent!r} 不在一级词表")
    for code in sorted(set(parents) - secondaries):
        errors.append(f"category_map.json: 归属表里的 {code} 不在二级词表")
    return errors


ACTIONS = {"replace", "delete", "insert", "retain"}
STATUSES = {"pending", "approved", "rejected", "needs_author", "false_positive", "retained"}
EXEC_STATUSES = {"not_applied", "applied", "verified", "failed", "rolled_back"}
EXEC_RULES = {
    "approved": EXEC_STATUSES,
    "verified": EXEC_STATUSES,
    "retained": {"not_applied"},
    "pending": {"not_applied"},
    "rejected": {"not_applied"},
    "needs_author": {"not_applied"},
    "false_positive": {"not_applied"},
}


def _load_tables(
    book_dir: Path,
) -> tuple[tuple[list[ChapterRow], list[EventRow], list[DecisionRow]], list[str]]:
    """按 book.json 声明的三表路径读取，不假设固定文件名。"""
    sources = read_json(book_dir / "book.json")["sources"]
    chapters, chapter_issues = load_csv_rows(
        book_dir / sources["chapters_csv"], ChapterRow, "chapters.csv"
    )
    events, event_issues = load_csv_rows(
        book_dir / sources["events_csv"], EventRow, "events.csv"
    )
    decisions, decision_issues = load_csv_rows(
        book_dir / sources["review_csv"], DecisionRow, "review_decisions.csv"
    )
    issues = [
        *(str(issue) for issue in chapter_issues),
        *(str(issue) for issue in event_issues),
        *(str(issue) for issue in decision_issues),
    ]
    return (chapters, events, decisions), issues


def load_tables(book_dir: Path) -> tuple[list[ChapterRow], list[EventRow], list[DecisionRow]]:
    """读取已经通过结构校验的三表。"""
    tables, issues = _load_tables(book_dir)
    if issues:
        raise ValueError("\n".join(issues))
    return tables


def check_book(book_dir: Path) -> list[str]:
    errors: list[str] = []
    CATEGORY_CODES, SUBCATEGORY_CODES, PARENTS = load_vocabulary()
    (chapters, events, decisions), structure_errors = _load_tables(book_dir)
    errors.extend(structure_errors)

    chapter_ids: list[str] = []
    for index, row in enumerate(chapters, start=1):
        chapter_id = row.chapter_id
        if chapter_id in chapter_ids:
            errors.append(f"chapters.csv 第 {index} 行 chapter_id 重复：{chapter_id}")
        chapter_ids.append(chapter_id)
        if not chapter_id.startswith("ch_") or len(chapter_id) != 11:
            errors.append(f"chapters.csv {chapter_id}: chapter_id 应形如 ch_xxxxxxxx")
        if row.chapter_no != index:
            errors.append(f"chapters.csv {chapter_id}: chapter_no 应为 {index}，实际 {row.chapter_no!r}")
        if not row.volume_id.startswith("vol"):
            errors.append(f"chapters.csv {chapter_id}: volume_id 非法 {row.volume_id}")
        if len(row.content_hash) != 64:
            errors.append(f"chapters.csv {chapter_id}: content_hash 不是 sha256")

    known_chapters = set(chapter_ids)
    event_ids: list[str] = []
    for index, row in enumerate(events, start=2):
        event_id = row.event_id
        if event_id in event_ids:
            errors.append(f"events.csv 第 {index} 行 event_id 重复：{event_id}")
        event_ids.append(event_id)
        if row.chapter_id and row.chapter_id not in known_chapters:
            errors.append(f"events.csv {event_id}: chapter_id 不存在 {row.chapter_id}")
        if row.paragraph_id and not row.paragraph_id.startswith(row.chapter_id + "-p"):
            errors.append(f"events.csv {event_id}: paragraph_id 与 chapter_id 不匹配")
        if row.category not in CATEGORY_CODES:
            errors.append(f"events.csv {event_id}: category {row.category!r} 未登记，请先加到 engine/category_map.json")
        if row.subcategory and row.subcategory not in SUBCATEGORY_CODES:
            errors.append(f"events.csv {event_id}: subcategory {row.subcategory!r} 未登记，请先加到 engine/category_map.json")
        elif row.subcategory and row.category != PARENTS.get(row.subcategory):
            errors.append(
                f"events.csv {event_id}: subcategory {row.subcategory!r} 归属 "
                f"{PARENTS.get(row.subcategory)!r}，不能挂在 category {row.category!r} 下"
            )
        if row.reference_status not in REFERENCE_STATUSES:
            errors.append(f"events.csv {event_id}: reference_status 不在词表 {row.reference_status!r}")
        if row.action not in ACTIONS:
            errors.append(f"events.csv {event_id}: action 不在词表 {row.action!r}")
        has_span = row.start_offset is not None or row.end_offset is not None
        if has_span:
            if row.start_offset is not None and row.end_offset is not None and row.start_offset >= row.end_offset:
                errors.append(f"events.csv {event_id}: start_offset 必须小于 end_offset")
            if not row.anchor_text:
                errors.append(f"events.csv {event_id}: 有偏移量却没有 anchor_text")
        if row.reference_text and row.reference_note:
            errors.append(f"events.csv {event_id}: reference_text 与 reference_note 互斥")

    seen: set[str] = set()
    for index, row in enumerate(decisions, start=2):
        event_id = row.event_id
        if event_id in seen:
            errors.append(f"review_decisions.csv 第 {index} 行重复决策：{event_id}")
        seen.add(event_id)
        if event_id not in set(event_ids):
            errors.append(f"review_decisions.csv {event_id}: 找不到对应事件")
        if row.status not in STATUSES:
            errors.append(f"review_decisions.csv {event_id}: status 不在词表 {row.status!r}")
        if row.execution_status not in EXEC_STATUSES:
            errors.append(f"review_decisions.csv {event_id}: execution_status 不在词表 {row.execution_status!r}")
        if row.execution_status not in EXEC_RULES.get(row.status, EXEC_STATUSES):
            errors.append(f"review_decisions.csv {event_id}: {row.status} 不应出现 {row.execution_status}")
        if row.final_text and row.status != "approved":
            errors.append(f"review_decisions.csv {event_id}: 只有 approved 才该有 final_text")

    missing = set(event_ids) - seen
    if missing:
        errors.append(f"有 {len(missing)} 条事件没有决策，例如 {sorted(missing)[:3]}")
    return errors


def main(argv: list[str] | None = None) -> int:
    registry_errors = check_registry()
    if registry_errors:
        print(f"[失败] category_map.json：{len(registry_errors)} 项")
        for error in registry_errors[:30]:
            print("  -", error)
        return 1
    total = 0
    for book_dir in discover_books():
        errors = check_book(book_dir)
        if errors:
            total += len(errors)
            print(f"[失败] {book_dir.name}：{len(errors)} 项")
            for error in errors[:30]:
                print("  -", error)
            continue
        chapters, events, decisions = load_tables(book_dir)
        print(
            f"[通过] {book_dir.name}：chapters={len(chapters)}，events={len(events)}，decisions={len(decisions)}，"
            f"by_status={dict(sorted(Counter(row.status for row in decisions).items()))}，"
            f"by_execution={dict(sorted(Counter(row.execution_status for row in decisions).items()))}"
        )
    return 1 if total else 0
