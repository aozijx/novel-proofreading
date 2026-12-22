"""事件铸造：category_map 词表展开、决策合并、合规标注。"""
from __future__ import annotations

from typing import Any

from .const import BASIS_BY_STATUS, LONG_TEXT
from .reference import label_of, official_of

def labels_of(category_map: dict[str, Any]) -> dict[str, dict[str, str]]:
    labels = category_map.get("labels") or {}
    return {"primary": labels.get("primary", {}), "secondary": labels.get("secondary", {})}


def compliance_note(row: dict[str, str]) -> str:
    """合规说明由可见范围、发布口径、风险等级拼出：不复制 description，也不写死一句话。"""
    visibility = {"public": "可公开发布", "internal": "仅内部可见", "restricted": "限授权范围"}.get(
        row["visibility"], "仅内部可见"
    )
    platform = {"original": "原始版本"}.get(row["target_platform"], row["target_platform"] or "原始版本")
    risk = {"low": "低", "medium": "中", "high": "高", "critical": "极高"}.get(row["risk_level"], row["risk_level"])
    return f"保留原文，{visibility}，发布口径为{platform}；风险{risk}。"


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
    reference_source = row["reference_source"]
    # 版式只看改动形态，不看类别：长了就是双栏对照，短了就是行内替换
    # 参照文本与改前完全相同时（没有第三方来源、拿原稿当参照），不生成对照，免得两份一样
    same_as_before = bool(reference_text) and reference_text == before
    event_type = (
        "paragraph"
        if reference_text and not same_as_before and len(reference_text) >= LONG_TEXT and reference_source != "local_manuscript"
        else "short"
    )
    basis = BASIS_BY_STATUS.get(row["reference_status"], "uncertain")
    location = {
        "chapter_id": row["chapter_id"],
        "offset_unit": "unicode_codepoint",
        "pid": row["paragraph_id"] or None,
        "span": [int(row["start_offset"]), int(row["end_offset"])] if has_span else None,
        "status": "unassigned",
        "occurrence": int(row["occurrence"]) if row["occurrence"] else None,
        "anchor": row["anchor_text"],
    }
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
            "compliance_note": compliance_note(row),
        }
    return {
        "eid": row["event_id"],
        "type": event_type,
        "source": {"origin": "events.csv", "row": 0, "chapter": "", "raw_type": ""},
        "location": location,
        "problem": {
            "category": {
                "primary": labels["primary"].get(row["category"], row["category"]),
                "secondary": labels["secondary"].get(row["subcategory"], row["subcategory"]),
            },
            "tags": [tag for tag in row["tags"].split(";") if tag],
            "description": row["description"] or row["reason"],
            "basis": basis,
            "rule_source": row["rule_source"],
            "reference": reference_note or None,
        },
        "change": {"action": row["action"], "before": before, "after": after,
                   "origin": row.get("change_origin") or "proofread"},
        "review": {
            "status": decision["status"],
            "priority": decision["priority"] or "normal",
        },
        "execution": {"status": decision["execution_status"]},
        "compliance": compliance,
        "conflict": None,
        "compare_id": None,
        "reference_source_id": row["reference_source"] or None,
        "reference_label": "",
        "reference_official": False,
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
            "origin": "events.csv",
            "row": row_number,
            "chapter": source_chapter.get("title", ""),
            "raw_type": event["problem"]["category"]["primary"] + "·" + event["problem"]["category"]["secondary"],
        }
        if row["reference_source"]:
            event["reference_source_id"] = row["reference_source"]
            event["reference_label"] = label_of(book, row["reference_source"])
            event["reference_official"] = official_of(book, row["reference_source"])
        if not decision.get("status"):
            add_issue(event, "status", "决策状态为空")
        events.append(event)
    orphans = set(decisions) - {event["eid"] for event in events}
    if orphans:
        raise ValueError(f"review_decisions.csv 有 {len(orphans)} 条决策找不到事件：{sorted(orphans)[:5]}")
    return events
