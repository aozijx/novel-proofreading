// 展示层派生：从改前/改后 diff 计算阅读页与审阅上下文的多片段高亮区间
// 只读现有事件与正文；派生失败回退原 span，不改保存、构建或撤销语义
import { diffTextsDetailed } from "./diff.js";
import { changeCore } from "../../contracts/write.ts";
import type { EventLocation, ProofEvent, SingleParagraphLocation } from "../../contracts/index.ts";

export interface DisplayHunksInput {
  before: string | null | undefined;
  after: string | null | undefined;
  action: string;
  location: EventLocation;
  paragraphText: string;
}

export type DisplayHunksResult =
  | { status: "derived"; spans: Array<[number, number]> }
  | { status: "fallback"; reason: string };

function fallback(reason: string): DisplayHunksResult {
  return { status: "fallback", reason };
}

function mergeSpans(spans: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...spans].toSorted((left, right) => left[0] - right[0] || left[1] - right[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

// 只处理单段 replace 且 span 原文与 afterCore 完全一致的情况；
// 改后侧的插入/替换片段映射为正文区间，相等部分不染色，纯删除不画零宽点
export function deriveDisplayHunks(input: DisplayHunksInput): DisplayHunksResult {
  const { before, after, action, location, paragraphText } = input;
  if (action !== "replace") return fallback("action");
  if (!before || !after) return fallback("one-sided");
  if (location.status !== "located" || location.kind !== "single") return fallback("location");
  const span = location.span;
  const paragraphChars = Array.from(paragraphText);
  if (span[0] < 0 || span[1] > paragraphChars.length || span[0] >= span[1]) {
    return fallback("span-range");
  }
  const core = changeCore(before, after);
  if (!core.afterCore) return fallback("empty-after-core");
  const spanText = paragraphChars.slice(span[0], span[1]).join("");
  if (spanText !== core.afterCore) return fallback("span-mismatch");

  const diff = diffTextsDetailed(before, after);
  if (!diff.complete) return fallback("diff-limit");

  const spans: Array<[number, number]> = [];
  let afterIndex = 0;
  for (const operation of diff.operations) {
    const length = Array.from(operation.text).length;
    if (operation.type === "equal") {
      afterIndex += length;
      continue;
    }
    if (operation.type === "delete") continue;
    const start = span[0] + (afterIndex - core.prefixLength);
    const end = start + length;
    if (length > 0) {
      if (start < span[0] || end > span[1]) return fallback("fragment-outside-span");
      spans.push([start, end]);
    }
    afterIndex += length;
  }
  return { status: "derived", spans: mergeSpans(spans) };
}

// 页面高亮区间：有事件时按 diff 派生，无事件或派生失败时回退原 span
export function eventDisplaySpans(
  event: ProofEvent | null | undefined,
  location: SingleParagraphLocation,
  paragraphText: string,
): Array<[number, number]> {
  if (event) {
    const derived = deriveDisplayHunks({
      before: event.change.before,
      after: event.change.after,
      action: event.change.action,
      location,
      paragraphText,
    });
    if (derived.status === "derived") return derived.spans;
  }
  return [location.span];
}
