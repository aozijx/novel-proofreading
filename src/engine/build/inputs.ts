// 构建输入：读 book.json、正文与三表，只做读取、表头与对齐，不铸造事件也不写产物
import { join } from "node:path";
import { checkHeaders, readCsvValues } from "../io/csv.ts";
import { readTextStripBom } from "../io/fs.ts";
import { chapterHash, readJsonFile } from "../io/json.ts";
import type { RawCsvRow } from "../ledger/rows.ts";
import { REQUIRED_FIELDS } from "../shared/constants/index.ts";
import { resolveInside } from "../shared/paths.ts";
import { assertBookConfig } from "../validate/schemas.ts";
import type { BookConfig } from "../../../shared/contracts/index.ts";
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
  for (const [name, rel] of Object.entries(book.sources)) {
    try {
      resolveInside(bookDir, rel);
    } catch (error) {
      throw new Error(`book.json sources.${name} 路径无效：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (book.cover) {
    try {
      resolveInside(bookDir, book.cover);
    } catch (error) {
      throw new Error(`book.json cover 路径无效：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return book;
}

// 正文解析出的章节与 chapters.csv 对齐：序号、卷、摘要、章 ID、段 ID 必须一致
export function loadChapters(
  bookDir: string,
  book: BookConfig,
): { volumes: ParsedVolume[]; chapters: ParsedChapter[]; chapterById: Map<string, ParsedChapter> } {
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  checkHeaders(chaptersPath, REQUIRED_FIELDS.chapters);
  const mainText = readTextStripBom(resolveInside(bookDir, book.sources.main_text));
  const { volumes, chapters } = parseMainText(book, mainText);
  const rows = readCsvValues(chaptersPath);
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

// 事件表与决策表：校验表头，决策按 event_id 建索引
export function loadEventRows(
  bookDir: string,
  book: BookConfig,
): { decisions: Map<string, RawCsvRow>; rows: RawCsvRow[] } {
  const eventsPath = resolveInside(bookDir, book.sources.events_csv);
  const reviewPath = resolveInside(bookDir, book.sources.review_csv);
  checkHeaders(eventsPath, REQUIRED_FIELDS.events);
  checkHeaders(reviewPath, REQUIRED_FIELDS.decisions);
  const decisions = new Map<string, RawCsvRow>();
  for (const row of readCsvValues(reviewPath)) {
    decisions.set(field(row, "event_id"), row);
  }
  return { decisions, rows: readCsvValues(eventsPath) };
}
