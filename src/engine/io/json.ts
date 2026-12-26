// JSON 读写与规范化哈希：与 engine/lib/io.py 的紧凑写盘、canonical_hash、chapter_hash 对齐
import { readFileSync } from "node:fs";
import { compareCodePoints } from "../shared/unicode.ts";
import { writeText } from "./fs.ts";
import { sha256Hex } from "./hash.ts";

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function readJsonFile<T>(path: string): T {
  return readJson(path) as T;
}

// 与 Python json.dumps(..., ensure_ascii=False, separators=(",", ":")) 输出一致
export function stringifyJson(value: unknown): string {
  return JSON.stringify(value) ?? "null";
}

export function writeJson(path: string, value: unknown): void {
  writeText(path, `${stringifyJson(value)}\n`);
}

function canonicalValue(value: unknown): string | undefined {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean" || typeof value === "number") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => canonicalValue(item) ?? "null");
    return `[${items.join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort(compareCodePoints);
    const parts: string[] = [];
    for (const key of keys) {
      const serialized = canonicalValue(record[key]);
      if (serialized === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${serialized}`);
    }
    return `{${parts.join(",")}}`;
  }
  return undefined;
}

// 对应 Python json.dumps(..., ensure_ascii=False, sort_keys=True, separators=(",", ":"))
export function canonicalJson(value: unknown): string {
  return canonicalValue(value) ?? "null";
}

export function canonicalHash(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export function chapterHash(chapter: { paragraphs: ReadonlyArray<{ text: string }> }): string {
  return sha256Hex(chapter.paragraphs.map((paragraph) => paragraph.text).join("\n"));
}
