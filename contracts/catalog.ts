// 书目、索引、统计与清单契约（前后端共享）
import type { Visibility } from "./book.ts";
import type { WireVolumeRef, VolumeRef } from "./chapter.ts";
import type { ProofEvent, WireProofEvent } from "./event.ts";

// 产物协议版本：引擎写入 index.json / manifest.json；前端只接受 [最低支持, 最高支持] 窗口内的版本
// 字段增删改、缺省语义或偏移单位（当前固定为 Unicode 码点）变化时必须递增，并同步前端支持窗口
export const ARTIFACT_SCHEMA_VERSION = "3.2.0";
export const MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION = ARTIFACT_SCHEMA_VERSION;
export const MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION = ARTIFACT_SCHEMA_VERSION;

export interface ReferenceSource {
  source_id?: string;
  label?: string;
  official?: boolean;
}

export interface ReferenceSourceInfo extends ReferenceSource {
  source_id: string;
  label: string;
  official: boolean;
}

export interface BookEntry {
  slug: string;
  title: string;
  author: string;
  visibility: string;
  data_path: string;
  data_version: string;
  cover?: string;
  cover_text: string;
}

export interface Catalog {
  books: BookEntry[];
}

export interface IndexBook {
  slug: string;
  title: string;
  author: string;
  visibility: string;
  cover?: string;
  cover_text: string;
}

export interface BookStats {
  events: number;
  chapters: number;
  needs_review: number;
  sensitive: number;
  unresolved: number;
  volumes: number;
  located: number;
  chapter_only: number;
  revised: number;
  unassigned: number;
  conflicts: number;
  by_review_status: Record<string, number>;
  by_execution_status: Record<string, number>;
}

// 引擎落盘时统计字段全部齐备
export type WireBookStats = BookStats;

// 前端读取的索引形态（事件与卷引用为归一化类型）
export interface IndexData {
  schema_version: string;
  // 内容版本：只由 schema/构建开关/book.json 与三表正文决定，用于判断内容是否变化
  content_version: string;
  // 数据版本：hash(content_version + build_version)，仅用作分片缓存键，随代码指纹变化
  data_version: string;
  book: IndexBook;
  volumes: VolumeRef[];
  unassigned_events: ProofEvent[];
  reference_sources: Record<string, ReferenceSourceInfo>;
  stats: BookStats;
}

// ---- 引擎产物原始形态 ----

export interface SourceManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
}

export interface BookIndex {
  schema_version: string;
  content_version: string;
  data_version: string;
  book: IndexBook;
  reference_sources: Record<string, ReferenceSourceInfo>;
  volumes: WireVolumeRef[];
  stats: WireBookStats;
  unassigned_events: WireProofEvent[];
}

export interface BookManifest {
  schema_version: string;
  build_version: string;
  content_version: string;
  data_version: string;
  generated_at: string;
  build_flags: { only_with_events: boolean };
  sources: Record<string, SourceManifestEntry>;
  stats: WireBookStats;
}

export interface BooksCatalogEntry extends BookEntry {
  visibility: Visibility;
  cover_text: string;
}

export interface BooksCatalog {
  books: BooksCatalogEntry[];
}

export interface NeedsReviewRow {
  eid: string;
  章节: string;
  问题: string;
  说明: string;
}
