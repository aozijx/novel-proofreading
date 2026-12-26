// 构建编排：输入 → 定位 → 对照 → 排盘 → 校验 → 同步，每一步交给对应模块
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { validateBook } from "../validate/products.ts";
import { readJsonFile, writeJson } from "../io/json.ts";
import { isDirectory, isFile, syncDirectory } from "../io/fs.ts";
import { markConflicts } from "../proofread/conflicts.ts";
import { placeEvents } from "../proofread/locate.ts";
import { getConfig } from "../shared/config.ts";
import { OUT, discoverBooks, displayPath, outputDir, resolveBook } from "../shared/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { labelsOf, loadCategoryMap } from "../ledger/vocabulary.ts";
import { coverTextOf } from "../books/cover.ts";
import { assembleEvents } from "../proofread/events.ts";
import { loadBook, loadChapters, loadEventRows } from "./inputs.ts";
import { sourceManifest } from "./manifest.ts";
import {
  buildStats,
  writeCover,
  writeIndex,
  writeManifest,
  writeNeedsReview,
  writeVolumes,
} from "./payload.ts";
import type {
  BookConfig,
  BookIndex,
  BookManifest,
  BooksCatalogEntry,
  NeedsReviewRow,
  WireProofEvent,
} from "../shared/contracts/index.ts";

export interface BuildBookOptions {
  onlyWithEvents?: boolean;
  outDir?: string;
  oldManifest?: BookManifest | null;
}

export async function buildBook(bookDir: string, options: BuildBookOptions = {}): Promise<BookIndex> {
  const onlyWithEvents = options.onlyWithEvents ?? false;
  const outDir = options.outDir ?? OUT;
  const oldManifest = options.oldManifest ?? null;
  const book = loadBook(bookDir);
  const dataRoot = join(outDir, "data");
  const labels = labelsOf(loadCategoryMap());
  const { sources, dataVersion } = sourceManifest(bookDir, book, onlyWithEvents);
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

  const tempDir = mkdtempSync(join(bookDir, ".data-build-"));
  let index: BookIndex | undefined;
  try {
    const volumeRefs = writeVolumes(tempDir, book, volumes, onlyWithEvents);
    index = writeIndex(tempDir, book, bookDir, dataVersion, volumeRefs, stats, unassigned);
    writeNeedsReview(join(tempDir, "needs_review.csv"), issues);
    await writeCover(tempDir, book, bookDir);
    writeManifest(tempDir, book, sources, dataVersion, stats, onlyWithEvents, oldManifest);

    const { errors } = validateBook(bookDir, tempDir);
    if (errors.length > 0) {
      throw new Error("构建校验失败：\n" + errors.slice(0, 50).join("\n"));
    }
    const targetDir = join(dataRoot, book.slug);
    const [written, removed] = syncDirectory(tempDir, targetDir);
    console.log(`[同步] ${displayPath(targetDir)}：写入 ${written} 个文件，删除 ${removed} 个`);
  } finally {
    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true, force: true });
  }

  const detail = Object.entries(stats)
    .filter(([, value]) => typeof value === "number")
    .map(([key, value]) => `${key}=${value}`)
    .join("，");
  console.log(`[构建完成] ${book.title}：${detail}`);
  return index as BookIndex;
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
  console.log(`[书目] ${displayPath(join(dataRoot, "books.json"))}：收录 ${books.length} 本`);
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

interface BuildOptions {
  book?: string;
  out: string;
  onlyWithEvents: boolean;
  help: boolean;
}

function parseOptions(argv: string[]): BuildOptions {
  const options: BuildOptions = { out: getConfig("paths.out") as string, onlyWithEvents: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index] as string;
    if (item === "--only-with-events") {
      options.onlyWithEvents = true;
    } else if (item === "-o" || item === "--out") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${item} 缺少参数`);
      options.out = value;
      index += 1;
    } else if (item.startsWith("--out=")) {
      options.out = item.slice("--out=".length);
    } else if (item === "-h" || item === "--help") {
      options.help = true;
    } else if (item.startsWith("-")) {
      throw new Error(`未知选项：${item}`);
    } else if (options.book === undefined) {
      options.book = item;
    } else {
      throw new Error(`多余的参数：${item}`);
    }
  }
  return options;
}

export async function main(argv: string[] = []): Promise<number> {
  const options = parseOptions(argv);
  if (options.help) {
    console.log("用法：node src/engine/cli/main.ts build [书目目录名或 slug] [-o/--out <目录>] [--only-with-events]");
    return 0;
  }
  const targets = options.book ? [resolveBook(options.book)] : discoverBooks();
  const outDir = outputDir(options.out);
  const dataRoot = join(outDir, "data");
  const targetSlugs = new Set(
    targets.map((bookDir) => readJsonFile<BookConfig>(join(bookDir, "book.json")).slug),
  );
  // 源没变时沿用旧清单里的 generated_at，重建结果保持幂等
  const oldManifests = new Map<string, BookManifest>();
  for (const slug of targetSlugs) {
    const oldPath = join(dataRoot, slug, "manifest.json");
    if (isFile(oldPath)) oldManifests.set(slug, readJsonFile<BookManifest>(oldPath));
  }
  let removedSlugs: string[] = [];
  if (!options.book) {
    // 全量构建以仓库里的书为准，清掉已失效的书籍数据目录；单书构建不动其他书
    const allSlugs = new Set(
      discoverBooks().map((bookDir) => readJsonFile<BookConfig>(join(bookDir, "book.json")).slug),
    );
    removedSlugs = pruneStaleBooks(dataRoot, allSlugs);
  }
  for (const bookDir of targets) {
    const slug = readJsonFile<BookConfig>(join(bookDir, "book.json")).slug;
    await buildBook(bookDir, {
      onlyWithEvents: options.onlyWithEvents,
      outDir,
      oldManifest: oldManifests.get(slug) ?? null,
    });
  }
  writeBooksIndex(outDir);
  let detail = `构建 ${targets.length} 本`;
  if (removedSlugs.length > 0) {
    detail += `，清理失效目录 ${removedSlugs.length} 个（${removedSlugs.join("、")}）`;
  }
  console.log(`[数据] ${displayPath(dataRoot)}：${detail}`);
  return 0;
}
