// 增量构建：按每章分片摘要找出要重写的章节，只落盘这些章节与全书级小文件，并做差量校验。
// 构建状态放在产物目录的 .build-state/<slug>.json，与产物同生共死：缺失、版本不符或结构变化都回落全量。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../../contracts/json.ts";
import { findCover } from "../books/cover.ts";
import { needsReviewCsvText } from "../io/csv.ts";
import { isFile, writeTextAtomic } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { jsonText, readJsonFile } from "../io/json.ts";
import { validateBookDelta } from "../validate/products.ts";
import { applyOutputUpdates, restoreOutputBackups } from "./commit.ts";
import type { OutputUpdate } from "./commit.ts";
import { BUILD_VERSION } from "./meta.ts";
import { chapterPayloadText, chapterShardFiles, textPayloadText } from "./payload.ts";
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

// 每次构建都要重写的全书级小文件：全量与增量共用同一份清单
export const BOOK_LEVEL_FILES = ["index.json", "manifest.json", "needs_review.csv"] as const;

export function bookLevelUpdates(
  model: Pick<BookModel, "index" | "manifest" | "issues">,
  dataDir: string,
): OutputUpdate[] {
  return [
    { path: join(dataDir, "index.json"), content: jsonText(model.index) },
    { path: join(dataDir, "manifest.json"), content: jsonText(model.manifest) },
    { path: join(dataDir, "needs_review.csv"), content: needsReviewCsvText(model.issues) },
  ];
}

// 构建产物校验不通过时统一报错；详细列表最多展示前 50 条
export function throwBuildErrors(errors: readonly string[]): void {
  if (errors.length > 0) {
    throw new Error("构建校验失败：\n" + errors.slice(0, 50).join("\n"));
  }
}

function coverDigestOf(book: BookConfig, bookDir: string): string | null {
  const cover = findCover(book, bookDir);
  return cover === null ? null : sha256Hex(readFileSync(cover));
}

// 章节摘要覆盖该章两份分片的全部落盘内容：正文段落、章元数据与章内事件
export function chapterDigestFromPayloads(chapterPayload: string, textPayload: string): string {
  return sha256Hex(`${chapterPayload}\u0000${textPayload}`);
}

function chapterDigestOf(chapter: ParsedChapter, onlyWithEvents: boolean): string {
  return chapterDigestFromPayloads(chapterPayloadText(chapter), textPayloadText(chapter, onlyWithEvents));
}

function readState(path: string): BuildState | null {
  if (!isFile(path)) return null;
  let value: unknown;
  try {
    value = readJsonFile<unknown>(path);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const chapters = value.chapters;
  if (
    typeof value.build_version !== "string"
    || typeof value.only_with_events !== "boolean"
    || typeof value.content_version !== "string"
    || !(typeof value.cover_digest === "string" || value.cover_digest === null)
    || !isRecord(chapters)
  ) {
    return null;
  }
  for (const digest of Object.values(chapters)) {
    if (typeof digest !== "string") return null;
  }
  return value as unknown as BuildState;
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
  const files = BOOK_LEVEL_FILES.map((name) => join(dataDir, name));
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
): OutputUpdate[] {
  const chapterIds = new Set(chapters);
  const updates: OutputUpdate[] = [];
  for (const volume of model.volumes) {
    for (const chapter of volume.chapters) {
      if (!chapterIds.has(chapter.id)) continue;
      const shards = chapterShardFiles(volume.id, chapter.id);
      updates.push({
        path: join(dataDir, shards.events),
        content: chapterPayloadText(chapter),
      });
      updates.push({
        path: join(dataDir, shards.text),
        content: textPayloadText(chapter, model.onlyWithEvents),
      });
    }
  }
  updates.push(...bookLevelUpdates(model, dataDir));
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

// 全量构建成功后记录状态：下次改一节就只需重写那一章；章节摘要由构建落盘时已生成的分片文本算出
export function writeFullBuildState(model: BookModel, outDir: string, digests: Record<string, string>): void {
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
  const { backups, written } = await applyOutputUpdates(updates);
  try {
    const errors = await validateBookDelta({
      bookDir: model.bookDir,
      dataDir,
      changedChapterIds: new Set(plan.chapters),
      events: model.events,
    });
    throwBuildErrors(errors);
  } catch (error) {
    restoreOutputBackups(backups);
    throw error;
  }
  writeState(statePath, model, plan.digests, plan.coverDigest);
  return { index: model.index, mode: "incremental", written, removed: 0, changedChapters: [...plan.chapters] };
}
