#!/usr/bin/env python3
"""仓库自检：换行（CRLF）与编码（UTF-8、BOM）。

用法：
    python3 engine/cli.py check hygiene                  # 查全仓库
    python3 engine/cli.py check hygiene --path 某目录     # 只查某个目录
    python3 engine/cli.py check hygiene --fix-eol        # 顺手把 CRLF 改成 LF（改完仍以 git diff 复核）

规则（与根 README「换行与编码」一致）：
    *.txt / *.csv / *.md / *.json / *.py   一律 LF，不许出现 \\r
    *.txt / *.md / *.json / *.py           一律 UTF-8 无 BOM
    *.csv                                  允许 UTF-8 但必须带 BOM（Excel 打开不乱码）

退出码：0 全部干净；1 发现问题（便于挂在提交前钩子里）。
"""


import argparse
import os

from ..config import get
from ..lib.paths import ROOT

TEXT_EXT = {".txt", ".csv", ".md", ".json", ".py", ".ps1"}
BOM_OK_EXT = {".csv"}          # 这些都是允许带 BOM 的
SKIP_DIRS = set(get("hygiene.skip_dirs"))


def walk(root):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            ext = os.path.splitext(name)[1].lower()
            if ext in TEXT_EXT:
                yield os.path.join(dirpath, name)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="cli.py check hygiene")
    ap.add_argument("--path", default=str(ROOT), help="只查某个目录，默认整个仓库")
    ap.add_argument("--fix-eol", action="store_true", help="把 CRLF 直接改成 LF")
    ap.add_argument("--quiet", action="store_true", help="只打印问题，不打印统计")
    args = ap.parse_args(argv)

    crlf, bom_bad, bom_missing, not_utf8, fixed = [], [], [], [], []
    total = 0
    for path in sorted(walk(args.path)):
        total += 1
        raw = open(path, "rb").read()
        rel = os.path.relpath(path, args.path)
        ext = os.path.splitext(path)[1].lower()

        if b"\r\n" in raw or (b"\r" in raw):
            crlf.append(rel)
            if args.fix_eol:
                data = raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
                open(path, "wb").write(data)
                raw = data
                fixed.append(rel)

        has_bom = raw.startswith(b"\xef\xbb\xbf")
        if has_bom and ext not in BOM_OK_EXT:
            bom_bad.append(rel)
        if ext in BOM_OK_EXT and not has_bom:
            bom_missing.append(rel)

        body = raw[3:] if has_bom else raw
        try:
            body.decode("utf-8")
        except UnicodeDecodeError as exc:
            not_utf8.append((rel, str(exc)))

    def show(title, rows, fmt=str):
        if not rows:
            return 0
        print(f"\n{title}（{len(rows)}）")
        for r in rows:
            print("  " + fmt(r))
        return len(rows)

    bad = 0
    bad += show("CRLF 换行", [r for r in crlf if r not in fixed], lambda r: f"{r}  ← 应为 LF")
    bad += show("带 BOM（不该带）", bom_bad)
    bad += show("缺 BOM（csv 应带）", bom_missing)
    bad += show("非 UTF-8", not_utf8, lambda r: f"{r[0]}  {r[1]}")

    if fixed:
        print(f"\n已把 {len(fixed)} 个文件的 CRLF 改成 LF，请用 git diff 复核：")
        for r in fixed:
            print("  " + r)

    if not args.quiet:
        state = "干净" if bad == 0 else f"{bad} 项待处理"
        print(f"\n扫描 {total} 个文本文件：{state}")
    return 0 if bad == 0 else 1
