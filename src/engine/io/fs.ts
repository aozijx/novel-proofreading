// 文件基础读写：UTF-8 文本、BOM 处理、目录枚举、增量同步
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  unlinkSync,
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

// 原子写文本：先写同目录临时文件再改名，中途失败不会留下半截目标文件
export function writeTextAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(tempPath, text, "utf8");
    renameSync(tempPath, path);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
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

function listEntriesRecursive(root: string): Array<{ path: string; relativePath: string; directory: boolean }> {
  const entries: Array<{ path: string; relativePath: string; directory: boolean }> = [];
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const relativePath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const fullPath = join(current, entry.name);
      entries.push({ path: fullPath, relativePath, directory: entry.isDirectory() });
      if (entry.isDirectory()) walk(fullPath, relativePath);
    }
  };
  walk(root, "");
  return entries;
}

// 把 source 目录同步到 target：内容相同的文件不重写，target 里多出的文件与空目录删掉
export function syncDirectory(source: string, target: string): [number, number] {
  let written = 0;
  mkdirSync(target, { recursive: true });
  for (const relativePath of listFilesRecursive(source)) {
    const sourcePath = join(source, relativePath);
    const destination = join(target, relativePath);
    if (isFile(destination) && readFileSync(destination).equals(readFileSync(sourcePath))) continue;
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(sourcePath, destination);
    written += 1;
  }
  let removed = 0;
  const existing = listEntriesRecursive(target).toSorted((left, right) =>
    compareCodePoints(right.relativePath, left.relativePath),
  );
  for (const entry of existing) {
    if (!entry.directory) {
      if (!isFile(join(source, entry.relativePath))) {
        unlinkSync(entry.path);
        removed += 1;
      }
    } else {
      try {
        if (readdirSync(entry.path).length === 0) rmdirSync(entry.path);
      } catch {
        // 目录已随父目录清理或不可读，忽略
      }
    }
  }
  return [written, removed];
}
