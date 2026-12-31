// 审阅视图 · 详情面板：审阅条、敏感/合规、冲突与来源
import {
  EXECUTION_LABELS,
  ACTION_LABELS,
  LOCATION_LABELS,
  RISK_LABELS,
  VISIBILITY_LABELS,
  APPROVAL_LABELS,
  PLATFORM_LABELS,
  RULE_SOURCE_LABELS,
  SENSITIVE_PLACEHOLDER,
  basisLabel,
  referenceSourceOf,
  COPY,
} from "../../shared/labels.js";
import { state } from "../../app/store.js";
import { element, reviewBadge, sectionHeading, statusBadge } from "../../shared/dom.js";
import { officialTag } from "../../components/reference-view.js";
import { chapterTitleById } from "./shared.js";
import type { Compliance, Conflict, ProofEvent } from "../../../contracts/index.ts";

// 合规处理说明由前端按三字段现拼，不随事件输出。
const COMPLIANCE_VISIBILITY: Record<string, string> = { public: "可公开发布", internal: "仅内部可见", restricted: "限授权范围" };
const COMPLIANCE_RISK: Record<string, string> = { low: "低", medium: "中", high: "高", critical: "极高" };

function labelOf(map: Record<string, string>, key?: string | null): string {
  const value = key || "";
  return map[value] || value;
}

function complianceNote(compliance: Compliance): string {
  const visibility = COMPLIANCE_VISIBILITY[compliance.visibility || ""] || "仅内部可见";
  const platform = compliance.target_platform || "original";
  const risk = COMPLIANCE_RISK[compliance.risk_level || ""] || compliance.risk_level || "";
  return `保留原文，${visibility}，发布口径为${PLATFORM_LABELS[platform] || platform}；风险${risk}。`;
}

export function renderReviewStrip(event: ProofEvent): HTMLElement {
  const strip = element("dl", "review-strip");
  const fields: [string, string | HTMLElement][] = [
    ["审阅状态", reviewBadge(event.review.status)],
    ["执行状态", EXECUTION_LABELS[event.execution.status] || event.execution.status],
    ["修改动作", labelOf(ACTION_LABELS, event.change.action)],
    ["正文定位", event.location.kind === "unresolved"
      ? statusBadge("unresolved", LOCATION_LABELS[event.location.status] || event.location.status)
      : LOCATION_LABELS[event.location.status] || event.location.status],
  ];
  for (const [label, value] of fields) {
    const field = element("div", "review-field");
    const detail = element("dd");
    detail.append(typeof value === "string" ? document.createTextNode(value) : value);
    field.append(element("dt", "", label), detail);
    strip.append(field);
  }
  return strip;
}

export function renderSensitivePanel(compliance: Compliance, hidden: boolean): HTMLElement {
  const panel = element("section", "sensitive-panel");
  const copy = element("div");
  copy.append(
    element("h3", "", `敏感内容 · 风险${labelOf(RISK_LABELS, compliance.risk_level)}`),
    element("p", "", hidden ? COPY.sensitiveHiddenNow : COPY.sensitiveShownNotice),
  );
  const button = element("button", "button danger compact", hidden ? "查看原文" : "隐藏");
  button.type = "button";
  button.dataset.action = hidden ? "request-sensitive" : "hide-sensitive";
  panel.append(copy, button);
  return panel;
}

export function renderComplianceSection(compliance: Compliance, hidden: boolean): HTMLElement {
  const section = element("section", "detail-section");
  section.append(sectionHeading("敏感与合规", "保留原文不代表可公开"));
  const grid = element("dl", "compliance-grid");
  const fields: [string, string, boolean][] = [
    ["风险等级", labelOf(RISK_LABELS, compliance.risk_level), false],
    ["处理策略", labelOf(ACTION_LABELS, compliance.action), false],
    ["可见范围", labelOf(VISIBILITY_LABELS, compliance.visibility), false],
    ["目标平台", labelOf(PLATFORM_LABELS, compliance.target_platform), false],
    ["需要审批", compliance.approval_required ? "是" : "否", false],
    ["审批状态", labelOf(APPROVAL_LABELS, compliance.approval_status), false],
    ["合规处理说明", hidden ? SENSITIVE_PLACEHOLDER : complianceNote(compliance), true],
  ];
  for (const [label, value, full] of fields) {
    const field = element("div", `compliance-field${full ? " full" : ""}`);
    field.append(element("dt", "", label), element("dd", "", value));
    grid.append(field);
  }
  section.append(grid);
  return section;
}

export function renderConflictSection(conflict: Conflict): HTMLElement {
  const section = element("section", "detail-section");
  section.append(sectionHeading("修改冲突", conflict.id));
  const notice = element("div", "notice");
  notice.append(element("p", "", `冲突状态：${conflict.status}。相关事件需一并核查，不能只按前后文应用。`));
  if (conflict.related_event_ids.length) {
    const list = element("ul", "conflict-list");
    for (const eid of conflict.related_event_ids) list.append(element("li", "", eid));
    notice.append(list);
  }
  section.append(notice);
  return section;
}

export function renderSourceSection(event: ProofEvent): HTMLElement {
  const section = element("section", "detail-section");
  section.append(sectionHeading("来源与判断依据"));
  const grid = element("dl", "source-grid");
  const ruleSource = event.problem.rule_source || "";
  const source = referenceSourceOf(event, state.index?.reference_sources);
  const ruleSourceLabel = RULE_SOURCE_LABELS[ruleSource] || source?.label || ruleSource || "未记录";
  const fields: [string, string, boolean][] = [];
  // 原始章节与当前章节同名时不重复展示；事件里留的是记录时的章名，缺了再按 chapter_id 反查
  const originChapter = event.source.chapter || chapterTitleById(event.location.chapter_id);
  if (originChapter && originChapter !== state.chapterRef?.title) {
    fields.push(["原始章节", originChapter, true]);
  }
  fields.push(["规则来源", ruleSourceLabel, false], ["判断依据", basisLabel(event, state.index?.reference_sources), false]);
  if (event.change.origin === "author_revision") fields.push(["改动来源", "作者改稿", false]);
  if (event.problem.reference) fields.push(["来源引用", event.problem.reference, true]);
  for (const [label, value, full] of fields) {
    const field = element("div", `source-field${full ? " full" : ""}`);
    const detail = element("dd", label === "来源引用" ? "source-reference" : "", value);
    if (label === "规则来源" && source?.official) detail.append(officialTag());
    field.append(element("dt", "", label), detail);
    grid.append(field);
  }
  section.append(grid);
  return section;
}
