"""事件定位：章 → 段 → 区间三级落位，以及区间收窄、纯删字标记。"""
from __future__ import annotations

from typing import Any
import difflib
import re

from .text import split_segments
from .textunits import is_opener, trim_punct

def relocate_span(event: dict[str, Any], text: str, span: list[int]) -> list[int] | None:
    """span 与 anchor 对不上时，只在标注段里找唯一位置，不猜、不跨段。

    改正文会让后面的偏移整体位移，这时 anchor 在段里只出现一次就是铁证；
    出现多次就用事件自带的 occurrence 消歧；两样都定不下来才返回 None（交回调降级）。
    """
    anchor = event["location"].get("anchor") or ""
    if not anchor:
        return None
    hits = [index for index in range(len(text)) if text.startswith(anchor, index)]
    if len(hits) == 1:
        return [hits[0], hits[0] + len(anchor)]
    occurrence = event["location"].get("occurrence")
    if len(hits) > 1 and isinstance(occurrence, int) and 1 <= occurrence <= len(hits):
        at = hits[occurrence - 1]
        return [at, at + len(anchor)]
    return None


def narrow_span(event: dict[str, Any], text: str, span: list[int], fragment: str) -> None:
    """把 span 从「整段短语」收窄到真正改动的那几个字，只框改动本身。"""
    change = event.get("change", {})
    if change.get("action") == "retain":
        # 保留类没有改动可框：拿 CSV 的短语跟改前/改后原文对齐，框住两边共有的那段
        note = change.get("before") or change.get("after") or ""
        if not note:
            return
        matcher = difflib.SequenceMatcher(None, note, fragment, autojunk=False)
        blocks = [block for block in matcher.get_matching_blocks() if block.size]
        if not blocks:
            return
        best = max(blocks, key=lambda block: block.size)
        start = span[0] + best.b
        end = min(start + best.size, len(text))
        event["location"]["span"] = [start, end]
        event["location"]["occurrence"] = text[:start].count(text[start:end]) + 1
        return
    if not change.get("after") or not change.get("before"):
        # 单侧（纯删 / 纯补）：高亮落在改动发生的那一个字上
        other = change.get("after") or ""
        anchor_text = change.get("before") or other
        narrowed = None
        if other and other in fragment:
            narrowed = span[0] + fragment.index(other)
        elif anchor_text:
            matcher = difflib.SequenceMatcher(None, anchor_text, fragment, autojunk=False)
            point = next((block[3] for block in matcher.get_opcodes() if block[0] != "equal"), None)
            if point is not None:
                narrowed = span[0] + point
        if narrowed is None:
            return
        narrowed = max(0, min(narrowed, len(text) - 1))
        event["location"]["span"] = [narrowed, narrowed + 1]
        marker = text[narrowed:narrowed + 1]
        event["location"]["occurrence"] = text[:narrowed].count(marker) + 1
        return
    for side in (change.get("after") or "", change.get("before") or ""):
        # 词级窗口可能把句末标点带进来（「半晌，」），高亮只框真正的字
        trimmed = trim_punct(side)
        side = trimmed or side
        if side and side in fragment:
            offset = fragment.index(side)
            if offset or len(side) < len(fragment):
                new_start = span[0] + offset
                event["location"]["span"] = [new_start, new_start + len(side)]
                # 收窄后片段变短，重复次数会变：按新片段重算 occurrence
                event["location"]["occurrence"] = text[:new_start].count(side) + 1
            break


def mark_deletion(event: dict[str, Any], text: str, span: list[int]) -> None:
    """纯删字：正文里那个字已经没了，记下删除点，前端在那里落一个空格子。"""
    change = event.get("change", {})
    if change.get("after") or change.get("action") != "replace":
        return  # 保留类不算：它没删任何东西
    deleted = change.get("before") or ""
    point = max(0, min(span[0], len(text)))
    # 删除点正好落在引号 / 括号上时往后挪，免得空格子标在标点前面
    while point < len(text) and is_opener(text[point]):
        point += 1
    event["location"]["deletion"] = {"at": point, "text": deleted}
    if point < len(text):
        event["location"]["span"] = [point, min(point + 1, len(text))]
        event["location"]["occurrence"] = text[:point].count(text[point:point + 1]) + 1
    # 没有第三方来源的删字，把「删之前那句本地原文」还原进 reference，标成本地原稿，
    # 免得冒充足本；只在正文里真的找不到这几个字时才还原，
    # 否则（重复字、只删一半）会把同一段拼成两遍
    if not event.get("reference_text") and deleted and deleted not in text:
        restored = text[:point] + deleted + text[point:]
        if len(restored) <= 60:
            event["reference_text"] = restored
            event["reference_source_id"] = "local_manuscript"
            event["reference_label"] = "本地原稿"
            event["problem"]["basis"] = "editorial"
            event["problem"]["reference"] = "无第三方来源：按本地原稿还原被删字"


def locate_parts(event: dict[str, Any], paragraphs: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """跨段事件：每段在相邻段落里各命中一次才认，段落必须连号。

    连号不是凑巧：⏎ 连接的就是原文相邻的段落，允许跳段会把它对到别处去。
    """
    after, before = split_segments(event["change"].get("after")), split_segments(event["change"].get("before"))
    segments = after if len(after) >= 2 else before
    if len(segments) < 2:
        return None
    haystack = [paragraph["text"] for paragraph in paragraphs]
    candidates = [[index for index, text in enumerate(haystack) if segment in text] for segment in segments]
    if any(not hits for hits in candidates):
        return None
    chains: list[list[int]] = []
    def walk(prefix: list[int]) -> None:
        if len(prefix) == len(segments):
            chains.append(prefix)
            return
        for index in candidates[len(prefix)]:
            if not prefix or index > prefix[-1]:
                walk(prefix + [index])

    walk([])
    if not chains:
        return None
    # 连号优先：⏎ 连接的是原文相邻段落；实在不相邻（补入分散几处）才接受递增
    adjacent = [chain for chain in chains if all(b - a == 1 for a, b in zip(chain, chain[1:]))]
    picked = adjacent or chains
    if len(picked) != 1:
        return None
    parts = []
    for index, segment in zip(picked[0], segments):
        paragraph = paragraphs[index]
        at = paragraph["text"].find(segment)
        parts.append({"pid": paragraph["pid"], "span": [at, at + len(segment)]})
    return parts


def narrow_parts(event: dict[str, Any]) -> None:
    """逐段收窄：段数对得上就按各段的 before/after 差收缩，段数变了（拆分/合并）留整段。"""
    parts = event["location"].get("parts") or []
    before, after = split_segments(event["change"].get("before")), split_segments(event["change"].get("after"))
    if not parts or not (len(before) == len(after) == len(parts)):
        return
    for index, part in enumerate(parts):
        if before[index] == after[index]:
            continue
        matcher = difflib.SequenceMatcher(None, before[index], after[index], autojunk=False)
        blocks = [(j1, j2) for tag, i1, i2, j1, j2 in matcher.get_opcodes() if tag != "equal" and j2 > j1]
        if not blocks:
            continue
        start, end = part["span"]
        part["span"] = [start + blocks[0][0], start + blocks[-1][1]]
    event["location"]["span"] = list(parts[0]["span"])


def find_paragraph_of(event: dict[str, Any], paragraphs: list[dict[str, Any]]) -> tuple[int, str] | None:
    """章内找这条事件的文本落在哪一段：只用来抓「有正文却漏标区间」，命中多处不算数。"""
    texts = [event["change"].get("before") or "", event["change"].get("after") or ""]
    texts = [text.strip(" \t　") for text in texts if text and len(text.strip(" \t　")) >= 6]
    if not texts:
        return None
    for text in texts:
        hits = [
            (index, paragraph["pid"])
            for index, paragraph in enumerate(paragraphs, start=1)
            if paragraph["text"].count(text) == 1
        ]
        if len(hits) == 1:
            return hits[0]
    return None


def place_events(
    events: list[dict[str, Any]],
    chapters: dict[str, dict[str, Any]],
    add_issue: Any,
) -> list[dict[str, Any]]:
    """把事件挂到章节/段落上；span 与 anchor 对不上就降级为待确认，不猜。

    定位只用「标注章」：事件带的 chapter_id 就锁定了哪一章，
    正文只从这一章的段落里取，不在全书范围里找重复句。
    三级顺序：章（chapter_id）→ 段（paragraph_id）→ 区间（span/anchor）；
    任何一级对不上且没有唯一证据就记问题、不猜，也不回退到别章去搜。
    """
    unassigned: list[dict[str, Any]] = []
    for event in events:
        chapter = chapters.get(event["location"]["chapter_id"])
        if chapter is None:
            unassigned.append(event)
            continue
        pid = event["location"]["pid"]
        span = event["location"].get("span")
        if not pid and span is None:
            parts = locate_parts(event, chapter["paragraphs"])
            if parts:
                event["location"]["parts"] = parts
                event["location"]["pid"] = parts[0]["pid"]
                event["location"]["span"] = list(parts[0]["span"])
                event["location"]["anchor"] = "\n".join(split_segments(
                    event["change"].get("after") or event["change"].get("before")
                ))
                event["location"]["occurrence"] = None
                event["location"]["status"] = "located"
                narrow_parts(event)
                chapter["events"].append(event)
                continue
            # 版式类改动（补空行、分场符）落到章、没有正文区间。
            # 但正文改动不该混进来：文本在本章段落里能唯一找到，就说明只是漏标了区间
            found = find_paragraph_of(event, chapter["paragraphs"])
            if found:
                raise ValueError(
                    f"{event['eid']}：{chapter['title']} 第 {found[0]} 段（{found[1]}）里能找到这句，"
                    "却没记段落与区间；补 paragraph_id/start_offset/anchor_text 或者改掉文本"
                )
            event["location"]["status"] = "chapter_only"
        paragraphs = {paragraph["pid"]: paragraph["text"] for paragraph in chapter["paragraphs"]}
        if pid and pid not in paragraphs:
            # 段落标注指向了别的章或已不存在的段：这是标注错，不是「正文里找不到」
            event["location"]["status"] = "unresolved"
            add_issue(event, "paragraph_id", f"段落 {pid} 不在标注章「{chapter['title']}」内，未跨章检索")
            chapter["events"].append(event)
            continue
        if span is not None and pid in paragraphs:
            place_one(event, paragraphs[pid], span, add_issue)
        elif span is not None:
            event["location"]["status"] = "unresolved"
            add_issue(event, "paragraph_id", f"段落 {pid} 不在章节 {chapter['title']} 内")
        chapter["events"].append(event)
    return unassigned


def place_one(event: dict[str, Any], text: str, span: list[int], add_issue: Any) -> None:
    """单条事件的区间判定：先认 span，认不出再试唯一重定位，都不行才算待确认。"""
    fragment = text[span[0]:span[1]] if 0 <= span[0] < span[1] <= len(text) else ""
    if fragment != event["location"].get("anchor"):
        relocated = relocate_span(event, text, span)
        if relocated is None:
            event["location"]["status"] = "unresolved"
            add_issue(event, "anchor", f"span {span} 取到 {fragment[:12]!r}，与 anchor 不一致且无法唯一定位")
            return
        # 正文改过、偏移随之位移：anchor 在段里唯一（或 occurrence 可消歧）才自动挪
        span = relocated
        event["location"]["span"] = list(span)
        event["location"]["relocated"] = True
        fragment = text[span[0]:span[1]]
        occurrence = event["location"].get("occurrence")
        if isinstance(occurrence, int):
            event["location"]["occurrence"] = text[:span[0]].count(fragment) + 1
    event["location"]["status"] = "located"
    narrow_span(event, text, span, fragment)
    mark_deletion(event, text, event["location"]["span"] or span)


# 起点摘录用「…」标「前后还有、这里省略了」。那是记号，不是正文：
# 留在对照里会多报一个字，还会把省略掉的前后文整片算成删除。
ELISION_HEAD_RE = re.compile(r"^(?:…+|\.{2,})+")
ELISION_TAIL_RE = re.compile(r"(?:…+|\.{2,})+$")
ALIGN_PROBE = 24  # 对齐探针最多取这么长，够定位又不至于碰到重复的短句
