// 审阅页公共小件：建节点/格式化工具有 shared，依赖审阅状态的部分留在这里
import { state } from "./state.js";
import { reviewLabel } from "../shared/labels.js";
import { applyHangingIndent, clear, element, sectionHeading } from "../shared/dom.js";
import { formatNumber, truncate, displayValue } from "../shared/format.js";
import { isEventSensitiveHidden } from "../core/event-model.js";
import type { ProofEvent } from "../types.js";

export { applyHangingIndent, element, clear, formatNumber, truncate, displayValue, sectionHeading };

export function reviewBadge(status: string): HTMLElement {
  return element("span", `status-badge status-${status}`, reviewLabel(status));
}

export function isSensitiveHidden(event: ProofEvent): boolean {
  return isEventSensitiveHidden(event, state.revealed);
}

// 列表预览从半句起头时，段首空白与悬空的收尾标点不占位置；正文与 diff 不受影响
export function previewValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value
    .replace(/^[\s\u3000]+/, "")
    .replace(/^[。，、；：！？…」』”’）】》〉]+/, "");
}

export function showEmpty(container: Element, title: string, copy: string, compact?: boolean): void {
  clear(container);
  const empty = element("div", `empty-state${compact ? " compact" : ""}`);
  empty.append(element("h2", "", title), element("p", "", copy));
  container.append(empty);
}

// 事件只在未分章视图里跨章：标题按 chapter_id 反查，不必逐条存在事件里
export function chapterTitleById(chapterId?: string | null): string {
  if (!chapterId) return "";
  for (const volume of state.volumes || []) {
    const found = (volume.chapters || []).find((chapter) => chapter.id === chapterId);
    if (found) return found.title;
  }
  return "";
}
