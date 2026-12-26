// 运行时数据校验：载入 dist/data 的 JSON 时在边界检查结构并归一化可选字段。
// 构建产物与前端契约不一致时立刻报出具体路径，避免 undefined 错误散落到渲染深处。
import type {
  ApprovalStatus,
  BookEntry,
  BookStats,
  Catalog,
  Category,
  ChangeOrigin,
  ChapterData,
  ChapterInfo,
  ChapterRef,
  Compliance,
  ComplianceAction,
  ComplianceVisibility,
  Conflict,
  ConflictStatus,
  EventAction,
  EventChange,
  EventDeletion,
  EventExecution,
  EventLocation,
  EventProblem,
  EventReview,
  EventSource,
  ExecutionStatus,
  IndexBook,
  IndexData,
  LocationPart,
  LocationStatus,
  Paragraph,
  ProblemBasis,
  ProofEvent,
  ReferenceSource,
  ReviewPriority,
  ReviewStatus,
  RiskLevel,
  SourceOrigin,
  TextPayload,
  VolumeRef,
} from "../types.js";

type JsonObject = Record<string, unknown>;

const EVENT_ACTIONS: readonly EventAction[] = ["replace", "retain", "insert", "delete"];
const REVIEW_STATUSES: readonly ReviewStatus[] = [
  "pending",
  "approved",
  "rejected",
  "needs_review",
  "needs_author",
  "false_positive",
  "retained",
];
const REVIEW_PRIORITIES: readonly ReviewPriority[] = ["low", "normal", "high", "urgent"];
const EXECUTION_STATUSES: readonly ExecutionStatus[] = ["not_applied", "applied", "verified", "failed", "rolled_back"];
const LOCATION_STATUSES: readonly LocationStatus[] = [
  "located",
  "unresolved",
  "not_applicable",
  "chapter_only",
  "unassigned",
  "revised",
];
const PROBLEM_BASES: readonly ProblemBasis[] = [
  "also_wrong",
  "matched_source",
  "no_source",
  "source_conflict",
  "uncertain",
  "editorial",
];
const RISK_LEVELS: readonly RiskLevel[] = ["low", "medium", "high", "critical"];
const COMPLIANCE_ACTIONS: readonly ComplianceAction[] = ["replace", "delete", "mask", "blank", "retain"];
const COMPLIANCE_VISIBILITIES: readonly ComplianceVisibility[] = ["public", "internal", "restricted"];
const APPROVAL_STATUSES: readonly ApprovalStatus[] = ["pending", "approved", "rejected"];
const CONFLICT_STATUSES: readonly ConflictStatus[] = ["unresolved", "resolved"];
const CHANGE_ORIGINS: readonly ChangeOrigin[] = ["proofread", "author_revision"];
const SOURCE_ORIGINS: readonly SourceOrigin[] = ["events.csv", "review_decisions.csv"];

function fail(path: string, message: string): never {
  throw new Error(`数据格式错误（${path}）：${message}`);
}

function asObject(value: unknown, path: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "应为对象");
  return value as JsonObject;
}

function asArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, "应为数组");
  return value;
}

function asString(value: unknown, path: string): string {
  if (typeof value !== "string") fail(path, "应为字符串");
  return value;
}

function asNullableString(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null;
  return asString(value, path);
}

function asOptionalString(value: unknown, path: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return asString(value, path);
}

function asNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path, "应为数字");
  return value;
}

function asOptionalNumber(value: unknown, path: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  return asNumber(value, path);
}

function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path, "应为布尔值");
  return value;
}

function asOptionalBoolean(value: unknown, path: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  return asBoolean(value, path);
}

function asEnum<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    fail(path, `应为 ${allowed.join(" / ")} 之一`);
  }
  return value as T;
}

function asNumberRecord(value: unknown, path: string): Record<string, number> {
  const obj = asObject(value, path);
  const result: Record<string, number> = {};
  for (const [key, item] of Object.entries(obj)) result[key] = asNumber(item, `${path}.${key}`);
  return result;
}

function parseSpan(value: unknown, path: string): [number, number] | null {
  if (value === null || value === undefined) return null;
  const items = asArray(value, path);
  if (items.length !== 2) fail(path, "应为长度为 2 的区间");
  const start = asNumber(items[0], `${path}[0]`);
  const end = asNumber(items[1], `${path}[1]`);
  if (!Number.isInteger(start) || !Number.isInteger(end)) fail(path, "区间端点应为整数");
  if (start < 0 || end < 0) fail(path, "区间端点不能为负");
  if (end < start) fail(path, "区间终点不能小于起点");
  return [start, end];
}

function parseBookEntry(value: unknown, path: string): BookEntry {
  const obj = asObject(value, path);
  const entry: BookEntry = {
    slug: asString(obj.slug, `${path}.slug`),
    title: asString(obj.title, `${path}.title`),
    author: asString(obj.author, `${path}.author`),
    visibility: asString(obj.visibility, `${path}.visibility`),
    data_path: asString(obj.data_path, `${path}.data_path`),
    data_version: asString(obj.data_version, `${path}.data_version`),
  };
  const cover = asOptionalString(obj.cover, `${path}.cover`);
  const coverText = asOptionalString(obj.cover_text, `${path}.cover_text`);
  if (cover !== undefined) entry.cover = cover;
  if (coverText !== undefined) entry.cover_text = coverText;
  return entry;
}

export function parseCatalog(value: unknown): Catalog {
  const obj = asObject(value, "books.json");
  const books = asArray(obj.books, "books.json.books").map((item, index) => parseBookEntry(item, `books.json.books[${index}]`));
  return { books };
}

function parseIndexBook(value: unknown, path: string): IndexBook {
  const obj = asObject(value, path);
  const book: IndexBook = {
    slug: asString(obj.slug, `${path}.slug`),
    title: asString(obj.title, `${path}.title`),
    author: asString(obj.author, `${path}.author`),
    visibility: asString(obj.visibility, `${path}.visibility`),
  };
  const cover = asOptionalString(obj.cover, `${path}.cover`);
  const coverText = asOptionalString(obj.cover_text, `${path}.cover_text`);
  if (cover !== undefined) book.cover = cover;
  if (coverText !== undefined) book.cover_text = coverText;
  return book;
}

function parseLocationPart(value: unknown, path: string): LocationPart {
  const obj = asObject(value, path);
  const pid = asString(obj.pid, `${path}.pid`);
  const span = parseSpan(obj.span, `${path}.span`);
  if (!span) fail(`${path}.span`, "跨段区间不能为空");
  return { pid, span };
}

function parseDeletion(value: unknown, path: string): EventDeletion {
  const obj = asObject(value, path);
  const at = asNumber(obj.at, `${path}.at`);
  if (!Number.isInteger(at) || at < 0) fail(`${path}.at`, "应为非负整数");
  return { at, text: asNullableString(obj.text, `${path}.text`) };
}

function parseLocation(value: unknown, path: string): EventLocation {
  const obj = asObject(value, path);
  const status = asEnum(obj.status, LOCATION_STATUSES, `${path}.status`);
  const chapterId = asNullableString(obj.chapter_id, `${path}.chapter_id`);
  const pid = asNullableString(obj.pid, `${path}.pid`);
  const span = parseSpan(obj.span, `${path}.span`);
  const anchor = asNullableString(obj.anchor, `${path}.anchor`);
  const volumeId = asOptionalString(obj.volume_id, `${path}.volume_id`) ?? "";
  const occurrence = obj.occurrence === undefined || obj.occurrence === null
    ? null
    : asNumber(obj.occurrence, `${path}.occurrence`);
  const relocated = asOptionalBoolean(obj.relocated, `${path}.relocated`) ?? false;
  const parts = obj.parts === undefined || obj.parts === null
    ? []
    : asArray(obj.parts, `${path}.parts`).map((item, index) => parseLocationPart(item, `${path}.parts[${index}]`));
  const deletion = obj.deletion === undefined || obj.deletion === null
    ? null
    : parseDeletion(obj.deletion, `${path}.deletion`);

  // 已定位必须同时具备章、段与有效区间；数据自相矛盾时降级为待确认，不按已定位取区间
  if (status === "located" && chapterId && pid && span && span[0] < span[1]) {
    return { status: "located", chapter_id: chapterId, pid, span, anchor, volume_id: volumeId, occurrence, relocated, parts, deletion };
  }
  const downgraded: Exclude<LocationStatus, "located"> = status === "located" ? "unresolved" : status;
  return { status: downgraded, chapter_id: chapterId, pid, span, anchor, volume_id: volumeId, occurrence, relocated, parts, deletion };
}

function parseCategory(value: unknown, path: string): Category {
  const obj = asObject(value, path);
  return {
    primary: asNullableString(obj.primary, `${path}.primary`),
    secondary: asNullableString(obj.secondary, `${path}.secondary`),
  };
}

function parseProblem(value: unknown, path: string): EventProblem {
  const obj = asObject(value, path);
  const tags = obj.tags === undefined || obj.tags === null
    ? []
    : asArray(obj.tags, `${path}.tags`).map((tag, index) => asString(tag, `${path}.tags[${index}]`));
  return {
    category: parseCategory(obj.category, `${path}.category`),
    description: asString(obj.description, `${path}.description`),
    basis: asEnum(obj.basis, PROBLEM_BASES, `${path}.basis`),
    rule_source: asNullableString(obj.rule_source, `${path}.rule_source`),
    reference: asNullableString(obj.reference, `${path}.reference`),
    tags,
  };
}

function parseChange(value: unknown, path: string): EventChange {
  const obj = asObject(value, path);
  const originRaw = obj.origin;
  const origin = originRaw === undefined || originRaw === null
    ? "proofread"
    : asEnum(originRaw, CHANGE_ORIGINS, `${path}.origin`);
  return {
    action: asEnum(obj.action, EVENT_ACTIONS, `${path}.action`),
    before: asNullableString(obj.before, `${path}.before`),
    after: asNullableString(obj.after, `${path}.after`),
    origin,
  };
}

function parseReview(value: unknown, path: string): EventReview {
  const obj = asObject(value, path);
  return {
    status: asEnum(obj.status, REVIEW_STATUSES, `${path}.status`),
    priority: asEnum(obj.priority, REVIEW_PRIORITIES, `${path}.priority`),
  };
}

function parseExecution(value: unknown, path: string): EventExecution {
  const obj = asObject(value, path);
  return { status: asEnum(obj.status, EXECUTION_STATUSES, `${path}.status`) };
}

function parseSource(value: unknown, path: string): EventSource {
  const obj = asObject(value, path);
  const originRaw = obj.origin;
  const source: EventSource = {
    row: asNumber(obj.row, `${path}.row`),
    chapter: asOptionalString(obj.chapter, `${path}.chapter`) ?? "",
    origin: originRaw === undefined || originRaw === null
      ? "events.csv"
      : asEnum(originRaw, SOURCE_ORIGINS, `${path}.origin`),
  };
  const rawType = asOptionalString(obj.raw_type, `${path}.raw_type`);
  if (rawType !== undefined) source.raw_type = rawType;
  return source;
}

function parseCompliance(value: unknown, path: string): Compliance {
  const obj = asObject(value, path);
  const targetPlatform = asString(obj.target_platform, `${path}.target_platform`);
  if (!targetPlatform) fail(`${path}.target_platform`, "不能为空");
  const compliance: Compliance = {
    risk_level: asEnum(obj.risk_level, RISK_LEVELS, `${path}.risk_level`),
    action: asEnum(obj.action, COMPLIANCE_ACTIONS, `${path}.action`),
    visibility: asEnum(obj.visibility, COMPLIANCE_VISIBILITIES, `${path}.visibility`),
    target_platform: targetPlatform,
    approval_required: asBoolean(obj.approval_required, `${path}.approval_required`),
    approval_status: asEnum(obj.approval_status, APPROVAL_STATUSES, `${path}.approval_status`),
    approval_by: asNullableString(obj.approval_by, `${path}.approval_by`),
    approval_at: asNullableString(obj.approval_at, `${path}.approval_at`),
  };
  const note = asOptionalString(obj.compliance_note, `${path}.compliance_note`);
  if (note !== undefined) compliance.compliance_note = note;
  return compliance;
}

function parseConflict(value: unknown, path: string): Conflict {
  const obj = asObject(value, path);
  return {
    id: asString(obj.id, `${path}.id`),
    status: asEnum(obj.status, CONFLICT_STATUSES, `${path}.status`),
    related_event_ids: asArray(obj.related_event_ids, `${path}.related_event_ids`)
      .map((eid, index) => asString(eid, `${path}.related_event_ids[${index}]`)),
  };
}

function parseEvent(value: unknown, path: string): ProofEvent {
  const obj = asObject(value, path);
  const eid = asString(obj.eid, `${path}.eid`);
  if (!eid) fail(`${path}.eid`, "不能为空");
  const event: ProofEvent = {
    eid,
    source: parseSource(obj.source, `${path}.source`),
    location: parseLocation(obj.location, `${path}.location`),
    problem: parseProblem(obj.problem, `${path}.problem`),
    change: parseChange(obj.change, `${path}.change`),
    review: parseReview(obj.review, `${path}.review`),
    execution: parseExecution(obj.execution, `${path}.execution`),
    compliance: obj.compliance === undefined || obj.compliance === null
      ? null
      : parseCompliance(obj.compliance, `${path}.compliance`),
    conflict: obj.conflict === undefined || obj.conflict === null
      ? null
      : parseConflict(obj.conflict, `${path}.conflict`),
    reference_source_id: asNullableString(obj.reference_source_id, `${path}.reference_source_id`),
    reference_text: asNullableString(obj.reference_text, `${path}.reference_text`),
  };
  const referenceLabel = asNullableString(obj.reference_label, `${path}.reference_label`);
  if (referenceLabel !== null) event.reference_label = referenceLabel;
  const referenceOfficial = asOptionalBoolean(obj.reference_official, `${path}.reference_official`);
  if (referenceOfficial !== undefined) event.reference_official = referenceOfficial;
  return event;
}

function parseEvents(value: unknown, path: string): ProofEvent[] {
  return asArray(value, path).map((item, index) => parseEvent(item, `${path}[${index}]`));
}

function parseChapterRef(value: unknown, path: string): ChapterRef {
  const obj = asObject(value, path);
  const ref: ChapterRef = {
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
    file: asString(obj.file, `${path}.file`),
    event_count: asNumber(obj.event_count, `${path}.event_count`),
  };
  const textFile = asOptionalString(obj.text_file, `${path}.text_file`);
  if (textFile !== undefined) ref.text_file = textFile;
  return ref;
}

function parseVolume(value: unknown, path: string): VolumeRef {
  const obj = asObject(value, path);
  const volume: VolumeRef = {
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
    chapters: asArray(obj.chapters, `${path}.chapters`)
      .map((item, index) => parseChapterRef(item, `${path}.chapters[${index}]`)),
  };
  const chapterCount = asOptionalNumber(obj.chapter_count, `${path}.chapter_count`);
  const eventCount = asOptionalNumber(obj.event_count, `${path}.event_count`);
  if (chapterCount !== undefined) volume.chapter_count = chapterCount;
  if (eventCount !== undefined) volume.event_count = eventCount;
  return volume;
}

function parseLineGap(value: unknown, path: string): [number, number] {
  const items = asArray(value, path);
  if (items.length !== 2) fail(path, "应为长度为 2 的 [位置, 偏移]");
  const at = asNumber(items[0], `${path}[0]`);
  const delta = asNumber(items[1], `${path}[1]`);
  if (!Number.isInteger(at) || !Number.isInteger(delta) || at < 0) fail(path, "位置与偏移应为整数，位置不能为负");
  return [at, delta];
}

function parseChapterInfo(value: unknown, path: string): ChapterInfo {
  const obj = asObject(value, path);
  const chapter: ChapterInfo = {
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
    volume_id: asString(obj.volume_id, `${path}.volume_id`),
  };
  const sourceLine = asOptionalNumber(obj.source_line, `${path}.source_line`);
  const paragraphCount = asOptionalNumber(obj.paragraph_count, `${path}.paragraph_count`);
  if (sourceLine !== undefined) chapter.source_line = sourceLine;
  if (paragraphCount !== undefined) chapter.paragraph_count = paragraphCount;
  if (obj.line_gaps !== undefined && obj.line_gaps !== null) {
    chapter.line_gaps = asArray(obj.line_gaps, `${path}.line_gaps`)
      .map((item, index) => parseLineGap(item, `${path}.line_gaps[${index}]`));
  }
  return chapter;
}

function parseStats(value: unknown, path: string): BookStats {
  const obj = asObject(value, path);
  const stats: BookStats = {
    events: asNumber(obj.events, `${path}.events`),
    chapters: asNumber(obj.chapters, `${path}.chapters`),
    needs_review: asNumber(obj.needs_review, `${path}.needs_review`),
    sensitive: asNumber(obj.sensitive, `${path}.sensitive`),
    unresolved: asNumber(obj.unresolved, `${path}.unresolved`),
  };
  const volumes = asOptionalNumber(obj.volumes, `${path}.volumes`);
  const located = asOptionalNumber(obj.located, `${path}.located`);
  const chapterOnly = asOptionalNumber(obj.chapter_only, `${path}.chapter_only`);
  const revised = asOptionalNumber(obj.revised, `${path}.revised`);
  const unassigned = asOptionalNumber(obj.unassigned, `${path}.unassigned`);
  const conflicts = asOptionalNumber(obj.conflicts, `${path}.conflicts`);
  if (volumes !== undefined) stats.volumes = volumes;
  if (located !== undefined) stats.located = located;
  if (chapterOnly !== undefined) stats.chapter_only = chapterOnly;
  if (revised !== undefined) stats.revised = revised;
  if (unassigned !== undefined) stats.unassigned = unassigned;
  if (conflicts !== undefined) stats.conflicts = conflicts;
  if (obj.by_review_status !== undefined && obj.by_review_status !== null) {
    stats.by_review_status = asNumberRecord(obj.by_review_status, `${path}.by_review_status`);
  }
  if (obj.by_execution_status !== undefined && obj.by_execution_status !== null) {
    stats.by_execution_status = asNumberRecord(obj.by_execution_status, `${path}.by_execution_status`);
  }
  return stats;
}

function parseReferenceSources(value: unknown, path: string): Record<string, ReferenceSource> {
  if (value === undefined || value === null) return {};
  const obj = asObject(value, path);
  const result: Record<string, ReferenceSource> = {};
  for (const [key, item] of Object.entries(obj)) {
    const source = asObject(item, `${path}.${key}`);
    const parsed: ReferenceSource = {};
    const sourceId = asOptionalString(source.source_id, `${path}.${key}.source_id`);
    const label = asOptionalString(source.label, `${path}.${key}.label`);
    const official = asOptionalBoolean(source.official, `${path}.${key}.official`);
    if (sourceId !== undefined) parsed.source_id = sourceId;
    if (label !== undefined) parsed.label = label;
    if (official !== undefined) parsed.official = official;
    result[key] = parsed;
  }
  return result;
}

export function parseIndex(value: unknown): IndexData {
  const obj = asObject(value, "index.json");
  const index: IndexData = {
    data_version: asString(obj.data_version, "index.json.data_version"),
    volumes: asArray(obj.volumes, "index.json.volumes")
      .map((item, index) => parseVolume(item, `index.json.volumes[${index}]`)),
    unassigned_events: obj.unassigned_events === undefined || obj.unassigned_events === null
      ? []
      : parseEvents(obj.unassigned_events, "index.json.unassigned_events"),
    reference_sources: parseReferenceSources(obj.reference_sources, "index.json.reference_sources"),
    stats: parseStats(obj.stats, "index.json.stats"),
  };
  if (obj.book !== undefined && obj.book !== null) {
    index.book = parseIndexBook(obj.book, "index.json.book");
  }
  return index;
}

function parseParagraphs(value: unknown, path: string): Paragraph[] {
  return asArray(value, path).map((item, index) => {
    const obj = asObject(item, `${path}[${index}]`);
    return {
      pid: asString(obj.pid, `${path}[${index}].pid`),
      text: asString(obj.text, `${path}[${index}].text`),
    };
  });
}

export function parseTextPayload(value: unknown, path = "texts 分片"): TextPayload {
  const obj = asObject(value, path);
  return {
    chapter_id: asString(obj.chapter_id, `${path}.chapter_id`),
    paragraphs: parseParagraphs(obj.paragraphs, `${path}.paragraphs`),
  };
}

export function parseChapterData(value: unknown, path = "volumes 分片"): ChapterData {
  const obj = asObject(value, path);
  const data: ChapterData = {
    chapter: parseChapterInfo(obj.chapter, `${path}.chapter`),
    events: obj.events === undefined || obj.events === null ? [] : parseEvents(obj.events, `${path}.events`),
    text: obj.text === undefined || obj.text === null ? null : parseTextPayload(obj.text, `${path}.text`),
  };
  if (obj.paragraphs !== undefined && obj.paragraphs !== null) {
    data.paragraphs = parseParagraphs(obj.paragraphs, `${path}.paragraphs`);
  }
  return data;
}
