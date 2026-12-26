"""事件铸造：category_map 词表展开、决策合并、合规标注。"""
from __future__ import annotations

from typing import Any
import re

from .const import BASIS_BY_STATUS

def labels_of(category_map: dict[str, Any]) -> dict[str, dict[str, str]]:
    labels = category_map.get("labels") or {}
    return {"primary": labels.get("primary", {}), "secondary": labels.get("secondary", {})}


def make_event(row: dict[str, str], decision: dict[str, str], labels: dict[str, dict[str, str]]) -> dict[str, Any]:
    has_span = bool(row["start_offset"])
    before = row["before_text"]
    after = row["after_text"]
    # 改前为空（补入 / 说明级）才退回 anchor 兜底。
    # 不再用「anchor 是否出现在 before/after 里」来判：改前改后现在只留改动本身，
    # 拿定位片段去比对必然对不上，一比对就会把整句塞回「修改前」。
    if not before and not has_span:
        # 纯补入（改前本来就空）有 span / parts 时不拿 anchor 顶：那一整段是位置信息，
        # 填进「修改前」会让补入看起来像「没改」，页面上也分不清是新增还是原地不动
        before = row["anchor_text"]
    reference_text = row["reference_text"]
    reference_note = row["reference_note"]
    # 标签只在非空时输出（缺省语义：空数组省略）；表里分隔符不统一（; / 、），统一拆开去重
    tags = list(dict.fromkeys(
        tag.strip() for tag in re.split(r"[;；、]", row.get("tags") or "") if tag.strip()
    ))
    basis = BASIS_BY_STATUS.get(row["reference_status"], "uncertain")
    # 缺省语义：pid/span/occurrence 缺省即 null；offset_unit 缺省即 unicode_codepoint，
    # 具体字段只写非默认值，这里不再输出空值。
    location = {
        "chapter_id": row["chapter_id"],
        "pid": row["paragraph_id"] or None,
        "span": [int(row["start_offset"]), int(row["end_offset"])] if has_span else None,
        "status": "unassigned",
        "anchor": row["anchor_text"],
    }
    if row["occurrence"]:
        location["occurrence"] = int(row["occurrence"])
    compliance = None
    if row["risk_level"]:
        compliance = {
            "risk_level": row["risk_level"] or "medium",
            "action": "retain",
            "visibility": row["visibility"] or "internal",
            "target_platform": row["target_platform"] or "original",
            "approval_required": True,
            "approval_status": "pending",
            "approval_by": None,
            "approval_at": None,
        }
    # 缺省语义：source.origin 缺省即 events.csv；raw_type 由 category 拼出不再输出；
    # reference_label / reference_official 改由书级来源字典按 reference_source_id 查。
    return {
        "eid": row["event_id"],
        "source": {"row": 0, "chapter": ""},
        "location": location,
        "problem": {
            "category": {
                "primary": labels["primary"].get(row["category"], row["category"]),
                "secondary": labels["secondary"].get(row["subcategory"], row["subcategory"]),
            },
            "description": row["description"] or row["reason"],
            "basis": basis,
            "rule_source": row["rule_source"],
            "reference": reference_note or None,
            **({"tags": tags} if tags else {}),
        },
        "change": {"action": row["action"], "before": before, "after": after,
                   **({"origin": row["change_origin"]} if row.get("change_origin") and row["change_origin"] != "proofread" else {})},
        "review": {
            "status": decision["status"],
            "priority": decision["priority"] or "normal",
        },
        "execution": {"status": decision["execution_status"]},
        "compliance": compliance,
        "conflict": None,
        "reference_source_id": row["reference_source"] or None,
        "reference_text": reference_text or None,
    }


def assemble_events(
    rows: list[dict[str, str]],
    decisions: dict[str, dict[str, str]],
    labels: dict[str, dict[str, str]],
    book: dict[str, Any],
    chapter_by_id: dict[str, dict[str, Any]],
    add_issue: Any,
) -> list[dict[str, Any]]:
    """events.csv 每行配上决策、来源标签与记录位置，铸成事件对象。"""
    events: list[dict[str, Any]] = []
    for row_number, row in enumerate(rows, start=2):
        decision = decisions.get(row["event_id"])
        if decision is None:
            raise ValueError(f"events.csv 第 {row_number} 行的事件 {row['event_id']} 没有对应决策")
        event = make_event(row, decision, labels)
        source_chapter = chapter_by_id.get(row["chapter_id"] or "", {})
        # 记录时的卷与章名原样留存：章节改了归属或拆并，事件仍能追回当时的写法
        event["location"]["volume_id"] = source_chapter.get("volume_id", "")
        event["source"] = {
            "row": row_number,
            "chapter": source_chapter.get("title", ""),
        }
        if not decision.get("status"):
            add_issue(event, "status", "决策状态为空")
        events.append(event)
    orphans = set(decisions) - {event["eid"] for event in events}
    if orphans:
        raise ValueError(f"review_decisions.csv 有 {len(orphans)} 条决策找不到事件：{sorted(orphans)[:5]}")
    return events
