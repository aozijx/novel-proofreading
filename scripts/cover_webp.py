#!/usr/bin/env python3
"""封面转码：把书目录封面转成 data 目录里的 webp 副本，顺手缩到显示尺寸。

保留为独立的转码脚本（依赖 Pillow，可选）：Node 引擎调用本脚本生成 cover.webp，
与 Python 引擎 engine/lib/io.py 的 write_cover_webp 保持同一套参数，产物逐字节一致。
Pillow 未安装时退回直接复制原图（与原逻辑一致）。
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

COVER_MAX_HEIGHT = 168  # 页面按 56px 高显示，留 3 倍屏；再大就是纯白流量


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("用法：python scripts/cover_webp.py <源图> <目标 cover.webp>", file=sys.stderr)
        return 2
    source, target = Path(argv[0]), Path(argv[1])
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        from PIL import Image
    except ImportError:
        shutil.copyfile(source, target if source.suffix.lower() == ".webp" else target.with_suffix(source.suffix))
        return 0
    with Image.open(source) as image:
        image = image.convert("RGB")
        if image.height > COVER_MAX_HEIGHT:
            width = max(1, round(image.width * COVER_MAX_HEIGHT / image.height))
            image = image.resize((width, COVER_MAX_HEIGHT), Image.LANCZOS)
        image.save(target, "WEBP", quality=82, method=6)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
