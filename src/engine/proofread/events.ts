// 事件铸造：category_map 词表展开、决策合并、合规标注；与 engine/lib/events.py 对齐
// 字段写入顺序与 Python 字典字面量保持一致（产物按紧凑 JSON 落盘，键序影响字节）
import { BASIS_BY_STATUS } from "../shared/constants/index.ts";
import { pyRepr } from "../shared/pyformat.ts";
import { compareCodePoints, pyStrip } from "../text/unicode.ts";
import type { RawCsvRow } from "../ledger/rows.ts";
import type { CategoryLabels } from "../ledger/vocabulary.ts";
import type { ParsedChapter } from "../text/parse.ts";
import type {
  ChangeOrigin,
  Compliance,
  ComplianceAction,
  ComplianceVisibility,
  EventAction,
  EventExecution,
  EventReview,
  ExecutionStatus,
  ProblemBasis,
  ReviewPriority,
  ReviewStatus,
  RiskLevel,
  WireEventChange,
  WireEventLocation,
  WireEventProblem,
  WireProofEvent,
} from "../shared/contracts/index.ts";

function rowValue(row: RawCsvRow, field: string): string | null {
  return row[field] ?? null;
}

export function makeEvent(row: RawCsvRow, decision: RawCsvRow, labels: CategoryLabels): WireProofEvent {
  const hasSpan = Boolean(rowValue(row, "start_offset"));
  let before = rowValue(row, "before_text");
  const after = rowValue(row, "after_text");
  // 改前为空（补入 / 说明级）才退回 anchor 兜底；
  // 纯补入（改前本来就空）有 span / parts 时不拿 anchor 顶
  if (!before && !hasSpan) before = rowValue(row, "anchor_text");
  const referenceText = rowValue(row, "reference_text");
  const referenceNote = rowValue(row, "reference_note");
  // 标签只在非空时输出（缺省语义：空数组省略）；表里分隔符不统一（; / 、），统一拆开去重
  const tags = [
    ...new Set(
      (rowValue(row, "tags") || "")
        .split(/[;；、]/)
        .map((tag) => pyStrip(tag))
        .filter((tag) => tag !== ""),
    ),
  ];
  const basis = (BASIS_BY_STATUS[rowValue(row, "reference_status") ?? ""] ?? "uncertain") as ProblemBasis;
  // 缺省语义：pid/span/occurrence 缺省即 null；offset_unit 缺省即 unicode_codepoint
  const location: WireEventLocation = {
    chapter_id: rowValue(row, "chapter_id"),
    pid: rowValue(row, "paragraph_id") || null,
    span: hasSpan
      ? [
          Number.parseInt(rowValue(row, "start_offset") as string, 10),
          Number.parseInt(rowValue(row, "end_offset") as string, 10),
        ]
      : null,
    status: "unassigned",
    anchor: rowValue(row, "anchor_text"),
  };
  const occurrence = rowValue(row, "occurrence");
  if (occurrence) location.occurrence = Number.parseInt(occurrence, 10);
  let compliance: Compliance | null = null;
  if (rowValue(row, "risk_level")) {
    compliance = {
      risk_level: (rowValue(row, "risk_level") || "medium") as RiskLevel,
      action: "retain" as ComplianceAction,
      visibility: (rowValue(row, "visibility") || "internal") as ComplianceVisibility,
      target_platform: rowValue(row, "target_platform") || "original",
      approval_required: true,
      approval_status: "pending",
      approval_by: null,
      approval_at: null,
    };
  }
  const category = rowValue(row, "category");
  const subcategory = rowValue(row, "subcategory");
  const problem: WireEventProblem = {
    category: {
      primary: labels.primary[category ?? ""] ?? category,
      secondary: labels.secondary[subcategory ?? ""] ?? subcategory,
    },
    description: rowValue(row, "description") || rowValue(row, "reason") || "",
    basis,
    rule_source: rowValue(row, "rule_source"),
    reference: referenceNote || null,
  };
  if (tags.length > 0) problem.tags = tags;
  const change: WireEventChange = {
    action: rowValue(row, "action") as EventAction,
    before,
    after,
  };
  const changeOrigin = rowValue(row, "change_origin");
  if (changeOrigin && changeOrigin !== "proofread") {
    change.origin = changeOrigin as ChangeOrigin;
  }
  const review: EventReview = {
    status: decision.status as ReviewStatus,
    priority: (decision.priority || "normal") as ReviewPriority,
  };
  const execution: EventExecution = {
    status: decision.execution_status as ExecutionStatus,
  };
  // 缺省语义：source.origin 缺省即 events.csv；raw_type 由 category 拼出不再输出；
  // reference_label / reference_official 改由书级来源字典按 reference_source_id 查
  return {
    eid: rowValue(row, "event_id") as string,
    source: { row: 0, chapter: "" },
    location,
    problem,
    change,
    review,
    execution,
    compliance,
    conflict: null,
    reference_source_id: rowValue(row, "reference_source") || null,
    reference_text: referenceText || null,
  };
}

// events.csv 每行配上决策、来源标签与记录位置，铸成事件对象
export function assembleEvents(
  rows: RawCsvRow[],
  decisions: Map<string, RawCsvRow>,
  labels: CategoryLabels,
  chapterById: Map<string, ParsedChapter>,
  addIssue: (event: WireProofEvent, field: string, reason: string) => void,
): WireProofEvent[] {
  const events: WireProofEvent[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] as RawCsvRow;
    const rowNumber = index + 2;
    const eventId = row.event_id ?? "";
    const decision = decisions.get(eventId);
    if (decision === undefined) {
      throw new Error(`events.csv 第 ${rowNumber} 行的事件 ${eventId} 没有对应决策`);
    }
    const event = makeEvent(row, decision, labels);
    const sourceChapter = chapterById.get(row.chapter_id || "");
    // 记录时的卷与章名原样留存：章节改了归属或拆并，事件仍能追回当时的写法
    event.location.volume_id = sourceChapter?.volume_id ?? "";
    event.source = {
      row: rowNumber,
      chapter: sourceChapter?.title ?? "",
    };
    if (!decision.status) addIssue(event, "status", "决策状态为空");
    events.push(event);
  }
  const known = new Set(events.map((event) => event.eid));
  const orphans = [...decisions.keys()].filter((eid) => !known.has(eid));
  if (orphans.length > 0) {
    const sorted = orphans.sort(compareCodePoints);
    const listed = sorted.slice(0, 5).map((eid) => pyRepr(eid)).join(", ");
    throw new Error(`review_decisions.csv 有 ${orphans.length} 条决策找不到事件：[${listed}]`);
  }
  return events;
}
