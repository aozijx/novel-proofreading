// 章节与正文分片契约（前后端共享）：归一化前端类型 + 引擎落盘的原始分片类型
import type { ProofEvent, WireProofEvent } from "./event.ts";

export interface Paragraph {
  pid: string;
  text: string;
}

export interface ChapterInfo {
  id: string;
  title: string;
  volume_id: string;
  source_line?: number;
  paragraph_count?: number;
  line_gaps?: [number, number][];
}

export interface ChapterRef {
  id: string;
  title: string;
  file: string;
  text_file?: string;
  event_count: number;
}

export interface VolumeRef {
  id: string;
  title: string;
  chapters: ChapterRef[];
  chapter_count?: number;
  event_count?: number;
}

export interface TextPayload {
  chapter_id: string;
  paragraphs: Paragraph[];
}

// 前端读取后合并的章节数据（卷分片 + 正文分片 + 事件）
export interface ChapterData {
  chapter: ChapterInfo;
  events: ProofEvent[];
  paragraphs?: Paragraph[];
  text: TextPayload | null;
}

// ---- 引擎产物分片的原始形态（构建时全部字段齐备）----

export interface WireChapterInfo extends ChapterInfo {
  source_line: number;
  paragraph_count: number;
  line_gaps: [number, number][];
}

export interface WireChapterRef extends ChapterRef {
  text_file: string;
}

export interface WireVolumeRef extends VolumeRef {
  chapters: WireChapterRef[];
  chapter_count: number;
  event_count: number;
}

export interface VolumePayload {
  chapter: WireChapterInfo;
  events: WireProofEvent[];
}
