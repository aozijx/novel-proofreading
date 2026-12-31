// 正文文本写操作：校验、最小改动核定位、写回正文与三表并重建
// 首期只做单条改动（整段或段内选区），仅由本地写接口调用
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBook, loadChapters, loadSourceFiles, sourceRawText, sourceText } from "../build/inputs.ts";
import type { SourceFiles } from "../build/inputs.ts";
import { sourceManifestFromFiles } from "../build/manifest.ts";
import { parseCsvTable, rowsAsRecords, writeCsv } from "../io/csv.ts";
import { readJsonFile } from "../io/json.ts";
import { chapterIndexKeys, decisionIndexKeys, eventIndexKeys, splitTags } from "../ledger/rows.ts";
import { indexRows } from "../ledger/row-index.ts";
import { loadVocabulary } from "../ledger/vocabulary.ts";
import { OUT, resolveInside } from "../common/paths.ts";
import { changeCore } from "../../../contracts/write.ts";
import { codePointArray, codePointLength, countCodePoints, stripUnicodeSpace } from "../text/unicode.ts";
import { idsFor } from "./event.ts";
import { WriteError } from "../write/errors.ts";
import { parseTextChange, parseEventIdInput } from "../write/input.ts";
import { writeAndRebuild } from "../write/transaction.ts";
import { trimAscii, normalizeSentence, defaultDescription, nowIsoUtcSeconds, deletionWindow, prepareSourceChange } from "../write/text.ts";
import type { CsvRecord } from "../io/csv.ts";
import type { BookConfig, BookIndex, BookManifest, VolumePayload } from "../../../contracts/index.ts";
import type { WriteResult, WriteStats, TextChange } from "../../../contracts/write.ts";

export interface WriteTextOptions {
  write?: boolean;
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

function loadInputs(bookDir: string): { book: BookConfig; files: SourceFiles; contentVersion: string } {
  const book = loadBook(bookDir);
  const files = loadSourceFiles(bookDir, book);
  const contentVersion = sourceManifestFromFiles(book, files, false).contentVersion;
  return { book, files, contentVersion };
}

// 阅读页改写只在全量构建产物上工作；瘦身构建里章节/正文分片不完整，直接给出准确提示
function editableIndex(dataDir: string, contentVersion: string): BookIndex {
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

export async function writeText(
  bookDir: string,
  input: TextChange,
  options: WriteTextOptions = {},
): Promise<WriteResult> {
  const edit = parseTextChange(input);
  const write = options.write ?? true;
  const outDir = options.outDir ?? OUT;
  const updateCatalog = options.updateCatalog ?? true;

  const { book, files, contentVersion } = loadInputs(bookDir);
  const { chapters, chapterById } = loadChapters(bookDir, book, files);
  const chapter = chapterById.get(edit.chapter_id);
  if (!chapter) throw new WriteError("invalid", "找不到要编辑的章节");
  const paragraphIndex = chapter.paragraphs.findIndex((item) => item.pid === edit.paragraph_id);
  if (paragraphIndex < 0) throw new WriteError("invalid", "找不到要编辑的段落");
  const paragraph = chapter.paragraphs[paragraphIndex] as { pid: string; text: string; source_line: number };

  // 当前构建数据必须与源一致，否则前后统计与重叠判断都不可信
  const dataDir = join(outDir, "data", book.slug);
  const currentIndex = editableIndex(dataDir, contentVersion);

  if (edit.paragraph_text !== paragraph.text) throw new WriteError("stale", "正文已变化，请重新选择");
  const chars = codePointArray(paragraph.text);
  if (edit.start < 0 || edit.end > chars.length || edit.start >= edit.end) {
    throw new WriteError("invalid", "改动范围无效");
  }
  if (chars.slice(edit.start, edit.end).join("") !== edit.before) {
    throw new WriteError("stale", "正文已变化，请重新选择");
  }
  if (edit.after === edit.before) throw new WriteError("invalid", "改写前后没有变化");
  if (edit.after.includes("\n") || edit.after.includes("\r")) {
    throw new WriteError("invalid", "改写内容不能包含换行");
  }
  const newText = chars.slice(0, edit.start).join("") + edit.after + chars.slice(edit.end).join("");
  if (stripUnicodeSpace(newText) === "") throw new WriteError("invalid", "不能删掉整段文字");

  const { primaries, secondaries, parents } = loadVocabulary();
  if (!edit.category || !primaries.has(edit.category)) throw new WriteError("invalid", "请选择有效的分类");
  if (edit.subcategory) {
    if (!secondaries.has(edit.subcategory)) throw new WriteError("invalid", "二级分类不在词表内");
    if (parents[edit.subcategory] !== edit.category) {
      throw new WriteError("invalid", "二级分类与一级分类不匹配");
    }
  }

  const core = changeCore(edit.before, edit.after);
  if (!core.beforeCore && !core.afterCore) throw new WriteError("invalid", "改写前后没有变化");
  const newChars = codePointArray(newText);
  const coreStart = edit.start + core.prefixLength;
  let anchor: string;
  let span: [number, number];
  if (core.afterCore) {
    anchor = core.afterCore;
    span = [coreStart, coreStart + codePointLength(anchor)];
    if (span[1] > newChars.length) throw new WriteError("invalid", "改写范围越界");
  } else {
    const window = deletionWindow(newChars, coreStart);
    if (window === null) throw new WriteError("invalid", "暂不支持删除段尾文字");
    anchor = window;
    span = [coreStart, coreStart + codePointLength(window)];
    if (newText.includes(core.beforeCore)) {
      throw new WriteError("conflict", "被删文字在本段其他位置仍出现，无法按纯删字登记");
    }
  }
  const occurrence = countCodePoints(newChars.slice(0, span[0]), codePointArray(anchor)) + 1;

  const chapterRef = currentIndex.volumes.flatMap((volume) => volume.chapters).find((item) => item.id === chapter.id);
  if (!chapterRef) throw new WriteError("state", "构建数据中找不到该章节");
  let volume: VolumePayload;
  try {
    volume = readJsonFile<VolumePayload>(join(dataDir, chapterRef.file));
  } catch {
    throw new WriteError("state", "构建数据缺少该章节的事件分片，请先执行 npm run build:data");
  }
  const oldCoreStart = edit.start + core.prefixLength;
  const oldCoreEnd = oldCoreStart + codePointLength(core.beforeCore);
  if (overlapsCore(existingSpans(volume, paragraph.pid), oldCoreStart, oldCoreEnd)) {
    throw new WriteError("conflict", "选区与既有校对记录重叠，请先处理已有记录或缩小范围");
  }

  const eventsPath = resolveInside(bookDir, book.sources.events_csv);
  const reviewPath = resolveInside(bookDir, book.sources.review_csv);
  const eventsTable = parseCsvTable(sourceText(files, book, "events_csv"));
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
      throw new WriteError("conflict", "新增事件会改变既有事件 ID，已取消写入");
    }
    if (row.event_id === eventId) {
      throw new WriteError("conflict", "新增事件与既有事件 ID 重复，已取消写入");
    }
  }
  newRow.event_id = eventId;

  const decisionsTable = parseCsvTable(sourceText(files, book, "review_csv"));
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
  const sourceChange = prepareSourceChange(book, chapters, chapter.id, paragraphIndex, sourceRawText(files, book, "main_text"), newText);
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  const chaptersTable = parseCsvTable(sourceText(files, book, "chapters_csv"));
  const chapterRows = rowsAsRecords(chaptersTable);
  const chapterRow = indexRows(chapterRows, chapterIndexKeys).find(chapter.id);
  if (!chapterRow) throw new WriteError("state", "chapters.csv 中找不到该章节");
  chapterRow.content_hash = sourceChange.hash;

  if (!write) {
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
    changedChapters: [chapter.id],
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

interface RestoreMessages {
  noParagraphId: string;
  noChapter: string;
  noParagraph: string;
  noSpan: string;
  mismatch: string;
  empty: string;
}

type RestorePlan =
  | { ok: true; chapterId: string; paragraphIndex: number; newText: string }
  | { ok: false; code: "state" | "stale" | "invalid"; message: string };

// 按事件行反推「把正文改回 before」的区间：span 记的是改动核起点，减去公共前缀即改动起点。
// 正文该位置已经不是 after 了（被后续改动覆盖或本来就没落地）时返回失败，由调用方决定降级还是拒绝。
function planRestore(
  chapterById: ReturnType<typeof loadChapters>["chapterById"],
  row: CsvRecord,
  messages: RestoreMessages,
): RestorePlan {
  const chapterId = row.chapter_id ?? "";
  const paragraphId = row.paragraph_id ?? "";
  if (!chapterId || !paragraphId) return { ok: false, code: "state", message: messages.noParagraphId };
  const chapter = chapterById.get(chapterId);
  if (!chapter) return { ok: false, code: "state", message: messages.noChapter };
  const paragraphIndex = chapter.paragraphs.findIndex((item) => item.pid === paragraphId);
  if (paragraphIndex < 0) return { ok: false, code: "stale", message: messages.noParagraph };
  const paragraph = chapter.paragraphs[paragraphIndex] as { pid: string; text: string; source_line: number };

  const before = row.before_text ?? "";
  const after = row.after_text ?? "";
  const core = changeCore(before, after);
  const spanStart = Number(row.start_offset);
  if (!Number.isInteger(spanStart)) return { ok: false, code: "state", message: messages.noSpan };
  const chars = codePointArray(paragraph.text);
  const width = codePointLength(after);
  // 台账里两种区间口径并存：阅读页改写存的是改动核起点（要减公共前缀），历史行存的是整段 after 起点。
  // 按「哪一种能在正文里对上 after」取用，不靠猜。
  const candidates = [spanStart - core.prefixLength, spanStart];
  const start = candidates.find((point) => {
    if (point < 0 || point + width > chars.length) return false;
    return chars.slice(point, point + width).join("") === after;
  });
  if (start === undefined) return { ok: false, code: "stale", message: messages.mismatch };
  const end = start + width;
  const newText = chars.slice(0, start).join("") + before + chars.slice(end).join("");
  if (stripUnicodeSpace(newText) === "") return { ok: false, code: "invalid", message: messages.empty };
  return { ok: true, chapterId, paragraphIndex, newText };
}

export interface DeleteEventOptions {
  write?: boolean;
  outDir?: string;
  updateCatalog?: boolean;
}

export interface DeleteEventResult {
  applied: number;
  eventId: string;
  dataVersion: string;
  stats: WriteStats;
  // 正文里那次改动也改回去了（删除不能留下改过的正文）
  restoredText: boolean;
  // 是否打算把正文改回原文：干跑时正文没动，靠它说明真跑会发生什么
  restorePlanned: boolean;
}

const DROP_MESSAGES: RestoreMessages = {
  noParagraphId: "这条记录没有段落信息",
  noChapter: "这条记录标注的章节已不存在",
  noParagraph: "这条记录标注的段落已不存在",
  noSpan: "这条记录没有区间，正文里找不到它",
  mismatch: "正文这一处已经和记录对不上",
  empty: "改回去会删空整段",
};

// 删除一条校对记录：删掉事件行与它的审阅状态后重建本书。
// 正文已经落地过（阅读页改写、或 applied / verified）的记录，先把正文按改动核改回 before，再删，
// 否则正文会留着那次改动却没有任何记录说明它从哪来。
export async function deleteEvent(
  bookDir: string,
  input: unknown,
  options: DeleteEventOptions = {},
): Promise<DeleteEventResult> {
  const { eventId } = parseEventIdInput(input);
  const write = options.write ?? true;
  const outDir = options.outDir ?? OUT;
  const updateCatalog = options.updateCatalog ?? true;

  const { book, files, contentVersion } = loadInputs(bookDir);
  const eventsPath = resolveInside(bookDir, book.sources.events_csv);
  const eventsTable = parseCsvTable(sourceText(files, book, "events_csv"));
  const events = rowsAsRecords(eventsTable);
  const rowIndex = indexRows(events, eventIndexKeys).indexOf(eventId);
  if (rowIndex < 0) throw new WriteError("invalid", "找不到要删除的事件");
  const row = events[rowIndex] as CsvRecord;

  // 阅读页改写写入的记录走撤销：它连正文一起还原，逻辑只有一处
  if (splitTags(row.tags).includes("阅读页改写")) {
    const reverted = await restoreText(bookDir, { eventId }, options);
    return {
      applied: reverted.applied,
      eventId,
      dataVersion: reverted.dataVersion,
      stats: reverted.stats,
      restoredText: reverted.applied > 0,
      restorePlanned: reverted.applied > 0,
    };
  }

  const reviewPath = resolveInside(bookDir, book.sources.review_csv);
  const decisionsTable = parseCsvTable(sourceText(files, book, "review_csv"));
  const decisions = rowsAsRecords(decisionsTable);
  const decision = indexRows(decisions, decisionIndexKeys).find(eventId);
  if (!decision) throw new WriteError("state", "找不到这条记录对应的审阅状态，请先修复台账");
  const landed = decision.execution_status === "applied" || decision.execution_status === "verified";

  const { chapters, chapterById } = loadChapters(bookDir, book, files);
  const plan = landed ? planRestore(chapterById, row, DROP_MESSAGES) : null;
  const restore = plan !== null && plan.ok ? plan : null;

  // 删行不能让其余行的 ID 漂移（同 payload 兄弟行的 dup_index 会前移）
  const remaining = events.filter((_, index) => index !== rowIndex);
  const idsBefore = idsFor(events);
  const idsAfter = idsFor(remaining);
  for (let index = 0; index < events.length; index += 1) {
    if (index === rowIndex) continue;
    const target = index < rowIndex ? index : index - 1;
    if (idsBefore[index]?.[0] !== idsAfter[target]?.[0]) {
      throw new WriteError("conflict", "删除这条记录会改变其他事件的 ID，已取消删除");
    }
  }

  const kept = decisions.filter((item) => item.event_id !== eventId);
  const keptEvents = remaining;
  const dataDir = join(outDir, "data", book.slug);
  const currentIndex = editableIndex(dataDir, contentVersion);

  if (!write) {
    return {
      applied: 0,
      eventId,
      dataVersion: currentIndex.data_version,
      stats: {
        unresolved: currentIndex.stats.unresolved,
        needs_review: currentIndex.stats.needs_review,
        conflicts: currentIndex.stats.conflicts,
      },
      restoredText: false,
      restorePlanned: restore !== null,
    };
  }

  if (!restore) {
    // 正文没落地（或已经对不上），只删两行；重建校验兜住「删完让别的记录失去依据」
    const result = await writeAndRebuild({
      files: [eventsPath, reviewPath],
      dataDir, outDir, bookDir, currentIndex, updateCatalog,
      changedChapters: row.chapter_id !== undefined && chapterById.has(row.chapter_id) ? [row.chapter_id] : [],
      conflictMessage: "删除这条记录会让其他校对记录失去依据，已取消删除",
      write: () => {
        writeCsv(eventsPath, eventsTable.fields, keptEvents);
        writeCsv(reviewPath, decisionsTable.fields, kept);
      },
    });
    return { applied: 1, eventId, dataVersion: result.dataVersion, stats: result.stats, restoredText: false, restorePlanned: false };
  }

  const rawPath = resolveInside(bookDir, book.sources.main_text);
  const sourceChange = prepareSourceChange(book, chapters, restore.chapterId, restore.paragraphIndex, sourceRawText(files, book, "main_text"), restore.newText);
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  const chaptersTable = parseCsvTable(sourceText(files, book, "chapters_csv"));
  const chapterRows = rowsAsRecords(chaptersTable);
  const chapterRow = indexRows(chapterRows, chapterIndexKeys).find(restore.chapterId);
  if (!chapterRow) throw new WriteError("state", "找不到这一章的分片信息");
  chapterRow.content_hash = sourceChange.hash;

  const result = await writeAndRebuild({
    files: [rawPath, chaptersPath, eventsPath, reviewPath],
    dataDir, outDir, bookDir, currentIndex, updateCatalog,
    changedChapters: [restore.chapterId],
    conflictMessage: "改回原文后既有校对记录无法定位或产生冲突，已取消删除",
    write: () => {
      writeFileSync(rawPath, sourceChange.text, "utf8");
      writeCsv(chaptersPath, chaptersTable.fields, chapterRows);
      writeCsv(eventsPath, eventsTable.fields, keptEvents);
      writeCsv(reviewPath, decisionsTable.fields, kept);
    },
  });
  return { applied: 1, eventId, dataVersion: result.dataVersion, stats: result.stats, restoredText: true, restorePlanned: true };
}

export interface RestoreTextOptions {
  write?: boolean;
  outDir?: string;
  updateCatalog?: boolean;
}

export interface RestoreTextResult {
  applied: number;
  eventId: string;
  dataVersion: string;
  stats: WriteStats;
}

// 撤销一条阅读页改写：按最小改动核把正文改回去，并删除当时追加的事件行与决策行
export async function restoreText(
  bookDir: string,
  input: unknown,
  options: RestoreTextOptions = {},
): Promise<RestoreTextResult> {
  const { eventId } = parseEventIdInput(input);
  const write = options.write ?? true;
  const outDir = options.outDir ?? OUT;
  const updateCatalog = options.updateCatalog ?? true;

  const { book, files, contentVersion } = loadInputs(bookDir);
  const { chapters, chapterById } = loadChapters(bookDir, book, files);
  const dataDir = join(outDir, "data", book.slug);
  const currentIndex = editableIndex(dataDir, contentVersion);

  const eventsPath = resolveInside(bookDir, book.sources.events_csv);
  const reviewPath = resolveInside(bookDir, book.sources.review_csv);
  const eventsTable = parseCsvTable(sourceText(files, book, "events_csv"));
  const events = rowsAsRecords(eventsTable);
  const rowIndex = indexRows(events, eventIndexKeys).indexOf(eventId);
  if (rowIndex < 0) throw new WriteError("invalid", "找不到要撤销的事件");
  const row = events[rowIndex] as CsvRecord;
  if (!splitTags(row.tags).includes("阅读页改写")) {
    throw new WriteError("invalid", "只有阅读页改写写入的记录可以撤销");
  }
  // 反推当时的编辑范围，把正文改回 before
  const restore = planRestore(chapterById, row, {
    noParagraphId: "该事件没有段落信息，无法撤销",
    noChapter: "事件标注的章节已不存在",
    noParagraph: "事件标注的段落已不存在，无法撤销",
    noSpan: "该事件没有记录区间，无法撤销",
    mismatch: "正文已被改动，无法撤销这条改写",
    empty: "撤销后会删空整段，已取消",
  });
  if (!restore.ok) throw new WriteError(restore.code, restore.message);

  // 删行不能让其余行的 ID 漂移（同 payload 兄弟行的 dup_index 会前移）
  const remaining = events.filter((_, index) => index !== rowIndex);
  const idsBefore = idsFor(events);
  const idsAfter = idsFor(remaining);
  for (let index = 0; index < events.length; index += 1) {
    if (index === rowIndex) continue;
    const target = index < rowIndex ? index : index - 1;
    if (idsBefore[index]?.[0] !== idsAfter[target]?.[0]) {
      throw new WriteError("conflict", "删除这条记录会改变其他事件的 ID，已取消撤销");
    }
  }

  const decisionsTable = parseCsvTable(sourceText(files, book, "review_csv"));
  const decisions = rowsAsRecords(decisionsTable);
  const decisionIndex = indexRows(decisions, decisionIndexKeys).indexOf(eventId);
  if (decisionIndex < 0) throw new WriteError("state", "找不到对应的决策行，请先修复台账");
  decisions.splice(decisionIndex, 1);
  events.splice(rowIndex, 1);

  const rawPath = resolveInside(bookDir, book.sources.main_text);
  const sourceChange = prepareSourceChange(book, chapters, restore.chapterId, restore.paragraphIndex, sourceRawText(files, book, "main_text"), restore.newText);
  const chaptersPath = resolveInside(bookDir, book.sources.chapters_csv);
  const chaptersTable = parseCsvTable(sourceText(files, book, "chapters_csv"));
  const chapterRows = rowsAsRecords(chaptersTable);
  const chapterRow = indexRows(chapterRows, chapterIndexKeys).find(restore.chapterId);
  if (!chapterRow) throw new WriteError("state", "chapters.csv 中找不到该章节");
  chapterRow.content_hash = sourceChange.hash;

  if (!write) {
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
    changedChapters: [restore.chapterId],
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
