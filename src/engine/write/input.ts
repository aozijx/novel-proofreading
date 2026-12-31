// 正文改动与事件 ID 请求的解析
import type { TextChange, EventUpdate } from "../../../contracts/write.ts";
import { WriteError } from "./errors.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// 请求形状校验：字段类型不对直接拒绝，不把半截数据带进后面的比较
export function parseTextChange(value: unknown): TextChange {
  if (!isRecord(value)) throw new WriteError("invalid", "改动请求格式错误");
  const keys = [
    "chapter_id", "paragraph_id", "paragraph_text", "before", "after",
    "category", "subcategory", "description", "reason",
  ] as const;
  for (const key of keys) {
    if (typeof value[key] !== "string") throw new WriteError("invalid", `改动请求缺少字段：${key}`);
  }
  const start = value.start;
  const end = value.end;
  if (typeof start !== "number" || !Number.isInteger(start) || typeof end !== "number" || !Number.isInteger(end)) {
    throw new WriteError("invalid", "改动范围必须是整数");
  }
  return {
    chapter_id: value.chapter_id as string,
    paragraph_id: value.paragraph_id as string,
    paragraph_text: value.paragraph_text as string,
    start,
    end,
    before: value.before as string,
    after: value.after as string,
    category: value.category as string,
    subcategory: value.subcategory as string,
    description: value.description as string,
    reason: value.reason as string,
  };
}

// 替换既有记录的请求：事件 ID 与改正文字必填，分类和说明依据允许空串由后续校验兜底
export function parseEventUpdate(value: unknown): EventUpdate {
  if (!isRecord(value)) throw new WriteError("invalid", "记录改动请求格式错误");
  if (typeof value.event_id !== "string" || value.event_id === "") {
    throw new WriteError("invalid", "缺少事件 ID");
  }
  for (const key of ["after", "category", "subcategory", "description", "reason"] as const) {
    if (typeof value[key] !== "string") throw new WriteError("invalid", `记录改动请求缺少字段：${key}`);
  }
  return {
    event_id: value.event_id,
    after: value.after as string,
    category: value.category as string,
    subcategory: value.subcategory as string,
    description: value.description as string,
    reason: value.reason as string,
  };
}

export function parseEventIdInput(value: unknown): { eventId: string } {
  if (!isRecord(value)) throw new WriteError("invalid", "事件请求格式错误");
  if (typeof value.eventId !== "string" || value.eventId === "") {
    throw new WriteError("invalid", "缺少事件 ID");
  }
  return { eventId: value.eventId };
}
