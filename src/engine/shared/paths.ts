// 仓库路径与书目解析：与 engine/lib/paths.py 对齐
import { readdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDirectory, isFile, toPosixPath } from "../io/fs.ts";
import { readJsonFile } from "../io/json.ts";
import { CONFIG } from "./config.ts";
import { compareCodePoints } from "../text/unicode.ts";

// src/engine/shared/paths.ts → 仓库根
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
// 迁移期 Python 引擎仍负责 schema 与类别映射，路径先保持指向 engine/
export const ENGINE = join(ROOT, "engine");
export const SCHEMA_DIR = join(ENGINE, "schemas");
export const WEB = resolve(ROOT, CONFIG.paths.web);
export const OUT = resolve(ROOT, CONFIG.paths.out);
export const DATA = join(OUT, "data");

function isStrictAncestor(ancestor: string, descendant: string): boolean {
  const rel = relative(ancestor, descendant);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function isWithin(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export function displayPath(path: string): string {
  const resolved = resolve(path);
  if (isWithin(ROOT, resolved)) {
    const rel = relative(ROOT, resolved);
    return rel === "" ? "." : toPosixPath(rel);
  }
  return toPosixPath(path);
}

// 构建输出根：空值用 config.paths.out；相对路径按仓库根解析。
// 数据只写入输出目录下的 data/，不清空前端构建产物；仍不能是仓库根、它的父目录，也不能与站点源码目录互相包含。
export function outputDir(value?: string | null): string {
  const path = value !== undefined && value !== null && value !== "" ? resolve(ROOT, value) : OUT;
  const resolved = resolve(path);
  const root = resolve(ROOT);
  const web = resolve(WEB);
  if (resolved === root || isStrictAncestor(resolved, root)) {
    throw new Error(`输出目录不能是仓库根或它的父目录：${path}`);
  }
  if (resolved === web || isStrictAncestor(web, resolved) || isStrictAncestor(resolved, web)) {
    throw new Error(`输出目录不能是站点源目录 ${displayPath(WEB)} 的子目录或父目录：${path}`);
  }
  return resolved;
}

// 构建产物落在 <out>/data/<slug>/；默认输出根见 config.paths.out
export function dataDirFor(bookDir: string, outDir?: string | null): string {
  const book = readJsonFile<{ slug: string }>(join(bookDir, "book.json"));
  return join(outDir ?? OUT, "data", book.slug);
}

export function discoverBooks(): string[] {
  const books: string[] = [];
  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const bookDir = join(ROOT, entry.name);
    if (isFile(join(bookDir, "book.json"))) books.push(bookDir);
  }
  return books.sort((left, right) => compareCodePoints(basename(left), basename(right)));
}

export function resolveBook(value: string): string {
  const direct = join(ROOT, value);
  if (isDirectory(direct) && isFile(join(direct, "book.json"))) return direct;
  const matches = discoverBooks().filter(
    (bookDir) => readJsonFile<{ slug?: string }>(join(bookDir, "book.json")).slug === value,
  );
  if (matches.length !== 1) throw new Error(`找不到唯一书籍：${value}`);
  return matches[0] as string;
}
