// 事件与定位类型：定位按形态判别，渲染时不必反复判空
export type EventAction = "replace" | "retain" | "insert" | "delete";
export type ReviewStatus = "pending" | "approved" | "rejected" | "needs_review" | "needs_author" | "false_positive" | "retained";
export type ReviewPriority = "low" | "normal" | "high" | "urgent";
export type ExecutionStatus = "not_applied" | "applied" | "verified" | "failed" | "rolled_back";
export type LocationStatus = "located" | "unresolved" | "not_applicable" | "chapter_only" | "unassigned" | "revised";
export type ProblemBasis = "also_wrong" | "matched_source" | "no_source" | "source_conflict" | "uncertain" | "editorial";
export type RiskLevel = "low" | "medium" | "high" | "critical";
export type ComplianceVisibility = "public" | "internal" | "restricted";
export type ComplianceAction = "replace" | "delete" | "mask" | "blank" | "retain";
export type ApprovalStatus = "pending" | "approved" | "rejected";
export type ConflictStatus = "unresolved" | "resolved";
export type ChangeOrigin = "proofread" | "author_revision";
export type SourceOrigin = "events.csv" | "review_decisions.csv";

export interface LocationPart {
  pid: string;
  span: [number, number];
}

export interface EventDeletion {
  at: number;
  text: string | null;
}

interface EventLocationBase {
  chapter_id: string | null;
  pid: string | null;
  span: [number, number] | null;
  anchor: string | null;
  volume_id: string;
  occurrence: number | null;
  relocated: boolean;
  parts: LocationPart[];
  deletion: EventDeletion | null;
}

interface LocatedLocationBase extends EventLocationBase {
  status: "located";
  chapter_id: string;
  pid: string;
  span: [number, number];
}

// 单段区间：改动完整落在同一段的 [start, end)
export interface SingleParagraphLocation extends LocatedLocationBase {
  kind: "single";
  parts: [];
  deletion: null;
}

// 跨段改动：parts 至少两段，每段各带区间；主 pid/span 为第一段
export interface MultiParagraphLocation extends LocatedLocationBase {
  kind: "multi";
  parts: [LocationPart, LocationPart, ...LocationPart[]];
  deletion: null;
}

// 纯删字：被删的字已不在正文，deletion.at 是删除点
export interface DeletionLocation extends LocatedLocationBase {
  kind: "deletion";
  parts: [];
  deletion: EventDeletion;
}

export type LocatedEventLocation = SingleParagraphLocation | MultiParagraphLocation | DeletionLocation;

// 章级记录：只到章，没有段落与区间
export interface ChapterOnlyLocation extends EventLocationBase {
  status: "chapter_only";
  kind: "chapter_only";
  chapter_id: string;
  pid: null;
  span: null;
  parts: [];
  deletion: null;
}

// 未定位 / 不适用：保留原始字段便于核对，但渲染按「没有区间」处理
export interface UnresolvedLocation extends EventLocationBase {
  status: "unresolved" | "not_applicable";
  kind: "unresolved";
  parts: [];
  deletion: null;
}

// 未分章事件
export interface UnassignedLocation extends EventLocationBase {
  status: "unassigned";
  kind: "unassigned";
  parts: [];
  deletion: null;
}

// 作者改稿后：旧句不在当前正文
export interface RevisedLocation extends EventLocationBase {
  status: "revised";
  kind: "revised";
  parts: [];
  deletion: null;
}

export type OtherEventLocation = ChapterOnlyLocation | UnresolvedLocation | UnassignedLocation | RevisedLocation;
export type EventLocation = LocatedEventLocation | OtherEventLocation;
export type EventLocationKind = EventLocation["kind"];

export interface EventProblem {
  category: {
    primary: string | null;
    secondary: string | null;
  };
  description: string;
  basis: ProblemBasis;
  rule_source: string | null;
  reference: string | null;
  tags: string[];
}

export interface EventChange {
  action: EventAction;
  before: string | null;
  after: string | null;
  origin: ChangeOrigin;
}

export interface EventReview {
  status: ReviewStatus;
  priority: ReviewPriority;
}

export interface EventExecution {
  status: ExecutionStatus;
}

export interface EventSource {
  row: number;
  chapter: string;
  origin: SourceOrigin;
  raw_type?: string;
}

export interface Compliance {
  risk_level: RiskLevel;
  action: ComplianceAction;
  visibility: ComplianceVisibility;
  target_platform: string;
  approval_required: boolean;
  approval_status: ApprovalStatus;
  approval_by: string | null;
  approval_at: string | null;
  compliance_note?: string;
}

export interface Conflict {
  id: string;
  status: ConflictStatus;
  related_event_ids: string[];
}

export interface ProofEvent {
  eid: string;
  source: EventSource;
  location: EventLocation;
  problem: EventProblem;
  change: EventChange;
  review: EventReview;
  execution: EventExecution;
  compliance: Compliance | null;
  conflict: Conflict | null;
  reference_source_id: string | null;
  reference_text: string | null;
  reference_label?: string | null;
  reference_official?: boolean;
}
