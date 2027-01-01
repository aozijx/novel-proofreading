// 构建输入：读正文与三张台账，只做读取、表头与对齐，不铸造事件也不写产物
import { checkCsvFields } from "../io/csv.ts";
import { isFile, readBytes, stripBom } from "../io/fs.ts";
import { chapterHash } from "../io/json.ts";
import type { RawCsvRow } from "./rows.ts";
import { REQUIRED_FIELDS } from "../common/constants/index.ts";
import { resolveInside } from "../common/paths.ts";
import { storage } from "../storage/store.ts";
import { isLedgerSourceKey } from "../storage/types.ts";
import type { BookConfig } from "../../../contracts/index.ts";
import type { LedgerReader } from "../storage/types.ts";
import { parseMainText } from "../text/parse.ts";
import type { ParsedChapter, ParsedVolume } from "../text/parse.ts";

function field(row: RawCsvRow, name: string): string {
  return row[name] ?? "";
}

function intField(value: string): number {
  if (!/^[+-]?\d+$/.test(value.trim())) {
    throw new Error(`不是整数：'${value}'`);
  }
  return Number.parseInt(value.trim(), 10);
}

// 书配置从存储层取：schema、分卷方式与源路径校验都在存储层完成
export function loadBook(bookDir: string): BookConfig {
  return storage().getBook(bookDir);
}

// 正文等非台账源文件读盘一次；台账三表走存储层，不在这里读文件
export type SourceFiles = ReadonlyMap<string, Buffer>;

export function loadSourceFiles(
  bookDir: string,
  book: BookConfig,
  names: readonly string[] = Object.keys(book.sources).filter((name) => !isLedgerSourceKey(name)),
): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const logicalName of names) {
    const relativePath = book.sources[logicalName as keyof typeof book.sources];
    if (relativePath === undefined) continue;
    const path = resolveInside(bookDir, relativePath);
    if (isFile(path)) files.set(logicalName, readBytes(path));
  }
  return files;
}

export function sourceRawText(files: SourceFiles, book: BookConfig, logicalName: string): string {
  const bytes = files.get(logicalName);
  if (!bytes) throw new Error(`缺少源文件：${book.sources[logicalName as keyof typeof book.sources] ?? logicalName}`);
  return bytes.toString("utf8");
}

export function sourceText(files: SourceFiles, book: BookConfig, logicalName: string): string {
  const text = sourceRawText(files, book, logicalName);
  return stripBom(text);
}

// 正文解析出的章节与 chapters 表对齐：序号、卷、摘要、章 ID、段 ID 必须一致
export function loadChapters(
  book: BookConfig,
  files: SourceFiles,
  ledger: LedgerReader,
): { volumes: ParsedVolume[]; chapters: ParsedChapter[]; chapterById: Map<string, ParsedChapter> } {
  const chaptersTable = ledger.readTable("chapters");
  checkCsvFields(book.sources.chapters_csv, chaptersTable.fields, REQUIRED_FIELDS.chapters);
  const { volumes, chapters } = parseMainText(book, sourceText(files, book, "main_text"));
  const rows = chaptersTable.rows.map((row) => row.values);
  if (rows.length !== chapters.length) {
    throw new Error(`chapters.csv ${rows.length} 行，正文解析出 ${chapters.length} 章`);
  }
  const chapterById = new Map<string, ParsedChapter>();
  for (let index = 1; index <= rows.length; index += 1) {
    const row = rows[index - 1] as RawCsvRow;
    const chapter = chapters[index - 1] as ParsedChapter;
    const chapterNo = field(row, "chapter_no");
    if (intField(chapterNo) !== index) {
      throw new Error(`chapters.csv 第 ${index} 章节序号为 ${chapterNo}，与正文顺序不符`);
    }
    const chapterId = field(row, "chapter_id");
    const volumeId = field(row, "volume_id");
    if (volumeId !== chapter.volume_id) {
      throw new Error(`${chapterId} 的卷 ${volumeId} 与正文 ${chapter.volume_id} 不符`);
    }
    if (chapterHash(chapter) !== field(row, "content_hash")) {
      throw new Error(`${chapterId} 的 content_hash 与正文不一致，正文被改过？`);
    }
    const oldPrefix = `ch${String(index).padStart(3, "0")}-p`;
    chapter.id = chapterId;
    chapter.title = field(row, "title");
    chapter.chapter_no = chapterNo;
    for (const paragraph of chapter.paragraphs) {
      if (paragraph.pid.startsWith(oldPrefix)) {
        paragraph.pid = `${chapterId}-p${paragraph.pid.slice(oldPrefix.length)}`;
      }
    }
    chapterById.set(chapterId, chapter);
  }
  return { volumes, chapters, chapterById };
}

// 只读正文与章节表的命令（locate / review / scan / trim）共用：不读事件表与决策表
export function loadBookChapters(
  bookDir: string,
  book: BookConfig,
): ReturnType<typeof loadChapters> {
  const ledger = storage().reader(bookDir, book);
  return loadChapters(book, loadSourceFiles(bookDir, book), ledger);
}

// 事件表与决策表：校验表头，决策按 event_id 建索引
export function loadEventRows(
  book: BookConfig,
  ledger: LedgerReader,
): { decisions: Map<string, RawCsvRow>; rows: RawCsvRow[] } {
  const eventsTable = ledger.readTable("events");
  const reviewTable = ledger.readTable("decisions");
  checkCsvFields(book.sources.events_csv, eventsTable.fields, REQUIRED_FIELDS.events);
  checkCsvFields(book.sources.review_csv, reviewTable.fields, REQUIRED_FIELDS.decisions);
  const decisions = new Map<string, RawCsvRow>();
  for (const row of reviewTable.rows) {
    decisions.set(field(row.values, "event_id"), row.values);
  }
  return { decisions, rows: eventsTable.rows.map((row) => row.values) };
}
