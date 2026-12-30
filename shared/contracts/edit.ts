// 阅读页改写的共享契约：编辑请求、写入结果、分类词表与最小改动核（引擎与前端共用）
// 直接由引擎与前端 import；不从 shared/contracts/index.ts 再导出，避免进入构建指纹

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
