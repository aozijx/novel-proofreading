// JSON 读写与规范化哈希：紧凑写盘，canonical_hash / chapter_hash 按规范化 JSON 计算
import { readFileSync } from "node:fs";
import { compareCodePoints } from "../text/unicode.ts";
import { writeText } from "./fs.ts";
import { sha256Hex } from "./hash.ts";

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function readJsonFile<T>(path: string): T {
  return readJson(path) as T;
}

// 紧凑输出：无空格分隔，非 ASCII 原样保留
export function stringifyJson(value: unknown): string {
  return JSON.stringify(value) ?? "null";
}

// 落盘文本：紧凑 JSON 加一个换行，与 writeJson 逐字节一致
export function jsonText(value: unknown): string {
  return `${stringifyJson(value)}\n`;
}

export function writeJson(path: string, value: unknown): void {
  writeText(path, jsonText(value));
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
      .toSorted(compareCodePoints);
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

// 规范化输出：递归按键的 Unicode 码点排序，紧凑无空格
export function canonicalJson(value: unknown): string {
  return canonicalValue(value) ?? "null";
}

export function canonicalHash(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export function chapterHash(chapter: { paragraphs: ReadonlyArray<{ text: string }> }): string {
  return sha256Hex(chapter.paragraphs.map((paragraph) => paragraph.text).join("\n"));
}
