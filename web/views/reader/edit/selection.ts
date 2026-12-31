// 阅读页改写的选区采集：把浏览器选区换算成按码点定位的改写范围
import { state } from "../../../app/store.js";
import type { EditRange } from "../../../core/edit/edit-model.js";

function closestParagraph(node: Node | null): HTMLElement | null {
  const target = node instanceof Element ? node : node?.parentElement ?? null;
  return target?.closest<HTMLElement>(".reader-paragraph") ?? null;
}

function paragraphTextOf(paragraphId: string): string | null {
  const paragraphs = state.chapterData?.text?.paragraphs ?? [];
  return paragraphs.find((item) => item.pid === paragraphId)?.text ?? null;
}

// 用 Range 从段落起点到选区端点取文本，按码点计数；DOM 文本与权威正文对不上时返回 null
function offsetAt(paragraph: HTMLElement, container: Node, offset: number, max: number): number | null {
  try {
    const before = document.createRange();
    before.selectNodeContents(paragraph);
    before.setEnd(container, offset);
    const count = Array.from(before.toString()).length;
    return count >= 0 && count <= max ? count : null;
  } catch {
    return null;
  }
}

export interface SelectionHit {
  // 只改写选中的文字
  range: EditRange;
  // 整段编辑用：段落全文
  whole: EditRange;
  rect: DOMRect;
}

// 只认同一段落内的非空选中；折叠光标、跨段、敏感遮罩、与权威正文对不上时一律返回 null
export function selectionHit(content: HTMLElement): SelectionHit | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!content.contains(range.startContainer) || !content.contains(range.endContainer)) return null;

  const startParagraph = closestParagraph(range.startContainer);
  const endParagraph = closestParagraph(range.endContainer);
  if (!startParagraph || startParagraph !== endParagraph) return null;
  if (startParagraph.dataset.masked === "true") return null;

  const paragraphId = startParagraph.dataset.pid;
  const paragraphText = paragraphId ? paragraphTextOf(paragraphId) : null;
  const chapterId = state.chapterRef?.id;
  if (!paragraphId || paragraphText === null || !chapterId) return null;

  const chapterTitle = state.chapterData?.chapter.title ?? "";
  const chars = Array.from(paragraphText);
  const whole: EditRange = {
    chapterId,
    chapterTitle,
    paragraphId,
    paragraphText,
    start: 0,
    end: chars.length,
    before: paragraphText,
    scope: "paragraph",
  };

  // 点进段落（折叠光标）不弹编辑入口
  if (range.collapsed) return null;

  const start = offsetAt(startParagraph, range.startContainer, range.startOffset, chars.length);
  const end = offsetAt(startParagraph, range.endContainer, range.endOffset, chars.length);
  if (start === null || end === null || start >= end) return null;

  const before = chars.slice(start, end).join("");
  if (before !== selection.toString()) return null;

  return {
    range: { ...whole, start, end, before, scope: "range" },
    whole,
    rect: range.getBoundingClientRect(),
  };
}
