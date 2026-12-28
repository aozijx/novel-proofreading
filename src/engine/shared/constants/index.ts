// 构建与校验共用的常量
import { ARTIFACT_SCHEMA_VERSION } from "../../../../shared/contracts/index.ts";
import type { ProblemBasis } from "../../../../shared/contracts/index.ts";
export const SCHEMA_VERSION = ARTIFACT_SCHEMA_VERSION;

export const NUMBER_CHARS = "0-9〇零一二三四五六七八九十百千万两";
export const CHAPTER_RE = new RegExp(`^(?:第[${NUMBER_CHARS}]+章|[${NUMBER_CHARS}]+章)(?:$|[：: 　])`);
export const VOLUME_RE = new RegExp(`^第[${NUMBER_CHARS}]+卷(?:$|[　 ])`);

export const REQUIRED_FIELDS = {
  chapters: ["chapter_id", "volume_id", "chapter_no", "title", "content_hash"],
  events: [
    "event_id", "chapter_id", "paragraph_id", "category", "subcategory", "tags", "action",
    "before_text", "after_text", "description", "reason", "anchor_text",
    "start_offset", "end_offset", "occurrence", "reference_text", "reference_source",
    "reference_note", "reference_status", "rule_source", "risk_level",
    "visibility", "target_platform", "change_origin",
  ],
  decisions: [
    "decision_id", "event_id", "status", "action_override", "final_text", "reviewer",
    "decided_at", "note", "priority", "execution_status", "applied_at",
  ],
} as const;

export const BASIS_BY_STATUS = {
  matched: "matched_source",
  also_wrong: "also_wrong",
  unavailable: "no_source",
  none: "uncertain",
  editorial: "editorial",
} as const satisfies Readonly<Record<string, ProblemBasis>>;

export function basisForStatus(status: string): ProblemBasis {
  return (BASIS_BY_STATUS as Readonly<Record<string, ProblemBasis>>)[status] ?? "uncertain";
}

// 跨段事件里拼接多段用的分隔符（不会出现在正文里）
export const PARA_BREAK = "⏎";

export const COVER_MAX_HEIGHT = 168;
export const COVER_NAMES = [
  "cover.webp", "cover.jpg", "cover.jpeg", "cover.png",
  "image.webp", "image.jpg", "image.png",
] as const;
