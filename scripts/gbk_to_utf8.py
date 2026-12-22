#!/usr/bin/env python3
"""把 GBK/GB18030 的 txt 转成 UTF-8 副本，并在转换后核对字数。

用法：
    python3 scripts/gbk_to_utf8.py 原文件.txt                  # 生成 原文件_utf8.txt
    python3 scripts/gbk_to_utf8.py 原文件.txt -o 指定输出.txt

规矩（见根 README）：
- 只读原文件，绝不覆盖；输出落在新文件上，核对无误后再决定要不要替换。
- 转换后必须字数一致：汉字数、总字符数、行数三项都对齐才算过；对不上就非零退出，别往仓库里放。
- 输出 UTF-8 无 BOM、LF；如需段首缩进不在这里补，交给排版步骤。
"""
import argparse
import os
import sys

HAN = lambda s: sum(1 for c in s if "\u4e00" <= c <= "\u9fff")


def decode(raw):
    for enc in ("utf-8", "utf-8-sig"):
        try:
            return raw.decode(enc), enc
        except UnicodeDecodeError:
            pass
    for enc in ("gb18030", "gbk", "big5"):
        try:
            return raw.decode(enc), enc
        except UnicodeDecodeError:
            pass
    raise SystemExit("无法识别编码，请人工确认（试过 utf-8 / gb18030 / gbk / big5）")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("-o", "--out")
    ap.add_argument("--force", action="store_true", help="输出已存在时覆盖")
    args = ap.parse_args()

    out = args.out or os.path.splitext(args.src)[0] + "_utf8.txt"
    if os.path.abspath(out) == os.path.abspath(args.src):
        raise SystemExit("输出不能与原文件同名，请换个路径")
    if os.path.exists(out) and not args.force:
        raise SystemExit(f"{out} 已存在，加 --force 才覆盖")

    raw = open(args.src, "rb").read()
    text, enc = decode(raw)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    open(out, "w", encoding="utf-8", newline="\n").write(text)

    src_text = raw.decode(enc)
    a = (HAN(src_text), len(src_text), src_text.count("\n"))
    b = (HAN(text), len(text), text.count("\n"))
    ok = a == b
    print(f"源编码 {enc} → UTF-8，写出 {out}")
    print(f"汉字 {a[0]:,} / 字符 {a[1]:,} / 行 {a[2]:,}")
    print(f"转后 汉字 {b[0]:,} / 字符 {b[1]:,} / 行 {b[2]:,}")
    if not ok:
        print("字数对不上，转换有问题，勿入库", file=sys.stderr)
        return 1
    print("三项一致，可入库（入库前记得跑 scripts/自检.py）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
