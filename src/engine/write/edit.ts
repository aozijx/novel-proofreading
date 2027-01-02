// 正文写入与既有记录更新：校验、最小改动核定位、写回正文与三表并重建
import { WriteError } from "../common/error.ts";
import { emptyCsvRecord } from "../io/csv.ts";
import { decisionIndexKeys, eventIndexKeys, splitTags } from "../ledger/rows.ts";
import { indexRows } from "../ledger/row-index.ts";
import { changeCore, locateSegment } from "../../../contracts/write.ts";
import { codePointArray, codePointLength, countCodePoints, stripUnicodeSpace } from "../text/unicode.ts";
import { idsFor } from "../ledger/event-ids.ts";
import { parseTextChange, parseEventUpdate } from "./input.ts";
import { statsOf, writeAndRebuild } from "./transaction.ts";
import { trimAscii, normalizeSentence, defaultDescription, deletionWindow } from "./text.ts";
import { nowIsoUtcSeconds } from "../common/time.ts";
import {
  existingSpans,
  isLandedStatus,
  loadLedgerTable,
  loadVolumeShard,
  loadWriteContext,
  overlapsCore,
  prepareSourceEdit,
  validateCategory,
  writeSettings,
  writeSourceEdit,
} from "./context.ts";
import type { Span, WriteContext, WriteTextOptions } from "./context.ts";
import type { CsvRecord } from "../io/csv.ts";
import type { ChangeCore, TextChange, WriteResult } from "../../../contracts/write.ts";

interface ChangeAnchor {
  anchor: string;
  span: [number, number];
  occurrence: number;
}

// 按改动核在新正文里的位置取定位锚点与区间；纯删字取删除点到句末的窗口
function locateChange(chars: readonly string[], text: string, coreStart: number, core: ChangeCore): ChangeAnchor {
  let anchor: string;
  let span: [number, number];
  if (core.afterCore) {
    anchor = core.afterCore;
    span = [coreStart, coreStart + codePointLength(anchor)];
    if (span[1] > chars.length) throw new WriteError("invalid", "改写范围越界");
  } else {
    const window = deletionWindow(chars, coreStart);
    if (window === null) throw new WriteError("invalid", "暂不支持删除段尾文字");
    anchor = window;
    span = [coreStart, coreStart + codePointLength(window)];
    if (text.includes(core.beforeCore)) throw new WriteError("conflict", "被删文字在本段其他位置仍出现，无法按纯删字登记");
  }
  const occurrence = countCodePoints(chars.slice(0, span[0]), codePointArray(anchor)) + 1;
  return { anchor, span, occurrence };
}

export async function writeText(
  bookDir: string,
  input: TextChange,
  options: WriteTextOptions = {},
): Promise<WriteResult> {
  const ctx = loadWriteContext(bookDir, writeSettings(options).outDir);
  try {
    return await applyTextChange(bookDir, ctx, input, options);
  } finally {
    ctx.close();
  }
}

async function applyTextChange(
  bookDir: string,
  ctx: WriteContext,
  input: TextChange,
  options: WriteTextOptions,
): Promise<WriteResult> {
  const edit = parseTextChange(input);
  const { write, outDir, updateCatalog } = writeSettings(options);

  const { book, files, ledger, chapters, chapterById, dataDir, currentIndex } = ctx;
  const chapter = chapterById.get(edit.chapter_id);
  if (!chapter) throw new WriteError("invalid", "找不到要编辑的章节");
  const paragraphIndex = chapter.paragraphs.findIndex((item) => item.pid === edit.paragraph_id);
  if (paragraphIndex < 0) throw new WriteError("invalid", "找不到要编辑的段落");
  const paragraph = chapter.paragraphs[paragraphIndex] as { pid: string; text: string; source_line: number };

  // 当前构建数据必须与源一致，否则前后统计与重叠判断都不可信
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

  validateCategory(edit.category, edit.subcategory);

  const core = changeCore(edit.before, edit.after);
  if (!core.beforeCore && !core.afterCore) throw new WriteError("invalid", "改写前后没有变化");
  const newChars = codePointArray(newText);
  const { anchor, span, occurrence } = locateChange(newChars, newText, edit.start + core.prefixLength, core);

  const volume = loadVolumeShard(dataDir, currentIndex, chapter.id);
  const oldCoreStart = edit.start + core.prefixLength;
  const oldCoreEnd = oldCoreStart + codePointLength(core.beforeCore);
  if (overlapsCore(existingSpans(volume, paragraph.pid), oldCoreStart, oldCoreEnd)) {
    throw new WriteError("conflict", "选区与既有校对记录重叠，请先处理已有记录或缩小范围");
  }

  const { table: eventsTable, rows: events } = loadLedgerTable(ledger, "events");
  const newRow = emptyCsvRecord(eventsTable.fields);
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
  newRow.reference_status = "editorial";
  newRow.rule_source = "editorial";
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

  const { table: decisionsTable, rows: decisions } = loadLedgerTable(ledger, "decisions");
  const newDecision = emptyCsvRecord(decisionsTable.fields);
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

  const sourceEdit = prepareSourceEdit(bookDir, book, files, ledger, chapters, chapter.id, paragraphIndex, newText);
  if (!write) {
    ledger.rollback();
    return { applied: 0, eventId, decisionId, dataVersion: currentIndex.data_version, stats: statsOf(currentIndex) };
  }

  const result = await writeAndRebuild({
    book,
    op: "text",
    target: { event_id: eventId, chapter_id: chapter.id, paragraph_id: paragraph.pid },
    rawPath: sourceEdit.rawPath,
    dataDir, outDir, bookDir, currentIndex, updateCatalog,
    changedChapters: [chapter.id],
    conflictMessage: "此改动会使既有校对记录无法定位或产生冲突，已取消写入。",
    ledger,
    write: (session) => {
      writeSourceEdit(session, sourceEdit);
      session.replaceTable("events", eventsTable.fields, events);
      session.replaceTable("decisions", decisionsTable.fields, decisions);
    },
  });
  return { applied: 1, eventId, decisionId, ...result };
}

// 替换一条既有校对记录：改正文字与分类说明就地更新，正文按这条记录原来的落点跟着换字，
// 不新增事件行，也不改这条记录的 event_id 与决策行归属。
export async function updateEvent(
  bookDir: string,
  input: unknown,
  options: WriteTextOptions = {},
): Promise<WriteResult> {
  const ctx = loadWriteContext(bookDir, writeSettings(options).outDir);
  try {
    return await applyEventUpdate(bookDir, ctx, input, options);
  } finally {
    ctx.close();
  }
}

async function applyEventUpdate(
  bookDir: string,
  ctx: WriteContext,
  input: unknown,
  options: WriteTextOptions,
): Promise<WriteResult> {
  const edit = parseEventUpdate(input);
  const { write, outDir, updateCatalog } = writeSettings(options);

  const { book, files, ledger, chapters, chapterById, dataDir, currentIndex } = ctx;

  const { table: eventsTable, rows: events } = loadLedgerTable(ledger, "events");
  const rowIndex = indexRows(events, eventIndexKeys).indexOf(edit.event_id);
  if (rowIndex < 0) throw new WriteError("invalid", "找不到要改的记录");
  const row = events[rowIndex] as CsvRecord;
  if (splitTags(row.tags).includes("阅读页改写")) {
    throw new WriteError("invalid", "这条是阅读页改写，只能撤销，不能直接改");
  }
  const startOffset = Number(row.start_offset);
  const endOffset = Number(row.end_offset);
  if (!Number.isInteger(startOffset) || !Number.isInteger(endOffset)) {
    throw new WriteError("invalid", "这条记录没有定位到正文，改不了");
  }
  const chapterId = row.chapter_id ?? "";
  const paragraphId = row.paragraph_id ?? "";
  const chapter = chapterById.get(chapterId);
  if (!chapter) throw new WriteError("state", "这条记录标注的章节已不存在");
  const paragraphIndex = chapter.paragraphs.findIndex((item) => item.pid === paragraphId);
  if (paragraphIndex < 0) throw new WriteError("invalid", "这条记录标注的段落已不存在");
  const paragraph = chapter.paragraphs[paragraphIndex] as { pid: string; text: string; source_line: number };

  validateCategory(edit.category, edit.subcategory);

  const { table: decisionsTable, rows: decisions } = loadLedgerTable(ledger, "decisions");
  const decisionIndex = indexRows(decisions, decisionIndexKeys).indexOf(edit.event_id);
  if (decisionIndex < 0) throw new WriteError("state", "找不到这条记录对应的审阅状态，请先修复台账");
  const decision = decisions[decisionIndex] as CsvRecord;

  const oldBefore = row.before_text ?? "";
  const oldAfter = row.after_text ?? "";
  const oldCore = changeCore(oldBefore, oldAfter);
  const newCore = changeCore(oldBefore, edit.after);
  const textChanged = edit.after !== oldAfter;
  if (textChanged) {
    if (edit.after.includes("\n") || edit.after.includes("\r")) {
      throw new WriteError("invalid", "改写内容不能包含换行");
    }
    if (!newCore.beforeCore && !newCore.afterCore) throw new WriteError("invalid", "改写前后没有变化");
  }

  const landed = isLandedStatus(decision.execution_status);
  let newBody: string | null = null;

  if (textChanged) {
    const chars = codePointArray(paragraph.text);
    const oldSegment = landed ? oldAfter : oldBefore;
    if (!oldSegment) {
      throw new WriteError("conflict", landed ? "这条记录是删字，改不了；先删掉这条再改写" : "这条记录没有改前文字，改不了");
    }
    const segment = locateSegment(chars, oldSegment, startOffset, oldCore.prefixLength);
    if (!segment) throw new WriteError("conflict", "正文里这一处已经和记录对不上，改不了");

    const afterChars = codePointArray(edit.after);
    const bodyChars = [...chars.slice(0, segment.start), ...afterChars, ...chars.slice(segment.end)];
    newBody = bodyChars.join("");
    if (stripUnicodeSpace(newBody) === "") throw new WriteError("invalid", "不能删掉整段文字");

    const { anchor, span, occurrence } = locateChange(bodyChars, newBody, segment.start + newCore.prefixLength, newCore);

    const volume = loadVolumeShard(dataDir, currentIndex, chapterId);
    const delta = bodyChars.length - chars.length;
    const adjusted: Span[] = [];
    for (const other of existingSpans(volume, paragraph.pid, edit.event_id)) {
      if (other.end <= segment.start) adjusted.push(other);
      else if (other.start >= segment.end) {
        adjusted.push({ start: other.start + delta, end: other.end + delta });
      } else {
        throw new WriteError("conflict", "这条记录旁边还有别的记录，改它会让那一条对不上，先处理相邻记录");
      }
    }
    if (overlapsCore(adjusted, span[0], span[1])) {
      throw new WriteError("conflict", "新的改正会和同段其他记录重叠，请先处理相邻记录");
    }

    row.after_text = edit.after;
    row.anchor_text = anchor;
    row.start_offset = String(span[0]);
    row.end_offset = String(span[1]);
    row.occurrence = String(occurrence);
    if ((row.action ?? "") === "retain") row.action = oldBefore ? "replace" : "insert";
    if (!landed) {
      const now = nowIsoUtcSeconds();
      decision.status = "approved";
      decision.execution_status = "applied";
      decision.action_override = "";
      decision.final_text = "";
      decision.decided_at = now;
      decision.applied_at = now;
    }
  }

  row.category = edit.category;
  row.subcategory = edit.subcategory;
  row.description = normalizeSentence(edit.description)
    || defaultDescription(newCore.beforeCore || newCore.afterCore ? newCore : oldCore);
  row.reason = trimAscii(edit.reason).replace(/\s*\n\s*/g, " ") || (row.reason ?? "") || "本地自判";

  const decisionId = decision.decision_id ?? "";
  if (!write) {
    ledger.rollback();
    return { applied: 0, eventId: edit.event_id, decisionId, dataVersion: currentIndex.data_version, stats: statsOf(currentIndex) };
  }

  const sourceEdit = textChanged && newBody !== null
    ? prepareSourceEdit(bookDir, book, files, ledger, chapters, chapterId, paragraphIndex, newBody)
    : null;
  const result = await writeAndRebuild({
    book,
    op: "update-event",
    target: { event_id: edit.event_id, chapter_id: chapterId },
    rawPath: sourceEdit === null ? null : sourceEdit.rawPath,
    dataDir, outDir, bookDir, currentIndex, updateCatalog,
    changedChapters: [chapterId],
    conflictMessage: "这次改动会使既有校对记录无法定位或产生冲突，已取消写入。",
    ledger,
    write: (session) => {
      if (sourceEdit) writeSourceEdit(session, sourceEdit);
      session.replaceTable("events", eventsTable.fields, events);
      session.replaceTable("decisions", decisionsTable.fields, decisions);
    },
  });
  return { applied: 1, eventId: edit.event_id, decisionId, ...result };
}
