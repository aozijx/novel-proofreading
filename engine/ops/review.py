"""句级复核：把每条事件所在的整句摊出来，跟来源原句并排比。

词级看不出的问题（「骑兵顺着」比「名兵顺着」通顺）只有放到整句里才现形，
所以复核单位取「句」：本地正文的一句 + 来源对应的一句 + 这条事件改了什么。

判定以台账的 reference_status 为准：那是人对照来源写下的结论，
这里只把它翻成一句话，不再用字符串替换拼「改前句」去猜。

用法：
    python3 engine/cli.py review 穷鬼的上下两千年                 # 直接看
    python3 engine/cli.py review 夜明珠 -o /tmp/review.csv          # 要存盘才给 -o
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path
import argparse
import glob
import re

from ..build.inputs import load_book, load_chapters
from ..lib.io import append_csv, read_csv
from ..lib.paths import resolve_book

SENT_END = "。！？…"

VERDICT_BY_STATUS = {
    "matched": "与来源一致",
    "also_wrong": "来源同误（本条是有意订正）",
    "unavailable": "来源无对照",
    "none": "来源无对照",
}


def norm(text: str) -> str:
    return re.sub(r"[\s\u3000]", "", text)


def sentence_at(text: str, at: int) -> str:
    left = max([text.rfind(mark, 0, at) for mark in SENT_END] or [-1])
    right = [text.find(mark, at) for mark in SENT_END if text.find(mark, at) >= 0]
    return text[left + 1:(min(right) + 1 if right else len(text))]


def load_reference(book_dir: Path) -> str:
    """来源原句：穷鬼用起点原文，夜明珠用校对清单里的上下文。

    起点正文不入库（见 reference/qidian/README.md），所以按三级取：
    ① 逐章 txt（现场抓过就有）→ ② 合成出来的 `merged.txt` → ③ 两者都没有就提示先抓，
    不静默当成「来源无对照」——那会把「没抓」误判成「起点没这句」。
    """
    parts = []
    for path in sorted(glob.glob(str(book_dir / "reference" / "qidian" / "*.txt"))):
        parts.append(Path(path).read_text(encoding="utf-8", errors="ignore"))
    merged = book_dir / "reference" / "qidian" / "merged.txt"
    if not parts and merged.exists():
        parts.append(merged.read_text(encoding="utf-8", errors="ignore"))
    if not parts:
        list_path = book_dir / "reference" / "proofing-list.csv"
        if list_path.exists():
            for row in read_csv(list_path):
                parts.append(row.get("上下文", ""))
    if not parts and (book_dir / "reference" / "qidian" / "index.csv").exists():
        raise SystemExit(
            f"{book_dir.name}：起点原文不在仓库里。先跑\n"
            f"  python3 scripts/fetch_qidian.py {book_dir.name}\n"
            "再复核（或把 -o 指到已有对照表）。")
    return norm("\n".join(parts))


def verdict_of(status: str, sentence: str, reference: str) -> str:
    """台账口径优先；没有口径时才看本地句是否原样出现在参照正文里。"""
    mapped = VERDICT_BY_STATUS.get(status)
    if mapped and (reference or mapped == "来源无对照"):
        return mapped
    if sentence and sentence in reference:
        return "与来源一致"
    return "来源无对照"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cli.py review")
    parser.add_argument("book")
    parser.add_argument("-o", "--out", help="另存一份复核表 CSV")
    args = parser.parse_args(argv)

    book_dir = resolve_book(args.book)
    chapters = {chapter["id"]: chapter for chapter in load_chapters(book_dir, load_book(book_dir))[1]}
    reference = load_reference(book_dir)
    events = read_csv(book_dir / "ledger" / "events.csv")

    rows = []
    for event in events:
        chapter = chapters.get(event["chapter_id"])
        if chapter is None or not event["start_offset"]:
            continue
        paragraph = next((item for item in chapter["paragraphs"] if item["pid"] == event["paragraph_id"]), None)
        if paragraph is None:
            continue
        sentence = sentence_at(paragraph["text"], int(event["start_offset"]))
        rows.append({
            "book": args.book,
            "event_id": event["event_id"],
            "chapter": chapter["title"],
            "sentence": sentence.strip(),
            "before": event["before_text"],
            "after": event["after_text"],
            "verdict": verdict_of(event["reference_status"], norm(sentence), reference),
        })

    print(f"[句级复核] {args.book}：{len(rows)} 条", dict(Counter(row["verdict"] for row in rows)))
    if args.out:
        path = Path(args.out)
        append_csv(path, list(rows[0].keys()), rows)
        print("写入", path)
    return 0


if __name__ == "__main__":  # python3 -m engine.ops.review
    import sys as _sys

    _sys.exit(main())
