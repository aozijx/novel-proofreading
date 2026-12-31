// 文件基础读写：UTF-8 文本、BOM 处理、目录枚举
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { compareCodePoints } from "../text/unicode.ts";

export function toPosixPath(path: string): string {
  return path.replaceAll("\\", "/");
}

export function readBytes(path: string): Buffer {
  return readFileSync(path);
}

export function readText(path: string): string {
  return readFileSync(path, "utf8");
}

// 按 UTF-8 读取并去掉开头的 BOM，其余原样
export function readTextStripBom(path: string): string {
  const text = readFileSync(path, "utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
}

function writeAtomic(path: string, data: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(tempPath, data);
    renameSync(tempPath, path);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

// 原子写文本：先写同目录临时文件再改名，中途失败不会留下半截目标文件
export function writeTextAtomic(path: string, text: string): void {
  writeAtomic(path, text);
}

// 原子写二进制（封面 webp 等）
export function writeBytesAtomic(path: string, bytes: Buffer): void {
  writeAtomic(path, bytes);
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

// 递归列出文件，返回相对 root 的 posix 路径，按 Unicode 码点排序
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
  return files.toSorted(compareCodePoints);
}

// 递归删掉 root 之下的空目录，root 本身保留
export function pruneEmptyDirs(root: string): void {
  if (!isDirectory(root)) return;
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(current, entry.name));
    }
    if (current !== root && readdirSync(current).length === 0) rmdirSync(current);
  };
  walk(root);
}
