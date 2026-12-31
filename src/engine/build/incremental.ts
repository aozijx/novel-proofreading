// 增量构建：按每章分片摘要找出要重写的章节，只落盘这些章节与全书级小文件，并做差量校验。
// 构建状态放在产物目录的 .build-state/<slug>.json，与产物同生共死：缺失、版本不符或结构变化都回落全量。
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findCover } from "../books/cover.ts";
import { needsReviewCsvText } from "../io/csv.ts";
import { isFile, writeTextAtomic } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { jsonText, readJsonFile } from "../io/json.ts";
import { validateBookDelta } from "../validate/products.ts";
import { BUILD_VERSION } from "./meta.ts";
import { chapterPayloadText, textPayloadText } from "./payload.ts";
import type { BookConfig, BookIndex, BookManifest, WireChapterRef, WireVolumeRef } from "../../../contracts/index.ts";
import type { ParsedChapter } from "../text/parse.ts";
import type { BookModel, BuildCommitResult } from "./assemble.ts";

const STATE_DIR = ".build-state";

interface BuildState {
  build_version: string;
  only_with_events: boolean;
  content_version: string;
  cover_digest: string | null;
  chapters: Record<string, string>;
}

export interface IncrementalPlan {
  // 需要重写分片的章节 ID（按正文顺序）
  chapters: string[];
  // 本次可能写入的产物文件：改动章节的两份分片 + index.json / manifest.json / needs_review.csv
  files: string[];
  // 本次全部章节的摘要，提交成功后写回构建状态
  digests: Record<string, string>;
  coverDigest: string | null;
}

export function stateFileFor(outDir: string, slug: string): string {
  return join(outDir, STATE_DIR, `${slug}.json`);
}

function coverDigestOf(book: BookConfig, bookDir: string): string | null {
  const cover = findCover(book, bookDir);
  return cover === null ? null : sha256Hex(readFileSync(cover));
}

// 章节摘要覆盖该章两份分片的全部落盘内容：正文段落、章元数据与章内事件
function chapterDigestOf(chapter: ParsedChapter, onlyWithEvents: boolean): string {
  return sha256Hex(`${chapterPayloadText(chapter)}\u0000${textPayloadText(chapter, onlyWithEvents)}`);
}

function readState(path: string): BuildState | null {
  if (!isFile(path)) return null;
  let value: unknown;
  try {
    value = readJsonFile<unknown>(path);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const chapters = record.chapters;
  if (
    typeof record.build_version !== "string"
    || typeof record.only_with_events !== "boolean"
    || typeof record.content_version !== "string"
    || !(typeof record.cover_digest === "string" || record.cover_digest === null)
    || typeof chapters !== "object"
    || chapters === null
    || Array.isArray(chapters)
  ) {
    return null;
  }
  for (const digest of Object.values(chapters as Record<string, unknown>)) {
    if (typeof digest !== "string") return null;
  }
  return value as BuildState;
}

// 章节结构没变才谈得上换章不换书：卷、章的顺序、标题、分片路径与封面声明都必须一致
function structureMatches(oldIndex: BookIndex, nextIndex: BookIndex): boolean {
  if ((oldIndex.book?.cover ?? null) !== (nextIndex.book?.cover ?? null)) return false;
  const oldVolumes = oldIndex.volumes ?? [];
  const nextVolumes = nextIndex.volumes;
  if (oldVolumes.length !== nextVolumes.length) return false;
  for (let volumeIndex = 0; volumeIndex < oldVolumes.length; volumeIndex += 1) {
    const oldVolume = oldVolumes[volumeIndex] as WireVolumeRef;
    const nextVolume = nextVolumes[volumeIndex] as WireVolumeRef;
    if (
      oldVolume.id !== nextVolume.id
      || oldVolume.title !== nextVolume.title
      || oldVolume.chapter_count !== nextVolume.chapter_count
    ) {
      return false;
    }
    const oldChapters = oldVolume.chapters ?? [];
    const nextChapters = nextVolume.chapters;
    if (oldChapters.length !== nextChapters.length) return false;
    for (let chapterIndex = 0; chapterIndex < oldChapters.length; chapterIndex += 1) {
      const oldRef = oldChapters[chapterIndex] as WireChapterRef;
      const nextRef = nextChapters[chapterIndex] as WireChapterRef;
      if (
        oldRef.id !== nextRef.id
        || oldRef.title !== nextRef.title
        || oldRef.file !== nextRef.file
        || oldRef.text_file !== nextRef.text_file
      ) {
        return false;
      }
    }
  }
  return true;
}

// 判断能否增量：现有产物与构建状态都得对得上；返回要重写的章节与可能触碰的文件，不行返回 null 走全量。
// 请求里的章节 ID 必须真实存在；除了它们，摘要对不上的章节也一并重写，不依赖调用方标得全。
export function planIncremental(
  model: BookModel,
  dataDir: string,
  statePath: string,
  requestedChapters: readonly string[],
): IncrementalPlan | null {
  const oldIndexPath = join(dataDir, "index.json");
  if (!isFile(oldIndexPath)) return null;
  let oldManifest: BookManifest;
  let oldIndex: BookIndex;
  try {
    oldManifest = readJsonFile<BookManifest>(join(dataDir, "manifest.json"));
    oldIndex = readJsonFile<BookIndex>(oldIndexPath);
  } catch {
    return null;
  }
  if (oldManifest.build_version !== BUILD_VERSION) return null;
  if (oldManifest.build_flags?.only_with_events !== model.onlyWithEvents) return null;
  if (oldIndex.content_version !== oldManifest.content_version) return null;
  const state = readState(statePath);
  if (state === null) return null;
  if (state.build_version !== BUILD_VERSION || state.only_with_events !== model.onlyWithEvents) return null;
  if (state.content_version !== oldIndex.content_version) return null;
  if (!structureMatches(oldIndex, model.index)) return null;
  const coverDigest = coverDigestOf(model.book, model.bookDir);
  if (state.cover_digest !== coverDigest) return null;
  if (model.index.book.cover !== undefined && !isFile(join(dataDir, model.index.book.cover))) return null;

  const requested = new Set(requestedChapters);
  const digests: Record<string, string> = {};
  const chapters: string[] = [];
  for (const chapter of model.chapters) {
    const digest = chapterDigestOf(chapter, model.onlyWithEvents);
    digests[chapter.id] = digest;
    if (state.chapters[chapter.id] !== digest || requested.has(chapter.id)) chapters.push(chapter.id);
  }
  const changed = new Set(chapters);
  const files = [join(dataDir, "index.json"), join(dataDir, "manifest.json"), join(dataDir, "needs_review.csv")];
  for (const volumeRef of model.index.volumes) {
    for (const chapterRef of volumeRef.chapters) {
      if (!changed.has(chapterRef.id)) continue;
      files.push(join(dataDir, chapterRef.file), join(dataDir, chapterRef.text_file));
    }
  }
  return { chapters, files, digests, coverDigest };
}

function incrementalFiles(
  model: BookModel,
  dataDir: string,
  chapters: readonly string[],
): Array<{ path: string; content: string }> {
  const chapterIds = new Set(chapters);
  const updates: Array<{ path: string; content: string }> = [];
  for (const volume of model.volumes) {
    for (const chapter of volume.chapters) {
      if (!chapterIds.has(chapter.id)) continue;
      updates.push({
        path: join(dataDir, "volumes", volume.id, `${chapter.id}.json`),
        content: chapterPayloadText(chapter),
      });
      updates.push({
        path: join(dataDir, "texts", volume.id, `${chapter.id}.json`),
        content: textPayloadText(chapter, model.onlyWithEvents),
      });
    }
  }
  updates.push({ path: join(dataDir, "index.json"), content: jsonText(model.index) });
  updates.push({ path: join(dataDir, "manifest.json"), content: jsonText(model.manifest) });
  updates.push({ path: join(dataDir, "needs_review.csv"), content: needsReviewCsvText(model.issues) });
  return updates;
}

function writeState(path: string, model: BookModel, digests: Record<string, string>, coverDigest: string | null): void {
  const state: BuildState = {
    build_version: BUILD_VERSION,
    only_with_events: model.onlyWithEvents,
    content_version: model.contentVersion,
    cover_digest: coverDigest,
    chapters: digests,
  };
  writeTextAtomic(path, jsonText(state));
}

// 全量构建成功后记录状态：下次改一节就只需重写那一章
export function writeFullBuildState(model: BookModel, outDir: string): void {
  const digests: Record<string, string> = {};
  for (const chapter of model.chapters) {
    digests[chapter.id] = chapterDigestOf(chapter, model.onlyWithEvents);
  }
  writeState(
    stateFileFor(outDir, model.book.slug),
    model,
    digests,
    coverDigestOf(model.book, model.bookDir),
  );
}

// 增量落盘：只写内容有变化的文件（原子替换）；写完全量差量校验，不通过就把写过的文件原样还原
export async function commitIncremental(
  model: BookModel,
  dataDir: string,
  statePath: string,
  plan: IncrementalPlan,
): Promise<BuildCommitResult> {
  const updates = incrementalFiles(model, dataDir, plan.chapters);
  const backups: Array<{ path: string; previous: Buffer | null }> = [];
  try {
    for (const update of updates) {
      const previous = isFile(update.path) ? readFileSync(update.path) : null;
      if (previous !== null && previous.equals(Buffer.from(update.content, "utf8"))) continue;
      backups.push({ path: update.path, previous });
      writeTextAtomic(update.path, update.content);
    }
    const errors = validateBookDelta({
      bookDir: model.bookDir,
      dataDir,
      changedChapterIds: new Set(plan.chapters),
      events: model.events,
    });
    if (errors.length > 0) {
      throw new Error("构建校验失败：\n" + errors.slice(0, 50).join("\n"));
    }
  } catch (error) {
    for (const backup of backups) {
      if (backup.previous === null) rmSync(backup.path, { force: true });
      else writeFileSync(backup.path, backup.previous);
    }
    throw error;
  }
  writeState(statePath, model, plan.digests, plan.coverDigest);
  return { index: model.index, mode: "incremental", written: backups.length, removed: 0 };
}
