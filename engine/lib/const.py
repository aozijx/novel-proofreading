"""构建与校验共用的常量：载荷版本、字段清单、状态映射、章卷正则。"""
from __future__ import annotations

import re

SCHEMA_VERSION = "3.1.0"
# 载荷契约的人为语义版本；构建工具自身的版本由内容算（见 lib.buildmeta.build_fingerprint）
# 3.1.0：章分片拆为 volumes/（元数据+事件）与 texts/（正文），并启用缺省语义（字段省略）

NUMBER_CHARS = "0-9〇零一二三四五六七八九十百千万两"
CHAPTER_RE = re.compile(rf"^(?:第[{NUMBER_CHARS}]+章|[{NUMBER_CHARS}]+章)(?:$|[：: 　])")
VOLUME_RE = re.compile(rf"^第[{NUMBER_CHARS}]+卷(?:$|[　 ])")

# 转换层只认字段名，不认内容：新增校对类型只改数据，不改这里
REQUIRED_FIELDS = {
    "chapters": ["chapter_id", "volume_id", "chapter_no", "title", "content_hash"],
    "events": [
        "event_id", "chapter_id", "paragraph_id", "category", "subcategory", "tags", "action",
        "before_text", "after_text", "description", "reason", "anchor_text",
        "start_offset", "end_offset", "occurrence", "reference_text", "reference_source",
        "reference_note", "reference_status", "rule_source", "risk_level",
        "visibility", "target_platform", "change_origin",
    ],
    "decisions": [
        "decision_id", "event_id", "status", "action_override", "final_text", "reviewer",
        "decided_at", "note", "priority", "execution_status", "applied_at",
    ],
}
BASIS_BY_STATUS = {
    "matched": "matched_source",
    "also_wrong": "also_wrong",
    "unavailable": "no_source",
    "none": "uncertain",
    "editorial": "editorial",
}
# 跨段事件里拼接多段用的分隔符（不会出现在正文里）
PARA_BREAK = "⏎"
