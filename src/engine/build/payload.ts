// 产物排版：统计、章分片、对照、索引、清单与封面，都只负责把已有数据算成载荷或文本
import { SCHEMA_VERSION } from "../common/constants/index.ts";
import { nowIsoUtcSeconds } from "../common/time.ts";
import { jsonText } from "../io/json.ts";
import { lineGaps } from "../text/parse.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { countBySorted } from "../common/counts.ts";
import { findCover, coverTextOf } from "../books/cover.ts";
import { BUILD_VERSION } from "./meta.ts";
import { sourcesOf } from "../books/reference.ts";
import type { ParsedChapter, ParsedVolume } from "../text/parse.ts";
import type {
  BookConfig,
  BookIndex,
  BookManifest,
  NeedsReviewRow,
  SourceManifestEntry,
  TextPayload,
  VolumePayload,
  WireBookStats,
  WireChapterRef,
  WireProofEvent,
  WireVolumeRef,
} from "../../../contracts/index.ts";

// 统计只从最终事件对象数出来，不另立口径
export function buildStats(
  events: WireProofEvent[],
  chapters: ParsedChapter[],
  volumes: ParsedVolume[],
  issues: NeedsReviewRow[],
): WireBookStats {
  const statuses = countBySorted(events.map((event) => event.location.status));
  return {
    events: events.length,
    chapters: chapters.length,
    volumes: volumes.length,
    located: statuses.located ?? 0,
    unresolved: statuses.unresolved ?? 0,
    chapter_only: statuses.chapter_only ?? 0,
    revised: statuses.revised ?? 0,
    unassigned: statuses.unassigned ?? 0,
    conflicts: events.filter((event) => event.conflict !== null).length,
    needs_review: issues.length,
    sensitive: events.filter((event) => event.compliance !== null).length,
    by_review_status: countBySorted(events.map((event) => event.review.status)),
    by_execution_status: countBySorted(events.map((event) => event.execution.status)),
  };
}

// 章事件分片：章元数据 + 按 span 起点排序的事件
export function chapterPayload(chapter: ParsedChapter): VolumePayload {
  const sortedEvents = chapter.events.toSorted((left, right) => {
    const leftSpan = left.location.span;
    const rightSpan = right.location.span;
    const leftStart = leftSpan ? leftSpan[0] : 1e9;
    const rightStart = rightSpan ? rightSpan[0] : 1e9;
    if (leftStart !== rightStart) return leftStart - rightStart;
    return compareCodePoints(left.eid, right.eid);
  });
  return {
    chapter: {
      id: chapter.id,
      title: chapter.title,
      volume_id: chapter.volume_id,
      source_line: chapter.source_line,
      paragraph_count: chapter.paragraphs.length,
      line_gaps: lineGaps(chapter),
    },
    events: sortedEvents,
  };
}

// 章正文分片：瘦身构建时没有事件的章节不写段落
export function textPayload(chapter: ParsedChapter, onlyWithEvents: boolean): TextPayload {
  return {
    chapter_id: chapter.id,
    paragraphs: onlyWithEvents && chapter.events.length === 0
      ? []
      : chapter.paragraphs.map((paragraph) => ({ pid: paragraph.pid, text: paragraph.text })),
  };
}

export function chapterPayloadText(chapter: ParsedChapter): string {
  return jsonText(chapterPayload(chapter));
}

export function textPayloadText(chapter: ParsedChapter, onlyWithEvents: boolean): string {
  return jsonText(textPayload(chapter, onlyWithEvents));
}

// 章的两份分片相对 data 目录的路径：索引、全量落盘与增量落盘共用同一套命名
export function chapterShardFiles(volumeId: string, chapterId: string): { events: string; text: string } {
  return {
    events: `volumes/${volumeId}/${chapterId}.json`,
    text: `texts/${volumeId}/${chapterId}.json`,
  };
}

// 卷与章的引用清单：章名、两份分片路径与事件数
export function buildVolumeRefs(volumes: ParsedVolume[]): WireVolumeRef[] {
  return volumes.map((volume) => {
    const chapterRefs: WireChapterRef[] = volume.chapters.map((chapter) => {
      const shards = chapterShardFiles(volume.id, chapter.id);
      return {
        id: chapter.id,
        title: chapter.title,
        file: shards.events,
        text_file: shards.text,
        event_count: chapter.events.length,
      };
    });
    return {
      id: volume.id,
      title: volume.title,
      chapters: chapterRefs,
      chapter_count: chapterRefs.length,
      event_count: chapterRefs.reduce((sum, ref) => sum + ref.event_count, 0),
    };
  });
}

// index.json：书目元数据、卷目录、统计与未定位事件
export function buildIndex(
  book: BookConfig,
  bookDir: string,
  contentVersion: string,
  dataVersion: string,
  volumeRefs: WireVolumeRef[],
  stats: WireBookStats,
  unassigned: WireProofEvent[],
): BookIndex {
  const bookMetadata = {
    slug: book.slug,
    title: book.title,
    author: book.author,
    visibility: book.visibility,
    cover_text: coverTextOf(book.title),
  } as BookIndex["book"];
  if (findCover(book, bookDir)) bookMetadata.cover = "cover.webp";
  return {
    schema_version: SCHEMA_VERSION,
    content_version: contentVersion,
    data_version: dataVersion,
    book: bookMetadata,
    // 参照来源字典放书级：事件只留 reference_source_id，label/official 由前端查这张表
    reference_sources: sourcesOf(book),
    volumes: volumeRefs,
    stats,
    unassigned_events: unassigned.toSorted((left, right) => compareCodePoints(left.eid, right.eid)),
  };
}

// manifest.json：数据没变就沿用上次的生成时间，避免无意义抖动
export function buildManifest(
  sources: Record<string, SourceManifestEntry>,
  contentVersion: string,
  dataVersion: string,
  stats: WireBookStats,
  onlyWithEvents: boolean,
  oldManifest: BookManifest | null,
): BookManifest {
  let generatedAt = nowIsoUtcSeconds();
  // 判定依据是内容版本：只有代码指纹变化时内容没变，不该刷新生成时间
  if (oldManifest && oldManifest.content_version === contentVersion) {
    generatedAt = oldManifest.generated_at;
  }
  return {
    schema_version: SCHEMA_VERSION,
    build_version: BUILD_VERSION,
    content_version: contentVersion,
    data_version: dataVersion,
    generated_at: generatedAt,
    build_flags: { only_with_events: onlyWithEvents },
    sources,
    stats,
  };
}

