"""构建版本：工具指纹，构建代码或 schema 一改，产物版本就变。"""
from __future__ import annotations

import hashlib

from .paths import ENGINE, ROOT, SCHEMA_DIR


def build_fingerprint() -> str:
    """构建工具本身的指纹：构建代码、schema、类别映射的内容哈希。

    这三处一改，同一份源就可能产出不同的分片，版本号应当跟着变。
    所以它由内容算出来，不靠人记着提一个数字；忘了提也不会串缓存。
    """
    inputs = [ENGINE / "category_map.json", ENGINE / "config.py"]
    inputs += sorted(SCHEMA_DIR.glob("*.json"))
    inputs += sorted((ENGINE / "lib").glob("*.py"))
    inputs += sorted((ENGINE / "build").glob("*.py"))
    digest = hashlib.sha256()
    for path in inputs:
        digest.update(path.relative_to(ROOT).as_posix().encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()[:8]


BUILD_VERSION = build_fingerprint()
