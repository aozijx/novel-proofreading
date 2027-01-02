// 存储层契约：书籍记录与三张台账表的读写形态、后端接口
import type { BookConfig, SourceManifestEntry } from "../../../contracts/index.ts";

// 三张台账表：章节表、事件表、审阅决策表
export const LEDGER_TABLES = ["chapters", "events", "decisions"] as const;

export type LedgerTableName = (typeof LEDGER_TABLES)[number];

// 三张台账在 book.sources 里的逻辑源名，同时是 manifest.sources 的键
export const TABLE_SOURCE_KEYS = {
  chapters: "chapters_csv",
  events: "events_csv",
  decisions: "review_csv",
} as const satisfies Record<LedgerTableName, string>;

export type LedgerSourceKey = (typeof TABLE_SOURCE_KEYS)[LedgerTableName];

export function isLedgerSourceKey(name: string): name is LedgerSourceKey {
  return (Object.values(TABLE_SOURCE_KEYS) as string[]).includes(name);
}

// 一行记录：缺列的字段值为 null，多出的单元格放在 extra
export interface TableRow {
  values: Record<string, string | null>;
  extra: string[];
}

export interface TableSnapshot {
  fields: readonly string[];
  rows: readonly TableRow[];
}

// 台账源摘要条目，与 manifest.sources 的条目同形
export type SourceDigest = SourceManifestEntry;

export interface LedgerReader {
  // 整张表快照
  readTable(table: LedgerTableName): TableSnapshot;
  // 三张台账对应的源摘要条目
  sourceDigests(): Readonly<Record<string, SourceDigest>>;
}

export interface LedgerSession extends LedgerReader {
  // 整表替换：会话内立即对读取可见，commit 前可整体回滚。
  // 行值可为 null（缺列），写回时行尾的 null 不落单元格，读回来仍是 null
  replaceTable(
    table: LedgerTableName,
    fields: readonly string[],
    rows: ReadonlyArray<Readonly<Record<string, string | null>>>,
  ): void;
  commit(): void;
  rollback(): void;
}

export interface Store {
  // 列出可用的书（书定位），按书目录名码点排序
  listBooks(root?: string): string[];
  // 按目录名或 slug 找到唯一一本书
  resolveBook(value: string, root?: string): string;
  // 取一本通过 schema 与路径校验的书配置
  getBook(bookDir: string): BookConfig;
  // 只读台账读取器
  reader(bookDir: string, book: BookConfig): LedgerReader;
  // 写会话：replaceTable 落盘，commit 定型，rollback 还原
  session(bookDir: string, book: BookConfig): LedgerSession;
}
