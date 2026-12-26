// 书目、索引、统计与清单契约（前后端共享）
import type { Visibility } from "./book.ts";
import type { WireVolumeRef, VolumeRef } from "./chapter.ts";
import type { ProofEvent, WireProofEvent } from "./event.ts";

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
  cover_text?: string;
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
  cover_text?: string;
}

export interface BookStats {
  events: number;
  chapters: number;
  needs_review: number;
  sensitive: number;
  unresolved: number;
  volumes?: number;
  located?: number;
  chapter_only?: number;
  revised?: number;
  unassigned?: number;
  conflicts?: number;
  by_review_status?: Record<string, number>;
  by_execution_status?: Record<string, number>;
}

// 引擎落盘时统计字段全部齐备
export interface WireBookStats extends BookStats {
  volumes: number;
  located: number;
  chapter_only: number;
  revised: number;
  unassigned: number;
  conflicts: number;
  by_review_status: Record<string, number>;
  by_execution_status: Record<string, number>;
}

// 前端读取的索引形态（事件与卷引用为归一化类型）
export interface IndexData {
  data_version: string;
  volumes: VolumeRef[];
  unassigned_events: ProofEvent[];
  reference_sources: Record<string, ReferenceSource>;
  stats: BookStats;
  book?: IndexBook;
}

// ---- 引擎产物原始形态 ----

export interface SourceManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
}

export interface BookIndex {
  schema_version: string;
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
