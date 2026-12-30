// book.json / 事件对象的运行时校验：schema 单一维护在 validate/schemas/*.json
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readJsonFile } from "../io/json.ts";

const SCHEMA_DIR = join(dirname(fileURLToPath(import.meta.url)), "schemas");
import { formatSchemaPath, validateSchema } from "./json-schema.ts";
import type { SchemaIssue } from "./json-schema.ts";
import type { BookConfig } from "../../../shared/contracts/index.ts";

let bookSchema: unknown;
let eventSchema: unknown;
let patchSchema: unknown;

export function validateBookConfig(book: unknown): SchemaIssue[] {
  bookSchema ??= readJsonFile<unknown>(join(SCHEMA_DIR, "book.schema.json"));
  return validateSchema(bookSchema, book);
}

export function validateEventObject(event: unknown): SchemaIssue[] {
  eventSchema ??= readJsonFile<unknown>(join(SCHEMA_DIR, "event.schema.json"));
  return validateSchema(eventSchema, event);
}

export function validatePatchObject(patch: unknown): SchemaIssue[] {
  patchSchema ??= readJsonFile<unknown>(join(SCHEMA_DIR, "patch.schema.json"));
  return validateSchema(patchSchema, patch);
}

function formatSchemaIssue(issue: SchemaIssue): string {
  return `${formatSchemaPath(issue.path)}: ${issue.message}`;
}

export function formatSchemaIssues(prefix: string, issues: ReadonlyArray<SchemaIssue>): string[] {
  return issues.map((issue) => `${prefix} ${formatSchemaIssue(issue)}`);
}

// 读取 book.json 并校验；构建入口用，失败直接抛错
export function assertBookConfig(book: unknown, source = "book.json"): asserts book is BookConfig {
  const issues = validateBookConfig(book);
  if (issues.length > 0) {
    const detail = issues.map(formatSchemaIssue).join("；");
    throw new Error(`${source} 校验失败：${detail}`);
  }
}
