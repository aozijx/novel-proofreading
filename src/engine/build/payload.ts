// 产物排版：统计、章分片、对照、索引、清单与封面，都只负责把已有数据写成载荷或落盘
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION } from "../common/constants/index.ts";
import { writeNeedsReviewCsv } from "../io/csv.ts";
import { jsonText, writeJson } from "../io/json.ts";
import { lineGaps } from "../text/parse.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { findCover, coverTextOf, writeCoverWebp } from "../books/cover.ts";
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
  const statuses = new Map<string, number>();
  for (const event of events) {
    const status = event.location.status;
    statuses.set(status, (statuses.get(status) ?? 0) + 1);
  }
  const sortedCounts = (keys: string[]): Record<string, number> => {
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    const result: Record<string, number> = {};
    for (const key of [...counts.keys()].toSorted(compareCodePoints)) {
      result[key] = counts.get(key) as number;
    }
    return result;
  };
  return {
    events: events.length,
    chapters: chapters.length,
    volumes: volumes.length,
    located: statuses.get("located") ?? 0,
    unresolved: statuses.get("unresolved") ?? 0,
    chapter_only: statuses.get("chapter_only") ?? 0,
    revised: statuses.get("revised") ?? 0,
    unassigned: statuses.get("unassigned") ?? 0,
    conflicts: events.filter((event) => event.conflict !== null).length,
    needs_review: issues.length,
    sensitive: events.filter((event) => event.compliance !== null).length,
    by_review_status: sortedCounts(events.map((event) => event.review.status)),
    by_execution_status: sortedCounts(events.map((event) => event.execution.status)),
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

// 卷与章的引用清单：章名、两份分片路径与事件数
export function buildVolumeRefs(volumes: ParsedVolume[]): WireVolumeRef[] {
  return volumes.map((volume) => {
    const chapterRefs: WireChapterRef[] = volume.chapters.map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      file: `volumes/${volume.id}/${chapter.id}.json`,
      text_file: `texts/${volume.id}/${chapter.id}.json`,
      event_count: chapter.events.length,
    }));
    return {
      id: volume.id,
      title: volume.title,
      chapters: chapterRefs,
      chapter_count: chapterRefs.length,
      event_count: chapterRefs.reduce((sum, ref) => sum + ref.event_count, 0),
    };
  });
}

// 全量落盘：volumes/ 放章元数据 + 事件，texts/ 放正文段落；逐章写文件可并发，结果逐字节不变
export async function writeVolumes(
  tempDir: string,
  volumes: ParsedVolume[],
  onlyWithEvents: boolean,
): Promise<void> {
  const writes: Array<Promise<void>> = [];
  for (const volume of volumes) {
    await mkdir(join(tempDir, "volumes", volume.id), { recursive: true });
    await mkdir(join(tempDir, "texts", volume.id), { recursive: true });
    for (const chapter of volume.chapters) {
      writes.push(writeFile(join(tempDir, "volumes", volume.id, `${chapter.id}.json`), chapterPayloadText(chapter), "utf8"));
      writes.push(writeFile(join(tempDir, "texts", volume.id, `${chapter.id}.json`), textPayloadText(chapter, onlyWithEvents), "utf8"));
    }
  }
  await Promise.all(writes);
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

export function writeIndex(tempDir: string, index: BookIndex): void {
  writeJson(join(tempDir, "index.json"), index);
}

function nowIsoUtcSeconds(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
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

export function writeManifest(tempDir: string, manifest: BookManifest): void {
  writeJson(join(tempDir, "manifest.json"), manifest);
}

export async function writeCover(tempDir: string, book: BookConfig, bookDir: string): Promise<void> {
  const coverFile = findCover(book, bookDir);
  if (coverFile) await writeCoverWebp(coverFile, join(tempDir, "cover.webp"));
}

export function writeNeedsReview(path: string, rows: NeedsReviewRow[]): void {
  writeNeedsReviewCsv(path, rows);
}
