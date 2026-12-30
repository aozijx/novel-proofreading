// 阅读页编辑与撤销请求的解析
import type { ReaderEdit } from "../../../shared/contracts/edit.ts";
import { EditError } from "./errors.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// 请求形状校验：字段类型不对直接拒绝，不把半截数据带进后面的比较
export function parseReaderEdit(value: unknown): ReaderEdit {
  if (!isRecord(value)) throw new EditError("invalid", "编辑请求格式错误");
  const keys = [
    "chapter_id", "paragraph_id", "paragraph_text", "before", "after",
    "category", "subcategory", "description", "reason",
  ] as const;
  for (const key of keys) {
    if (typeof value[key] !== "string") throw new EditError("invalid", `编辑请求缺少字段：${key}`);
  }
  const start = value.start;
  const end = value.end;
  if (typeof start !== "number" || !Number.isInteger(start) || typeof end !== "number" || !Number.isInteger(end)) {
    throw new EditError("invalid", "编辑范围必须是整数");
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

export function parseRevertInput(value: unknown): { eventId: string } {
  if (!isRecord(value)) throw new EditError("invalid", "撤销请求格式错误");
  if (typeof value.eventId !== "string" || value.eventId === "") {
    throw new EditError("invalid", "缺少要撤销的事件");
  }
  return { eventId: value.eventId };
}
