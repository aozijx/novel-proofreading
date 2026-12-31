// 构建输入：读 book.json、正文与三表，只做读取、表头与对齐，不铸造事件也不写产物
import { join } from "node:path";
import { errorMessage } from "../common/error.ts";
import { checkCsvFields, parseCsvTable } from "../io/csv.ts";
import { isFile, readBytes, stripBom } from "../io/fs.ts";
import { chapterHash, readJsonFile } from "../io/json.ts";
import type { RawCsvRow } from "../ledger/rows.ts";
import { REQUIRED_FIELDS } from "../common/constants/index.ts";
import { resolveInside } from "../common/paths.ts";
import { assertBookConfig } from "../validate/schemas.ts";
import type { BookConfig } from "../../../contracts/index.ts";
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

// book.json 读进来并过 schema；分卷方式只支持 auto
export function loadBook(bookDir: string): BookConfig {
  const book: unknown = readJsonFile<unknown>(join(bookDir, "book.json"));
  assertBookConfig(book);
  if (book.volume_mode !== "auto") {
    throw new Error("当前仅支持 auto 分卷：卷由正文标题决定，章节归属写在 chapters.csv");
  }
  const checkPath = (relativePath: string, label: string): void => {
    try {
      resolveInside(bookDir, relativePath);
    } catch (error) {
      throw new Error(`${label} 路径无效：${errorMessage(error)}`);
    }
  };
  for (const [name, rel] of Object.entries(book.sources)) checkPath(rel, `book.json sources.${name}`);
  if (book.cover) checkPath(book.cover, "book.json cover");
  return book;
}

// 源文件只读盘一次：正文与三表解析、源摘要都从这里取字节
export type SourceFiles = ReadonlyMap<string, Buffer>;

export function loadSourceFiles(
  bookDir: string,
  book: BookConfig,
  names: readonly string[] = Object.keys(book.sources),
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

// 正文解析出的章节与 chapters.csv 对齐：序号、卷、摘要、章 ID、段 ID 必须一致
export function loadChapters(
  bookDir: string,
  book: BookConfig,
  files: SourceFiles,
): { volumes: ParsedVolume[]; chapters: ParsedChapter[]; chapterById: Map<string, ParsedChapter> } {
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  const chaptersTable = parseCsvTable(sourceText(files, book, "chapters_csv"));
  checkCsvFields(chaptersPath, chaptersTable.fields, REQUIRED_FIELDS.chapters);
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
  return loadChapters(bookDir, book, loadSourceFiles(bookDir, book, ["main_text", "chapters_csv"]));
}

// 事件表与决策表：校验表头，决策按 event_id 建索引
export function loadEventRows(
  bookDir: string,
  book: BookConfig,
  files: SourceFiles,
): { decisions: Map<string, RawCsvRow>; rows: RawCsvRow[] } {
  const eventsPath = resolveInside(bookDir, book.sources.events_csv);
  const reviewPath = resolveInside(bookDir, book.sources.review_csv);
  const eventsTable = parseCsvTable(sourceText(files, book, "events_csv"));
  const reviewTable = parseCsvTable(sourceText(files, book, "review_csv"));
  checkCsvFields(eventsPath, eventsTable.fields, REQUIRED_FIELDS.events);
  checkCsvFields(reviewPath, reviewTable.fields, REQUIRED_FIELDS.decisions);
  const decisions = new Map<string, RawCsvRow>();
  for (const row of reviewTable.rows) {
    decisions.set(field(row.values, "event_id"), row.values);
  }
  return { decisions, rows: eventsTable.rows.map((row) => row.values) };
}
