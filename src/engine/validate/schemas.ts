// book.json / 事件对象的运行时校验：schema 单一维护在 validate/schemas/*.json
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readJsonFile } from "../io/json.ts";
import { formatSchemaPath, validateSchema } from "./json-schema.ts";
import type { SchemaIssue } from "./json-schema.ts";
import type { BookConfig } from "../../../contracts/index.ts";

const SCHEMA_DIR = join(dirname(fileURLToPath(import.meta.url)), "schemas");
const schemas = new Map<string, unknown>();

function loadSchema(name: string): unknown {
  let schema = schemas.get(name);
  if (schema === undefined) {
    schema = readJsonFile<unknown>(join(SCHEMA_DIR, name));
    schemas.set(name, schema);
  }
  return schema;
}

export function validateBookConfig(book: unknown): SchemaIssue[] {
  return validateSchema(loadSchema("book.schema.json"), book);
}

export function validateEventObject(event: unknown): SchemaIssue[] {
  return validateSchema(loadSchema("event.schema.json"), event);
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
