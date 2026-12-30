// 阅读页改写：校验、最小改动核定位、写回正文与三表并重建
// 首期只做单条编辑（整段或段内选区），仅由本地写接口调用
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBook, loadChapters } from "../build/inputs.ts";
import { sourceManifest } from "../build/manifest.ts";
import { readCsvFields, rowsAsRecords, writeCsv } from "../io/csv.ts";
import { readJsonFile } from "../io/json.ts";
import { splitTags } from "../ledger/rows.ts";
import { loadVocabulary } from "../ledger/vocabulary.ts";
import { OUT, resolveInside } from "../shared/paths.ts";
import { changeCore } from "../../../shared/contracts/edit.ts";
import { codePointArray, codePointLength, countCodePoints, stripUnicodeSpace } from "../text/unicode.ts";
import { idsFor } from "./event.ts";
import { EditError } from "../edit/errors.ts";
import { parseReaderEdit, parseRevertInput } from "../edit/input.ts";
import { writeAndRebuild } from "../edit/transaction.ts";
import { trimAscii, normalizeSentence, defaultDescription, nowIsoUtcSeconds, deletionWindow, prepareSourceChange } from "../edit/text.ts";

export { EditError } from "../edit/errors.ts";
export { parseReaderEdit, parseRevertInput } from "../edit/input.ts";
import type { CsvRecord } from "../io/csv.ts";
import type { BookConfig, BookIndex, BookManifest, VolumePayload } from "../../../shared/contracts/index.ts";
import type { EditResult, EditStats, ReaderEdit } from "../../../shared/contracts/edit.ts";

export interface ApplyEditOptions {
  apply?: boolean;
  outDir?: string;
  updateCatalog?: boolean;
}

interface Span {
  start: number;
  end: number;
}

function existingSpans(volume: VolumePayload, paragraphId: string): Span[] {
  const spans: Span[] = [];
  for (const event of volume.events) {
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
function overlapsCore(spans: readonly Span[], oldStart: number, oldEnd: number): boolean {
  if (oldEnd > oldStart) return spans.some((span) => oldStart < span.end && oldEnd > span.start);
  return spans.some((span) => span.start < oldStart && oldStart < span.end);
}

// 阅读页改写只在全量构建产物上工作；瘦身构建里章节/正文分片不完整，直接给出准确提示
function editableIndex(dataDir: string, bookDir: string, book: BookConfig): BookIndex {
  const indexPath = join(dataDir, "index.json");
  if (!existsSync(indexPath)) throw new EditError("state", "缺少构建数据，请先执行 npm run build:data");
  const manifestPath = join(dataDir, "manifest.json");
  if (existsSync(manifestPath)) {
    const manifest = readJsonFile<BookManifest>(manifestPath);
    if (manifest.build_flags?.only_with_events) {
      throw new EditError("state", "当前产物是 --only-with-events 瘦身构建，阅读页改写需要全量构建：请先执行 npm run build:data");
    }
  }
  const currentIndex = readJsonFile<BookIndex>(indexPath);
  if (currentIndex.data_version !== sourceManifest(bookDir, book, false).dataVersion) {
    throw new EditError("state", "当前数据不是最新构建，请先执行 npm run build:data");
  }
  return currentIndex;
}

export async function applyEdit(
  bookDir: string,
  input: ReaderEdit,
  options: ApplyEditOptions = {},
): Promise<EditResult> {
  const edit = parseReaderEdit(input);
  const apply = options.apply ?? true;
  const outDir = options.outDir ?? OUT;
  const updateCatalog = options.updateCatalog ?? true;

  const book = loadBook(bookDir);
  const { chapters, chapterById } = loadChapters(bookDir, book);
  const chapter = chapterById.get(edit.chapter_id);
  if (!chapter) throw new EditError("invalid", "找不到要编辑的章节");
  const paragraphIndex = chapter.paragraphs.findIndex((item) => item.pid === edit.paragraph_id);
  if (paragraphIndex < 0) throw new EditError("invalid", "找不到要编辑的段落");
  const paragraph = chapter.paragraphs[paragraphIndex] as { pid: string; text: string; source_line: number };

  // 当前构建数据必须与源一致，否则前后统计与重叠判断都不可信
  const dataDir = join(outDir, "data", book.slug);
  const currentIndex = editableIndex(dataDir, bookDir, book);

  if (edit.paragraph_text !== paragraph.text) throw new EditError("stale", "正文已变化，请重新选择");
  const chars = codePointArray(paragraph.text);
  if (edit.start < 0 || edit.end > chars.length || edit.start >= edit.end) {
    throw new EditError("invalid", "编辑范围无效");
  }
  if (chars.slice(edit.start, edit.end).join("") !== edit.before) {
    throw new EditError("stale", "正文已变化，请重新选择");
  }
  if (edit.after === edit.before) throw new EditError("invalid", "改写前后没有变化");
  if (edit.after.includes("\n") || edit.after.includes("\r")) {
    throw new EditError("invalid", "改写内容不能包含换行");
  }
  const newText = chars.slice(0, edit.start).join("") + edit.after + chars.slice(edit.end).join("");
  if (stripUnicodeSpace(newText) === "") throw new EditError("invalid", "不能删掉整段文字");

  const { primaries, secondaries, parents } = loadVocabulary();
  if (!edit.category || !primaries.has(edit.category)) throw new EditError("invalid", "请选择有效的分类");
  if (edit.subcategory) {
    if (!secondaries.has(edit.subcategory)) throw new EditError("invalid", "二级分类不在词表内");
    if (parents[edit.subcategory] !== edit.category) {
      throw new EditError("invalid", "二级分类与一级分类不匹配");
    }
  }

  const core = changeCore(edit.before, edit.after);
  if (!core.beforeCore && !core.afterCore) throw new EditError("invalid", "改写前后没有变化");
  const newChars = codePointArray(newText);
  const coreStart = edit.start + core.prefixLength;
  let anchor: string;
  let span: [number, number];
  if (core.afterCore) {
    anchor = core.afterCore;
    span = [coreStart, coreStart + codePointLength(anchor)];
    if (span[1] > newChars.length) throw new EditError("invalid", "改写范围越界");
  } else {
    const window = deletionWindow(newChars, coreStart);
    if (window === null) throw new EditError("invalid", "暂不支持删除段尾文字");
    anchor = window;
    span = [coreStart, coreStart + codePointLength(window)];
    if (newText.includes(core.beforeCore)) {
      throw new EditError("conflict", "被删文字在本段其他位置仍出现，无法按纯删字登记");
    }
  }
  const occurrence = countCodePoints(newChars.slice(0, span[0]), codePointArray(anchor)) + 1;

  const chapterRef = currentIndex.volumes.flatMap((volume) => volume.chapters).find((item) => item.id === chapter.id);
  if (!chapterRef) throw new EditError("state", "构建数据中找不到该章节");
  let volume: VolumePayload;
  try {
    volume = readJsonFile<VolumePayload>(join(dataDir, chapterRef.file));
  } catch {
    throw new EditError("state", "构建数据缺少该章节的事件分片，请先执行 npm run build:data");
  }
  const oldCoreStart = edit.start + core.prefixLength;
  const oldCoreEnd = oldCoreStart + codePointLength(core.beforeCore);
  if (overlapsCore(existingSpans(volume, paragraph.pid), oldCoreStart, oldCoreEnd)) {
    throw new EditError("conflict", "选区与既有校对记录重叠，请先处理已有记录或缩小范围");
  }

  const eventsPath = resolveInside(bookDir, book.sources.events_csv);
  const reviewPath = resolveInside(bookDir, book.sources.review_csv);
  const eventsTable = readCsvFields(eventsPath);
  const events = rowsAsRecords(eventsTable);
  const newRow: CsvRecord = Object.fromEntries(eventsTable.fields.map((field) => [field, ""]));
  const now = nowIsoUtcSeconds();
  newRow.chapter_id = chapter.id;
  newRow.paragraph_id = paragraph.pid;
  newRow.category = edit.category;
  newRow.subcategory = edit.subcategory;
  newRow.tags = "阅读页改写";
  newRow.action = "replace";
  newRow.before_text = edit.before;
  newRow.after_text = edit.after;
  newRow.description = normalizeSentence(edit.description) || defaultDescription(core);
  newRow.reason = trimAscii(edit.reason).replace(/\s*\n\s*/g, " ") || "本地自判";
  newRow.anchor_text = anchor;
  newRow.start_offset = String(span[0]);
  newRow.end_offset = String(span[1]);
  newRow.occurrence = String(occurrence);
  newRow.reference_text = edit.before;
  newRow.reference_source = "";
  newRow.reference_note = "";
  newRow.reference_status = "editorial";
  newRow.rule_source = "editorial";
  newRow.risk_level = "";
  newRow.visibility = "";
  newRow.target_platform = "";
  newRow.change_origin = "";
  newRow.event_id = "";
  events.push(newRow);
  const ids = idsFor(events);
  const [eventId, decisionId] = ids[ids.length - 1] as [string, string];
  // 只拦「新行让既有行的 dup_index 前移」这一种漂移：表里存的 ID 与现规则不一致（历史上
  // 的 before/after 口径变过）属于既有状态，不在本次改写的责任范围内，交由 regen 处理
  const baselineIds = idsFor(events.slice(0, -1));
  for (let index = 0; index < events.length - 1; index += 1) {
    const row = events[index] as CsvRecord;
    if (baselineIds[index]?.[0] !== ids[index]?.[0]) {
      throw new EditError("conflict", "新增事件会改变既有事件 ID，已取消写入");
    }
    if (row.event_id === eventId) {
      throw new EditError("conflict", "新增事件与既有事件 ID 重复，已取消写入");
    }
  }
  newRow.event_id = eventId;

  const decisionsTable = readCsvFields(reviewPath);
  const decisions = rowsAsRecords(decisionsTable);
  const newDecision: CsvRecord = Object.fromEntries(decisionsTable.fields.map((field) => [field, ""]));
  Object.assign(newDecision, {
    decision_id: decisionId,
    event_id: eventId,
    status: "approved",
    action_override: "",
    final_text: "",
    reviewer: "",
    decided_at: now,
    note: "阅读页改写",
    priority: "normal",
    execution_status: "applied",
    applied_at: now,
  });
  decisions.push(newDecision);

  const rawPath = resolveInside(bookDir, book.sources.main_text);
  const sourceChange = prepareSourceChange(book, chapters, chapter.id, paragraphIndex, rawPath, newText);
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  const chaptersTable = readCsvFields(chaptersPath);
  const chapterRows = rowsAsRecords(chaptersTable);
  const chapterRow = chapterRows.find((row) => row.chapter_id === chapter.id);
  if (!chapterRow) throw new EditError("state", "chapters.csv 中找不到该章节");
  chapterRow.content_hash = sourceChange.hash;

  if (!apply) {
    return {
      applied: 0,
      eventId,
      decisionId,
      dataVersion: currentIndex.data_version,
      stats: {
        unresolved: currentIndex.stats.unresolved,
        needs_review: currentIndex.stats.needs_review,
        conflicts: currentIndex.stats.conflicts,
      },
    };
  }

  const result = await writeAndRebuild({
    files: [rawPath, chaptersPath, eventsPath, reviewPath],
    dataDir, outDir, bookDir, currentIndex, updateCatalog,
    conflictMessage: "此改动会使既有校对记录无法定位或产生冲突，已取消写入。",
    write: () => {
      writeFileSync(rawPath, sourceChange.text, "utf8");
      writeCsv(chaptersPath, chaptersTable.fields, chapterRows);
      writeCsv(eventsPath, eventsTable.fields, events);
      writeCsv(reviewPath, decisionsTable.fields, decisions);
    },
  });
  return { applied: 1, eventId, decisionId, ...result };
}

export interface RevertOptions {
  apply?: boolean;
  outDir?: string;
  updateCatalog?: boolean;
}

export interface RevertResult {
  applied: number;
  eventId: string;
  dataVersion: string;
  stats: EditStats;
}

// 撤销一条阅读页改写：按最小改动核把正文改回去，并删除当时追加的事件行与决策行
export async function revertEdit(
  bookDir: string,
  input: unknown,
  options: RevertOptions = {},
): Promise<RevertResult> {
  const { eventId } = parseRevertInput(input);
  const apply = options.apply ?? true;
  const outDir = options.outDir ?? OUT;
  const updateCatalog = options.updateCatalog ?? true;

  const book = loadBook(bookDir);
  const { chapters, chapterById } = loadChapters(bookDir, book);
  const dataDir = join(outDir, "data", book.slug);
  const currentIndex = editableIndex(dataDir, bookDir, book);

  const eventsPath = resolveInside(bookDir, book.sources.events_csv);
  const reviewPath = resolveInside(bookDir, book.sources.review_csv);
  const eventsTable = readCsvFields(eventsPath);
  const events = rowsAsRecords(eventsTable);
  const rowIndex = events.findIndex((row) => row.event_id === eventId);
  if (rowIndex < 0) throw new EditError("invalid", "找不到要撤销的事件");
  const row = events[rowIndex] as CsvRecord;
  if (!splitTags(row.tags).includes("阅读页改写")) {
    throw new EditError("invalid", "只有阅读页改写写入的记录可以撤销");
  }
  if (!row.chapter_id || !row.paragraph_id) throw new EditError("state", "该事件没有段落信息，无法撤销");
  const chapter = chapterById.get(row.chapter_id);
  if (!chapter) throw new EditError("state", "事件标注的章节已不存在");
  const paragraphIndex = chapter.paragraphs.findIndex((item) => item.pid === row.paragraph_id);
  if (paragraphIndex < 0) throw new EditError("stale", "事件标注的段落已不存在，无法撤销");
  const paragraph = chapter.paragraphs[paragraphIndex] as { pid: string; text: string; source_line: number };

  // 反推当时的编辑范围：span 是改动核起点，减去公共前缀即改动起点
  const before = row.before_text ?? "";
  const after = row.after_text ?? "";
  const core = changeCore(before, after);
  const spanStart = Number(row.start_offset);
  if (!Number.isInteger(spanStart)) throw new EditError("state", "该事件没有记录区间，无法撤销");
  const start = spanStart - core.prefixLength;
  const chars = codePointArray(paragraph.text);
  const end = start + codePointLength(after);
  if (start < 0 || end > chars.length || chars.slice(start, end).join("") !== after) {
    throw new EditError("stale", "正文已被改动，无法撤销这条改写");
  }
  const newText = chars.slice(0, start).join("") + before + chars.slice(end).join("");
  if (stripUnicodeSpace(newText) === "") throw new EditError("invalid", "撤销后会删空整段，已取消");

  // 删行不能让其余行的 ID 漂移（同 payload 兄弟行的 dup_index 会前移）
  const remaining = events.filter((_, index) => index !== rowIndex);
  const idsBefore = idsFor(events);
  const idsAfter = idsFor(remaining);
  for (let index = 0; index < events.length; index += 1) {
    if (index === rowIndex) continue;
    const target = index < rowIndex ? index : index - 1;
    if (idsBefore[index]?.[0] !== idsAfter[target]?.[0]) {
      throw new EditError("conflict", "删除这条记录会改变其他事件的 ID，已取消撤销");
    }
  }

  const decisionsTable = readCsvFields(reviewPath);
  const decisions = rowsAsRecords(decisionsTable);
  const decisionIndex = decisions.findIndex((item) => item.event_id === eventId);
  if (decisionIndex < 0) throw new EditError("state", "找不到对应的决策行，请先修复台账");
  decisions.splice(decisionIndex, 1);
  events.splice(rowIndex, 1);

  const rawPath = resolveInside(bookDir, book.sources.main_text);
  const sourceChange = prepareSourceChange(book, chapters, chapter.id, paragraphIndex, rawPath, newText);
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  const chaptersTable = readCsvFields(chaptersPath);
  const chapterRows = rowsAsRecords(chaptersTable);
  const chapterRow = chapterRows.find((item) => item.chapter_id === chapter.id);
  if (!chapterRow) throw new EditError("state", "chapters.csv 中找不到该章节");
  chapterRow.content_hash = sourceChange.hash;

  if (!apply) {
    return {
      applied: 0,
      eventId,
      dataVersion: currentIndex.data_version,
      stats: {
        unresolved: currentIndex.stats.unresolved,
        needs_review: currentIndex.stats.needs_review,
        conflicts: currentIndex.stats.conflicts,
      },
    };
  }

  const result = await writeAndRebuild({
    files: [rawPath, chaptersPath, eventsPath, reviewPath],
    dataDir, outDir, bookDir, currentIndex, updateCatalog,
    conflictMessage: "撤销后既有校对记录无法定位或产生冲突，已取消。",
    write: () => {
      writeFileSync(rawPath, sourceChange.text, "utf8");
      writeCsv(chaptersPath, chaptersTable.fields, chapterRows);
      writeCsv(eventsPath, eventsTable.fields, events);
      writeCsv(reviewPath, decisionsTable.fields, decisions);
    },
  });
  return { applied: 1, eventId, ...result };
}
