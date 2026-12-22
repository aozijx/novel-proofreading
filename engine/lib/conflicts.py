"""修改冲突：同一段落内事件区间重叠时分组互指。"""
from __future__ import annotations

from collections import defaultdict
from typing import Any

from .io import canonical_hash


def mark_conflicts(events: list[dict[str, Any]], add_issue: Any) -> None:
    by_paragraph: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for event in events:
        location = event["location"]
        # 保留类不改字，跟谁重叠都不构成「谁先改」的问题，不参与冲突
        if event["change"].get("action") not in ("replace", "insert"):
            continue
        if location.get("pid") and location.get("span"):
            by_paragraph[(location["chapter_id"], location["pid"])].append(event)

    for group in by_paragraph.values():
        parent = list(range(len(group)))

        def find(index: int) -> int:
            while parent[index] != index:
                parent[index] = parent[parent[index]]
                index = parent[index]
            return index

        def union(left: int, right: int) -> None:
            left_root, right_root = find(left), find(right)
            if left_root != right_root:
                parent[right_root] = left_root

        for left_index, left in enumerate(group):
            left_span = left["location"]["span"]
            for right_index in range(left_index + 1, len(group)):
                right_span = group[right_index]["location"]["span"]
                if left_span[0] < right_span[1] and right_span[0] < left_span[1]:
                    union(left_index, right_index)

        components: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for index, event in enumerate(group):
            components[find(index)].append(event)
        for component in components.values():
            if len(component) < 2:
                continue
            eids = sorted(event["eid"] for event in component)
            conflict_id = "conflict-" + canonical_hash(eids)[:10]
            for event in component:
                event["conflict"] = {
                    "id": conflict_id,
                    "status": "unresolved",
                    "related_event_ids": [eid for eid in eids if eid != event["eid"]],
                }
                add_issue(event, "conflict", "与同一段落内其他事件的 span 重叠，需确认修改顺序")
