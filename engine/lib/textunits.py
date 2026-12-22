"""标点与空白的统一口径。

定位、收窄、校验三处都要判断「这段里哪些是标点」「哪些是段首空白」，
以前各写一份字符集合，改一处漏一处。这里集中定义，别处只准引用。
"""
from __future__ import annotations


# 中文标点：收窄 span 时要修掉句末标点、判断删除点是否落在引号前
PUNCT = "，。、；：！？…—～·“”‘’（）【】《》「」『』〈〉﹏"
# 段首缩进：全角空格、制表、半角空格都算，比较文本时统一抹掉
SPACE = " \t\u3000　"
# 删字点遇到这些字符要往后挪，别把空格子标在引号前面
OPENERS = "“”‘’（）「」『』《》"


def trim_punct(text: str) -> str:
    """去掉首尾标点，只留真正要框的字。"""
    return text.strip(PUNCT)


def trim_space(text: str) -> str:
    """去掉首尾空白（含全角空格）。"""
    return text.strip(SPACE)


def is_opener(char: str) -> bool:
    return char in OPENERS
