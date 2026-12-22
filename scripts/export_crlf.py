#!/usr/bin/env python3
"""给阅读器导出 CRLF 副本（legado、多看、Kindle 常见需求），源文件不动。

用法：
    python3 scripts/export_crlf.py 穷鬼的上下两千年/《穷鬼的上下两千年》非玩家角色.txt
    # 生成 …非玩家角色_CRLF.txt

规矩：仓库里的源文件永远 LF；CRLF 只存在于导出副本里，副本名带 _CRLF 后缀，且不入库（.gitignore）。
"""
import argparse
import os
import sys


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("-o", "--out")
    args = ap.parse_args()

    if not os.path.exists(args.src):
        raise SystemExit(f"找不到 {args.src}")
    out = args.out or os.path.splitext(args.src)[0] + "_CRLF.txt"

    raw = open(args.src, "rb").read()
    text = raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n")   # 先归一成 LF
    crlf = text.replace(b"\n", b"\r\n")                        # 再统一成 CRLF
    open(out, "wb").write(crlf)

    print(f"已写出 {out}")
    lines = crlf.count(b"\r\n")
    print(f"行 {lines:,} / 字节 {len(crlf):,}（源 {len(raw):,}，始终 LF 未改）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
