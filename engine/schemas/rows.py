"""ledger/review CSV 的轻量行模型。

CSV 仍然是仓库的编辑格式，但进入校验层后不再以裸 ``dict`` 传递：
字段存在性和可转换的标量类型在这里集中处理，表之间的关系规则留给
``engine.check.tables``。
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import ClassVar, Generic, Mapping, TypeVar

from ..lib.io import read_csv_fields


@dataclass(frozen=True)
class RowIssue:
    """一条可定位到 CSV 行/列的结构错误。"""

    table: str
    row: int | None
    field: str | None
    message: str

    def __str__(self) -> str:
        location = self.table
        if self.row is not None:
            location += f" 第 {self.row} 行"
        if self.field:
            location += f" {self.field}"
        return f"{location}：{self.message}"


T = TypeVar("T", bound="CsvRow")


class CsvRow(Generic[T]):
    """有固定输入列的 CSV 行模型基类。"""

    FIELDS: ClassVar[tuple[str, ...]] = ()

    @classmethod
    def _value(
        cls,
        raw: Mapping[str, str | None],
        field: str,
        table: str,
        row_number: int,
        issues: list[RowIssue],
    ) -> str:
        if field not in raw or raw[field] is None:
            issues.append(RowIssue(table, row_number, field, "缺少值"))
            return ""
        return raw[field] or ""

    @classmethod
    def _optional_int(
        cls,
        raw: Mapping[str, str | None],
        field: str,
        table: str,
        row_number: int,
        issues: list[RowIssue],
    ) -> int | None:
        value = cls._value(raw, field, table, row_number, issues)
        if not value:
            return None
        try:
            return int(value)
        except ValueError:
            issues.append(RowIssue(table, row_number, field, f"必须是整数，实际为 {value!r}"))
            return None


@dataclass(frozen=True)
class ChapterRow(CsvRow["ChapterRow"]):
    FIELDS: ClassVar[tuple[str, ...]] = (
        "chapter_id", "volume_id", "chapter_no", "title", "content_hash",
    )

    chapter_id: str
    volume_id: str
    chapter_no: int | None
    title: str
    content_hash: str

    @classmethod
    def parse(cls, raw: Mapping[str, str | None], table: str, row_number: int) -> tuple["ChapterRow", list[RowIssue]]:
        issues: list[RowIssue] = []
        return cls(
            chapter_id=cls._value(raw, "chapter_id", table, row_number, issues),
            volume_id=cls._value(raw, "volume_id", table, row_number, issues),
            chapter_no=cls._optional_int(raw, "chapter_no", table, row_number, issues),
            title=cls._value(raw, "title", table, row_number, issues),
            content_hash=cls._value(raw, "content_hash", table, row_number, issues),
        ), issues


@dataclass(frozen=True)
class EventRow(CsvRow["EventRow"]):
    FIELDS: ClassVar[tuple[str, ...]] = (
        "event_id", "chapter_id", "paragraph_id", "category", "subcategory",
        "tags", "action", "before_text", "after_text", "description", "reason",
        "anchor_text", "start_offset", "end_offset", "occurrence", "reference_text",
        "reference_source", "reference_note", "reference_status", "rule_source",
        "risk_level", "visibility", "target_platform", "change_origin",
    )

    event_id: str
    chapter_id: str
    paragraph_id: str
    category: str
    subcategory: str
    tags: str
    action: str
    before_text: str
    after_text: str
    description: str
    reason: str
    anchor_text: str
    start_offset: int | None
    end_offset: int | None
    occurrence: int | None
    reference_text: str
    reference_source: str
    reference_note: str
    reference_status: str
    rule_source: str
    risk_level: str
    visibility: str
    target_platform: str
    change_origin: str

    @classmethod
    def parse(cls, raw: Mapping[str, str | None], table: str, row_number: int) -> tuple["EventRow", list[RowIssue]]:
        issues: list[RowIssue] = []
        value = lambda field: cls._value(raw, field, table, row_number, issues)
        return cls(
            event_id=value("event_id"), chapter_id=value("chapter_id"), paragraph_id=value("paragraph_id"),
            category=value("category"), subcategory=value("subcategory"), tags=value("tags"),
            action=value("action"), before_text=value("before_text"), after_text=value("after_text"),
            description=value("description"), reason=value("reason"), anchor_text=value("anchor_text"),
            start_offset=cls._optional_int(raw, "start_offset", table, row_number, issues),
            end_offset=cls._optional_int(raw, "end_offset", table, row_number, issues),
            occurrence=cls._optional_int(raw, "occurrence", table, row_number, issues),
            reference_text=value("reference_text"), reference_source=value("reference_source"),
            reference_note=value("reference_note"), reference_status=value("reference_status"),
            rule_source=value("rule_source"), risk_level=value("risk_level"),
            visibility=value("visibility"), target_platform=value("target_platform"),
            change_origin=value("change_origin"),
        ), issues


@dataclass(frozen=True)
class DecisionRow(CsvRow["DecisionRow"]):
    FIELDS: ClassVar[tuple[str, ...]] = (
        "decision_id", "event_id", "status", "action_override", "final_text", "reviewer",
        "decided_at", "note", "priority", "execution_status", "applied_at",
    )

    decision_id: str
    event_id: str
    status: str
    action_override: str
    final_text: str
    reviewer: str
    decided_at: str
    note: str
    priority: str
    execution_status: str
    applied_at: str

    @classmethod
    def parse(cls, raw: Mapping[str, str | None], table: str, row_number: int) -> tuple["DecisionRow", list[RowIssue]]:
        issues: list[RowIssue] = []
        value = lambda field: cls._value(raw, field, table, row_number, issues)
        return cls(
            decision_id=value("decision_id"), event_id=value("event_id"), status=value("status"),
            action_override=value("action_override"), final_text=value("final_text"),
            reviewer=value("reviewer"), decided_at=value("decided_at"), note=value("note"),
            priority=value("priority"), execution_status=value("execution_status"), applied_at=value("applied_at"),
        ), issues


def load_csv_rows(path: Path, model: type[T], table: str) -> tuple[list[T], list[RowIssue]]:
    """读取并解析一张表；允许新增列，但不允许缺少模型需要的列。"""
    fields, rows = read_csv_fields(path)
    issues: list[RowIssue] = []
    missing = [field for field in model.FIELDS if field not in fields]
    for field in missing:
        issues.append(RowIssue(table, None, field, "缺少列"))
    if missing:
        return [], issues

    parsed: list[T] = []
    for row_number, raw in enumerate(rows, start=2):
        if None in raw:
            issues.append(RowIssue(table, row_number, None, "存在多余的单元格"))
        item, row_issues = model.parse(raw, table, row_number)
        parsed.append(item)
        issues.extend(row_issues)
    return parsed, issues
