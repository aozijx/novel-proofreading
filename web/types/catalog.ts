// 书目、索引与统计类型
import type { VolumeRef } from "./chapter.js";
import type { ProofEvent } from "./event.js";

export interface ReferenceSource {
  source_id?: string;
  label?: string;
  official?: boolean;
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

export interface IndexData {
  data_version: string;
  volumes: VolumeRef[];
  unassigned_events: ProofEvent[];
  reference_sources: Record<string, ReferenceSource>;
  stats: BookStats;
  book?: IndexBook;
}
