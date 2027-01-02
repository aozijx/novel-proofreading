// 写入事务：先把要改的源文件原字节记进事务日志并落一条 begin 审计，再写正文与台账；
// 重建或复核不通过时按产物快照、会话、事务日志的顺序分步恢复，供阅读页应用、撤销与删除共用
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendAudit, beginEntry, endEntry } from "../audit/log.ts";
import type { AuditMeta } from "../audit/log.ts";
import { commitBuild, logBuild, prepareBuild } from "../build/assemble.ts";
import { writeBooksIndex } from "../build/catalog.ts";
import { restoreOutputBackups } from "../build/commit.ts";
import type { FileBackup } from "../build/commit.ts";
import { stateFileFor } from "../build/incremental.ts";
import { errorMessage, WriteError } from "../common/error.ts";
import { resolveInside } from "../common/paths.ts";
import { LEDGER_TABLES, TABLE_SOURCE_KEYS } from "../storage/types.ts";
import { beginJournal } from "./journal.ts";
import type { LedgerSession } from "../storage/types.ts";
import type { BookConfig, BookIndex } from "../../../contracts/index.ts";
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

// 台账三张表的绝对路径，与正文一起登记进事务日志
function ledgerPaths(bookDir: string, book: BookConfig): string[] {
  return LEDGER_TABLES.map((table) => resolveInside(bookDir, book.sources[TABLE_SOURCE_KEYS[table]]));
}

// 恢复分步执行：任一步失败只记下原因，后面的步骤照跑，原始错误最后连同失败项一起抛出
function recoverStep(failures: string[], label: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    failures.push(`${label}：${errorMessage(error)}`);
  }
}

// 应用与撤销共用写入、重建及统计检查，任一步失败均恢复原样。
// 写入顺序：事务日志与 begin 审计 → 正文改写 → 会话替换台账 → 同会话重建 → 冲突检查 →
// 产物快照 → 提交构建 → 更新书目 → 会话提交 → 事务日志提交（标记删除）。
// 失败恢复顺序与写入相反：产物快照 → 会话回滚 → 事务日志写回，再补一条 rollback 审计。
export async function writeAndRebuild(options: {
  book: BookConfig;
  // 操作名与定位信息进审计流水
  op: string;
  target?: Readonly<Record<string, string>>;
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
    book,
    op,
    target,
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
  const journal = beginJournal(
    bookDir,
    [...(rawPath === null ? [] : [rawPath]), ...ledgerPaths(bookDir, book)],
    { book: book.title, slug: book.slug, op },
  );
  const audit: AuditMeta = { id: journal.id, book: book.title, slug: book.slug, op };
  const booksPath = join(outDir, "data", "books.json");
  let outputSnapshot: OutputSnapshot | null = null;
  let dataVersion = "";
  let stats: WriteStats = statsOf(currentIndex);
  try {
    // 先落执行前的消息：写不进去就不动文件
    appendAudit(beginEntry(audit, journal.files, target ?? {}));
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
    journal.commit();
    outputSnapshot.cleanup();
    dataVersion = next.data_version;
    stats = statsOf(next);
  } catch (error) {
    const failures: string[] = [];
    recoverStep(failures, "产物恢复", () => outputSnapshot?.restore());
    recoverStep(failures, "会话回滚", () => ledger.rollback());
    recoverStep(failures, "事务日志回滚", () => journal.rollback());
    recoverStep(failures, "审计流水", () => appendAudit(endEntry(audit, "rollback", errorMessage(error))));
    if (failures.length > 0) console.error(`[事务] 恢复未完成：${failures.join("；")}`);
    const suffix = failures.length === 0 ? "" : `（另有恢复未完成：${failures.join("；")}）`;
    if (error instanceof WriteError) throw new WriteError(error.code, `${error.message}${suffix}`);
    const message = errorMessage(error);
    // 构建校验失败多半是旧事件被改得无法定位：给出可读原因，详细报错留在服务端日志
    if (message.includes("构建校验失败")) {
      console.error(message);
      throw new WriteError("conflict", `此改动无法通过构建校验，已取消写入（可能影响既有校对记录）。${suffix}`);
    }
    throw new WriteError("build", `${message}${suffix}`);
  }
  // 已提交的事务再补终态：流水写不进去只报错，不影响已经落盘的结果
  try {
    appendAudit(endEntry(audit, "commit"));
  } catch (error) {
    console.error(`[事务] 审计流水写入失败：${errorMessage(error)}`);
  }
  return { dataVersion, stats };
}
