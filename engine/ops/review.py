"""句级复核：把每条事件所在的整句摊出来，跟来源原句并排比。

词级看不出的问题（「骑兵顺着」比「名兵顺着」通顺）只有放到整句里才现形，
所以复核单位取「句」：本地正文的一句 + 来源对应的一句 + 这条事件改了什么。

用法：
    python3 engine/cli.py review 穷鬼的上下两千年                 # 直接看
    python3 engine/cli.py review 夜明珠 -o /tmp/review.csv          # 要存盘才给 -o
"""

from __future__ import annotations

from pathlib import Path
import argparse
import csv
import glob
import json
import re

from ..lib.text import parse_main_text

SENT_END = "。！？…"


def norm(text: str) -> str:
    return re.sub(r"[\s\u3000]", "", text)


def load_chapters(book_dir: Path):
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
        chapter["title"] = row["title"]
    return chapters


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
            for row in csv.DictReader(list_path.open(encoding="utf-8-sig")):
                parts.append(row.get("上下文", ""))
    if not parts and (book_dir / "reference" / "qidian" / "index.csv").exists():
        raise SystemExit(
            f"{book_dir.name}：起点原文不在仓库里。先跑\n"
            f"  python3 scripts/fetch_qidian.py {book_dir.name}\n"
            "再复核（或把 -o 指到已有对照表）。")
    return norm("\n".join(parts))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cli.py review")
    parser.add_argument("book")
    parser.add_argument("-o", "--out", help="另存一份复核表 CSV")
    args = parser.parse_args(argv)

    book_dir = Path(args.book)
    chapters = {chapter["id"]: chapter for chapter in load_chapters(book_dir)}
    reference = load_reference(book_dir)
    events = list(csv.DictReader((book_dir / "ledger" / "events.csv").open(encoding="utf-8-sig")))

    rows = []
    for event in events:
        chapter = chapters.get(event["chapter_id"])
        if chapter is None or not event["start_offset"]:
            continue
        paragraph = next((item for item in chapter["paragraphs"] if item["pid"] == event["paragraph_id"]), None)
        if paragraph is None:
            continue
        start = int(event["start_offset"])
        sentence = sentence_at(paragraph["text"], start)
        local = norm(sentence)
        before, after = norm(event["before_text"]), norm(event["after_text"])
        original = local.replace(after, before, 1) if after and after in local else local
        if local and local in reference:
            verdict = "与来源一致"
        elif original and original in reference:
            verdict = "来源同误（本条是有意订正）"
        else:
            verdict = "来源无对照"
        rows.append({
            "book": args.book,
            "event_id": event["event_id"],
            "chapter": chapter["title"],
            "sentence": sentence.strip(),
            "before": event["before_text"],
            "after": event["after_text"],
            "verdict": verdict,
        })

    from collections import Counter
    print(f"[句级复核] {args.book}：{len(rows)} 条", dict(Counter(row["verdict"] for row in rows)))
    if args.out:
        path = Path(args.out)
        exists = path.exists()
        with path.open("a", encoding="utf-8-sig" if not exists else "utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()), lineterminator="\n")
            if not exists:
                writer.writeheader()
            writer.writerows(rows)
        print("写入", path)
    return 0


if __name__ == "__main__":  # python3 -m engine.ops.review
    import sys as _sys

    _sys.exit(main())
