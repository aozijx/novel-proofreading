// 构建编排：装载与组装（compose）→ 决定全量或增量（prepare）→ 落盘与校验（commit）
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { validateBook } from "../validate/products.ts";
import { readJsonFile, writeJson } from "../io/json.ts";
import { isDirectory, isFile, syncDirectory } from "../io/fs.ts";
import { markConflicts } from "../proofread/conflicts.ts";
import { placeEvents } from "../proofread/locate.ts";
import { OUT, discoverBooks, displayPath } from "../common/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { labelsOf, loadCategoryMap } from "../ledger/vocabulary.ts";
import { coverTextOf } from "../books/cover.ts";
import { assembleEvents } from "../proofread/events.ts";
import { loadBook, loadChapters, loadEventRows } from "./inputs.ts";
import { sourceManifest } from "./manifest.ts";
import {
  buildIndex,
  buildManifest,
  buildStats,
  buildVolumeRefs,
  writeCover,
  writeIndex,
  writeManifest,
  writeNeedsReview,
  writeVolumes,
} from "./payload.ts";
import { commitIncremental, planIncremental, stateFileFor, writeFullBuildState } from "./incremental.ts";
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
  const { sources, contentVersion, dataVersion } = sourceManifest(bookDir, book, onlyWithEvents);
  const { volumes, chapters, chapterById } = loadChapters(bookDir, book);
  const { decisions, rows } = loadEventRows(bookDir, book);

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
}

// 装载并决定落盘方式：增量不满足前置条件（无构建状态、代码或开关变了、章节结构变了）时回落全量
export function prepareBuild(bookDir: string, options: BuildOptions = {}): PreparedBuild {
  const outDir = options.outDir ?? OUT;
  const slug = readJsonFile<BookConfig>(join(bookDir, "book.json")).slug;
  const dataDir = join(outDir, "data", slug);
  const manifestPath = join(dataDir, "manifest.json");
  const oldManifest = isFile(manifestPath) ? readJsonFile<BookManifest>(manifestPath) : null;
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
  const tempDir = mkdtempSync(join(model.bookDir, ".data-build-"));
  let written = 0;
  let removed = 0;
  try {
    await writeVolumes(tempDir, model.volumes, model.onlyWithEvents);
    writeIndex(tempDir, model.index);
    writeNeedsReview(join(tempDir, "needs_review.csv"), model.issues);
    await writeCover(tempDir, model.book, model.bookDir);
    writeManifest(tempDir, model.manifest);
    const { errors } = validateBook(model.bookDir, tempDir);
    if (errors.length > 0) {
      throw new Error("构建校验失败：\n" + errors.slice(0, 50).join("\n"));
    }
    [written, removed] = syncDirectory(tempDir, dataDir);
  } finally {
    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true, force: true });
  }
  writeFullBuildState(model, outDir);
  return { index: model.index, mode: "full", written, removed };
}

export async function commitBuild(prepared: PreparedBuild): Promise<BuildCommitResult> {
  const { model, outDir, dataDir, incremental } = prepared;
  if (incremental !== null) {
    return commitIncremental(model, dataDir, stateFileFor(outDir, model.book.slug), incremental);
  }
  return commitFull(model, outDir, dataDir);
}

function logBuild(model: BookModel, dataDir: string, result: BuildCommitResult): void {
  console.log(`[构建] ${model.book.title}${result.mode === "incremental" ? "（增量）" : ""}`);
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
    const indexPath = join(dataRoot, book.slug, "index.json");
    if (!isFile(indexPath)) continue;
    const entry: BooksCatalogEntry = {
      slug: book.slug,
      title: book.title,
      author: book.author,
      visibility: book.visibility,
      data_path: `data/${book.slug}/index.json`,
      data_version: readJsonFile<Partial<BookIndex>>(indexPath).data_version ?? "",
      cover_text: coverTextOf(book.title),
    };
    if (isFile(join(dirname(indexPath), "cover.webp"))) {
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
