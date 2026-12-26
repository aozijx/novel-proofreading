// 事件与定位契约（前后端共享）：同一套类型供 web/ 与 Node 引擎引用
// 归一化模型（ProofEvent / EventLocation）供渲染与校验后消费；Wire* 是产物 JSON 的原始形态（缺省字段可省略）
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

// 归一化事件：前端校验后与引擎读取边界消费的形态（缺省值已补齐）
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

// ---- 产物 JSON 原始形态（缺省语义：空 tags / origin=proofread / relocated=false 等可省略）----

export interface WireEventDeletion {
  at: number;
  text?: string;
}

export interface WireEventLocation {
  volume_id?: string;
  chapter_id: string | null;
  parts?: LocationPart[];
  offset_unit?: string;
  pid: string | null;
  span: [number, number] | null;
  occurrence?: number | null;
  status: LocationStatus;
  anchor: string | null;
  relocated?: boolean;
  deletion?: WireEventDeletion | null;
}

export interface WireEventSource {
  origin?: SourceOrigin;
  row: number;
  chapter?: string;
  raw_type?: string;
}

export interface WireEventProblem {
  category: {
    primary: string | null;
    secondary: string | null;
  };
  tags?: string[];
  description: string;
  basis: ProblemBasis;
  rule_source: string | null;
  reference: string | null;
}

export interface WireEventChange {
  action: EventAction;
  before: string | null;
  after: string | null;
  origin?: ChangeOrigin;
}

export interface WireProofEvent {
  eid: string;
  source: WireEventSource;
  location: WireEventLocation;
  problem: WireEventProblem;
  change: WireEventChange;
  review: EventReview;
  execution: EventExecution;
  compliance: Compliance | null;
  conflict: Conflict | null;
  reference_source_id: string | null;
  reference_label?: string | null;
  reference_official?: boolean;
  reference_text: string | null;
}
