// CSV 后端：书籍记录来自书目录里的 book.json，三张台账是 book.sources 指向的 CSV 文件
import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { errorMessage } from "../common/error.ts";
import { acquireBookLock } from "../common/lock.ts";
import { ROOT, resolveInside } from "../common/paths.ts";
import { csvText, readCsvFields } from "../io/csv.ts";
import { isDirectory, isFile, readBytes, writeBytesAtomic } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { readJsonFile } from "../io/json.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { assertBookConfig } from "../validate/schemas.ts";
import { LEDGER_TABLES, TABLE_SOURCE_KEYS } from "./types.ts";
import type { BookConfig } from "../../../contracts/index.ts";
import type {
  LedgerReader,
  LedgerSession,
  LedgerSourceKey,
  LedgerTableName,
  SourceDigest,
  Store,
  TableSnapshot,
} from "./types.ts";

function tablePath(bookDir: string, book: BookConfig, table: LedgerTableName): string {
  return resolveInside(bookDir, book.sources[TABLE_SOURCE_KEYS[table]]);
}

function digestOf(book: BookConfig, table: LedgerTableName, payload: Buffer): SourceDigest {
  const relativePath = book.sources[TABLE_SOURCE_KEYS[table]];
  return { path: relativePath, bytes: payload.length, sha256: sha256Hex(payload) };
}

function createCsvReader(bookDir: string, book: BookConfig): LedgerReader {
  return {
    readTable(table) {
      return readCsvFields(tablePath(bookDir, book, table));
    },
    sourceDigests() {
      const result = {} as Record<LedgerSourceKey, SourceDigest>;
      for (const table of LEDGER_TABLES) {
        const key = TABLE_SOURCE_KEYS[table];
        const payload = readBytes(tablePath(bookDir, book, table));
        result[key] = digestOf(book, table, payload);
      }
      return result;
    },
  };
}

interface TableWrite {
  fields: string[];
  rows: Array<Record<string, string | null>>;
}

// 写会话：首次替换某张表前备份原字节；替换立即落盘且对读取可见，rollback 写回原字节，commit 后不再可改。
// 会话期间持有书级写锁，commit / rollback 自动释放：CLI 直接写台账与网页写入互斥
function createCsvSession(bookDir: string, book: BookConfig): LedgerSession {
  const lock = acquireBookLock(bookDir);
  const snapshots = new Map<LedgerTableName, TableSnapshot>();
  const writes = new Map<LedgerTableName, TableWrite>();
  const backups = new Map<LedgerTableName, { path: string; bytes: Buffer }>();
  let finished = false;

  const readTable = (table: LedgerTableName): TableSnapshot => {
    const cached = snapshots.get(table);
    if (cached !== undefined) return cached;
    const snapshot = readCsvFields(tablePath(bookDir, book, table));
    snapshots.set(table, snapshot);
    return snapshot;
  };

  return {
    readTable,
    sourceDigests() {
      const result = {} as Record<LedgerSourceKey, SourceDigest>;
      for (const table of LEDGER_TABLES) {
        const key = TABLE_SOURCE_KEYS[table];
        const write = writes.get(table);
        const payload = write !== undefined
          ? Buffer.from(csvText(write.fields, write.rows), "utf8")
          : readBytes(tablePath(bookDir, book, table));
        result[key] = digestOf(book, table, payload);
      }
      return result;
    },
    replaceTable(table, fields, rows) {
      if (finished) throw new Error("写会话已结束，不能再改台账");
      const path = tablePath(bookDir, book, table);
      if (!backups.has(table)) backups.set(table, { path, bytes: readBytes(path) });
      const copiedFields = [...fields];
      const copiedRows = rows.map((row) => ({ ...row }));
      // 与 readCsvFields 同口径：缺列的字段是 null，不因为换过一次表就变成空串
      snapshots.set(table, {
        fields: copiedFields,
        rows: copiedRows.map((row) => ({
          values: Object.fromEntries(copiedFields.map((name) => [name, row[name] ?? null])),
          extra: [],
        })),
      });
      writes.set(table, { fields: copiedFields, rows: copiedRows });
      writeBytesAtomic(path, Buffer.from(csvText(copiedFields, copiedRows), "utf8"));
    },
    commit() {
      if (finished) return;
      finished = true;
      writes.clear();
      backups.clear();
      lock.release();
    },
    rollback() {
      if (finished) return;
      finished = true;
      try {
        for (const backup of backups.values()) writeBytesAtomic(backup.path, backup.bytes);
        writes.clear();
        backups.clear();
        snapshots.clear();
      } finally {
        // 回滚失败也必须放锁，否则整本书在本进程内一直写不进去
        lock.release();
      }
    },
  };
}

function listBooks(root: string = ROOT): string[] {
  const books: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const bookDir = join(root, entry.name);
    if (isFile(join(bookDir, "book.json"))) books.push(bookDir);
  }
  return books.toSorted((left, right) => compareCodePoints(basename(left), basename(right)));
}

function resolveBook(value: string, root: string = ROOT): string {
  const direct = resolveInside(root, value);
  if (isDirectory(direct) && isFile(resolveInside(direct, "book.json"))) return direct;
  const matches = listBooks(root).filter(
    (bookDir) => readJsonFile<{ slug?: string }>(join(bookDir, "book.json")).slug === value,
  );
  if (matches.length !== 1) throw new Error(`找不到唯一书籍：${value}`);
  return matches[0] as string;
}

// book.json 读进来并过 schema；分卷方式只支持 auto；sources 与 cover 路径都必须留在书目录内
function getBook(bookDir: string): BookConfig {
  const book: unknown = readJsonFile<unknown>(join(bookDir, "book.json"));
  assertBookConfig(book);
  if (book.volume_mode !== "auto") {
    throw new Error("当前仅支持 auto 分卷：卷由正文标题决定，章节归属写在 chapters.csv");
  }
  const checkPath = (relativePath: string, label: string): void => {
    try {
      resolveInside(bookDir, relativePath);
    } catch (error) {
      throw new Error(`${label} 路径无效：${errorMessage(error)}`);
    }
  };
  for (const [name, rel] of Object.entries(book.sources)) checkPath(rel, `book.json sources.${name}`);
  if (book.cover) checkPath(book.cover, "book.json cover");
  return book;
}

export function createCsvStore(): Store {
  return {
    listBooks,
    resolveBook,
    getBook,
    reader: (bookDir, book) => createCsvReader(bookDir, book),
    session: (bookDir, book) => createCsvSession(bookDir, book),
  };
}
