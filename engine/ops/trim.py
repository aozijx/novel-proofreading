"""列出「修改前后」被词切断的条目，供人改，不替人改。

分词只当尺子，不当裁判：`得有`、`打得`、`什么般` 这类切法词典里也有，
真按它改写就会把「有种的」变成「有懂得」。所以这里只做一件事——
找出区间落在词中间、读起来断成半截的条目，连同整句一起打出来；
改哪几个字由人（或复核时的模型）看句子定，写完用 `--apply` 落盘。

用法：
    python3 engine/cli.py trim 穷鬼的上下两千年            # 只报告，不写
    python3 engine/cli.py trim 穷鬼的上下两千年 --apply    # 按报告里的建议写回
"""

from __future__ import annotations

from pathlib import Path
import argparse
import csv
import jieba
import json

from ..config import get
from ..lib.text import parse_main_text

jieba.setLogLevel(60)
jieba.initialize()
FREQ = jieba.dt.FREQ


def core_diff(before: str, after: str) -> tuple[str, str] | None:
    head = 0
    while head < min(len(before), len(after)) and before[head] == after[head]:
        head += 1
    tail = 0
    while tail < min(len(before) - head, len(after) - head) and before[-1 - tail] == after[-1 - tail]:
        tail += 1
    cb = before[head:len(before) - tail]
    ca = after[head:len(after) - tail]
    return (cb, ca) if cb and ca else None


def tokens(text: str) -> list[tuple[int, int, str]]:
    spans: list[tuple[int, int, str]] = []
    cursor = 0
    for word in jieba.cut(text):
        spans.append((cursor, cursor + len(word), word))
        cursor += len(word)
    return spans


def snap_to_word(text: str, span: tuple[int, int], core: tuple[int, int]) -> tuple[int, int] | None:
    """区间切断正文里的一个词时，把区间对齐到这个词。

    「撤夜不」只框到「不」，词断在半截；对齐到「彻夜」读得通，也不拖进没动的字。
    只在这一种情形动手，所以跑几遍结果都一样；不再按词表往两侧硬扩
    （那会让「地／得」两轮来回摆）。
    """
    spans = tokens(text)
    start, end = span
    if not any(a < start < b or a < end < b for a, b, _ in spans):
        return None
    core_start, core_end = core
    for a, b, word in spans:
        if a <= core_start and core_end <= b:
            if (a, b) == span or b - a > 6 or FREQ.get(word, 0) <= 0:
                return None
            return a, b
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cli.py trim")
    parser.add_argument("book")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--limit", type=int, default=get("display.limit"), help="最多打印几条")
    args = parser.parse_args(argv)

    book_dir = Path(args.book)
    book = json.loads((book_dir / "book.json").read_text(encoding="utf-8"))
    main_text = (book_dir / book["sources"]["main_text"]).read_text(encoding="utf-8-sig")
    _volumes, chapters = parse_main_text(book, main_text)
    rows = list(csv.DictReader((book_dir / book["sources"]["chapters_csv"]).open(encoding="utf-8-sig")))
    for index, (chapter, row) in enumerate(zip(chapters, rows), start=1):
        prefix = f"ch{index:03d}-p"
        for paragraph in chapter["paragraphs"]:
            if paragraph["pid"].startswith(prefix):
                paragraph["pid"] = row["chapter_id"] + "-p" + paragraph["pid"][len(prefix):]
        chapter["id"] = row["chapter_id"]
    by_id = {chapter["id"]: chapter for chapter in chapters}

    path = book_dir / book["sources"]["events_csv"]
    events = list(csv.DictReader(path.open(encoding="utf-8-sig")))
    fields = list(events[0].keys())
    changed = 0
    shown = 0
    for event in events:
        before, after = event["before_text"], event["after_text"]
        if not before or not after or event["action"] != "replace":
            continue
        pair = core_diff(before, after)
        if pair is None or len(pair[0]) > 2 or len(pair[1]) > 2:
            continue
        chapter = by_id.get(event["chapter_id"])
        if chapter is None or not event["paragraph_id"]:
            continue
        paragraph = next((item for item in chapter["paragraphs"] if item["pid"] == event["paragraph_id"]), None)
        if paragraph is None or not event["start_offset"]:
            continue
        text = paragraph["text"]
        start, end = int(event["start_offset"]), int(event["end_offset"])
        slice_text = text[start:end]
        at = slice_text.find(pair[1])
        if at < 0:
            # 老记录的 span 只框了半个改动（「模」而改前改后是「摸做／模作」），
            # 在区间前后一个字内把改动核找回来，别再整条跳过
            pos = text.find(pair[1], max(0, start - len(pair[1])), min(len(text), end + len(pair[1])))
            if pos < 0:
                continue
            start, end = pos, pos + len(pair[1])
            at = 0
        if before in {"的", "地", "得"} and after in {"的", "地", "得"}:
            # 成分助词本来就只标一个字，加了反而把没动的字涂上，别再报
            continue
        core_start, core_end = start + at, start + at + len(pair[1])
        snapped = snap_to_word(text, (start, end), (core_start, core_end))
        if snapped is None:
            continue
        new_start, new_end = snapped
        new_after = text[new_start:new_end]
        # 改前只在改动核处换成 old，前后未动的字照抄正文，别整串 str.replace
        new_before = text[new_start:core_start] + pair[0] + text[core_end:new_end]
        if (new_start, new_end, new_before, new_after) == (start, end, before, after):
            continue
        if shown < args.limit:
            print(f"  {event['event_id']} {before!r}→{after!r}  ⇒  建议 {new_before!r}→{new_after!r}")
            shown += 1
        event["start_offset"], event["end_offset"] = str(new_start), str(new_end)
        event["anchor_text"] = new_after
        event["before_text"], event["after_text"] = new_before, new_after
        event["occurrence"] = str(text[:new_start].count(new_after) + 1)
        changed += 1

    print(f"[收敛改动核] {args.book}：{changed} 条区间切断了词，待定")
    if not args.apply:
        print("（只报告，未写回；确认后加 --apply）")
        return 0
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(events)
    return 0


if __name__ == "__main__":  # python3 -m engine.ops.trim
    import sys as _sys

    _sys.exit(main())
