// 构建内存模型：组装产出与提交结果，装配与增量共用类型，避免两个模块互相引用
import type { ParsedChapter, ParsedVolume } from "../text/parse.ts";
import type {
  BookConfig,
  BookIndex,
  BookManifest,
  NeedsReviewRow,
  SourceManifestEntry,
  WireBookStats,
  WireProofEvent,
} from "../../../contracts/index.ts";

// 一本书在内存里的完整模型：输入摘要、章与事件、全局产物对象都在这里，落盘与校验只读它
export interface BookModel {
  bookDir: string;
  book: BookConfig;
  onlyWithEvents: boolean;
  sources: Record<string, SourceManifestEntry>;
  contentVersion: string;
  dataVersion: string;
  volumes: ParsedVolume[];
  chapters: ParsedChapter[];
  chapterById: Map<string, ParsedChapter>;
  events: WireProofEvent[];
  unassigned: WireProofEvent[];
  stats: WireBookStats;
  issues: NeedsReviewRow[];
  index: BookIndex;
  manifest: BookManifest;
}

export interface BuildCommitResult {
  index: BookIndex;
  mode: "full" | "incremental";
  written: number;
  removed: number;
  // 本次实际重写分片的章节 ID（按正文顺序），全量未变或仅全书级文件变化时为空
  changedChapters: string[];
}
