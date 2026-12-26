// 事件校验：解析事件字段并归一化定位形态（单段 / 跨段 / 删除点 / 章级 / 未定位 / 未分章 / 改稿后）
import type {
  ApprovalStatus,
  ChangeOrigin,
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
  LocationPart,
  LocationStatus,
  ProblemBasis,
  ProofEvent,
  ReviewPriority,
  ReviewStatus,
  RiskLevel,
  SourceOrigin,
} from "../../types.js";
import {
  asArray,
  asBoolean,
  asEnum,
  asNullableString,
  asNumber,
  asObject,
  asOptionalBoolean,
  asOptionalString,
  asString,
  fail,
  parseSpan,
  type JsonObject,
} from "./shared.js";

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
  const base = { anchor, volume_id: volumeId, occurrence, relocated };

  // 已定位必须同时具备章、段与有效区间；数据自相矛盾时降级为未定位，不按已定位取区间
  if (status === "located" && chapterId && pid && span && span[0] < span[1]) {
    const located = { ...base, status: "located" as const, chapter_id: chapterId, pid, span };
    if (parts.length > 0) {
      if (parts.length < 2) fail(`${path}.parts`, "跨段区间至少需要 2 段");
      const [first, second, ...rest] = parts as [LocationPart, LocationPart, ...LocationPart[]];
      return { ...located, kind: "multi", parts: [first, second, ...rest], deletion: null };
    }
    if (deletion) return { ...located, kind: "deletion", parts: [], deletion };
    return { ...located, kind: "single", parts: [], deletion: null };
  }

  if (status === "chapter_only" && chapterId) {
    return {
      ...base,
      kind: "chapter_only",
      status: "chapter_only",
      chapter_id: chapterId,
      pid: null,
      span: null,
      parts: [],
      deletion: null,
    };
  }
  if (status === "revised") {
    return { ...base, kind: "revised", status: "revised", chapter_id: chapterId, pid, span, parts: [], deletion: null };
  }
  if (status === "unassigned") {
    return { ...base, kind: "unassigned", status: "unassigned", chapter_id: chapterId, pid, span, parts: [], deletion: null };
  }
  const unresolvedStatus: "unresolved" | "not_applicable" = status === "not_applicable" ? "not_applicable" : "unresolved";
  return {
    ...base,
    kind: "unresolved",
    status: unresolvedStatus,
    chapter_id: chapterId,
    pid,
    span,
    parts: [],
    deletion: null,
  };
}

function parseCategory(value: unknown, path: string): EventProblem["category"] {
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

export function parseEvent(value: unknown, path: string): ProofEvent {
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

export function parseEvents(value: unknown, path: string): ProofEvent[] {
  return asArray(value, path).map((item, index) => parseEvent(item, `${path}[${index}]`));
}

// 供测试与外部检查直接验证单条事件；JsonObject 导出便于类型测试构造样例
export type { JsonObject };
