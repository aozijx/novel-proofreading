// 书目/卷章结构查询
import type { ChapterInfo, ChapterRef, VolumeRef } from "../../contracts/index.ts";

export function allChapters(volumes: VolumeRef[]): ChapterRef[] {
  return volumes.flatMap((volume) => volume.chapters || []);
}

function findChapterLocation(
  volumes: VolumeRef[],
  chapterId: string | null | undefined,
): { volume: VolumeRef; chapter: ChapterRef } | null {
  for (const volume of volumes) {
    const chapter = (volume.chapters || []).find((item) => item.id === chapterId);
    if (chapter) return { volume, chapter };
  }
  return null;
}

// 章节定位：显式 chapterId 必须命中；未指定时审阅优先带事件的章节，阅读取第一章
export function locateChapter(
  volumes: VolumeRef[],
  chapterId: string | null,
  preferEvents = false,
): { volume: VolumeRef; chapter: ChapterRef } | null {
  if (chapterId) return findChapterLocation(volumes, chapterId);
  if (preferEvents) {
    const volume = volumes.find((item) => item.chapters.some((chapter) => chapter.event_count > 0)) || volumes[0];
    if (!volume) return null;
    const chapter = volume.chapters.find((item) => item.event_count > 0) || volume.chapters[0];
    return chapter ? { volume, chapter } : null;
  }
  const volume = volumes[0];
  const chapter = volume?.chapters[0];
  return volume && chapter ? { volume, chapter } : null;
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
