// 详情 · 审阅条、敏感/合规、冲突与来源
import {
  state,
  REVIEW_LABELS,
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
} from "../state.js";
import { element } from "../../shared/dom.js";
import { sectionHeading, chapterTitleById } from "../shared.js";
import { officialTag } from "../../components/reference-view/index.js";

export function renderReviewStrip(event) {
  const strip = element("dl", "review-strip");
  const fields = [
    ["审阅状态", REVIEW_LABELS[event.review.status] || event.review.status],
    ["执行状态", EXECUTION_LABELS[event.execution.status] || event.execution.status],
    ["修改动作", ACTION_LABELS[event.change.action] || event.change.action],
    ["正文定位", LOCATION_LABELS[event.location.status] || event.location.status],
  ];
  for (const [label, value] of fields) {
    const field = element("div", "review-field");
    field.append(element("dt", "", label), element("dd", "", value));
    strip.append(field);
  }
  return strip;
}

export function renderSensitivePanel(event, hidden) {
  const panel = element("section", "sensitive-panel");
  const copy = element("div");
  copy.append(
    element("h3", "", `敏感内容 · 风险${RISK_LABELS[event.compliance.risk_level] || event.compliance.risk_level}`),
    element("p", "", hidden ? "原文、上下文与处理说明未写入当前页面。" : "已在当前会话显示；保留不等于允许公开。"),
  );
  const button = element("button", "button danger compact", hidden ? "查看敏感原文" : "重新隐藏");
  button.type = "button";
  button.dataset.action = hidden ? "reveal-sensitive" : "hide-sensitive";
  panel.append(copy, button);
  return panel;
}

export function renderComplianceSection(event, hidden) {
  const compliance = event.compliance;
  const section = element("section", "detail-section");
  section.append(sectionHeading("敏感与合规", "保留原文不代表允许公开"));
  const grid = element("dl", "compliance-grid");
  const fields = [
    ["风险等级", RISK_LABELS[compliance.risk_level] || compliance.risk_level, false],
    ["处理策略", ACTION_LABELS[compliance.action] || compliance.action, false],
    ["可见范围", VISIBILITY_LABELS[compliance.visibility] || compliance.visibility, false],
    ["目标平台", PLATFORM_LABELS[compliance.target_platform] || compliance.target_platform, false],
    ["需要审批", compliance.approval_required ? "是" : "否", false],
    ["审批状态", APPROVAL_LABELS[compliance.approval_status] || compliance.approval_status, false],
    ["合规处理说明", hidden ? SENSITIVE_PLACEHOLDER : compliance.compliance_note || "未记录", true],
  ];
  for (const [label, value, full] of fields) {
    const field = element("div", `compliance-field${full ? " full" : ""}`);
    field.append(element("dt", "", label), element("dd", "", value));
    grid.append(field);
  }
  section.append(grid);
  return section;
}

export function renderConflictSection(conflict) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("修改冲突", conflict.id));
  const notice = element("div", "notice");
  notice.append(element("p", "", `冲突状态：${conflict.status}。相关联的事件需一并核查，不能只按前后文依次应用。`));
  if (conflict.related_event_ids.length) {
    const list = element("ul", "conflict-list");
    for (const eid of conflict.related_event_ids) list.append(element("li", "", eid));
    notice.append(list);
  }
  section.append(notice);
  return section;
}

export function renderSourceSection(event) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("来源与判断依据"));
  const grid = element("dl", "source-grid");
  const ruleSource = event.problem.rule_source;
  const ruleSourceLabel = RULE_SOURCE_LABELS[ruleSource] || event.reference_label || ruleSource || "未记录";
  const fields = [];
  // 原始章节与当前章节同名时不重复展示；事件里留的是记录时的章名，缺了再按 chapter_id 反查
  const originChapter = event.source.chapter || chapterTitleById(event.location.chapter_id);
  if (originChapter && originChapter !== state.chapterData?.chapter.title) {
    fields.push(["原始章节", originChapter, true]);
  }
  fields.push(["规则来源", ruleSourceLabel, false], ["判断依据", basisLabel(event), false]);
  if (event.change?.origin === "author_revision") fields.push(["改动来源", "作者改稿", false]);
  if (event.problem.reference) fields.push(["来源引用", event.problem.reference, true]);
  for (const [label, value, full] of fields) {
    const field = element("div", `source-field${full ? " full" : ""}`);
    const detail = element("dd", label === "来源引用" ? "source-reference" : "", value);
    if (label === "规则来源" && event.reference_official) detail.append(officialTag());
    field.append(element("dt", "", label), detail);
    grid.append(field);
  }
  section.append(grid);
  return section;
}
