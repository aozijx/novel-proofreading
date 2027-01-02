// 正文还原与记录删除：撤销阅读页改写、删除记录并在需要时把正文改回原文后重建
import { WriteError } from "../common/error.ts";
import { decisionIndexKeys, eventIndexKeys, splitTags } from "../ledger/rows.ts";
import { indexRows } from "../ledger/row-index.ts";
import { changeCore, locateSegment } from "../../../contracts/write.ts";
import { codePointArray, stripUnicodeSpace } from "../text/unicode.ts";
import { idsFor } from "../ledger/event-ids.ts";
import { parseEventIdInput } from "./input.ts";
import { statsOf, writeAndRebuild } from "./transaction.ts";
import {
  isLandedStatus,
  loadLedgerTable,
  loadWriteContext,
  prepareSourceEdit,
  writeSettings,
  writeSourceEdit,
} from "./context.ts";
import type { WriteContext, WriteTextOptions } from "./context.ts";
import type { CsvRecord } from "../io/csv.ts";
import type { ParsedChapter } from "../text/parse.ts";
import type { WriteStats } from "../../../contracts/write.ts";

// 删行不能让其余行的 ID 漂移（同 payload 兄弟行的 dup_index 会前移）
function removeRowStable(events: readonly CsvRecord[], rowIndex: number, message: string): CsvRecord[] {
  const remaining = events.filter((_, index) => index !== rowIndex);
  const idsBefore = idsFor(events);
  const idsAfter = idsFor(remaining);
  for (let index = 0; index < events.length; index += 1) {
    if (index === rowIndex) continue;
    const target = index < rowIndex ? index : index - 1;
    if (idsBefore[index]?.[0] !== idsAfter[target]?.[0]) throw new WriteError("conflict", message);
  }
  return remaining;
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
  chapterById: Map<string, ParsedChapter>,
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
  const segment = locateSegment(chars, after, spanStart, core.prefixLength);
  if (!segment) return { ok: false, code: "stale", message: messages.mismatch };
  const newText = chars.slice(0, segment.start).join("") + before + chars.slice(segment.end).join("");
  if (stripUnicodeSpace(newText) === "") return { ok: false, code: "invalid", message: messages.empty };
  return { ok: true, chapterId, paragraphIndex, newText };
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
  options: WriteTextOptions = {},
): Promise<DeleteEventResult> {
  const ctx = loadWriteContext(bookDir, writeSettings(options).outDir);
  try {
    return await applyDeleteEvent(bookDir, ctx, input, options);
  } finally {
    ctx.close();
  }
}

async function applyDeleteEvent(
  bookDir: string,
  ctx: WriteContext,
  input: unknown,
  options: WriteTextOptions,
): Promise<DeleteEventResult> {
  const { eventId } = parseEventIdInput(input);
  const { write, outDir, updateCatalog } = writeSettings(options);

  const { book, files, ledger, chapters, chapterById, dataDir, currentIndex } = ctx;
  const { table: eventsTable, rows: events } = loadLedgerTable(ledger, "events");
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

  const { table: decisionsTable, rows: decisions } = loadLedgerTable(ledger, "decisions");
  const decision = indexRows(decisions, decisionIndexKeys).find(eventId);
  if (!decision) throw new WriteError("state", "找不到这条记录对应的审阅状态，请先修复台账");
  const landed = isLandedStatus(decision.execution_status);

  const plan = landed ? planRestore(chapterById, row, DROP_MESSAGES) : null;
  const restore = plan !== null && plan.ok ? plan : null;

  const remaining = removeRowStable(events, rowIndex, "删除这条记录会改变其他事件的 ID，已取消删除");

  const kept = decisions.filter((item) => item.event_id !== eventId);

  if (!write) {
    ledger.rollback();
    return {
      applied: 0,
      eventId,
      dataVersion: currentIndex.data_version,
      stats: statsOf(currentIndex),
      restoredText: false,
      restorePlanned: restore !== null,
    };
  }

  if (!restore) {
    // 正文没落地（或已经对不上），只删两行；重建校验兜住「删完让别的记录失去依据」
    const result = await writeAndRebuild({
      book,
      op: "delete-event",
      target: { event_id: eventId },
      rawPath: null,
      dataDir, outDir, bookDir, currentIndex, updateCatalog,
      changedChapters: row.chapter_id !== undefined && chapterById.has(row.chapter_id) ? [row.chapter_id] : [],
      conflictMessage: "删除这条记录会让其他校对记录失去依据，已取消删除",
      ledger,
      write: (session) => {
        session.replaceTable("events", eventsTable.fields, remaining);
        session.replaceTable("decisions", decisionsTable.fields, kept);
      },
    });
    return { applied: 1, eventId, dataVersion: result.dataVersion, stats: result.stats, restoredText: false, restorePlanned: false };
  }

  const sourceEdit = prepareSourceEdit(
    bookDir, book, files, ledger, chapters, restore.chapterId, restore.paragraphIndex, restore.newText,
  );
  const result = await writeAndRebuild({
    book,
    op: "delete-event",
    target: { event_id: eventId, chapter_id: restore.chapterId },
    rawPath: sourceEdit.rawPath,
    dataDir, outDir, bookDir, currentIndex, updateCatalog,
    changedChapters: [restore.chapterId],
    conflictMessage: "改回原文后既有校对记录无法定位或产生冲突，已取消删除",
    ledger,
    write: (session) => {
      writeSourceEdit(session, sourceEdit);
      session.replaceTable("events", eventsTable.fields, remaining);
      session.replaceTable("decisions", decisionsTable.fields, kept);
    },
  });
  return { applied: 1, eventId, dataVersion: result.dataVersion, stats: result.stats, restoredText: true, restorePlanned: true };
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
  options: WriteTextOptions = {},
): Promise<RestoreTextResult> {
  const ctx = loadWriteContext(bookDir, writeSettings(options).outDir);
  try {
    return await applyRestoreText(bookDir, ctx, input, options);
  } finally {
    ctx.close();
  }
}

async function applyRestoreText(
  bookDir: string,
  ctx: WriteContext,
  input: unknown,
  options: WriteTextOptions,
): Promise<RestoreTextResult> {
  const { eventId } = parseEventIdInput(input);
  const { write, outDir, updateCatalog } = writeSettings(options);

  const { book, files, ledger, chapters, chapterById, dataDir, currentIndex } = ctx;

  const { table: eventsTable, rows: events } = loadLedgerTable(ledger, "events");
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

  const remaining = removeRowStable(events, rowIndex, "删除这条记录会改变其他事件的 ID，已取消撤销");

  const { table: decisionsTable, rows: decisions } = loadLedgerTable(ledger, "decisions");
  const decisionIndex = indexRows(decisions, decisionIndexKeys).indexOf(eventId);
  if (decisionIndex < 0) throw new WriteError("state", "找不到对应的决策行，请先修复台账");
  decisions.splice(decisionIndex, 1);

  const sourceEdit = prepareSourceEdit(
    bookDir, book, files, ledger, chapters, restore.chapterId, restore.paragraphIndex, restore.newText,
  );
  if (!write) {
    ledger.rollback();
    return { applied: 0, eventId, dataVersion: currentIndex.data_version, stats: statsOf(currentIndex) };
  }

  const result = await writeAndRebuild({
    book,
    op: "restore-text",
    target: { event_id: eventId, chapter_id: restore.chapterId },
    rawPath: sourceEdit.rawPath,
    dataDir, outDir, bookDir, currentIndex, updateCatalog,
    changedChapters: [restore.chapterId],
    conflictMessage: "撤销后既有校对记录无法定位或产生冲突，已取消。",
    ledger,
    write: (session) => {
      writeSourceEdit(session, sourceEdit);
      session.replaceTable("events", eventsTable.fields, remaining);
      session.replaceTable("decisions", decisionsTable.fields, decisions);
    },
  });
  return { applied: 1, eventId, ...result };
}
