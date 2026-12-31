// 阅读页改写：客户端预校验与请求构造
import { changeCore } from "../../../contracts/write.ts";
import { isLocated } from "../event-model.js";
import type { TextChange } from "../../../contracts/write.ts";
import type { ProofEvent } from "../../types.js";

export type TextScope = "paragraph" | "range";

export interface TextRange {
  chapterId: string;
  chapterTitle: string;
  paragraphId: string;
  paragraphText: string;
  start: number;
  end: number;
  before: string;
  scope: TextScope;
}

// 整段范围：编辑整段与从事件进入改写都按这一段算
export function paragraphRange(
  chapterId: string,
  chapterTitle: string,
  paragraphId: string,
  paragraphText: string,
): TextRange {
  const chars = Array.from(paragraphText);
  return {
    chapterId,
    chapterTitle,
    paragraphId,
    paragraphText,
    start: 0,
    end: chars.length,
    before: paragraphText,
    scope: "paragraph",
  };
}

// 从一条已定位的事件换算成它所在段落的整段范围；段落取不到时返回 null
export function paragraphRangeOfEvent(
  event: ProofEvent,
  chapter: { id: string; title: string },
  paragraphs: readonly { pid: string; text: string }[],
): TextRange | null {
  if (!isLocated(event)) return null;
  const paragraph = paragraphs.find((item) => item.pid === event.location.pid);
  if (!paragraph) return null;
  return paragraphRange(chapter.id, chapter.title, paragraph.pid, paragraph.text);
}

export interface TextInput {
  after: string;
  category: string;
  subcategory: string;
  description: string;
  reason: string;
}

export interface TextValidation {
  ok: boolean;
  message: string;
}

const VALID: TextValidation = { ok: true, message: "" };

// 旧正文坐标里的改动核与既有已定位事件比较；纯补入（空区间）落在既有区间内部才算重叠
export function overlapsExistingEvents(
  events: readonly ProofEvent[],
  paragraphId: string,
  oldStart: number,
  oldEnd: number,
  excludeEventId = "",
): boolean {
  for (const event of events) {
    if (!isLocated(event)) continue;
    if (excludeEventId && event.eid === excludeEventId) continue;
    const location = event.location;
    const spans: Array<[number, number]> = [];
    if (location.kind === "multi") {
      for (const part of location.parts) {
        if (part.pid === paragraphId) spans.push(part.span);
      }
    } else if (location.pid === paragraphId) {
      spans.push(location.span);
    }
    for (const [start, end] of spans) {
      if (oldEnd > oldStart) {
        if (oldStart < end && oldEnd > start) return true;
      } else if (start < oldStart && oldStart < end) {
        return true;
      }
    }
  }
  return false;
}

export function validateTextInput(
  range: TextRange,
  input: TextInput,
  events: readonly ProofEvent[],
): TextValidation {
  if (input.after === range.before) return { ok: false, message: "改写前后没有变化。" };
  if (input.after.includes("\n") || input.after.includes("\r")) {
    return { ok: false, message: "改写内容不能包含换行。" };
  }
  if (!input.category) return { ok: false, message: "请选择分类。" };
  const chars = Array.from(range.paragraphText);
  const newText = chars.slice(0, range.start).join("") + input.after + chars.slice(range.end).join("");
  if (newText.trim() === "") return { ok: false, message: "不能删掉整段文字。" };
  const core = changeCore(range.before, input.after);
  if (!core.beforeCore && !core.afterCore) return { ok: false, message: "改写前后没有变化。" };
  const oldStart = range.start + core.prefixLength;
  const oldEnd = oldStart + Array.from(core.beforeCore).length;
  if (overlapsExistingEvents(events, range.paragraphId, oldStart, oldEnd)) {
    return { ok: false, message: "选区与既有校对记录重叠，请先处理已有记录或缩小范围。" };
  }
  if (!core.afterCore) {
    if (oldStart >= Array.from(newText).length) {
      return { ok: false, message: "暂不支持删除段尾文字。" };
    }
    if (newText.includes(core.beforeCore)) {
      return { ok: false, message: "被删文字在本段其他位置仍出现，无法按纯删字登记。" };
    }
  }
  return VALID;
}

// 既有记录在正文里占的那一段：已落地取改后文字，未落地取改前文字；纯删字与跨段记录不适用
export function eventEditRange(event: ProofEvent, paragraphText: string): TextRange | null {
  const location = event.location;
  if (!isLocated(event) || location.kind !== "single") return null;
  const oldBefore = event.change.before ?? "";
  const oldAfter = event.change.after ?? "";
  const landed = event.execution.status === "applied" || event.execution.status === "verified";
  const segment = landed ? oldAfter : oldBefore;
  if (!segment) return null;
  const chars = Array.from(paragraphText);
  const core = changeCore(oldBefore, oldAfter);
  const spanStart = location.span[0];
  const segmentChars = Array.from(segment);
  const start = [spanStart - core.prefixLength, spanStart].find((point) => point >= 0
    && point + segmentChars.length <= chars.length
    && chars.slice(point, point + segmentChars.length).join("") === segment);
  if (start === undefined) return null;
  return {
    chapterId: location.chapter_id,
    chapterTitle: "",
    paragraphId: location.pid,
    paragraphText,
    start,
    end: start + segmentChars.length,
    before: segment,
    scope: "range",
  };
}

// 替换既有记录前的预校验：改后文字与原文比较，位置按记录在正文里的落点算；只改说明分类时跳过改字校验
export function validateEventUpdate(
  event: ProofEvent,
  paragraphText: string,
  input: TextInput,
  events: readonly ProofEvent[],
): TextValidation {
  if (!input.category) return { ok: false, message: "请选择分类。" };
  if (input.after === (event.change.after ?? "")) return VALID;
  if (input.after.includes("\n") || input.after.includes("\r")) {
    return { ok: false, message: "改写内容不能包含换行。" };
  }
  if (isLocated(event) && event.location.kind === "deletion") {
    return { ok: false, message: "这条记录是删字，改不了；先删掉这条再改写。" };
  }
  if (isLocated(event) && event.location.kind === "multi") {
    return { ok: false, message: "跨段记录暂时改不了。" };
  }
  const range = eventEditRange(event, paragraphText);
  if (!range) return { ok: false, message: "正文里这一处已经和记录对不上，改不了。" };
  const oldBefore = event.change.before ?? "";
  const core = changeCore(oldBefore, input.after);
  if (!core.beforeCore && !core.afterCore) return { ok: false, message: "改写前后没有变化。" };
  if (overlapsExistingEvents(events, range.paragraphId, range.start, range.end, event.eid)) {
    return { ok: false, message: "这条记录旁边还有别的记录，改它会让那一条对不上，先处理相邻记录。" };
  }
  const chars = Array.from(paragraphText);
  const newChars = [...chars.slice(0, range.start), ...Array.from(input.after), ...chars.slice(range.end)];
  const newText = newChars.join("");
  if (newText.trim() === "") return { ok: false, message: "不能删掉整段文字。" };
  if (!core.afterCore) {
    const coreStart = range.start + core.prefixLength;
    if (coreStart >= newChars.length) return { ok: false, message: "暂不支持删除段尾文字。" };
    if (newText.includes(core.beforeCore)) {
      return { ok: false, message: "被删文字在本段其他位置仍出现，无法按纯删字登记。" };
    }
  }
  return VALID;
}

export function buildTextChange(range: TextRange, input: TextInput): TextChange {
  return {
    chapter_id: range.chapterId,
    paragraph_id: range.paragraphId,
    paragraph_text: range.paragraphText,
    start: range.start,
    end: range.end,
    before: range.before,
    after: input.after,
    category: input.category,
    subcategory: input.subcategory,
    description: input.description,
    reason: input.reason,
  };
}
