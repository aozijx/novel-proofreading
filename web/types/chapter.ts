// 章节与正文分片类型
import type { ProofEvent } from "./event.js";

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

export interface ChapterData {
  chapter: ChapterInfo;
  events: ProofEvent[];
  paragraphs?: Paragraph[];
  text: TextPayload | null;
}
