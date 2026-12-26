"""集中配置：路径、默认阈值、显示条数、来源识别。

默认值只写在这里，命令行的 `default=` 一律引用本文件，不在各命令里散落数字。
临时改：用环境变量 `PROOF_CONFIG` 指向一份覆盖 JSON，键与下面 `DEFAULTS` 同名
（按层深合并），只写要改的那几项即可。
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

DEFAULTS: dict[str, Any] = {
    # 产物位置，相对仓库根
    "paths": {
        "web": "web",
        "out": "dist",
        "page": "dist/reviewer.html",
    },
    # 扫描对照：判「可比」与回填的阈值分开，回填更严
    "scan": {
        "min_ratio": 0.85,
        "min_ratio_fill": 0.95,
    },
    # 终端显示：上下文宽度、列表条数
    "display": {
        "context": 10,
        "limit": 8,
    },
    # 仓库卫生：跳过的目录
    "hygiene": {
        "skip_dirs": [".git", "__pycache__", ".tmp-tool-results", "node_modules", "dist", "dist-ts", ".workbuddy-ai"],
    },
    # 参照来源识别：路径里出现这些词就认成对应标识；空则按 book.json 的 reference_sources 键匹配
    "reference": {
        "source_hints": {},
    },
}


def _merge(base: dict[str, Any], over: dict[str, Any]) -> dict[str, Any]:
    result = dict(base)
    for key, value in over.items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = _merge(result[key], value)
        else:
            result[key] = value
    return result


def load(path: str | os.PathLike[str] | None = None) -> dict[str, Any]:
    """读一份覆盖配置；不给路径或文件不存在就用默认值。"""
    if not path:
        return DEFAULTS
    candidate = Path(path)
    if not candidate.is_file():
        raise SystemExit(f"配置文件不存在：{candidate}")
    return _merge(DEFAULTS, json.loads(candidate.read_text(encoding="utf-8")))


CONFIG = load(os.environ.get("PROOF_CONFIG"))


def get(dotted: str, default: Any = None) -> Any:
    """按 `scan.min_ratio` 这种点号路径取值。"""
    value: Any = CONFIG
    for part in dotted.split("."):
        if not isinstance(value, dict) or part not in value:
            return default
        value = value[part]
    return value
