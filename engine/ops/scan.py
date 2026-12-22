"""扫描对照：把每条事件对到「珠海版四册出版扫描」的 OCR 文本上。

与 `cli.py review` 不同，这里的参照本没有可靠文字层：整页扫描 + OCR 会留 `林熙明/林申明`、
`寝室/疫室` 这类形近错，页眉页脚还会混进正文。所以定位分两步：

1. 只保留汉字做指纹，用 5-gram 投票找出事件上下文大致落在哪一页；
2. 取该页前后 ±80 字的窗口，与本地上下文做 difflib 对齐，按 `equal` 块把
   「改动位置」映射到扫描本上的那个字，再和 `before_text`/`after_text` 比对。

判定沿用事件表词表：
- `matched`  扫描本此处与改后一致（出版本就是改后的写法）
- `also_wrong` 扫描本此处与改前一致（出版本同错，说明是作者/原书用字）
- `unavailable` 对不齐或改位落在 OCR 噪声段，不给结论

用法：
    python3 engine/cli.py scan 夜明珠 --path <ocr 目录或文件> [-o out.csv] [--min-ratio 0.85]
"""

from __future__ import annotations

from collections import Counter, defaultdict
from pathlib import Path
import argparse
import csv
import difflib
import io
import json
import re

from ..config import get
from ..lib.paths import guess_reference_source, resolve_book
from ..lib.text import parse_main_text

HEADER = re.compile(r"HTTIME|BREED|SLICHT|NICHT|^[A-Z]{4,}[·\s]*\d{1,3}$")
PAGE = re.compile(r"^#page\s+(\d+)\s*$")


def han(text: str) -> str:
    return re.sub(r"[^\u4e00-\u9fa5]", "", text)


def load_scan(paths: list[Path]) -> tuple[str, list[str], str, list[int]]:
    """返回 (纯汉字长串, 每字所在「册 页」, 原文, 每字在原文里的下标)。"""
    chars: list[str] = []
    where: list[str] = []
    raws: list[str] = []
    cursor = 0
    for path in paths:
        vol = path.stem.split("_")[0]
        page = 0
        for line in path.read_text(encoding="utf-8").splitlines():
            m = PAGE.match(line.strip())
            if m:
                page = int(m.group(1))
                continue
            text = line.strip()
            if not text or HEADER.search(text):
                continue
            raws.append(text)
            for ch in text:
                if "\u4e00" <= ch <= "\u9fa5":
                    chars.append(ch)
                    where.append(f"{vol}/p{page}")
            cursor += len(text)
    return "".join(chars), where, "".join(raws), raw_map_of(raws)


def raw_map_of(raws: list[str]) -> list[int]:
    """每个汉字字符在拼接原文里的下标（供回取带标点的原句）。"""
    out: list[int] = []
    cursor = 0
    for text in raws:
        for ch in text:
            if "\u4e00" <= ch <= "\u9fa5":
                out.append(cursor)
            cursor += 1
    return out


def build_index(corpus: str, n: int = 5) -> dict[str, list[int]]:
    index: dict[str, list[int]] = defaultdict(list)
    for i in range(len(corpus) - n + 1):
        index[corpus[i:i + n]].append(i)
    return index


def locate(ctx: str, corpus: str, index: dict[str, list[int]], n: int = 5) -> tuple[int, float] | None:
    """5-gram 投票找候选中心，再用对齐率挑最优。"""
    votes: Counter[int] = Counter()
    for i in range(0, len(ctx) - n + 1):
        grams = index.get(ctx[i:i + n])
        if not grams:
            continue
        for pos in grams[:60]:
            votes[pos - i] += 1
    if not votes:
        return None
    best = []
    for start, hits in votes.most_common(8):
        seg = corpus[max(0, start): max(0, start) + len(ctx)]
        ratio = difflib.SequenceMatcher(None, ctx, seg, autojunk=False).ratio()
        best.append((ratio, start, hits))
    best.sort(reverse=True)
    ratio, start, _hits = best[0]
    return start, ratio


def mapped_char(ctx: str, window: str, change: tuple[int, int]) -> tuple[str, int]:
    """逐字把 ctx 的 [change] 区间映射到 window 上。

    改动常常横跨 equal 与 replace 两块（如「好象→好像」只有第二个字不同），
    所以按字取，不按块取。
    """
    ops = difflib.SequenceMatcher(None, ctx, window, autojunk=False).get_opcodes()
    out: list[str] = []
    fuzzy = 0
    for idx in range(change[0], change[1]):
        got = None
        for tag, i1, i2, j1, j2 in ops:
            if not (i1 <= idx < i2):
                continue
            if tag == "equal":
                got = window[j1 + (idx - i1)]
            elif tag == "replace":
                if (j2 - j1) == (i2 - i1):
                    got = window[j1 + (idx - i1)]
                    fuzzy = max(fuzzy, 1)
                else:
                    fuzzy = 2
            else:
                fuzzy = 2
            break
        out.append(got or "")
    return "".join(out), fuzzy


def fill_events(path, rows: list[dict], min_ratio: float, only_missing: bool = False) -> int:
    """把高置信结论写回 events.csv 的 reference_* 四列，其余保持 none。"""
    events = list(csv.DictReader(path.open(encoding="utf-8-sig")))
    fields = list(events[0].keys())
    by_id = {r["event_id"]: r for r in rows}
    n = 0
    for row in events:
        if only_missing and row["reference_source"]:
            continue
        hit = by_id.get(row["event_id"])
        if not hit or hit["verdict"] == "unavailable" or hit["ratio"] < min_ratio or hit["fuzzy"] == 2:
            continue
        row["reference_source"] = hit["source"]
        row["reference_status"] = hit["verdict"]
        row["reference_text"] = hit["scan_sentence"]
        row["reference_note"] = ""
        n += 1
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(events)
    path.write_text(buf.getvalue(), encoding="utf-8-sig")
    return n


def scan_sentence(raw: str, raw_map: list[int], at: int, span: int) -> str:
    """按汉字位置回取扫描原文里带标点的那一句。"""
    if not raw_map:
        return ""
    start = raw_map[min(at, len(raw_map) - 1)]
    end = raw_map[min(at + max(span, 1), len(raw_map) - 1)]
    lo, hi = max(0, start - 80), min(len(raw), end + 80)
    seg = raw[lo:hi]
    center = start - lo
    ends = "。！？…"
    left = max([seg.rfind(c, 0, center) for c in ends] or [-1])
    rights = [pos for pos in (seg.find(c, center) for c in ends) if pos >= 0]
    right = min(rights) + 1 if rights else len(seg)
    return seg[left + 1:right].strip()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="cli.py scan")
    ap.add_argument("book", help="书目目录名或 slug")
    ap.add_argument("--path", required=True, help="OCR 目录或 .txt 文件（项目外）")
    ap.add_argument("-o", "--out", help="另存逐条判定明细 CSV")
    ap.add_argument("--min-ratio", type=float, default=get("scan.min_ratio"))
    ap.add_argument("--source-id", help="写进事件的 reference_source，默认按路径判断")
    ap.add_argument("--apply", action="store_true", help="把结论写回 events.csv（默认只打印，不写）")
    ap.add_argument("--min-ratio-fill", type=float, default=get("scan.min_ratio_fill"), help="回填所需的最低对齐率")
    ap.add_argument("--only-missing", action="store_true", help="只补还没有参照的事件，已有结论不动")
    args = ap.parse_args(argv)

    book_dir = resolve_book(args.book)
    book = json.loads((book_dir / "book.json").read_text(encoding="utf-8"))
    chapters = parse_main_text(book, (book_dir / book["sources"]["main_text"]).read_text(encoding="utf-8-sig"))[1]
    ledger = list(csv.DictReader((book_dir / book["sources"]["chapters_csv"]).open(encoding="utf-8-sig")))
    paragraphs = {}
    for index, (chapter, row) in enumerate(zip(chapters, ledger), start=1):
        prefix = f"ch{index:03d}-p"
        for p in chapter["paragraphs"]:
            pid = p["pid"]
            if pid.startswith(prefix):
                pid = row["chapter_id"] + "-p" + pid[len(prefix):]
            paragraphs[pid] = p["text"]

    scan = Path(args.path)
    source_id = args.source_id or guess_reference_source(book_dir, scan)
    if not source_id:
        raise SystemExit(f"认不出参照来源：{scan}\n用 --source-id 指定，或在 config.reference.source_hints 里加别名")
    paths = sorted(scan.glob("*.txt")) if scan.is_dir() else [scan]
    corpus, where, scan_raw, scan_raw_map = load_scan(paths)
    index = build_index(corpus)

    events = list(csv.DictReader((book_dir / book["sources"]["events_csv"]).open(encoding="utf-8-sig")))
    out = []
    stat: Counter[str] = Counter()
    for row in events:
        text = paragraphs.get(row["paragraph_id"], "")
        if not row["start_offset"].strip() or not row["end_offset"].strip():
            stat["无落点"] += 1
            continue
        start, end = int(row["start_offset"]), int(row["end_offset"])
        lo, hi = max(0, start - 22), min(len(text), end + 22)
        raw = text[lo:hi]
        change = (len(han(text[lo:start])), len(han(text[lo:end])))
        ctx = han(raw)
        if not han(row["before_text"]) and not han(row["after_text"]):
            stat["纯标点"] += 1
            continue
        if len(ctx) < 12:
            stat["上下文太短"] += 1
            continue
        found = locate(ctx, corpus, index)
        if not found:
            stat["未命中"] += 1
            continue
        at, ratio = found
        window = corpus[max(0, at): max(0, at) + len(ctx)]
        char, fuzzy = mapped_char(ctx, window, change)
        verdict = "unavailable"
        if ratio >= args.min_ratio and char:
            if han(row["after_text"]) and char == han(row["after_text"]):
                verdict = "matched"
            elif han(row["before_text"]) and char == han(row["before_text"]):
                verdict = "also_wrong"
        stat[verdict] += 1
        out.append({
            "event_id": row["event_id"],
            "chapter_id": row["chapter_id"],
            "before": row["before_text"],
            "after": row["after_text"],
            "ratio": round(ratio, 3),
            "scan_char": char or "",
            "fuzzy": fuzzy,
            "verdict": verdict,
            "source": source_id,
            "where": where[at] if at < len(where) else "",
            "scan_sentence": scan_sentence(scan_raw, scan_raw_map, at, len(ctx)),
            "scan_ctx": window[:200],
            "local_ctx": raw,
        })

    stat_line = " ".join(f"{k}={v}" for k, v in stat.most_common())
    print(f"[扫描对照] {book['title']}：事件 {len(events)}，出结论 {len(out)}（{stat_line}）")
    if args.apply:
        filled = fill_events(book_dir / book['sources']['events_csv'], out, args.min_ratio_fill, args.only_missing)
        print(f"[回填] 写入 {filled} 条（对齐率 ≥ {args.min_ratio_fill}，来源 {source_id}）")
    if args.out:
        with open(args.out, "w", encoding="utf-8-sig", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=list(out[0].keys()), lineterminator="\n")
            writer.writeheader()
            writer.writerows(out)
        print(f"[写出] {args.out}")
    else:
        for row in out[:10]:
            print(row["event_id"], row["verdict"], row["ratio"], row["before"], "→", row["after"], "| 扫描本:", row["scan_char"])
    return 0


if __name__ == "__main__":  # python3 -m engine.ops.scan
    import sys as _sys

    _sys.exit(main())
