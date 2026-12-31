// 构建编排：输入 → 定位 → 对照 → 排盘 → 校验 → 同步，每一步交给对应模块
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
} from "../../../contracts/index.ts";

interface BuildBookOptions {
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

  const targetDir = join(dataRoot, book.slug);
  const tempDir = mkdtempSync(join(bookDir, ".data-build-"));
  let index: BookIndex | undefined;
  let written = 0;
  let removed = 0;
  try {
    const volumeRefs = await writeVolumes(tempDir, book, volumes, onlyWithEvents);
    index = writeIndex(tempDir, book, bookDir, contentVersion, dataVersion, volumeRefs, stats, unassigned);
    writeNeedsReview(join(tempDir, "needs_review.csv"), issues);
    await writeCover(tempDir, book, bookDir);
    writeManifest(tempDir, book, sources, contentVersion, dataVersion, stats, onlyWithEvents, oldManifest);

    const { errors } = validateBook(bookDir, tempDir);
    if (errors.length > 0) {
      throw new Error("构建校验失败：\n" + errors.slice(0, 50).join("\n"));
    }
    [written, removed] = syncDirectory(tempDir, targetDir);
  } finally {
    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(`[构建] ${book.title}`);
  console.log(
    `  事件  ${stats.events} 条（已定位 ${stats.located} · 章级 ${stats.chapter_only} · 改稿 ${stats.revised} · 未定位 ${stats.unresolved} · 未分章 ${stats.unassigned}）`,
  );
  console.log(`  复核  冲突 ${stats.conflicts} · 待复核 ${stats.needs_review} · 敏感 ${stats.sensitive}`);
  console.log(`  规模  ${stats.chapters} 章 · ${stats.volumes} 卷`);
  console.log(`  输出  ${displayPath(targetDir)}（写入 ${written} 个文件，删除 ${removed} 个）`);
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
