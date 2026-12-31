// 仓库路径与书目解析
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDirectory, isFile, toPosixPath } from "../io/fs.ts";
import { readJsonFile } from "../io/json.ts";
import { CONFIG } from "./config.ts";
import { compareCodePoints } from "../text/unicode.ts";

// src/engine/common/paths.ts → 仓库根
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const WEB = resolve(ROOT, CONFIG.paths.web);
export const OUT = resolve(ROOT, CONFIG.paths.out);

function isStrictAncestor(ancestor: string, descendant: string): boolean {
  const rel = relative(ancestor, descendant);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

export function isWithin(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

// 严格路径解析：拒绝绝对路径、..、以及任何符号链接（含指向根外的软链）
export function resolveInside(base: string, rel: string): string {
  if (typeof rel !== "string" || rel === "" || rel.includes("\0")) {
    throw new Error(`路径无效：${String(rel)}`);
  }
  const parts = rel.split(/[\\/]+/);
  if (isAbsolute(rel) || parts.includes("..")) throw new Error(`路径越界：${rel}`);
  const baseResolved = resolve(base);
  const target = resolve(baseResolved, rel);
  if (!isWithin(baseResolved, target)) throw new Error(`路径越界：${rel}`);
  const realBase = existsSync(baseResolved) ? realpathSync(baseResolved) : baseResolved;
  let cursor = baseResolved;
  for (const part of relative(baseResolved, target).split(sep).filter(Boolean)) {
    cursor = join(cursor, part);
    if (!existsSync(cursor)) break;
    if (lstatSync(cursor).isSymbolicLink()) throw new Error(`路径不允许符号链接：${rel}`);
    if (!isWithin(realBase, realpathSync(cursor))) throw new Error(`路径越界（符号链接）：${rel}`);
  }
  return target;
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

export function discoverBooks(root: string = ROOT): string[] {
  const books: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const bookDir = join(root, entry.name);
    if (isFile(join(bookDir, "book.json"))) books.push(bookDir);
  }
  return books.toSorted((left, right) => compareCodePoints(basename(left), basename(right)));
}

export function resolveBook(value: string, root: string = ROOT): string {
  const direct = resolveInside(root, value);
  if (isDirectory(direct) && isFile(resolveInside(direct, "book.json"))) return direct;
  const matches = discoverBooks(root).filter(
    (bookDir) => readJsonFile<{ slug?: string }>(join(bookDir, "book.json")).slug === value,
  );
  if (matches.length !== 1) throw new Error(`找不到唯一书籍：${value}`);
  return matches[0] as string;
}
