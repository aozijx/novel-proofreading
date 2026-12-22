"""对照：省略号处理、窗口对齐、双栏差异与冲突标记。"""
from __future__ import annotations

from collections import defaultdict
from typing import Any

from .io import canonical_hash
from .locate import ALIGN_PROBE, ELISION_HEAD_RE, ELISION_TAIL_RE

def split_elision(text: str) -> tuple[bool, str, bool]:
    """拆掉摘录两端的省略号，返回（头省略、正文、尾省略）。"""
    core = (text or "").strip()
    head = tail = False
    while True:
        matched = ELISION_HEAD_RE.match(core)
        if not matched:
            break
        head = True
        core = core[matched.end():].lstrip()
    while True:
        matched = ELISION_TAIL_RE.search(core)
        if not matched:
            break
        tail = True
        core = core[:matched.start()].rstrip()
    return head, core, tail


def align_base_window(base: str, core: str, head: bool, tail: bool, hint: int | None) -> str:
    """按摘录的省略方向，把本地整段收成对得上的窗口。

    只在摘录带省略号时才收：头省略就把本地段移到摘录起始那句，尾省略就截到结尾那句，
    否则省略掉的前后文会被逐字算成「删除」。没有省略号时仍给整段，双栏要的是完整证据。
    """
    if not core or not base:
        return base
    start = 0
    end = len(base)
    if head:
        start = _probe_offset(base, core, hint, at_end=False)
    if tail:
        end = _probe_offset(base, core, hint, at_end=True)
    if start >= end:
        return base
    return base[start:end]


def _probe_offset(base: str, core: str, hint: int | None, at_end: bool) -> int:
    """用摘录的头/尾探针在本地段里找落点；找不到就退回原边界。"""
    longest = min(ALIGN_PROBE, len(core))
    for length in range(longest, 2, -1):
        probe = core[-length:] if at_end else core[:length]
        positions = [index for index in range(len(base) - length + 1) if base.startswith(probe, index)]
        if not positions:
            continue
        if at_end:
            offsets = [index + length for index in positions]
            if hint is not None:
                after_hint = [offset for offset in offsets if offset >= hint]
                if after_hint:
                    return min(after_hint)
            return offsets[-1]
        if hint is not None:
            before_hint = [index for index in positions if index <= hint]
            if before_hint:
                return max(before_hint)
        return positions[0]
    return len(base) if at_end else 0


def make_compare(
    event: dict[str, Any],
    base_text: str,
    reference_text: str,
    elided: dict[str, bool] | None = None,
) -> dict[str, Any]:
    compare_id = "cmp-" + canonical_hash({
        "eid": event["eid"],
        "base": base_text,
        "reference": reference_text,
        "reference_source_id": event["reference_source_id"],
    })[:12]
    event["compare_id"] = compare_id
    return {
        "compare_id": compare_id,
        "type": event["type"],
        "reference_source_id": event["reference_source_id"],
        "reference_label": event["reference_label"],
        "reference_official": bool(event.get("reference_official")),
        "base_text": base_text,
        "reference_text": reference_text,
        "elided": elided or {"head": False, "tail": False},
    }


def attach_compare(event: dict[str, Any], chapter_by_id: dict[str, dict[str, Any]]) -> None:
    """给一条事件配长段对照：本地侧取整段正文，参照摘录去掉省略号后对齐窗口。

    只处理段落级事件；本地与参照只差缩进/空白时不写对照，避免空对照灌水。
    """
    if event["type"] == "short":
        return
    reference_text = event.get("reference_text")
    if not reference_text or reference_text == event["change"]["before"]:
        return
    # 补入类事件改前为空，本地侧取改后，避免对照出现「本地空、起点有全文」
    local_side = event["change"]["before"] or event["change"]["after"]
    # 「修改前后」只留改动本身，长段对照要的是整段，否则会拿八个字去对起点一整段
    place = event.get("location") or {}
    owner = chapter_by_id.get(place.get("chapter_id") or "")
    if place.get("pid") and owner:
        whole = next((item["text"] for item in owner["paragraphs"] if item["pid"] == place["pid"]), "")
        if len(whole) > len(local_side):
            local_side = whole
    # 摘录两端的「…」是省略记号：剥掉后再比对，本地段收到对应的窗口
    head_elided, reference_core, tail_elided = split_elision(reference_text)
    span = (event.get("location") or {}).get("span")
    local_side = align_base_window(local_side, reference_core, head_elided, tail_elided, span[0] if span else None)
    if reference_core.strip() == local_side.strip():
        return
    event["compares"] = make_compare(
        event,
        local_side,
        reference_core or reference_text,
        {"head": head_elided, "tail": tail_elided},
    )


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


def collect_compares(events: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """把事件上的对照摘下来，按 compare_id 去重成产物目录。"""
    compares: dict[str, dict[str, Any]] = {}
    for event in events:
        compare = event.pop("compares", None)
        if compare:
            compares[compare["compare_id"]] = compare
    return compares
