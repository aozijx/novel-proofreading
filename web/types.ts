// 共享数据类型：与 dist/data 的 JSON 契约对应，只列前端实际读取的字段
export interface ReferenceSource {
  label?: string;
  official?: boolean;
  [key: string]: unknown;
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
  [key: string]: unknown;
}

export interface Catalog {
  books: BookEntry[];
  [key: string]: unknown;
}

export interface Category {
  primary?: string;
  secondary?: string;
  [key: string]: unknown;
}

export interface EventChange {
  action?: string;
  before?: string | null;
  after?: string | null;
  origin?: string;
  [key: string]: any;
}

export interface LocationPart {
  pid: string;
  span?: [number, number] | null;
  [key: string]: any;
}

export interface EventDeletion {
  at?: number | null;
  text?: string | null;
  [key: string]: any;
}

export interface EventLocation {
  status: string;
  chapter_id?: string | null;
  pid?: string | null;
  span?: [number, number] | null;
  parts?: LocationPart[] | null;
  deletion?: EventDeletion | null;
  occurrence?: number | null;
  [key: string]: any;
}

export interface EventProblem {
  category: Category;
  description?: string;
  tags?: string[];
  basis?: string;
  rule_source?: string;
  reference?: string;
  [key: string]: any;
}

export interface EventSource {
  raw_type?: string;
  chapter?: string;
  origin?: string;
  row?: number;
  [key: string]: any;
}

export interface EventReview {
  status: string;
  [key: string]: any;
}

export interface EventExecution {
  status: string;
  [key: string]: any;
}

export interface Compliance {
  visibility?: string;
  target_platform?: string;
  risk_level?: string;
  action?: string;
  approval_required?: boolean;
  approval_status?: string;
  [key: string]: any;
}

export interface Conflict {
  id: string;
  status: string;
  related_event_ids: string[];
  [key: string]: any;
}

export interface ProofEvent {
  eid: string;
  problem: EventProblem;
  change: EventChange;
  location: EventLocation;
  source: EventSource;
  review: EventReview;
  execution: EventExecution;
  compliance?: Compliance | null;
  conflict?: Conflict | null;
  reference_text?: string;
  reference_source_id?: string | null;
  [key: string]: any;
}

export interface Paragraph {
  pid: string;
  text: string;
  [key: string]: unknown;
}

export interface ChapterInfo {
  id: string;
  title: string;
  volume_id: string;
  source_line?: number;
  line_gaps?: [number, number][];
  [key: string]: any;
}

export interface ChapterRef {
  id: string;
  title: string;
  volume_id?: string;
  file: string;
  text_file?: string;
  event_count: number;
  [key: string]: any;
}

export interface VolumeRef {
  id: string;
  title: string;
  chapters?: ChapterRef[];
  [key: string]: any;
}

export interface BookStats {
  events: number;
  chapters: number;
  volumes?: number;
  located?: number;
  unresolved?: number;
  revised?: number;
  unassigned?: number;
  conflicts?: number;
  needs_review: number;
  sensitive: number;
  [key: string]: any;
}

export interface IndexData {
  data_version: string;
  volumes: VolumeRef[];
  unassigned_events?: ProofEvent[];
  reference_sources?: Record<string, ReferenceSource>;
  stats: BookStats;
  book?: { cover?: string; [key: string]: any };
  [key: string]: any;
}

export interface TextPayload {
  chapter_id: string;
  paragraphs: Paragraph[];
  [key: string]: any;
}

export interface ChapterData {
  chapter: ChapterInfo;
  events?: ProofEvent[];
  paragraphs?: Paragraph[];
  text?: TextPayload | null;
  [key: string]: any;
}

export interface DiffOperation {
  type: "equal" | "delete" | "insert";
  text: string;
}

export interface ReaderSettings {
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  paragraphGap: number;
  readingWidth: number;
  textAlign: "justify" | "left";
  color: string;
  backgroundColor: string;
  preset: string;
  [key: string]: string | number;
}

export interface RouteInfo {
  slug?: string;
  chapterId?: string | null;
  unassigned?: boolean;
  eventId?: string | null;
}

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
