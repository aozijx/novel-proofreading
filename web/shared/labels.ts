// 文案词表：审阅视图与阅读视图共用，不依赖页面状态
import type {
  ApprovalStatus,
  ComplianceAction,
  ComplianceVisibility,
  EventAction,
  ExecutionStatus,
  LocationStatus,
  ProofEvent,
  ReferenceSource,
  ReviewStatus,
  RiskLevel,
} from "../types.js";

const REVIEW_LABELS = {
  pending: "待审阅",
  approved: "已通过",
  rejected: "已驳回",
  needs_review: "待复核",
  needs_author: "待作者确认",
  false_positive: "误报",
  retained: "保留",
} as const satisfies Record<ReviewStatus, string>;

// 审阅状态可能来自旧数据或未知值：查不到词表时回退原值
export function reviewLabel(status: string): string {
  return (REVIEW_LABELS as Readonly<Record<string, string>>)[status] ?? status;
}

export const EXECUTION_LABELS = {
  not_applied: "未执行",
  applied: "已执行",
  verified: "已核验",
  failed: "执行失败",
  rolled_back: "已回滚",
} as const satisfies Record<ExecutionStatus, string>;

export const ACTION_LABELS = {
  replace: "替换",
  retain: "保留",
  insert: "补入",
  delete: "删除",
  mask: "遮蔽",
  blank: "留白",
} as const satisfies Record<EventAction | ComplianceAction, string>;

export const LOCATION_LABELS = {
  located: "已定位",
  unresolved: "定位待确认",
  chapter_only: "按章级记录",
  revised: "作者改稿后",
  not_applicable: "不适用",
  unassigned: "未定位",
} as const satisfies Record<LocationStatus, string>;

const BASIS_LABELS: Record<string, string> = {
  source_conflict: "来源冲突",
  uncertain: "尚不确定",
  editorial: "编辑规范",
};

// 参照来源标签：事件只留 reference_source_id，label/official 查 index.json 的 reference_sources。
export function referenceSourceOf(
  event: ProofEvent,
  referenceSources?: Record<string, ReferenceSource> | null,
): { id: string; label: string; official: boolean } | null {
  if (!referenceSources || typeof referenceSources !== "object") return null;
  const id = event.reference_source_id;
  if (!id) return null;
  const source = referenceSources[id];
  if (!source) return null;
  return { id, label: source.label || id, official: Boolean(source.official) };
}

export function basisLabel(event: ProofEvent, referenceSources: Record<string, ReferenceSource> | null = null): string {
  const basis = event.problem.basis || "";
  const source = referenceSourceOf(event, referenceSources);
  if (basis === "also_wrong") return `${source?.label || "来源"}同错`;
  if (basis === "matched_source") return `${source?.label || "来源"}对照`;
  if (basis === "no_source") return source ? `无${source.label}原文` : "无参照原文";
  return BASIS_LABELS[basis] || basis;
}

export const RULE_SOURCE_LABELS: Record<string, string> = {
  original: "原始文本",
  editorial: "编辑规范",
  uncertain: "待确认",
};

export const RISK_LABELS = {
  low: "低",
  medium: "中",
  high: "高",
  critical: "严重",
} as const satisfies Record<RiskLevel, string>;

export const VISIBILITY_LABELS = {
  public: "公开",
  internal: "仅内部",
  restricted: "受限",
} as const satisfies Record<ComplianceVisibility, string>;

export const APPROVAL_LABELS = {
  pending: "待审批",
  approved: "已批准",
  rejected: "已拒绝",
} as const satisfies Record<ApprovalStatus, string>;

export const PLATFORM_LABELS: Record<string, string> = {
  original: "原始版本",
  custom: "自定义平台",
};

export const SENSITIVE_PLACEHOLDER = "[敏感内容已隐藏]";

// 界面动作文案：按钮、空态、错误标题与重试入口共用，消掉“载入失败 / 重新载入”这类同词重复
export const COPY = {
  retry: "再试一次",
  loadFailedTitle: "内容没能打开",
  bookMissing: "没有这本书",
  chapterMissing: "没有这一章",
  emptyPatches: "没有待导出改动",
  techDetail: "技术细节",
  noReason: "未记录修改理由。",
  sensitiveHiddenRead: "含敏感内容，修改前后与说明已隐藏。",
  sensitiveHiddenReview: "含敏感内容，原文、上下文与说明已隐藏。",
  sensitiveHiddenNow: "原文、上下文与说明未写入当前页。",
  sensitiveShownNotice: "仅当前会话可见，不代表允许公开。",
  noLocatedRange: "这条没有可唯一定位的正文，请到审阅视图核查来源。",
  detailEmptyTitle: "选择一条校对事件",
  detailEmptyHint: "查看修改前后、正文定位与来源对照。",
  editTitleRange: "改选中",
  editTitleParagraph: "改这段",
  editTitleEvent: "改这条记录",
  editSubmitServer: "保存",
  editSubmitPatch: "存为待导出",
  editBusy: "保存中…",
  revertSubmit: "撤销",
  revertNote: "阅读页改写：撤销后正文改回原文，记录与审阅状态一并删除。",
  dropSubmit: "删除",
  dropNote: "记录和审阅状态都会删除，正文不再标出这一处。",
  dropNoteRestore: "这条改写会撤销：正文改回原文，记录与审阅状态一并删除。",
  dropNoteApplied: "正文会改回原文，记录与审阅状态一并删除。",
  // 没有写服务时（静态站、本地 dev）删除只能存成待导出的一步，正文此刻不动
  dropSubmitPatch: "存为待导出",
  dropNotePatch: "先存为待导出；导入后删除记录与审阅状态，正文不动。",
  dropNotePatchRestore: "先存为待导出；导入后正文改回原文，并删除记录与审阅状态。",
} as const;

// 事件参照原文的展示参数：审阅与阅读两处详情共用同一套来源解析
export function referenceViewProps(
  event: ProofEvent,
  referenceSources?: Record<string, ReferenceSource> | null,
): { text: string; label: string; sourceId: string; official: boolean; basis: string } {
  const source = referenceSourceOf(event, referenceSources);
  return {
    text: event.reference_text ?? "",
    label: source?.label || "",
    sourceId: event.reference_source_id || "",
    official: source?.official || false,
    basis: basisLabel(event, referenceSources),
  };
}
