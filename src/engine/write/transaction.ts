import { buildBook, writeBooksIndex } from "../build/assemble.ts";
import { readJsonFile } from "../io/json.ts";
import type { BookIndex, BookManifest } from "../../../shared/contracts/index.ts";
import type { EditStats } from "../../../shared/contracts/edit.ts";
// 写入快照与失败恢复，供阅读页应用和撤销共用
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EditError } from "./errors.ts";

interface Snapshot {
  dir: string;
  dataDir: string;
  booksPath: string;
  files: Array<{ path: string; bytes: Buffer }>;
  dataBackup: string;
  booksBackup: string;
  hadData: boolean;
  hadBooks: boolean;
}

// 写入前快照：正文与三张表按字节、本书产物与书目整目录复制
export function createSnapshot(files: readonly string[], dataDir: string, booksPath: string): Snapshot {
  const dir = mkdtempSync(join(tmpdir(), "proofread-edit-"));
  const snapshot: Snapshot = {
    dir,
    dataDir,
    booksPath,
    files: files.map((path) => ({ path, bytes: readFileSync(path) })),
    dataBackup: join(dir, "book-data"),
    booksBackup: join(dir, "books.json"),
    hadData: existsSync(dataDir),
    hadBooks: existsSync(booksPath),
  };
  if (snapshot.hadData) cpSync(dataDir, snapshot.dataBackup, { recursive: true });
  if (snapshot.hadBooks) cpSync(booksPath, snapshot.booksBackup);
  return snapshot;
}

function restoreSnapshot(snapshot: Snapshot): void {
  for (const file of snapshot.files) writeFileSync(file.path, file.bytes);
  rmSync(snapshot.dataDir, { recursive: true, force: true });
  if (snapshot.hadData) cpSync(snapshot.dataBackup, snapshot.dataDir, { recursive: true });
  if (snapshot.hadBooks) cpSync(snapshot.booksBackup, snapshot.booksPath);
  else rmSync(snapshot.booksPath, { force: true });
}

// 写入 + 重建；任何异常都恢复快照，不留下半写状态
export async function transact<Result>(snapshot: Snapshot, write: () => Promise<Result>): Promise<Result> {
  try {
    return await write();
  } catch (error) {
    restoreSnapshot(snapshot);
    if (error instanceof EditError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    // 构建校验失败多半是旧事件被改得无法定位：给出可读原因，详细报错留在服务端日志
    if (message.includes("构建校验失败")) {
      console.error(message);
      throw new EditError("conflict", "此改动无法通过构建校验，已取消写入（可能影响既有校对记录）。");
    }
    throw new EditError("build", message);
  } finally {
    rmSync(snapshot.dir, { recursive: true, force: true });
  }
}


// 应用与撤销共用写入、重建及统计检查，任一步失败均恢复快照。
export async function writeAndRebuild(options: {
  files: readonly string[];
  dataDir: string;
  outDir: string;
  bookDir: string;
  currentIndex: BookIndex;
  updateCatalog: boolean;
  conflictMessage: string;
  write: () => void;
}): Promise<{ dataVersion: string; stats: EditStats }> {
  const { files, dataDir, outDir, bookDir, currentIndex, updateCatalog, conflictMessage, write } = options;
  const snapshot = createSnapshot(files, dataDir, join(outDir, "data", "books.json"));
  return transact(snapshot, async () => {
    write();
    const manifestPath = join(dataDir, "manifest.json");
    const oldManifest = existsSync(manifestPath) ? readJsonFile<BookManifest>(manifestPath) : null;
    const next = await buildBook(bookDir, { outDir, oldManifest });
    if (
      next.stats.unresolved > currentIndex.stats.unresolved
      || next.stats.needs_review > currentIndex.stats.needs_review
      || next.stats.conflicts > currentIndex.stats.conflicts
    ) {
      throw new EditError("conflict", conflictMessage);
    }
    if (updateCatalog) writeBooksIndex(outDir);
    return {
      dataVersion: next.data_version,
      stats: {
        unresolved: next.stats.unresolved,
        needs_review: next.stats.needs_review,
        conflicts: next.stats.conflicts,
      },
    };
  });
}
