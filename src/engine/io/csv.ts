// CSV 读写：UTF-8（可带 BOM）、LF、最小引号策略
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { readText, stripBom } from "./fs.ts";

export interface CsvRowData {
  // 一行记录：缺列的字段值为 null，多出的单元格放在 extra
  values: Record<string, string | null>;
  extra: string[];
}

interface CsvTable {
  fields: string[];
  rows: CsvRowData[];
}

// 按 RFC 4180 解析，返回原始记录（含表头）
export function parseCsv(text: string): string[][] {
  const source = stripBom(text);
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;
  let recordStarted = false;
  let index = 0;

  const pushField = (): void => {
    record.push(field);
    field = "";
  };
  const pushRecord = (): void => {
    pushField();
    records.push(record);
    record = [];
    recordStarted = false;
  };

  while (index < source.length) {
    const char = source[index] as string;
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (char === '"' && field.length === 0) {
      inQuotes = true;
      recordStarted = true;
      index += 1;
      continue;
    }
    if (char === ",") {
      pushField();
      recordStarted = true;
      index += 1;
      continue;
    }
    if (char === "\r" || char === "\n") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      index += 1;
      if (recordStarted || record.length > 0 || field.length > 0) pushRecord();
      else {
        records.push([]);
      }
      continue;
    }
    field += char;
    recordStarted = true;
    index += 1;
  }
  if (inQuotes || recordStarted || record.length > 0 || field.length > 0) pushRecord();
  return records;
}

// 把原始记录按表头映射成行：空行跳过，多余单元格放 extra
export function recordsToTable(records: string[][]): CsvTable {
  const header = records[0] ?? [];
  const fields = [...header];
  const rows: CsvRowData[] = [];
  for (let index = 1; index < records.length; index += 1) {
    const record = records[index] as string[];
    if (record.length === 0) continue;
    const values: Record<string, string | null> = {};
    for (let column = 0; column < fields.length; column += 1) {
      values[fields[column] as string] = record[column] ?? null;
    }
    rows.push({ values, extra: record.slice(fields.length) });
  }
  return { fields, rows };
}

export function readCsvFields(path: string): CsvTable {
  return recordsToTable(parseCsv(readText(path)));
}

// 已读进内存的 CSV 文本直接解析，不再重读文件
export function parseCsvTable(text: string): CsvTable {
  return recordsToTable(parseCsv(text));
}

// 每行只保留字段名到值的映射
export function readCsvValues(path: string): Array<Record<string, string | null>> {
  return readCsvFields(path).rows.map((row) => row.values);
}

// 按表头把行值补齐成字符串记录（缺列补空串）；ops 层的读改写统一走这里
export type CsvRecord = Record<string, string>;

export function emptyCsvRecord(fields: readonly string[]): CsvRecord {
  return Object.fromEntries(fields.map((field) => [field, ""]));
}

export function rowsAsRecords(table: {
  fields: readonly string[];
  rows: ReadonlyArray<{ values: Record<string, string | null> }>;
}): CsvRecord[] {
  return table.rows.map((row) => {
    const result: CsvRecord = {};
    for (const field of table.fields) result[field] = row.values[field] ?? "";
    return result;
  });
}

function readHeader(path: string): string[] {
  const records = parseCsv(readText(path));
  const header = records[0];
  if (!header) throw new Error(`CSV 为空：${basename(path)}`);
  return header;
}

function escapeCsvField(value: string, singleField: boolean): string {
  if (value === "" && singleField) return '""';
  if (value.includes(",") || value.includes('"') || value.includes("\n") || value.includes("\r")) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

// 行尾连续的 null 不写单元格：缺列读进来是 null，写回去仍是缺列，不悄悄补成空串
function formatCsvRecord(fields: readonly string[], row: Readonly<Record<string, string | null>>): string {
  const singleField = fields.length === 1;
  let end = fields.length - 1;
  while (end >= 0 && (row[fields[end] as string] ?? null) === null) end -= 1;
  const cells: string[] = [];
  for (let index = 0; index <= end; index += 1) {
    const field = fields[index] as string;
    const value = row[field];
    if (value === undefined) throw new Error(`CSV 行缺少字段：${field}`);
    cells.push(escapeCsvField(value ?? "", singleField));
  }
  return cells.join(",");
}

function csvHeader(fields: readonly string[]): string {
  return formatCsvRecord(fields, Object.fromEntries(fields.map((field) => [field, field])));
}

function formatCsvRows(fields: readonly string[], rows: ReadonlyArray<Readonly<Record<string, string | null>>>): string {
  return rows.map((row) => formatCsvRecord(fields, row)).join("\n");
}

function formatCsv(fields: readonly string[], rows: ReadonlyArray<Readonly<Record<string, string | null>>>): string {
  const body = formatCsvRows(fields, rows);
  return body ? `${csvHeader(fields)}\n${body}\n` : `${csvHeader(fields)}\n`;
}

// 整表文本：UTF-8 BOM、LF，与 writeCsv 写出的字节一致
export function csvText(fields: readonly string[], rows: ReadonlyArray<Readonly<Record<string, string | null>>>): string {
  return `\uFEFF${formatCsv(fields, rows)}`;
}

// 整表覆写：UTF-8 BOM、LF
export function writeCsv(path: string, fields: readonly string[], rows: ReadonlyArray<Readonly<Record<string, string | null>>>): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, csvText(fields, rows), "utf8");
}

// 追加：文件已存在就不再写表头，避免中途多出一行列名
export function appendCsv(path: string, fields: readonly string[], rows: ReadonlyArray<Readonly<Record<string, string | null>>>): void {
  mkdirSync(dirname(path), { recursive: true });
  const exists = existsSync(path);
  const header = csvHeader(fields);
  const body = formatCsvRows(fields, rows);
  const prefix = exists ? "" : `\uFEFF${header}\n`;
  const content = rows.length > 0 ? `${prefix}${body}\n` : prefix;
  if (exists) appendFileSync(path, content, "utf8");
  else writeFileSync(path, content, "utf8");
}

export function checkCsvFields(path: string, actual: readonly string[], required: readonly string[]): void {
  const missing = required.filter((name) => !actual.includes(name));
  if (missing.length > 0) {
    const listed = missing.map((name) => `'${name}'`).join(", ");
    throw new Error(`${basename(path)} 缺列：[${listed}]`);
  }
}

export function checkHeaders(path: string, required: readonly string[]): void {
  checkCsvFields(path, readHeader(path), required);
}
