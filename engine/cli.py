#!/usr/bin/env python3
"""校对仓库的统一入口：构建、校验、单页导出、以及几个面向人的操作命令。

    python3 engine/cli.py build 夜明珠
    python3 engine/cli.py check pre            # 构建前：三表 + 仓库编码/换行
    python3 engine/cli.py check all            # 构建后：表 + 产物 + 前端 + 不变量
    python3 engine/cli.py page                 # 打一份自包含 HTML

各子命令的参数见 `engine/README.md`，或直接 `python3 engine/cli.py <命令> --help`。
这里只做分派，不放业务逻辑：能单独 `python3 -m engine.xxx` 跑的，也能从这里进。
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

COMMANDS = {
    "build": "构建：三表 + 正文 → web/data 分片",
    "check": "校验：pre / post / all，或单跑 tables / products / invariants / hygiene",
    "page": "导出单页：把 web/ 打成自包含 HTML",
    "locate": "按事件自带的章/段/区间取正文，核对锚点",
    "review": "句级复核：整句摊开，与参照本对应句并排",
    "scan": "扫描对照：对 OCR 文本回填 reference_status",
    "trim": "收敛核对：列出被词切断的改动区间",
    "event": "铸事件 ID / 加一条事件 / 整表重铸",
}


def _load(name: str):
    if name == "build":
        from engine.build import assemble
        return assemble
    if name == "page":
        from engine.build import single_page
        return single_page
    if name in ("locate", "review", "scan", "trim", "event"):
        module = __import__(f"engine.ops.{name}", fromlist=["main"])
        return module
    if name == "check":
        from engine.check import hygiene, invariants, products, tables
        return {"hygiene": hygiene, "invariants": invariants, "products": products, "tables": tables}
    raise KeyError(name)


def _split_out(rest: list[str]) -> str | None:
    """把 check all/post 里的 --out 提出来，其余参数忽略。"""
    out = None
    index = 0
    while index < len(rest):
        item = rest[index]
        if item == "--out":
            if index + 1 >= len(rest):
                raise SystemExit("--out 缺少目录")
            out = rest[index + 1]
            index += 2
        elif item.startswith("--out="):
            out = item.split("=", 1)[1]
            index += 1
        else:
            index += 1
    return out


def _check(stage: str, rest: list[str]) -> int:
    modules = _load("check")
    if stage == "tables":
        return modules["tables"].main(rest)
    if stage == "products":
        return modules["products"].main(rest)
    if stage == "invariants":
        return modules["invariants"].main(rest)
    if stage == "hygiene":
        return modules["hygiene"].main(rest)
    if stage in ("pre", "post", "all"):
        steps: list[tuple[str, int]] = []
        out = _split_out(rest)
        out_args = ["--out", out] if out is not None else []
        print("== 构建前：三表自身 ==")
        steps.append(("tables", modules["tables"].main([])))
        print("== 构建前：编码与换行 ==")
        steps.append(("hygiene", modules["hygiene"].main([])))
        if stage in ("post", "all"):
            print("== 构建后：产物与前端 ==")
            steps.append(("products", modules["products"].main(out_args)))
            print("== 构建后：产物不变量 ==")
            steps.append(("invariants", modules["invariants"].main(out_args)))
        failed = [name for name, code in steps if code]
        if failed:
            print(f"[失败] {'、'.join(failed)}")
            return 1
        print("[通过] 全部检查")
        return 0
    print(f"未知的检查阶段：{stage}（可用 tables / products / invariants / hygiene / pre / post / all）")
    return 2


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help"):
        print("用法：python3 engine/cli.py <命令> [...参数]\n")
        for name, text in COMMANDS.items():
            print(f"  {name:<8}{text}")
        print("\n细节见 engine/README.md。")
        return 0 if args else 2
    name, rest = args[0], args[1:]
    if name not in COMMANDS:
        print(f"未知命令：{name}\n可用：{'、'.join(COMMANDS)}")
        return 2
    if name == "check":
        if not rest:
            print("用法：python3 engine/cli.py check <pre|post|all|tables|products|invariants|hygiene>")
            return 2
        return _check(rest[0], rest[1:])
    return _load(name).main(rest)


if __name__ == "__main__":
    raise SystemExit(main())
