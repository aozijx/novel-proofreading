// 审阅页公共小件：建节点/格式化工具有 shared，依赖审阅状态的部分留在这里
import { state, REVIEW_LABELS } from "./state.js";
import { element, clear } from "../shared/dom.js";
import { formatNumber, truncate, displayValue } from "../shared/format.js";
import { isEventSensitiveHidden } from "../core/event-model.js";

export { element, clear, formatNumber, truncate, displayValue };

export function reviewBadge(status) {
  return element("span", `status-badge status-${status}`, REVIEW_LABELS[status] || status);
}

export function isSensitiveHidden(event) {
  return isEventSensitiveHidden(event, state.revealed);
}

// 列表预览从半句起头时，段首空白与悬空的收尾标点不占位置；正文与 diff 不受影响
export function previewValue(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(/^[\s\u3000]+/, "")
    .replace(/^[。，、；：！？…」』”’）】》〉]+/, "");
}

// 段首缩进只在显示层抵消：文本原样交出，diff 入参与构建统计口径一致
export function leadingIndent(value) {
  if (typeof value !== "string") return 0;
  const match = value.match(/^[\s\u3000]+/);
  return match ? match[0].length : 0;
}

export function applyHangingIndent(node, value) {
  const lead = leadingIndent(value);
  if (lead === 0) return;
  node.classList.add("hanging-indent");
  node.style.textIndent = `-${lead}em`;
}

export function showEmpty(container, title, copy, compact) {
  clear(container);
  const empty = element("div", `empty-state${compact ? " compact" : ""}`);
  empty.append(element("h2", "", title), element("p", "", copy));
  container.append(empty);
}

export function sectionHeading(title, note) {
  const heading = element("div", "section-heading");
  heading.append(element("h3", "", title));
  if (note) heading.append(element("span", "section-note", note));
  return heading;
}

// 段落行号＝章起始行 + 段落序号 + 章内的稀疏偏移；偏移只在段间夹了空行时才有
export function paragraphLineNumber(chapter, index) {
  if (!chapter || typeof chapter.source_line !== "number") return null;
  let shift = 0;
  for (const [at, delta] of chapter.line_gaps || []) {
    if (index < at) break;
    shift = delta;
  }
  return chapter.source_line + index + 1 + shift;
}

// 事件只在未分章视图里跨章：标题按 chapter_id 反查，不必逐条存在事件里
export function chapterTitleById(chapterId) {
  if (!chapterId) return "";
  for (const volume of state.volumes || []) {
    const found = (volume.chapters || []).find((chapter) => chapter.id === chapterId);
    if (found) return found.title;
  }
  return "";
}
