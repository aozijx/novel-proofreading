// 封面：书目录里找图，给单页/索引提供占位字，转码交给保留的 scripts/cover_webp.py
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { COVER_NAMES } from "../shared/constants/index.ts";
import { isFile } from "../io/fs.ts";
import { ROOT } from "../shared/paths.ts";
import type { BookConfig } from "../shared/contracts/index.ts";

const COVER_SCRIPT = join(ROOT, "scripts", "cover_webp.py");

// 封面占位用的首字：从书名自动取，书名带书名号或空格也照取第一个字
export function coverTextOf(title: string): string {
  for (const char of title) {
    const codePoint = char.codePointAt(0) as number;
    if ((codePoint >= 0x4e00 && codePoint <= 0x9fff) || /[\p{L}\p{N}]/u.test(char)) return char;
  }
  return "书";
}

// 书目录里有图就用：book.json 写了 cover 以它为准，没写就按常见文件名自动认
export function findCover(book: BookConfig, bookDir: string): string | null {
  const declared = book.cover;
  if (declared && isFile(join(bookDir, declared))) return join(bookDir, declared);
  for (const name of COVER_NAMES) {
    const candidate = join(bookDir, name);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

function fallbackCopy(source: string, target: string): void {
  const lower = source.toLowerCase();
  if (lower.endsWith(".webp")) {
    copyFileSync(source, target);
    return;
  }
  const dot = source.lastIndexOf(".");
  const extension = dot >= 0 ? source.slice(dot) : "";
  const destination = target.replace(/\.webp$/i, extension);
  copyFileSync(source, destination);
}

// 把封面转成 data 目录里的 webp 副本，顺手缩到显示尺寸。
// 转码依赖 Pillow，保留为独立 Python 脚本（外部转码工具）；缺 Python 时退回直接复制
export function writeCoverWebp(source: string, target: string): void {
  const python = process.env.PYTHON ?? "python";
  if (existsSync(COVER_SCRIPT)) {
    const result = spawnSync(python, [COVER_SCRIPT, source, target], { stdio: "pipe", encoding: "utf8" });
    if (!result.error && result.status === 0) return;
  }
  fallbackCopy(source, target);
}
