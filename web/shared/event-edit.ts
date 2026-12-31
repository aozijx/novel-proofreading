// 从当前事件换算改写范围：两个视图点「编辑」都走这里
import { state } from "../app/store.js";
import { paragraphRangeOfEvent } from "../core/edit/edit-model.js";
import type { EditRange } from "../core/edit/edit-model.js";
import type { ProofEvent } from "../types.js";

export function eventParagraphRange(event: ProofEvent): EditRange | null {
  const chapter = state.chapterData?.chapter;
  const paragraphs = state.chapterData?.text?.paragraphs ?? [];
  if (!chapter) return null;
  return paragraphRangeOfEvent(event, { id: chapter.id, title: chapter.title }, paragraphs);
}
