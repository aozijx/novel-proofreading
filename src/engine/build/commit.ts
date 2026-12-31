// 产物写盘事务：只写内容有变化的文件（原子替换），记住旧字节以便失败时原样还原，并清理不再需要的产物
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  isDirectory,
  listFilesRecursive,
  pruneEmptyDirs,
  readFilesConcurrently,
  writeBytesAtomic,
  writeTextAtomic,
} from "../io/fs.ts";

export interface OutputUpdate {
  path: string;
  content: string | Buffer;
}

export interface FileBackup {
  path: string;
  // null 表示原文件不存在，还原时删掉
  bytes: Buffer | null;
}

function nextBytes(content: string | Buffer): Buffer {
  return typeof content === "string" ? Buffer.from(content, "utf8") : content;
}

// 逐个文件与磁盘旧内容比较：相同跳过，不同则先记旧字节再原子替换；旧内容先并发读出来
export async function applyOutputUpdates(
  updates: readonly OutputUpdate[],
): Promise<{ backups: FileBackup[]; written: number; writtenPaths: string[] }> {
  const reads = await readFilesConcurrently(updates.map((update) => update.path));
  const backups: FileBackup[] = [];
  const writtenPaths: string[] = [];
  let written = 0;
  try {
    for (const update of updates) {
      const read = reads.get(update.path);
      let previous: Buffer | null = null;
      if (read?.ok) previous = read.bytes;
      else if (read && read.code !== "ENOENT" && read.code !== "ENOTDIR") throw new Error(read.detail);
      const next = nextBytes(update.content);
      if (previous !== null && previous.equals(next)) continue;
      backups.push({ path: update.path, bytes: previous });
      if (typeof update.content === "string") writeTextAtomic(update.path, update.content);
      else writeBytesAtomic(update.path, update.content);
      written += 1;
      writtenPaths.push(update.path);
    }
  } catch (error) {
    restoreOutputBackups(backups);
    throw error;
  }
  return { backups, written, writtenPaths };
}

// 删掉 dataDir 里不在 keep 清单中的文件（相对 dataDir 的 posix 路径），并清掉留下的空目录
export function deleteStaleOutputs(dataDir: string, keep: ReadonlySet<string>): { backups: FileBackup[]; removed: number } {
  if (!isDirectory(dataDir)) return { backups: [], removed: 0 };
  const backups: FileBackup[] = [];
  let removed = 0;
  try {
    for (const relativePath of listFilesRecursive(dataDir)) {
      if (keep.has(relativePath)) continue;
      const path = join(dataDir, relativePath);
      backups.push({ path, bytes: readFileSync(path) });
      rmSync(path, { force: true });
      removed += 1;
    }
  } catch (error) {
    restoreOutputBackups(backups);
    throw error;
  }
  pruneEmptyDirs(dataDir);
  return { backups, removed };
}

// 还原到写盘之前：改过的写回旧字节，新写的删掉，删掉的按备份恢复
export function restoreOutputBackups(backups: readonly FileBackup[]): void {
  for (const backup of backups) {
    if (backup.bytes === null) {
      rmSync(backup.path, { force: true });
      continue;
    }
    mkdirSync(dirname(backup.path), { recursive: true });
    writeFileSync(backup.path, backup.bytes);
  }
}
