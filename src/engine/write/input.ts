// 正文改动与事件 ID 请求的解析
import { WriteError } from "../common/error.ts";
import { isRecord } from "../../../contracts/json.ts";
import type { TextChange, EventUpdate } from "../../../contracts/write.ts";

function requireStringFields<K extends string>(
  record: Record<string, unknown>,
  keys: readonly K[],
  prefix: string,
): Record<K, string> {
  const fields = {} as Record<K, string>;
  for (const key of keys) {
    const item = record[key];
    if (typeof item !== "string") throw new WriteError("invalid", `${prefix}${key}`);
    fields[key] = item;
  }
  return fields;
}

// 请求形状校验：字段类型不对直接拒绝，不把半截数据带进后面的比较
export function parseTextChange(value: unknown): TextChange {
  if (!isRecord(value)) throw new WriteError("invalid", "改动请求格式错误");
  const fields = requireStringFields(value, [
    "chapter_id", "paragraph_id", "paragraph_text", "before", "after",
    "category", "subcategory", "description", "reason",
  ] as const, "改动请求缺少字段：");
  const start = value.start;
  const end = value.end;
  if (typeof start !== "number" || !Number.isInteger(start) || typeof end !== "number" || !Number.isInteger(end)) {
    throw new WriteError("invalid", "改动范围必须是整数");
  }
  return {
    chapter_id: fields.chapter_id,
    paragraph_id: fields.paragraph_id,
    paragraph_text: fields.paragraph_text,
    start,
    end,
    before: fields.before,
    after: fields.after,
    category: fields.category,
    subcategory: fields.subcategory,
    description: fields.description,
    reason: fields.reason,
  };
}

// 替换既有记录的请求：事件 ID 与改正文字必填，分类和说明依据允许空串由后续校验兜底
export function parseEventUpdate(value: unknown): EventUpdate {
  if (!isRecord(value)) throw new WriteError("invalid", "记录改动请求格式错误");
  if (typeof value.event_id !== "string" || value.event_id === "") {
    throw new WriteError("invalid", "缺少事件 ID");
  }
  const fields = requireStringFields(value, ["after", "category", "subcategory", "description", "reason"] as const, "记录改动请求缺少字段：");
  return { event_id: value.event_id, ...fields };
}

export function parseEventIdInput(value: unknown): { eventId: string } {
  if (!isRecord(value)) throw new WriteError("invalid", "事件请求格式错误");
  if (typeof value.eventId !== "string" || value.eventId === "") {
    throw new WriteError("invalid", "缺少事件 ID");
  }
  return { eventId: value.eventId };
}
