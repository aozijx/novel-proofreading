// 写入事务：备份源文件与将被改写的产物，重建或复核不通过时整体恢复，供阅读页应用、撤销与删除共用
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { commitBuild, prepareBuild, writeBooksIndex } from "../build/assemble.ts";
import { stateFileFor } from "../build/incremental.ts";
import { WriteError } from "./errors.ts";
import type { BookIndex } from "../../../contracts/index.ts";
import type { WriteStats } from "../../../contracts/write.ts";

interface FileBackup {
  path: string;
  // null 表示原文件不存在，恢复时删掉
  bytes: Buffer | null;
}

function readFileBackups(paths: readonly string[]): FileBackup[] {
  return [...new Set(paths)].map((path) => ({
    path,
    bytes: existsSync(path) ? readFileSync(path) : null,
  }));
}

function restoreFileBackups(backups: readonly FileBackup[]): void {
  for (const backup of backups) {
    if (backup.bytes === null) {
      rmSync(backup.path, { force: true });
      continue;
    }
    mkdirSync(dirname(backup.path), { recursive: true });
    writeFileSync(backup.path, backup.bytes);
  }
}

interface OutputSnapshot {
  restore: () => void;
  cleanup: () => void;
}

// 产物快照：整目录复制本书产物，另备份目录外的文件（books.json、构建状态）
function snapshotDataDir(dataDir: string, files: readonly string[]): OutputSnapshot {
  const dir = mkdtempSync(join(tmpdir(), "proofread-edit-"));
  const hadData = existsSync(dataDir);
  if (hadData) cpSync(dataDir, join(dir, "book-data"), { recursive: true });
  const fileBackups = readFileBackups(files);
  return {
    restore: () => {
      restoreFileBackups(fileBackups);
      rmSync(dataDir, { recursive: true, force: true });
      if (hadData) cpSync(join(dir, "book-data"), dataDir, { recursive: true });
      rmSync(dir, { recursive: true, force: true });
    },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

// 增量只碰清单里的几个文件：逐个备份原字节即可，不必整目录复制
function snapshotFiles(paths: readonly string[]): OutputSnapshot {
  const backups = readFileBackups(paths);
  return {
    restore: () => restoreFileBackups(backups),
    cleanup: () => {},
  };
}

// 应用与撤销共用写入、重建及统计检查，任一步失败均恢复原样。
export async function writeAndRebuild(options: {
  files: readonly string[];
  dataDir: string;
  outDir: string;
  bookDir: string;
  currentIndex: BookIndex;
  updateCatalog: boolean;
  conflictMessage: string;
  changedChapters: readonly string[];
  write: () => void;
}): Promise<{ dataVersion: string; stats: WriteStats }> {
  const {
    files,
    dataDir,
    outDir,
    bookDir,
    currentIndex,
    updateCatalog,
    conflictMessage,
    changedChapters,
    write,
  } = options;
  const sourceBackups = readFileBackups(files);
  const booksPath = join(outDir, "data", "books.json");
  let outputSnapshot: OutputSnapshot | null = null;
  try {
    write();
    const prepared = prepareBuild(bookDir, { outDir, changedChapters });
    const next = prepared.model.index;
    if (
      next.stats.unresolved > currentIndex.stats.unresolved
      || next.stats.needs_review > currentIndex.stats.needs_review
      || next.stats.conflicts > currentIndex.stats.conflicts
    ) {
      throw new WriteError("conflict", conflictMessage);
    }
    const statePath = stateFileFor(outDir, prepared.model.book.slug);
    outputSnapshot = prepared.incremental === null
      ? snapshotDataDir(dataDir, [booksPath, statePath])
      : snapshotFiles([...prepared.incremental.files, booksPath, statePath]);
    await commitBuild(prepared);
    if (updateCatalog) writeBooksIndex(outDir);
    outputSnapshot.cleanup();
    return {
      dataVersion: next.data_version,
      stats: {
        unresolved: next.stats.unresolved,
        needs_review: next.stats.needs_review,
        conflicts: next.stats.conflicts,
      },
    };
  } catch (error) {
    restoreFileBackups(sourceBackups);
    outputSnapshot?.restore();
    if (error instanceof WriteError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    // 构建校验失败多半是旧事件被改得无法定位：给出可读原因，详细报错留在服务端日志
    if (message.includes("构建校验失败")) {
      console.error(message);
      throw new WriteError("conflict", "此改动无法通过构建校验，已取消写入（可能影响既有校对记录）。");
    }
    throw new WriteError("build", message);
  }
}
