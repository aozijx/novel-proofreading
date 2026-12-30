// 校验三表（chapters / events / review_decisions）自身的一致性
// 只管 CSV，不看构建产物：表能过这里，构建才有意义
import { basename, join } from "node:path";
import { readJsonFile } from "../io/json.ts";
import { discoverBooks, resolveInside } from "../shared/paths.ts";
import { dictText, quoteText } from "../shared/display.ts";
import { compareCodePoints, codePointLength } from "../text/unicode.ts";
import { loadVocabulary } from "../ledger/vocabulary.ts";
import { expectPositionals, parseArgs } from "../ops/args.ts";
import {
  chapterRowModel,
  decisionRowModel,
  eventRowModel,
  formatRowIssue,
  loadCsvRows,
} from "./rows.ts";
import type { ChapterRow, DecisionRow, EventRow, RowIssue } from "./rows.ts";

const REFERENCE_STATUSES = new Set(["matched", "also_wrong", "unavailable", "none", "editorial"]);
const ACTIONS = new Set(["replace", "delete", "insert", "retain"]);
const STATUSES = new Set(["pending", "approved", "rejected", "needs_author", "false_positive", "retained"]);
const EXEC_STATUSES = new Set(["not_applied", "applied", "verified", "failed", "rolled_back"]);
const EXEC_RULES = new Map<string, Set<string>>([
  ["approved", EXEC_STATUSES],
  ["verified", EXEC_STATUSES],
  ["retained", new Set(["not_applied"])],
  ["pending", new Set(["not_applied"])],
  ["rejected", new Set(["not_applied"])],
  ["needs_author", new Set(["not_applied"])],
  ["false_positive", new Set(["not_applied"])],
]);

// 词表自身先自洽：每个二级分类有且只有一个在册的一级归属
export function checkRegistry(): string[] {
  const { primaries, secondaries, parents } = loadVocabulary();
  const errors: string[] = [];
  for (const code of [...secondaries].toSorted(compareCodePoints)) {
    const parent = parents[code];
    if (!parent) {
      errors.push(`category_map.json: 二级分类 ${code} 没有一级归属`);
    } else if (!primaries.has(parent)) {
      errors.push(`category_map.json: 二级分类 ${code} 归属 ${quoteText(parent)} 不在一级词表`);
    }
  }
  for (const code of Object.keys(parents).filter((key) => !secondaries.has(key)).toSorted(compareCodePoints)) {
    errors.push(`category_map.json: 归属表里的 ${code} 不在二级词表`);
  }
  return errors;
}

interface LoadedTables {
  chapters: ChapterRow[];
  events: EventRow[];
  decisions: DecisionRow[];
}

// 按 book.json 声明的三表路径读取，不假设固定文件名
function loadTableRows(bookDir: string): { tables: LoadedTables; issues: string[] } {
  const book = readJsonFile<{ sources: Record<string, string> }>(join(bookDir, "book.json"));
  const sources = book.sources;
  const chapters = loadCsvRows(resolveInside(bookDir, sources.chapters_csv as string), chapterRowModel, "chapters.csv");
  const events = loadCsvRows(resolveInside(bookDir, sources.events_csv as string), eventRowModel, "events.csv");
  const decisions = loadCsvRows(resolveInside(bookDir, sources.review_csv as string), decisionRowModel, "review_decisions.csv");
  const issues: RowIssue[] = [...chapters.issues, ...events.issues, ...decisions.issues];
  return {
    tables: { chapters: chapters.rows, events: events.rows, decisions: decisions.rows },
    issues: issues.map((issue) => formatRowIssue(issue)),
  };
}

// 读取已经通过结构校验的三表
function loadTables(bookDir: string): LoadedTables {
  const { tables, issues } = loadTableRows(bookDir);
  if (issues.length > 0) throw new Error(issues.join("\n"));
  return tables;
}

export function checkBook(bookDir: string): string[] {
  const errors: string[] = [];
  const { primaries: CATEGORY_CODES, secondaries: SUBCATEGORY_CODES, parents: PARENTS } = loadVocabulary();
  const { tables, issues: structureErrors } = loadTableRows(bookDir);
  errors.push(...structureErrors);
  const { chapters, events, decisions } = tables;

  const chapterIds: string[] = [];
  for (let index = 0; index < chapters.length; index += 1) {
    const row = chapters[index] as ChapterRow;
    const order = index + 1;
    const chapterId = row.chapter_id;
    if (chapterIds.includes(chapterId)) {
      errors.push(`chapters.csv 第 ${order} 行 chapter_id 重复：${chapterId}`);
    }
    chapterIds.push(chapterId);
    if (!chapterId.startsWith("ch_") || codePointLength(chapterId) !== 11) {
      errors.push(`chapters.csv ${chapterId}: chapter_id 应形如 ch_xxxxxxxx`);
    }
    if (row.chapter_no !== order) {
      errors.push(`chapters.csv ${chapterId}: chapter_no 应为 ${order}，实际 ${quoteText(row.chapter_no)}`);
    }
    if (!row.volume_id.startsWith("vol")) {
      errors.push(`chapters.csv ${chapterId}: volume_id 非法 ${row.volume_id}`);
    }
    if (row.content_hash.length !== 64) {
      errors.push(`chapters.csv ${chapterId}: content_hash 不是 sha256`);
    }
  }

  const knownChapters = new Set(chapterIds);
  const eventIds: string[] = [];
  for (let index = 0; index < events.length; index += 1) {
    const row = events[index] as EventRow;
    const order = index + 2;
    const eventId = row.event_id;
    if (eventIds.includes(eventId)) {
      errors.push(`events.csv 第 ${order} 行 event_id 重复：${eventId}`);
    }
    eventIds.push(eventId);
    if (row.chapter_id && !knownChapters.has(row.chapter_id)) {
      errors.push(`events.csv ${eventId}: chapter_id 不存在 ${row.chapter_id}`);
    }
    if (row.paragraph_id && !row.paragraph_id.startsWith(`${row.chapter_id}-p`)) {
      errors.push(`events.csv ${eventId}: paragraph_id 与 chapter_id 不匹配`);
    }
    if (!CATEGORY_CODES.has(row.category)) {
      errors.push(`events.csv ${eventId}: category ${quoteText(row.category)} 未登记，请先加到 src/engine/ledger/category_map.json`);
    }
    if (row.subcategory && !SUBCATEGORY_CODES.has(row.subcategory)) {
      errors.push(`events.csv ${eventId}: subcategory ${quoteText(row.subcategory)} 未登记，请先加到 src/engine/ledger/category_map.json`);
    } else if (row.subcategory && row.category !== PARENTS[row.subcategory]) {
      errors.push(
        `events.csv ${eventId}: subcategory ${quoteText(row.subcategory)} 归属 ` +
          `${quoteText(PARENTS[row.subcategory])}，不能挂在 category ${quoteText(row.category)} 下`,
      );
    }
    if (!REFERENCE_STATUSES.has(row.reference_status)) {
      errors.push(`events.csv ${eventId}: reference_status 不在词表 ${quoteText(row.reference_status)}`);
    }
    if (!ACTIONS.has(row.action)) {
      errors.push(`events.csv ${eventId}: action 不在词表 ${quoteText(row.action)}`);
    }
    const hasSpan = row.start_offset !== null || row.end_offset !== null;
    if (hasSpan) {
      if (row.start_offset !== null && row.end_offset !== null && row.start_offset >= row.end_offset) {
        errors.push(`events.csv ${eventId}: start_offset 必须小于 end_offset`);
      }
      if (!row.anchor_text) {
        errors.push(`events.csv ${eventId}: 有偏移量却没有 anchor_text`);
      }
    }
    if (row.reference_text && row.reference_note) {
      errors.push(`events.csv ${eventId}: reference_text 与 reference_note 互斥`);
    }
  }

  const eventIdSet = new Set(eventIds);
  const seen = new Set<string>();
  for (let index = 0; index < decisions.length; index += 1) {
    const row = decisions[index] as DecisionRow;
    const order = index + 2;
    const eventId = row.event_id;
    if (seen.has(eventId)) {
      errors.push(`review_decisions.csv 第 ${order} 行重复决策：${eventId}`);
    }
    seen.add(eventId);
    if (!eventIdSet.has(eventId)) {
      errors.push(`review_decisions.csv ${eventId}: 找不到对应事件`);
    }
    if (!STATUSES.has(row.status)) {
      errors.push(`review_decisions.csv ${eventId}: status 不在词表 ${quoteText(row.status)}`);
    }
    if (!EXEC_STATUSES.has(row.execution_status)) {
      errors.push(`review_decisions.csv ${eventId}: execution_status 不在词表 ${quoteText(row.execution_status)}`);
    }
    if (!(EXEC_RULES.get(row.status) ?? EXEC_STATUSES).has(row.execution_status)) {
      errors.push(`review_decisions.csv ${eventId}: ${row.status} 不应出现 ${row.execution_status}`);
    }
    if (row.final_text && row.status !== "approved") {
      errors.push(`review_decisions.csv ${eventId}: 只有 approved 才该有 final_text`);
    }
  }

  const missing = [...eventIdSet].filter((eventId) => !seen.has(eventId));
  if (missing.length > 0) {
    const sample = missing.toSorted(compareCodePoints).slice(0, 3).map((eventId) => quoteText(eventId)).join(", ");
    errors.push(`有 ${missing.length} 条事件没有决策，例如 [${sample}]`);
  }
  return errors;
}

const USAGE = "用法：node src/engine/cli/main.ts check tables";

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, []);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  expectPositionals(parsed, 0, 0, USAGE);
  const registryErrors = checkRegistry();
  if (registryErrors.length > 0) {
    console.log(`[失败] category_map.json：${registryErrors.length} 项`);
    for (const error of registryErrors.slice(0, 30)) console.log(`  - ${error}`);
    return 1;
  }
  let total = 0;
  for (const bookDir of discoverBooks()) {
    const errors = checkBook(bookDir);
    const name = basename(bookDir);
    if (errors.length > 0) {
      total += errors.length;
      console.log(`[失败] ${name}：${errors.length} 项`);
      for (const error of errors.slice(0, 30)) console.log(`  - ${error}`);
      continue;
    }
    const { chapters, events, decisions } = loadTables(bookDir);
    const countBy = (values: string[]): Array<[string, number]> => {
      const counts = new Map<string, number>();
      for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
      return [...counts.entries()].toSorted(([left], [right]) => compareCodePoints(left, right));
    };
    console.log(
      `[通过] ${name}：chapters=${chapters.length}，events=${events.length}，decisions=${decisions.length}，` +
        `by_status=${dictText(countBy(decisions.map((row) => row.status)))}，` +
        `by_execution=${dictText(countBy(decisions.map((row) => row.execution_status)))}`,
    );
  }
  return total > 0 ? 1 : 0;
}
