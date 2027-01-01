// 写操作共用上下文：源文件与构建索引装载、重叠检查、分类校验与源文件编辑准备
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBook, loadChapters, loadSourceFiles, sourceRawText } from "../ledger/inputs.ts";
import type { SourceFiles } from "../ledger/inputs.ts";
import { sourceManifestFromFiles } from "../build/manifest.ts";
import { rowsAsRecords, writeCsv } from "../io/csv.ts";
import { readJsonFile } from "../io/json.ts";
import { chapterIndexKeys } from "../ledger/rows.ts";
import { indexRows } from "../ledger/row-index.ts";
import { loadVocabulary } from "../ledger/vocabulary.ts";
import { OUT, resolveInside } from "../common/paths.ts";
import { storage } from "../storage/store.ts";
import { TABLE_SOURCE_KEYS } from "../storage/types.ts";
import { WriteError } from "./errors.ts";
import { prepareSourceChange } from "./text.ts";
import type { CsvRecord } from "../io/csv.ts";
import type { LedgerReader, LedgerTableName, TableSnapshot } from "../storage/types.ts";
import type { BookConfig, BookIndex, BookManifest, VolumePayload } from "../../../contracts/index.ts";

export interface WriteTextOptions {
  write?: boolean;
  outDir?: string;
  updateCatalog?: boolean;
}

export interface Span {
  start: number;
  end: number;
}

export function existingSpans(volume: VolumePayload, paragraphId: string, excludeEid?: string): Span[] {
  const spans: Span[] = [];
  for (const event of volume.events) {
    if (excludeEid && event.eid === excludeEid) continue;
    const location = event.location;
    if (location.status !== "located") continue;
    if (location.pid === paragraphId && location.span) {
      spans.push({ start: location.span[0], end: location.span[1] });
    }
    for (const part of location.parts ?? []) {
      if (part.pid === paragraphId) spans.push({ start: part.span[0], end: part.span[1] });
    }
  }
  return spans;
}

// 旧正文坐标里的改动核与既有区间比较；纯补入（空区间）落在既有区间内部才算重叠
export function overlapsCore(spans: readonly Span[], oldStart: number, oldEnd: number): boolean {
  if (oldEnd > oldStart) return spans.some((span) => oldStart < span.end && oldEnd > span.start);
  return spans.some((span) => span.start < oldStart && oldStart < span.end);
}

// 写操作共用前置：读源文本、章节与当前构建索引，三者必须互相对得上
export function loadWriteContext(bookDir: string, outDir: string) {
  const book = loadBook(bookDir);
  const files = loadSourceFiles(bookDir, book);
  const ledger = storage().reader(bookDir, book);
  const contentVersion = sourceManifestFromFiles(book, files, ledger.sourceDigests(), false).contentVersion;
  const { chapters, chapterById } = loadChapters(book, files, ledger);
  const dataDir = join(outDir, "data", book.slug);
  const currentIndex = editableIndex(dataDir, contentVersion);
  return { book, files, ledger, chapters, chapterById, dataDir, currentIndex };
}

// 阅读页改写只在全量构建产物上工作；瘦身构建里章节/正文分片不完整，直接给出准确提示
export function editableIndex(dataDir: string, contentVersion: string): BookIndex {
  const indexPath = join(dataDir, "index.json");
  if (!existsSync(indexPath)) throw new WriteError("state", "缺少构建数据，请先执行 npm run build:data");
  const manifestPath = join(dataDir, "manifest.json");
  if (existsSync(manifestPath)) {
    const manifest = readJsonFile<BookManifest>(manifestPath);
    if (manifest.build_flags?.only_with_events) {
      throw new WriteError("state", "当前产物是 --only-with-events 瘦身构建，阅读页改写需要全量构建：请先执行 npm run build:data");
    }
  }
  const currentIndex = readJsonFile<BookIndex>(indexPath);
  if (currentIndex.content_version !== contentVersion) {
    throw new WriteError("state", "当前数据不是最新构建，请先执行 npm run build:data");
  }
  return currentIndex;
}

// 台账表通过存储层现读：事件表与决策表在各写操作里都走同一套解析
export function loadLedgerTable(
  bookDir: string,
  book: BookConfig,
  ledger: LedgerReader,
  table: LedgerTableName,
): { path: string; table: TableSnapshot; rows: CsvRecord[] } {
  const snapshot = ledger.readTable(table);
  return {
    path: resolveInside(bookDir, book.sources[TABLE_SOURCE_KEYS[table]]),
    table: snapshot,
    rows: rowsAsRecords(snapshot),
  };
}

export function validateCategory(category: string, subcategory: string): void {
  const { primaries, secondaries, parents } = loadVocabulary();
  if (!category || !primaries.has(category)) throw new WriteError("invalid", "请选择有效的分类");
  if (!subcategory) return;
  if (!secondaries.has(subcategory)) throw new WriteError("invalid", "二级分类不在词表内");
  if (parents[subcategory] !== category) throw new WriteError("invalid", "二级分类与一级分类不匹配");
}

export function loadVolumeShard(dataDir: string, currentIndex: BookIndex, chapterId: string): VolumePayload {
  const chapterRef = currentIndex.volumes.flatMap((volume) => volume.chapters).find((item) => item.id === chapterId);
  if (!chapterRef) throw new WriteError("state", "构建数据中找不到该章节");
  try {
    return readJsonFile<VolumePayload>(join(dataDir, chapterRef.file));
  } catch {
    throw new WriteError("state", "构建数据缺少该章节的事件分片，请先执行 npm run build:data");
  }
}

export function writeSettings(options: WriteTextOptions): { write: boolean; outDir: string; updateCatalog: boolean } {
  return {
    write: options.write ?? true,
    outDir: options.outDir ?? OUT,
    updateCatalog: options.updateCatalog ?? true,
  };
}

export function isLandedStatus(status: string | undefined): boolean {
  return status === "applied" || status === "verified";
}

export interface SourceEdit {
  rawPath: string;
  chaptersPath: string;
  text: string;
  chapterFields: readonly string[];
  chapterRows: CsvRecord[];
}

// 写回正文前先在内存里改好这一章与 chapters 表的内容哈希，供各写操作共用
export function prepareSourceEdit(
  bookDir: string,
  book: BookConfig,
  files: SourceFiles,
  ledger: LedgerReader,
  chapters: ReturnType<typeof loadChapters>["chapters"],
  chapterId: string,
  paragraphIndex: number,
  newText: string,
): SourceEdit {
  const rawPath = resolveInside(bookDir, book.sources.main_text);
  const sourceChange = prepareSourceChange(book, chapters, chapterId, paragraphIndex, sourceRawText(files, book, "main_text"), newText);
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  const chaptersTable = ledger.readTable("chapters");
  const chapterRows = rowsAsRecords(chaptersTable);
  const chapterRow = indexRows(chapterRows, chapterIndexKeys).find(chapterId);
  if (!chapterRow) throw new WriteError("state", "chapters.csv 中找不到该章节");
  chapterRow.content_hash = sourceChange.hash;
  return {
    rawPath,
    chaptersPath,
    text: sourceChange.text,
    chapterFields: chaptersTable.fields,
    chapterRows,
  };
}

export function writeSourceEdit(edit: SourceEdit): void {
  writeFileSync(edit.rawPath, edit.text, "utf8");
  writeCsv(edit.chaptersPath, edit.chapterFields, edit.chapterRows);
}

export function sourceEditFiles(edit: SourceEdit, ...otherPaths: string[]): string[] {
  return [edit.rawPath, edit.chaptersPath, ...otherPaths];
}
