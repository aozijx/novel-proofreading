// book.json / 事件对象的运行时校验：schema 仍由 engine/schemas/*.json 单一维护
import { join } from "node:path";
import { readJsonFile } from "../io/json.ts";
import { SCHEMA_DIR } from "../shared/paths.ts";
import { formatSchemaPath, validateSchema } from "./json-schema.ts";
import type { SchemaIssue } from "./json-schema.ts";
import type { BookConfig } from "../shared/contracts/index.ts";

let bookSchema: unknown;
let eventSchema: unknown;

export function validateBookConfig(book: unknown): SchemaIssue[] {
  bookSchema ??= readJsonFile<unknown>(join(SCHEMA_DIR, "book.schema.json"));
  return validateSchema(bookSchema, book);
}

export function validateEventObject(event: unknown): SchemaIssue[] {
  eventSchema ??= readJsonFile<unknown>(join(SCHEMA_DIR, "event.schema.json"));
  return validateSchema(eventSchema, event);
}

export function formatSchemaIssues(prefix: string, issues: ReadonlyArray<SchemaIssue>): string[] {
  return issues.map((issue) => `${prefix} ${formatSchemaPath(issue.path)}: ${issue.message}`);
}

// 读取 book.json 并校验；构建入口用，失败直接抛错
export function assertBookConfig(book: unknown, source = "book.json"): asserts book is BookConfig {
  const issues = validateBookConfig(book);
  if (issues.length > 0) {
    const detail = issues.map((issue) => `${formatSchemaPath(issue.path)}: ${issue.message}`).join("；");
    throw new Error(`${source} 校验失败：${detail}`);
  }
}
