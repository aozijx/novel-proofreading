#!/usr/bin/env python3
"""把某一来源目录下的逐章 txt 按目录顺序合并成一份全文，供对照与 diff。

用法：
    python3 scripts/merge_source.py 穷鬼的上下两千年/reference/qidian
    python3 scripts/merge_source.py 穷鬼的上下两千年/reference/qidian -o /tmp/qd.txt
    python3 scripts/merge_source.py 某书/reference/qidian --all        # 含非免费章

顺序一律取该目录 `index.csv` 的「序号」列，不按文件名排序：逐章文件名前缀与
章名里的中文数字本来就存在错位（如 109_第一百零六章…），按字典序拼会把章拼乱。
没有 `index.csv` 时退回文件名顺序。

`index.csv` 带「免费」列时默认只合 `免费=1` 的行，加 `--all` 则全合。
输出默认写该目录下 `merged.txt`（生成物，已被 .gitignore 忽略）。
"""
import argparse
import csv
import glob
import os
import sys


def chapter_file(seq, files):
    """按三位序号前缀找章文件，优先精确匹配。"""
    prefix = f"{seq:03d}_"
    hit = [f for f in files if os.path.basename(f).startswith(prefix)]
    return hit[0] if hit else None


def build(src, keep_all=False):
    files = sorted(f for f in glob.glob(os.path.join(src, "*.txt"))
                   if not os.path.basename(f).startswith("_"))
    if not files:                     # 章文件收在子目录里（如 章原文/）时向下找一层
        files = sorted(f for f in glob.glob(os.path.join(src, "*", "*.txt"))
                       if not os.path.basename(f).startswith("_"))
    catalog = os.path.join(src, "index.csv")
    parts, missing = [], []

    if not os.path.exists(catalog):
        for path in files:
            with open(path, encoding="utf-8") as ch:
                parts.append(ch.read().strip("\n"))
        print(f"未找到 index.csv，按文件名顺序合并 {len(parts)} 章", file=sys.stderr)
    else:
        has_free = False
        with open(catalog, encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            has_free = "免费" in (reader.fieldnames or [])
            for row in reader:
                if has_free and not keep_all and row.get("免费", "").strip() != "1":
                    continue
                try:
                    seq = int(row["序号"])
                except (KeyError, ValueError):
                    continue
                path = chapter_file(seq, files)
                if not path:
                    missing.append(f'{seq}\t{row.get("章名", "")}')
                    continue
                with open(path, encoding="utf-8") as ch:
                    parts.append(ch.read().strip("\n"))
        if missing:
            print("警告：以下目录条目没有对应章文件，已跳过", file=sys.stderr)
            for line in missing:
                print("  " + line, file=sys.stderr)

    # 与抓取落盘一致：文件以两个空行起头，章间空两行，末尾一个换行
    return "\n\n" + "\n\n\n".join(parts) + "\n"


def main():
    ap = argparse.ArgumentParser(description="按目录顺序合并某来源目录下的逐章 txt")
    ap.add_argument("src", help="参照本目录，如 穷鬼的上下两千年/reference/qidian")
    ap.add_argument("-o", "--out", help="输出路径，默认 <来源目录>/merged.txt")
    ap.add_argument("--all", action="store_true", help="目录带「免费」列时也合非免费章")
    args = ap.parse_args()

    src = os.path.abspath(args.src)
    if not os.path.isdir(src):
        sys.exit(f"不是目录：{args.src}")
    out = args.out or os.path.join(src, "merged.txt")
    text = build(src, args.all)
    with open(out, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    han = sum(1 for c in text if "\u4e00" <= c <= "\u9fff")
    print(f"已写出 {out}：{len(text):,} 字符、{han:,} 汉字")


if __name__ == "__main__":
    main()
