// 审阅视图公共小件：依赖应用状态的空状态与章名反查
import { clear, emptyState } from "../../shared/dom.js";
import { locateChapter } from "../../core/book-model.js";
import { state } from "../../app/store.js";

export function showEmpty(container: Element, title: string, copy: string, compact?: boolean): void {
  clear(container);
  container.append(emptyState(title, copy, compact));
}

// 事件只在未分章视图里跨章：标题按 chapter_id 反查，不必逐条存在事件里
export function chapterTitleById(chapterId?: string | null): string {
  if (!chapterId) return "";
  return locateChapter(state.volumes, chapterId)?.chapter.title ?? "";
}
