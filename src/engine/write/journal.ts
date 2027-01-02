// 事务日志：把本次要改的源文件原字节先落到书目录 .journal，commit 后删除；
// 进程被强杀留下的 open 日志，下次开写会话或构建时自动写回，避免正文与台账各写一半。
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { appendAudit, endEntry } from "../audit/log.ts";
import type { AuditFile } from "../audit/log.ts";
import { nowIsoUtcSeconds } from "../common/time.ts";
import { errorMessage, WriteError } from "../common/error.ts";
import { isDirectory, isFile, readBytes, toPosixPath, writeBytesAtomic, writeTextAtomic } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { jsonText, readJsonFile } from "../io/json.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { resolveInside } from "../common/paths.ts";

const JOURNAL_NAME = ".journal";
const MANIFEST_NAME = "manifest.json";

export interface JournalFile extends AuditFile {
  // 备份文件名（相对 .journal）
  backup: string;
}

export interface JournalMeta {
  book: string;
  slug: string;
  op: string;
}

interface JournalManifest extends JournalMeta {
  schema: 1;
  id: string;
  started_at: string;
  state: "open" | "committed";
  files: JournalFile[];
}

export interface Journal {
  readonly id: string;
  readonly files: readonly JournalFile[];
  // 事务已全部落盘：先标记 committed 再删日志，崩溃在两者之间时恢复只清日志、不回滚
  commit(): void;
  // 写回原字节后删日志
  rollback(): void;
}

export function journalDir(bookDir: string): string {
  return join(bookDir, JOURNAL_NAME);
}

function manifestPath(bookDir: string): string {
  return join(journalDir(bookDir), MANIFEST_NAME);
}

function writeManifest(dir: string, manifest: JournalManifest): void {
  writeTextAtomic(join(dir, MANIFEST_NAME), jsonText(manifest));
}

function readManifest(bookDir: string): JournalManifest {
  const path = manifestPath(bookDir);
  const value: unknown = readJsonFile<unknown>(path);
  if (typeof value !== "object" || value === null) throw new WriteError("state", `事务日志格式不对：${path}`);
  const record = value as Record<string, unknown>;
  if (record.schema !== 1 || !Array.isArray(record.files) || (record.state !== "open" && record.state !== "committed")) {
    throw new WriteError("state", `事务日志格式不对：${path}`);
  }
  return value as JournalManifest;
}

// 备份与写回都按登记的摘要核对，备份被改坏时不冒充原字节
function restoreFiles(bookDir: string, manifest: JournalManifest): void {
  const dir = journalDir(bookDir);
  for (const file of manifest.files) {
    const bytes = readFileSync(join(dir, file.backup));
    if (sha256Hex(bytes) !== file.sha256) {
      throw new WriteError("state", `事务日志备份已损坏：${file.path}`);
    }
    writeBytesAtomic(resolveInside(bookDir, file.path), bytes);
  }
}

function discard(bookDir: string): void {
  rmSync(journalDir(bookDir), { recursive: true, force: true });
}

// 开日志：先把每个文件的原字节写成备份，再原子写 manifest 作为「事务已登记」的切换点。
// 备份中途崩溃没有 manifest，恢复时直接丢弃，不会误回滚。
export function beginJournal(bookDir: string, paths: readonly string[], meta: JournalMeta): Journal {
  if (isDirectory(journalDir(bookDir))) {
    const recovered = recoverJournal(bookDir);
    if (recovered !== null) discard(bookDir);
  }
  const dir = journalDir(bookDir);
  mkdirSync(dir, { recursive: true });
  const files: JournalFile[] = [];
  const sorted = [...new Set(paths)].toSorted(compareCodePoints);
  for (const [index, absolute] of sorted.entries()) {
    const bytes = readBytes(absolute);
    const backup = `${index}.bin`;
    writeBytesAtomic(join(dir, backup), bytes);
    files.push({
      path: toPosixPath(relative(bookDir, absolute)),
      backup,
      bytes: bytes.length,
      sha256: sha256Hex(bytes),
    });
  }
  const manifest: JournalManifest = {
    schema: 1,
    id: `${Date.now().toString(36)}-${process.pid}`,
    started_at: nowIsoUtcSeconds(),
    state: "open",
    ...meta,
    files,
  };
  writeManifest(dir, manifest);
  return {
    id: manifest.id,
    files,
    commit() {
      writeManifest(dir, { ...manifest, state: "committed" });
      discard(bookDir);
    },
    rollback() {
      restoreFiles(bookDir, manifest);
      discard(bookDir);
    },
  };
}

export interface RecoverResult {
  action: "rolled-back" | "discarded";
  files: number;
}

// 恢复未完成事务：open 就写回原字节，committed 只清日志；两种都补一条 rollback 审计
export function recoverJournal(bookDir: string): RecoverResult | null {
  if (!isDirectory(journalDir(bookDir))) return null;
  if (!isFile(manifestPath(bookDir))) {
    discard(bookDir);
    return { action: "discarded", files: 0 };
  }
  const manifest = readManifest(bookDir);
  if (manifest.state === "open") {
    try {
      restoreFiles(bookDir, manifest);
    } catch (error) {
      throw new WriteError("state", `未完成事务的正文与台账没能写回，请检查 ${journalDir(bookDir)}：${errorMessage(error)}`);
    }
    discard(bookDir);
    appendAudit(endEntry(manifest, "rollback", "crash-recovery"));
    return { action: "rolled-back", files: manifest.files.length };
  }
  discard(bookDir);
  return { action: "discarded", files: 0 };
}

// 发现未完成事务时给操作者一句人话，说明刚才发生了什么
export function recoverMessage(slug: string, result: RecoverResult): string {
  if (result.action === "rolled-back") {
    return `已回滚 ${slug} 上次未完成的写入（${result.files} 个文件），请重跑构建后再继续`;
  }
  return `${slug} 上次写入已完成，只清理了事务日志`;
}
