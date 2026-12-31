// 写接口的共享契约：正文改动请求、写入结果、分类词表与最小改动核（引擎与前端共用）
// 直接由引擎与前端 import；不从 contracts/index.ts 再导出（ledger/vocabulary.ts 引用 CategoryMapData，仍计入构建指纹）

export interface TextChange {
  chapter_id: string;
  paragraph_id: string;
  // 写入时该段的完整文本：服务端据此确认偏移仍对应当前正文
  paragraph_text: string;
  // 改动范围在 paragraph_text 中的码点区间 [start, end)
  start: number;
  end: number;
  before: string;
  after: string;
  category: string;
  subcategory: string;
  description: string;
  reason: string;
}

// 替换一条既有校对记录的改正文字与说明依据；原文与位置由引擎按记录反查
export interface EventUpdate {
  event_id: string;
  after: string;
  category: string;
  subcategory: string;
  description: string;
  reason: string;
}

export interface WriteStats {
  unresolved: number;
  needs_review: number;
  conflicts: number;
}

export interface WriteResult {
  applied: number;
  eventId: string;
  decisionId: string;
  dataVersion: string;
  stats: WriteStats;
}

export interface CategoryOption {
  code: string;
  label: string;
}

export interface SecondaryCategoryOption extends CategoryOption {
  parent: string;
}

export interface CategoryVocabulary {
  version: number;
  primaries: CategoryOption[];
  secondaries: SecondaryCategoryOption[];
}

// category_map.json 原始结构：引擎、服务端与 patch 模式共用同一份适配
export interface CategoryMapData {
  version?: number;
  description?: string;
  labels?: {
    primary?: Record<string, string>;
    secondary?: Record<string, string>;
  };
  secondary_parent?: Record<string, string>;
  [key: string]: unknown;
}

export function categoryVocabularyFromMap(map: CategoryMapData): CategoryVocabulary {
  const labels = map.labels ?? {};
  return {
    version: map.version ?? 0,
    primaries: Object.entries(labels.primary ?? {}).map(([code, label]) => ({ code, label })),
    secondaries: Object.entries(labels.secondary ?? {}).map(([code, label]) => ({
      code,
      label,
      parent: map.secondary_parent?.[code] ?? "",
    })),
  };
}

export type WriteMode = "server" | "patch" | "off";

export const WRITE_API_VERSION = 2;

// 能力探测响应：前端只认 mode 与 api_version，其余字段按需使用
export interface WriteCapabilities {
  mode: WriteMode;
  api_version: number;
  write_text: boolean;
  restore_text: boolean;
  delete_event: boolean;
  import_patches: boolean;
  vocabulary: boolean;
}

export type PatchStatus = "pending" | "exported";

export const PATCH_VERSION = 2;

// 补丁粒度是整段：base 是写入时的原段与内容版本，change 是整段改动请求
export interface TextPatchBase {
  book: string;
  chapter_id: string;
  paragraph_id: string;
  paragraph_text: string;
  content_version: string;
}

export interface TextPatch {
  version: 2;
  kind: "text";
  id: string;
  base: TextPatchBase;
  change: TextChange;
  created_at: string;
}

// 删除记录补丁：patch 模式（静态站、本地 dev 无写服务）落成补丁，导入时删记录，已落地的改动一并改回正文
export interface DeleteEventPatch {
  version: 2;
  kind: "delete-event";
  id: string;
  book: string;
  content_version: string;
  event_id: string;
  // 展示用：这条记录属于哪一章哪一段，可能为空（章级、未定位等）
  chapter_id: string;
  paragraph_id: string;
  before: string;
  after: string;
  created_at: string;
}

// 替换记录补丁：patch 模式改写既有记录时落成补丁，导入时在原记录上更新改正与分类
export interface UpdateEventPatch {
  version: 2;
  kind: "update-event";
  id: string;
  book: string;
  content_version: string;
  event_id: string;
  chapter_id: string;
  paragraph_id: string;
  before: string;
  after: string;
  category: string;
  subcategory: string;
  description: string;
  reason: string;
  created_at: string;
}

// 一条补丁：整段文本改动、删一条记录或替换一条记录
export type PatchEntry = TextPatch | DeleteEventPatch | UpdateEventPatch;

export function patchBook(entry: PatchEntry): string {
  return entry.kind === "text" ? entry.base.book : entry.book;
}

export interface StoredPatch {
  patch: PatchEntry;
  status: PatchStatus;
}

// 导出文件与 HTTP 导入共用：单文件可含多条补丁
export interface PatchFile {
  version: 2;
  patches: PatchEntry[];
}

export interface ChangeCore {
  // 公共前缀的码点长度：改动核在编辑范围中的起点
  prefixLength: number;
  beforeCore: string;
  afterCore: string;
}

export interface SegmentRange {
  start: number;
  end: number;
}

// 台账区间有两种口径：阅读页改写存改动核起点，历史行存整段 after 起点。
// 按哪一种能在正文里对上 segment 取落点，返回码点区间；都对不上返回 null。
export function locateSegment(
  chars: readonly string[],
  segment: string,
  spanStart: number,
  prefixLength: number,
): SegmentRange | null {
  const width = Array.from(segment).length;
  for (const start of [spanStart - prefixLength, spanStart]) {
    if (start < 0 || start + width > chars.length) continue;
    if (chars.slice(start, start + width).join("") === segment) return { start, end: start + width };
  }
  return null;
}

// 按 Unicode 码点去掉公共前缀与公共后缀，得到真正改动的核
export function changeCore(before: string, after: string): ChangeCore {
  const left = Array.from(before);
  const right = Array.from(after);
  let prefix = 0;
  while (prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < left.length - prefix &&
    suffix < right.length - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return {
    prefixLength: prefix,
    beforeCore: left.slice(prefix, left.length - suffix).join(""),
    afterCore: right.slice(prefix, right.length - suffix).join(""),
  };
}
