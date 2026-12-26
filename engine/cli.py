#!/usr/bin/env python3
"""校对仓库的 Python 入口：单页导出与几个面向人的操作命令（构建与校验已迁至 TS 引擎）。

各子命令的参数与退出码由 argparse 帮助给出（`python3 engine/cli.py <命令> --help`）。
这里只做分派，不放业务逻辑：能单独 `python3 -m engine.xxx` 跑的，也能从这里进。
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

COMMANDS = {
    "page": "导出单页：把 web/ 打成自包含 HTML",
    "locate": "按事件自带的章/段/区间取正文，核对锚点",
    "review": "句级复核：整句摊开，与参照本对应句并排",
    "scan": "扫描对照：对 OCR 文本回填 reference_status",
    "trim": "收敛核对：列出被词切断的改动区间",
    "event": "铸事件 ID / 加一条事件 / 整表重铸",
}


def _load(name: str):
    if name == "page":
        from engine.build import single_page
        return single_page
    if name in ("locate", "review", "scan", "trim", "event"):
        module = __import__(f"engine.ops.{name}", fromlist=["main"])
        return module
    raise KeyError(name)


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help"):
        print("用法：python3 engine/cli.py <命令> [...参数]\n")
        for name, text in COMMANDS.items():
            print(f"  {name:<8}{text}")
        print()
        return 0 if args else 2
    name, rest = args[0], args[1:]
    if name not in COMMANDS:
        print(f"未知命令：{name}\n可用：{'、'.join(COMMANDS)}")
        return 2
    return _load(name).main(rest)


if __name__ == "__main__":
    raise SystemExit(main())
