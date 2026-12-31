// 构建编排：装载与组装（compose）→ 决定全量或增量（prepare）→ 落盘与校验（commit）
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { validateBook } from "../validate/products.ts";
import { jsonText, readJsonFile, writeJson } from "../io/json.ts";
import { isDirectory, isFile, pruneEmptyDirs } from "../io/fs.ts";
import { needsReviewCsvText } from "../io/csv.ts";
import { markConflicts } from "../proofread/conflicts.ts";
import { placeEvents } from "../proofread/locate.ts";
import { OUT, discoverBooks, displayPath } from "../common/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { labelsOf, loadCategoryMap } from "../ledger/vocabulary.ts";
import { coverTextOf, encodeCoverWebp, findCover } from "../books/cover.ts";
import { assembleEvents } from "../proofread/events.ts";
import { loadBook, loadChapters, loadEventRows, loadSourceFiles } from "./inputs.ts";
import { sourceManifestFromFiles } from "./manifest.ts";
import {
  buildIndex,
  buildManifest,
  buildStats,
  buildVolumeRefs,
  chapterPayloadText,
  chapterShardFiles,
  textPayloadText,
} from "./payload.ts";
import { applyOutputUpdates, deleteStaleOutputs, restoreOutputBackups } from "./commit.ts";
import type { OutputUpdate } from "./commit.ts";
import { chapterDigestFromPayloads, commitIncremental, planIncremental, stateFileFor, writeFullBuildState } from "./incremental.ts";
import type { IncrementalPlan } from "./incremental.ts";
import type { ParsedChapter, ParsedVolume } from "../text/parse.ts";
import type {
  BookConfig,
  BookIndex,
  BookManifest,
  BooksCatalogEntry,
  NeedsReviewRow,
  SourceManifestEntry,
  WireBookStats,
  WireProofEvent,
} from "../../../contracts/index.ts";

// 一本书在内存里的完整模型：输入摘要、章与事件、全局产物对象都在这里，落盘与校验只读它
export interface BookModel {
  bookDir: string;
  book: BookConfig;
  onlyWithEvents: boolean;
  sources: Record<string, SourceManifestEntry>;
  contentVersion: string;
  dataVersion: string;
  volumes: ParsedVolume[];
  chapters: ParsedChapter[];
  chapterById: Map<string, ParsedChapter>;
  events: WireProofEvent[];
  unassigned: WireProofEvent[];
  stats: WireBookStats;
  issues: NeedsReviewRow[];
  index: BookIndex;
  manifest: BookManifest;
}

export interface ComposeOptions {
  onlyWithEvents?: boolean;
  oldManifest?: BookManifest | null;
}

// 纯计算：读输入、定位事件、排盘统计、生成索引与清单对象，不写任何文件
export function composeBook(bookDir: string, options: ComposeOptions = {}): BookModel {
  const onlyWithEvents = options.onlyWithEvents ?? false;
  const book = loadBook(bookDir);
  const labels = labelsOf(loadCategoryMap());
  const files = loadSourceFiles(bookDir, book);
  const { sources, contentVersion, dataVersion } = sourceManifestFromFiles(book, files, onlyWithEvents);
  const { volumes, chapters, chapterById } = loadChapters(bookDir, book, files);
  const { decisions, rows } = loadEventRows(bookDir, book, files);

  const issues: NeedsReviewRow[] = [];
  const addIssue = (event: WireProofEvent, field: string, reason: string): void => {
    const chapterId = event.location.chapter_id;
    const chapter = chapterId === null ? undefined : chapterById.get(chapterId);
    issues.push({
      eid: event.eid,
      章节: chapter ? chapter.title : "",
      问题: field,
      说明: reason,
    });
  };

  const events = assembleEvents(rows, decisions, labels, chapterById, addIssue);
  const unassigned = placeEvents(events, chapterById, addIssue);
  markConflicts(events, addIssue);
  const stats = buildStats(events, chapters, volumes, issues);
  const volumeRefs = buildVolumeRefs(volumes);
  const index = buildIndex(book, bookDir, contentVersion, dataVersion, volumeRefs, stats, unassigned);
  const manifest = buildManifest(
    sources,
    contentVersion,
    dataVersion,
    stats,
    onlyWithEvents,
    options.oldManifest ?? null,
  );
  return {
    bookDir,
    book,
    onlyWithEvents,
    sources,
    contentVersion,
    dataVersion,
    volumes,
    chapters,
    chapterById,
    events,
    unassigned,
    stats,
    issues,
    index,
    manifest,
  };
}

export interface BuildOptions {
  onlyWithEvents?: boolean;
  outDir?: string;
  // 指定受影响章节（阅读页写回用）或按摘要自动找变化章节（--changed）；都不给就全量构建
  changedChapters?: readonly string[];
  incremental?: boolean;
}

export interface PreparedBuild {
  model: BookModel;
  outDir: string;
  dataDir: string;
  // null 表示走全量；非空时只重写这些章节的分片与全书级小文件
  incremental: IncrementalPlan | null;
}

export interface BuildCommitResult {
  index: BookIndex;
  mode: "full" | "incremental";
  written: number;
  removed: number;
  // 本次实际重写分片的章节 ID（按正文顺序），全量未变或仅全书级文件变化时为空
  changedChapters: string[];
}

// 装载并决定落盘方式：增量不满足前置条件（无构建状态、代码或开关变了、章节结构变了）时回落全量
export function prepareBuild(bookDir: string, options: BuildOptions = {}): PreparedBuild {
  const outDir = options.outDir ?? OUT;
  const slug = readJsonFile<BookConfig>(join(bookDir, "book.json")).slug;
  const dataDir = join(outDir, "data", slug);
  const manifestPath = join(dataDir, "manifest.json");
  let oldManifest: BookManifest | null = null;
  if (isFile(manifestPath)) {
    try {
      oldManifest = readJsonFile<BookManifest>(manifestPath);
    } catch {
      oldManifest = null;
    }
  }
  const model = composeBook(bookDir, { onlyWithEvents: options.onlyWithEvents ?? false, oldManifest });
  const requested = options.changedChapters;
  const wantsIncremental = requested !== undefined || options.incremental === true;
  let incremental: IncrementalPlan | null = null;
  if (wantsIncremental) {
    for (const chapterId of requested ?? []) {
      if (!model.chapterById.has(chapterId)) throw new Error(`找不到章节：${chapterId}`);
    }
    incremental = planIncremental(model, dataDir, stateFileFor(outDir, slug), requested ?? []);
  }
  return { model, outDir, dataDir, incremental };
}

async function commitFull(model: BookModel, outDir: string, dataDir: string): Promise<BuildCommitResult> {
  const updates: OutputUpdate[] = [];
  const keep = new Set<string>();
  // 章节分片文本既要落盘比较，也是构建状态里的章节摘要来源，只生成一次
  const digests: Record<string, string> = {};
  const chapterOrder: string[] = [];
  const chapterPathIds = new Map<string, string>();
  for (const volume of model.volumes) {
    for (const chapter of volume.chapters) {
      const shards = chapterShardFiles(volume.id, chapter.id);
      const eventsFile = shards.events;
      const textFile = shards.text;
      const chapterPayload = chapterPayloadText(chapter);
      const textPayload = textPayloadText(chapter, model.onlyWithEvents);
      digests[chapter.id] = chapterDigestFromPayloads(chapterPayload, textPayload);
      const eventsPath = join(dataDir, eventsFile);
      const textPath = join(dataDir, textFile);
      chapterPathIds.set(eventsPath, chapter.id);
      chapterPathIds.set(textPath, chapter.id);
      chapterOrder.push(chapter.id);
      updates.push({ path: eventsPath, content: chapterPayload });
      updates.push({ path: textPath, content: textPayload });
      keep.add(eventsFile);
      keep.add(textFile);
    }
  }
  updates.push({ path: join(dataDir, "index.json"), content: jsonText(model.index) });
  updates.push({ path: join(dataDir, "manifest.json"), content: jsonText(model.manifest) });
  updates.push({ path: join(dataDir, "needs_review.csv"), content: needsReviewCsvText(model.issues) });
  keep.add("index.json");
  keep.add("manifest.json");
  keep.add("needs_review.csv");
  const coverFile = findCover(model.book, model.bookDir);
  if (coverFile !== null) {
    updates.push({ path: join(dataDir, "cover.webp"), content: await encodeCoverWebp(coverFile) });
    keep.add("cover.webp");
  }

  // 与目标目录逐文件比对：只原子替换内容有变化的文件，多余的旧产物删掉；任何一步失败都按备份原样还原
  const writtenResult = await applyOutputUpdates(updates);
  const backups = [...writtenResult.backups];
  try {
    const staleResult = deleteStaleOutputs(dataDir, keep);
    backups.push(...staleResult.backups);
    const written = writtenResult.written;
    const removed = staleResult.removed;
    // 一个文件都没动说明目标目录已是本次构建的产出，上次构建已校验过同一份字节与构建指纹
    if (written > 0 || removed > 0) {
      const { errors } = await validateBook(model.bookDir, dataDir);
      if (errors.length > 0) {
        throw new Error("构建校验失败：\n" + errors.slice(0, 50).join("\n"));
      }
    }
    writeFullBuildState(model, outDir, digests);
    const writtenChapters = new Set(writtenResult.writtenPaths.map((path) => chapterPathIds.get(path)));
    const changedChapters = chapterOrder.filter((id) => writtenChapters.has(id));
    return { index: model.index, mode: "full", written, removed, changedChapters };
  } catch (error) {
    restoreOutputBackups(backups);
    pruneEmptyDirs(dataDir);
    throw error;
  }
}

export async function commitBuild(prepared: PreparedBuild): Promise<BuildCommitResult> {
  const { model, outDir, dataDir, incremental } = prepared;
  if (incremental !== null) {
    return commitIncremental(model, dataDir, stateFileFor(outDir, model.book.slug), incremental);
  }
  return commitFull(model, outDir, dataDir);
}

function chapterLabel(model: BookModel, chapterId: string): string {
  const chapter = model.chapterById.get(chapterId);
  return chapter ? `${chapter.title}（${chapterId}）` : chapterId;
}

export function logBuild(model: BookModel, dataDir: string, result: BuildCommitResult): void {
  console.log(`[构建] ${model.book.title}${result.mode === "incremental" ? "（增量）" : ""}`);
  if (result.changedChapters.length === 0) {
    console.log("  章节  无（未改动章节分片）");
  } else {
    const shown = result.changedChapters.slice(0, 10).map((id) => chapterLabel(model, id));
    const more = result.changedChapters.length > 10 ? ` …等共 ${result.changedChapters.length} 章` : "";
    console.log(`  章节  ${shown.join("、")}${more}`);
  }
  console.log(
    `  事件  ${model.stats.events} 条（已定位 ${model.stats.located} · 章级 ${model.stats.chapter_only} · 改稿 ${model.stats.revised} · 未定位 ${model.stats.unresolved} · 未分章 ${model.stats.unassigned}）`,
  );
  console.log(`  复核  冲突 ${model.stats.conflicts} · 待复核 ${model.stats.needs_review} · 敏感 ${model.stats.sensitive}`);
  console.log(`  规模  ${model.stats.chapters} 章 · ${model.stats.volumes} 卷`);
  console.log(`  输出  ${displayPath(dataDir)}（写入 ${result.written} 个文件，删除 ${result.removed} 个）`);
}

export async function buildBook(bookDir: string, options: BuildOptions = {}): Promise<BookIndex> {
  const prepared = prepareBuild(bookDir, options);
  const wantsIncremental = options.changedChapters !== undefined || options.incremental === true;
  if (wantsIncremental && prepared.incremental === null) {
    console.log("  [增量] 现有产物或构建状态不可复用，改为全书构建");
  }
  const result = await commitBuild(prepared);
  logBuild(prepared.model, prepared.dataDir, result);
  return result.index;
}

export function writeBooksIndex(outDir: string = OUT): void {
  const dataRoot = join(outDir, "data");
  const books: BooksCatalogEntry[] = [];
  for (const bookDir of discoverBooks()) {
    const book = readJsonFile<BookConfig>(join(bookDir, "book.json"));
    const bookDataDir = join(dataRoot, book.slug);
    if (!isFile(join(bookDataDir, "index.json"))) continue;
    // 只需版本号：读同目录的小清单 manifest.json，不必解析可能几百 KB 的 index.json
    const manifest = readJsonFile<Partial<BookManifest>>(join(bookDataDir, "manifest.json"));
    const entry: BooksCatalogEntry = {
      slug: book.slug,
      title: book.title,
      author: book.author,
      visibility: book.visibility,
      data_path: `data/${book.slug}/index.json`,
      data_version: manifest.data_version ?? "",
      cover_text: coverTextOf(book.title),
    };
    if (isFile(join(bookDataDir, "cover.webp"))) {
      entry.cover = `data/${book.slug}/cover.webp`;
    }
    books.push(entry);
  }
  const sortedBooks = books.toSorted((left, right) => compareCodePoints(left.title, right.title));
  writeJson(join(dataRoot, "books.json"), { books: sortedBooks });
  console.log(`[书目] ${displayPath(join(dataRoot, "books.json"))}（收录 ${books.length} 本）`);
}

// 全量构建时删掉已不在仓库里的书籍数据目录；data 根下的文件（如 books.json）不动
export function pruneStaleBooks(dataRoot: string, validSlugs: Set<string>): string[] {
  if (!isDirectory(dataRoot)) return [];
  const removed: string[] = [];
  const names = readdirSync(dataRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted(compareCodePoints);
  for (const name of names) {
    if (validSlugs.has(name)) continue;
    rmSync(join(dataRoot, name), { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}
