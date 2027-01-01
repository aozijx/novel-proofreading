// 写入事务：正文原字节与台账走写会话，重建或复核不通过时一起恢复，供阅读页应用、撤销与删除共用
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { errorMessage } from "../common/error.ts";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitBuild, logBuild, prepareBuild } from "../build/assemble.ts";
import { writeBooksIndex } from "../build/catalog.ts";
import { restoreOutputBackups } from "../build/commit.ts";
import type { FileBackup } from "../build/commit.ts";
import { stateFileFor } from "../build/incremental.ts";
import { WriteError } from "./errors.ts";
import type { LedgerSession } from "../storage/types.ts";
import type { BookIndex } from "../../../contracts/index.ts";
import type { WriteStats } from "../../../contracts/write.ts";

export function statsOf(index: BookIndex): WriteStats {
  return {
    unresolved: index.stats.unresolved,
    needs_review: index.stats.needs_review,
    conflicts: index.stats.conflicts,
  };
}

function readFileBackups(paths: readonly string[]): FileBackup[] {
  return [...new Set(paths)].map((path) => ({
    path,
    bytes: existsSync(path) ? readFileSync(path) : null,
  }));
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
      restoreOutputBackups(fileBackups);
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
    restore: () => restoreOutputBackups(backups),
    cleanup: () => {},
  };
}

// 应用与撤销共用写入、重建及统计检查，任一步失败均恢复原样。
// 写入顺序：正文（先备份原字节）→ 会话替换台账 → 同会话重建 → 冲突检查 → 产物快照 → 提交构建 → 更新书目 → 会话提交。
// 失败回滚顺序与写入相反：产物快照 → 会话回滚 → 正文原字节。
export async function writeAndRebuild(options: {
  // 本次改写过的正文文件；只动台账时为 null
  rawPath: string | null;
  dataDir: string;
  outDir: string;
  bookDir: string;
  currentIndex: BookIndex;
  updateCatalog: boolean;
  conflictMessage: string;
  changedChapters: readonly string[];
  ledger: LedgerSession;
  write: (ledger: LedgerSession) => void;
}): Promise<{ dataVersion: string; stats: WriteStats }> {
  const {
    rawPath,
    dataDir,
    outDir,
    bookDir,
    currentIndex,
    updateCatalog,
    conflictMessage,
    changedChapters,
    ledger,
    write,
  } = options;
  const sourceBackups = readFileBackups(rawPath === null ? [] : [rawPath]);
  const booksPath = join(outDir, "data", "books.json");
  let outputSnapshot: OutputSnapshot | null = null;
  try {
    write(ledger);
    const prepared = prepareBuild(bookDir, { outDir, changedChapters, ledger });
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
    const result = await commitBuild(prepared);
    logBuild(prepared.model, dataDir, result);
    if (updateCatalog) writeBooksIndex(outDir);
    ledger.commit();
    outputSnapshot.cleanup();
    return { dataVersion: next.data_version, stats: statsOf(next) };
  } catch (error) {
    outputSnapshot?.restore();
    ledger.rollback();
    restoreOutputBackups(sourceBackups);
    if (error instanceof WriteError) throw error;
    const message = errorMessage(error);
    // 构建校验失败多半是旧事件被改得无法定位：给出可读原因，详细报错留在服务端日志
    if (message.includes("构建校验失败")) {
      console.error(message);
      throw new WriteError("conflict", "此改动无法通过构建校验，已取消写入（可能影响既有校对记录）。");
    }
    throw new WriteError("build", message);
  }
}
