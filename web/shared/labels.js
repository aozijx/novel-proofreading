// 文案词表：审阅页与阅读页共用，不依赖页面状态
export const REVIEW_LABELS = {
  pending: "待审阅",
  approved: "已通过",
  rejected: "已驳回",
  needs_review: "待复核",
  needs_author: "待作者确认",
  false_positive: "误报",
  retained: "保留",
};

export const EXECUTION_LABELS = {
  not_applied: "未执行",
  applied: "已执行",
  verified: "已核验",
  failed: "执行失败",
  rolled_back: "已回滚",
};

export const ACTION_LABELS = {
  replace: "替换",
  retain: "保留",
  insert: "补入",
  delete: "删除",
  mask: "遮蔽",
  blank: "留白",
};

export const LOCATION_LABELS = {
  located: "已定位",
  unresolved: "定位待确认",
  chapter_only: "按章级记录",
  revised: "作者改稿后",
  not_applicable: "不适用",
  unassigned: "未定位",
};

export const BASIS_LABELS = {
  source_conflict: "来源冲突",
  uncertain: "尚不确定",
  editorial: "编辑规范",
};

export function basisLabel(event) {
  const basis = event.problem.basis;
  const label = event.reference_label || "来源";
  if (basis === "also_wrong") return `${label}同错`;
  if (basis === "matched_source") return `${label}对照`;
  if (basis === "no_source") return event.reference_label ? `无${label}原文` : "无参照原文";
  return BASIS_LABELS[basis] || basis;
}

export const RULE_SOURCE_LABELS = {
  original: "原始文本",
  editorial: "编辑规范",
  uncertain: "待确认",
};

export const RISK_LABELS = {
  low: "低",
  medium: "中",
  high: "高",
  critical: "严重",
};

export const VISIBILITY_LABELS = {
  public: "公开",
  internal: "仅内部",
  restricted: "受限",
};

export const APPROVAL_LABELS = {
  pending: "待审批",
  approved: "已批准",
  rejected: "已拒绝",
};

export const PLATFORM_LABELS = {
  original: "原始版本",
  custom: "自定义平台",
};

export const SENSITIVE_PLACEHOLDER = "[敏感内容已隐藏]";
