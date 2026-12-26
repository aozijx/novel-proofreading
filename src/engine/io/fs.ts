// 文件基础读写：UTF-8 文本、BOM 处理、目录枚举
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { compareCodePoints } from "../shared/unicode.ts";

export function toPosixPath(path: string): string {
  return path.replaceAll("\\", "/");
}

export function readBytes(path: string): Buffer {
  return readFileSync(path);
}

export function readText(path: string): string {
  return readFileSync(path, "utf8");
}

// 对应 Python 的 encoding="utf-8-sig"：开头的 BOM 去掉，其余原样
export function readTextStripBom(path: string): string {
  const text = readFileSync(path, "utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
}

export function pathExists(path: string): boolean {
  return existsSync(path);
}

export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

// 递归列出文件，返回相对 root 的 posix 路径，按码点排序（与 Python sorted 一致）
export function listFilesRecursive(root: string): string[] {
  const files: string[] = [];
  const walk = (current: string, prefix: string): void => {
    const entries = readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const relativePath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) walk(fullPath, relativePath);
      else if (entry.isFile()) files.push(relativePath);
    }
  };
  walk(root, "");
  return files.sort(compareCodePoints);
}
