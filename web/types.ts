// 共享数据类型：与 dist/data 的 JSON 契约对应。
// 可选/可空字段在 core/validate.ts 的载入边界归一化，模块内部拿到的都是补齐后的结构。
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

export interface ReferenceSource {
  source_id?: string;
  label?: string;
  official?: boolean;
}

export interface BookEntry {
  slug: string;
  title: string;
  author: string;
  visibility: string;
  data_path: string;
  data_version: string;
  cover?: string;
  cover_text?: string;
}

export interface Catalog {
  books: BookEntry[];
}

export interface IndexBook {
  slug: string;
  title: string;
  author: string;
  visibility: string;
  cover?: string;
  cover_text?: string;
}

export interface Category {
  primary: string | null;
  secondary: string | null;
}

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

export interface LocatedEventLocation extends EventLocationBase {
  status: "located";
  chapter_id: string;
  pid: string;
  span: [number, number];
}

export interface OtherEventLocation extends EventLocationBase {
  status: Exclude<LocationStatus, "located">;
}

export type EventLocation = LocatedEventLocation | OtherEventLocation;

export interface EventProblem {
  category: Category;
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

export interface BookStats {
  events: number;
  chapters: number;
  needs_review: number;
  sensitive: number;
  unresolved: number;
  volumes?: number;
  located?: number;
  chapter_only?: number;
  revised?: number;
  unassigned?: number;
  conflicts?: number;
  by_review_status?: Record<string, number>;
  by_execution_status?: Record<string, number>;
}

export interface IndexData {
  data_version: string;
  volumes: VolumeRef[];
  unassigned_events: ProofEvent[];
  reference_sources: Record<string, ReferenceSource>;
  stats: BookStats;
  book?: IndexBook;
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

export interface DiffOperation {
  type: "equal" | "delete" | "insert";
  text: string;
}

export type FontFamilyKey = "serif" | "kai" | "fangsong" | "sans" | "yahei" | "youyuan" | "dengxian" | "system";
export type ReadingPresetKey = "theme" | "paper" | "sepia" | "green" | "night";
export type ReadingPresetName = ReadingPresetKey | "custom" | "";

export interface ReaderSettings {
  fontSize: number;
  fontFamily: FontFamilyKey;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  paragraphGap: number;
  readingWidth: number;
  textAlign: "justify" | "left";
  color: string;
  backgroundColor: string;
  preset: ReadingPresetName;
}

// 路由是四选一的显式形态：根、书、章节、未分章事件，避免「字段都可选」带来的猜测
export type RouteInfo =
  | { kind: "root"; slug: null; chapterId: null; unassigned: false; eventId: null }
  | { kind: "book"; slug: string; chapterId: null; unassigned: false; eventId: null }
  | { kind: "chapter"; slug: string; chapterId: string; unassigned: false; eventId: string | null }
  | { kind: "unassigned"; slug: string; chapterId: null; unassigned: true; eventId: string | null };

export interface BookListOptions {
  books: BookEntry[];
  currentSlug?: string | null;
  hrefFor: (slug: string) => string;
}

export interface VolumeTreeOptions {
  volumes: VolumeRef[];
  currentChapterId?: string | null;
  currentVolumeId?: string | null;
  hrefFor: (chapterId: string) => string;
  eventUnit?: string;
  signature?: string;
}

export interface BookListElement extends HTMLElement {
  render(options: BookListOptions): void;
}

export interface VolumeTreeElement extends HTMLElement {
  render(options: VolumeTreeOptions): void;
}

export interface SensitiveGateElement extends HTMLElement {
  open: boolean;
  returnValue: string;
  showModal(): void;
  close(value?: string): void;
}
