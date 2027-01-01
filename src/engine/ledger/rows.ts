// ledger/review CSV 的轻量行模型：字段与表头、台账规则保持一致
import { readCsvFields } from "../io/csv.ts";
import { quoteText } from "../common/display.ts";
import { stripUnicodeSpace } from "../text/unicode.ts";
import { REQUIRED_FIELDS } from "../common/constants/index.ts";
import type { CsvRowData } from "../io/csv.ts";

export type RawCsvRow = Record<string, string | null | undefined>;

// 标签按 ASCII 分号拆分去重
export function splitTags(value: string | null | undefined): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(";")
        .map((tag) => stripUnicodeSpace(tag))
        .filter((tag) => tag !== ""),
    ),
  ];
}

export interface RowIssue {
  table: string;
  row: number | null;
  field: string | null;
  message: string;
}

export interface ChapterRow {
  chapter_id: string;
  volume_id: string;
  chapter_no: number | null;
  title: string;
  content_hash: string;
}

export interface EventRow {
  event_id: string;
  chapter_id: string;
  paragraph_id: string;
  category: string;
  subcategory: string;
  tags: string;
  action: string;
  before_text: string;
  after_text: string;
  description: string;
  reason: string;
  anchor_text: string;
  start_offset: number | null;
  end_offset: number | null;
  occurrence: number | null;
  reference_text: string;
  reference_source: string;
  reference_note: string;
  reference_status: string;
  rule_source: string;
  risk_level: string;
  visibility: string;
  target_platform: string;
  change_origin: string;
}

export interface DecisionRow {
  decision_id: string;
  event_id: string;
  status: string;
  action_override: string;
  final_text: string;
  reviewer: string;
  decided_at: string;
  note: string;
  priority: string;
  execution_status: string;
  applied_at: string;
}

export function formatRowIssue(issue: RowIssue): string {
  let location = issue.table;
  if (issue.row !== null) location += ` 第 ${issue.row} 行`;
  if (issue.field !== null) location += ` ${issue.field}`;
  return `${location}：${issue.message}`;
}

interface RowReader {
  table: string;
  rowNumber: number;
  issues: RowIssue[];
}

function readValue(raw: CsvRowData, field: string, reader: RowReader): string {
  if (!Object.hasOwn(raw.values, field) || raw.values[field] === null) {
    reader.issues.push({ table: reader.table, row: reader.rowNumber, field, message: "缺少值" });
    return "";
  }
  return raw.values[field] ?? "";
}

function readOptionalInt(raw: CsvRowData, field: string, reader: RowReader): number | null {
  const value = readValue(raw, field, reader);
  if (!value) return null;
  if (!/^[+-]?\d+$/.test(value.trim())) {
    reader.issues.push({
      table: reader.table,
      row: reader.rowNumber,
      field,
      message: `必须是整数，实际为 ${quoteText(value)}`,
    });
    return null;
  }
  return Number.parseInt(value.trim(), 10);
}

interface RowParseResult<T> {
  row: T;
  issues: RowIssue[];
}

function rowAccess(raw: CsvRowData, table: string, rowNumber: number) {
  const reader: RowReader = { table, rowNumber, issues: [] };
  return {
    reader,
    value: (field: string): string => readValue(raw, field, reader),
    optionalInt: (field: string): number | null => readOptionalInt(raw, field, reader),
  };
}

function parseChapterRow(raw: CsvRowData, table: string, rowNumber: number): RowParseResult<ChapterRow> {
  const { reader, value, optionalInt } = rowAccess(raw, table, rowNumber);
  const row: ChapterRow = {
    chapter_id: value("chapter_id"),
    volume_id: value("volume_id"),
    chapter_no: optionalInt("chapter_no"),
    title: value("title"),
    content_hash: value("content_hash"),
  };
  return { row, issues: reader.issues };
}

function parseEventRow(raw: CsvRowData, table: string, rowNumber: number): RowParseResult<EventRow> {
  const { reader, value, optionalInt } = rowAccess(raw, table, rowNumber);
  const row: EventRow = {
    event_id: value("event_id"),
    chapter_id: value("chapter_id"),
    paragraph_id: value("paragraph_id"),
    category: value("category"),
    subcategory: value("subcategory"),
    tags: value("tags"),
    action: value("action"),
    before_text: value("before_text"),
    after_text: value("after_text"),
    description: value("description"),
    reason: value("reason"),
    anchor_text: value("anchor_text"),
    start_offset: optionalInt("start_offset"),
    end_offset: optionalInt("end_offset"),
    occurrence: optionalInt("occurrence"),
    reference_text: value("reference_text"),
    reference_source: value("reference_source"),
    reference_note: value("reference_note"),
    reference_status: value("reference_status"),
    rule_source: value("rule_source"),
    risk_level: value("risk_level"),
    visibility: value("visibility"),
    target_platform: value("target_platform"),
    change_origin: value("change_origin"),
  };
  return { row, issues: reader.issues };
}

function parseDecisionRow(raw: CsvRowData, table: string, rowNumber: number): RowParseResult<DecisionRow> {
  const { reader, value } = rowAccess(raw, table, rowNumber);
  const row: DecisionRow = {
    decision_id: value("decision_id"),
    event_id: value("event_id"),
    status: value("status"),
    action_override: value("action_override"),
    final_text: value("final_text"),
    reviewer: value("reviewer"),
    decided_at: value("decided_at"),
    note: value("note"),
    priority: value("priority"),
    execution_status: value("execution_status"),
    applied_at: value("applied_at"),
  };
  return { row, issues: reader.issues };
}

interface RowModel<T> {
  fields: readonly string[];
  parse(raw: CsvRowData, table: string, rowNumber: number): RowParseResult<T>;
}

export const chapterRowModel: RowModel<ChapterRow> = { fields: REQUIRED_FIELDS.chapters, parse: parseChapterRow };
export const eventRowModel: RowModel<EventRow> = { fields: REQUIRED_FIELDS.events, parse: parseEventRow };
export const decisionRowModel: RowModel<DecisionRow> = { fields: REQUIRED_FIELDS.decisions, parse: parseDecisionRow };

// 三表建索引的键：章节按 chapter_id，事件按 event_id 且按 chapter_id 分章，决策按 event_id 对齐事件
export const chapterIndexKeys = { id: "chapter_id" } as const;
export const eventIndexKeys = { id: "event_id", group: "chapter_id" } as const;
export const decisionIndexKeys = { id: "event_id" } as const;

// 读取并解析一张表；允许新增列，但不允许缺少模型需要的列
export function loadCsvRows<T>(path: string, model: RowModel<T>, table: string): { rows: T[]; issues: RowIssue[] } {
  const { fields, rows } = readCsvFields(path);
  const issues: RowIssue[] = [];
  const missing = model.fields.filter((field) => !fields.includes(field));
  for (const field of missing) {
    issues.push({ table, row: null, field, message: "缺少列" });
  }
  if (missing.length > 0) return { rows: [], issues };

  const parsed: T[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const raw = rows[index] as CsvRowData;
    const rowNumber = index + 2;
    if (raw.extra.length > 0) {
      issues.push({ table, row: rowNumber, field: null, message: "存在多余的单元格" });
    }
    const result = model.parse(raw, table, rowNumber);
    parsed.push(result.row);
    issues.push(...result.issues);
  }
  return { rows: parsed, issues };
}
