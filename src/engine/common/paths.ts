// 仓库路径与书目解析
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { toPosixPath } from "../io/fs.ts";
import { CONFIG } from "./config.ts";
import { storage } from "../storage/store.ts";

// src/engine/common/paths.ts → 仓库根
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const WEB = resolve(ROOT, CONFIG.paths.web);
export const OUT = resolve(ROOT, CONFIG.paths.out);

export function isWithin(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function isStrictAncestor(ancestor: string, descendant: string): boolean {
  return relative(ancestor, descendant) !== "" && isWithin(ancestor, descendant);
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
  return join(outDir ?? OUT, "data", storage().getBook(bookDir).slug);
}

// 列书与取书统一委托存储层；书目录定位由后端决定，CSV 后端即仓库里的书目录
export function discoverBooks(root: string = ROOT): string[] {
  return storage().listBooks(root);
}

export function resolveBook(value: string, root: string = ROOT): string {
  return storage().resolveBook(value, root);
}
