// 审阅视图公共小件：依赖应用状态的列表预览、空状态与章名反查
import { clear, emptyState } from "../../shared/dom.js";
import { state } from "../../app/store.js";

// 列表预览从半句起头时，段首空白与悬空的收尾标点不占位置；正文与 diff 不受影响
export function previewValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value
    .replace(/^[\s\u3000]+/, "")
    .replace(/^[。，、；：！？…」』”’）】》〉]+/, "");
}

export function showEmpty(container: Element, title: string, copy: string, compact?: boolean): void {
  clear(container);
  container.append(emptyState(title, copy, compact));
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
