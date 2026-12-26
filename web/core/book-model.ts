// 书目/卷章结构查询
import type { ChapterInfo, ChapterRef, VolumeRef } from "../types.js";

export function allChapters(volumes: VolumeRef[]): ChapterRef[] {
  return volumes.flatMap((volume) => volume.chapters || []);
}

export function findChapterLocation(
  volumes: VolumeRef[],
  chapterId: string | null | undefined,
): { volume: VolumeRef; chapter: ChapterRef } | null {
  for (const volume of volumes) {
    const chapter = (volume.chapters || []).find((item) => item.id === chapterId);
    if (chapter) return { volume, chapter };
  }
  return null;
}

// 段落行号＝章起始行 + 段落序号 + 章内的稀疏偏移；偏移只在段间夹了空行时才有
export function paragraphLineNumber(chapter: ChapterInfo | null | undefined, index: number): number | null {
  if (!chapter || typeof chapter.source_line !== "number") return null;
  let shift = 0;
  for (const [at, delta] of chapter.line_gaps || []) {
    if (index < at) break;
    shift = delta;
  }
  return chapter.source_line + index + 1 + shift;
}
