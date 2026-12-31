// 阅读页改写的共享契约：编辑请求、写入结果、分类词表与最小改动核（引擎与前端共用）
// 直接由引擎与前端 import；不从 contracts/index.ts 再导出（ledger/vocabulary.ts 引用 CategoryMapData，仍计入构建指纹）

export interface ReaderEdit {
  chapter_id: string;
  paragraph_id: string;
  // 编辑时该段的完整文本：服务端据此确认偏移仍对应当前正文
  paragraph_text: string;
  // 编辑范围在 paragraph_text 中的码点区间 [start, end)
  start: number;
  end: number;
  before: string;
  after: string;
  category: string;
  subcategory: string;
  description: string;
  reason: string;
}

export interface EditStats {
  unresolved: number;
  needs_review: number;
  conflicts: number;
}

export interface EditResult {
  applied: number;
  eventId: string;
  decisionId: string;
  dataVersion: string;
  stats: EditStats;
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

export type EditMode = "server" | "patch" | "off";

export const EDIT_API_VERSION = 1;

// 能力探测响应：前端只认 mode 与 api_version，其余字段按需使用
export interface EditCapabilities {
  mode: EditMode;
  api_version: number;
  apply: boolean;
  revert: boolean;
  drop: boolean;
  patches: boolean;
  vocabulary: boolean;
}

export type PatchStatus = "pending" | "exported";

// 补丁粒度是整段：base 是编辑时的原段与内容版本，edit 是整段改写请求
export interface EditPatchBase {
  book: string;
  chapter_id: string;
  paragraph_id: string;
  paragraph_text: string;
  content_version: string;
}

export interface EditPatch {
  version: 1;
  kind: "edit";
  id: string;
  base: EditPatchBase;
  edit: ReaderEdit;
  created_at: string;
}

// 删除补丁：patch 模式（静态站、本地 dev 无写服务）落成补丁，导入时删记录，已落地的改动一并改回正文
export interface DropPatch {
  version: 1;
  kind: "drop";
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

// 一条补丁要么是整段改写，要么是删一条记录
export type PatchEntry = EditPatch | DropPatch;

export function isDropPatch(entry: PatchEntry): entry is DropPatch {
  return entry.kind === "drop";
}

export interface StoredEditPatch {
  patch: PatchEntry;
  status: PatchStatus;
}

// 导出文件与 HTTP 导入共用：单文件可含多条补丁
export interface EditPatchFile {
  version: 1;
  patches: PatchEntry[];
}

export interface ChangeCore {
  // 公共前缀的码点长度：改动核在编辑范围中的起点
  prefixLength: number;
  beforeCore: string;
  afterCore: string;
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
