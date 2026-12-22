"""按标注章取正文：只用事件自带的 chapter_id 和 paragraph_id 定位，不在全书里搜。

用法：
    python3 engine/cli.py locate 穷鬼的上下两千年 ev_c196874b
    python3 engine/cli.py locate 夜明珠 ev_421a2a78 --context 12

三级顺序固定为 章 → 段 → 区间：
    1. chapter_id 决定读哪一章（章节表里的标题、行号一并给出），不匹配就停；
    2. paragraph_id 必须在**这一章**里存在，指向别章直接报错，不跨章找；
    3. span / anchor 只在这一段里核对，对不上就报「区间与锚不一致」。
"""

from __future__ import annotations

from pathlib import Path
import argparse
import csv
import json
import sys

from ..config import get
from ..lib.text import parse_main_text


def load_chapter(book_dir: Path, chapter_id: str) -> tuple[dict, dict]:
    book = json.loads((book_dir / "book.json").read_text(encoding="utf-8"))
    main_text = (book_dir / book["sources"]["main_text"]).read_text(encoding="utf-8-sig")
    _volumes, parsed = parse_main_text(book, main_text)
    rows = list(csv.DictReader((book_dir / book["sources"]["chapters_csv"]).open(encoding="utf-8-sig")))
    for index, (chapter, row) in enumerate(zip(parsed, rows), start=1):
        if row["chapter_id"] != chapter_id:
            continue
        prefix = f"ch{index:03d}-p"
        for paragraph in chapter["paragraphs"]:
            if paragraph["pid"].startswith(prefix):
                paragraph["pid"] = chapter_id + "-p" + paragraph["pid"][len(prefix):]
        chapter["title"] = row["title"]
        chapter["chapter_no"] = row["chapter_no"]
        return chapter, book
    raise SystemExit(f"章节表里没有 {chapter_id}")


def find_event(book_dir: Path, event_id: str) -> dict:
    path = book_dir / "ledger" / "events.csv"
    for row in csv.DictReader(path.open(encoding="utf-8-sig")):
        if row["event_id"] == event_id:
            return row
    raise SystemExit(f"events.csv 里没有 {event_id}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cli.py locate")
    parser.add_argument("book_dir")
    parser.add_argument("event_id")
    parser.add_argument("--context", type=int, default=get("display.context"), help="区间左右各多显示几个字")
    args = parser.parse_args(argv)

    book_dir = Path(args.book_dir)
    event = find_event(book_dir, args.event_id)
    chapter, _book = load_chapter(book_dir, event["chapter_id"])
    print(f"章  {chapter['chapter_no']} · {chapter['title']}（源文件第 {chapter['source_line']} 行）")

    pid = event["paragraph_id"]
    paragraph = next((item for item in chapter["paragraphs"] if item["pid"] == pid), None)
    if paragraph is None:
        if not pid:
            print("段  章级记录（补空行／分场符等版式改动，没有正文区间）")
            return 0
        print(f"段  {pid} 不在这一章里 —— 标注错了，不跨章检索", file=sys.stderr)
        return 2
    print(f"段  {pid}（源文件第 {paragraph['source_line']} 行）")

    text = paragraph["text"]
    if not event["start_offset"]:
        print("区间 未记录，只到段级")
        print(f"正文 {text}")
        return 0
    start, end = int(event["start_offset"]), int(event["end_offset"])
    fragment = text[start:end]
    left = text[max(0, start - args.context):start]
    right = text[end:end + args.context]
    print(f"区间 [{start}, {end}) 取到 {fragment!r}")
    print(f"锚   {event['anchor_text']!r} {'一致' if fragment == event['anchor_text'] else '不一致 —— 需人工核对'}")
    print(f"上下文 …{left}【{fragment}】{right}…")
    print(f"改前 {event['before_text']!r} → 改后 {event['after_text']!r}")
    return 0 if fragment == event["anchor_text"] else 1


if __name__ == "__main__":  # python3 -m engine.ops.locate
    import sys as _sys

    _sys.exit(main())
