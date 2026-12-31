// 审阅视图 · 详情面板：修改前后 → 正文上下文 → 参照原文 → 合规/冲突/来源
import { isSensitiveHidden, state } from "../../app/store.js";
import { element } from "../../shared/dom.js";
import { COPY, basisLabel, referenceSourceOf } from "../../shared/labels.js";
import { showEmpty } from "./shared.js";
import { eventTitle } from "../../core/event-model.js";
import { renderDiffView } from "../../components/diff-view.js";
import { renderContextView } from "../../components/context-view.js";
import { renderEventActions } from "../../components/event-actions.js";
import { renderReferenceView } from "../../components/reference-view.js";
import {
  renderReviewStrip,
  renderSensitivePanel,
  renderComplianceSection,
  renderConflictSection,
  renderSourceSection,
} from "./panels.js";
import type { ReviewDom } from "./dom.js";

export function renderDetail(dom: ReviewDom): void {
  const event = state.event;
  if (!event) {
    showEmpty(dom.eventDetail, COPY.detailEmptyTitle, COPY.detailEmptyHint, false);
    return;
  }

  const fragment = document.createDocumentFragment();
  const hidden = isSensitiveHidden(event);
  const header = element("header", "detail-header");
  const headingLine = element("div", "detail-heading-line");
  const headingGroup = element("div");
  headingGroup.append(
    element("p", "eyebrow", event.problem.category.primary || "未分类"),
    element("h2", "", eventTitle(event)),
  );
  header.dataset.eid = event.eid;
  // 行动区放在标题行右端：标题左侧只占一行宽度，右侧不留整块空白
  headingLine.append(headingGroup, renderEventActions(event, "review"));
  header.append(headingLine);
  header.append(element("p", "detail-description", hidden
    ? COPY.sensitiveHiddenReview
    : event.problem.description || COPY.noReason));
  // 缺省语义：tags 已在载入边界归一化为数组（缺失即空数组）
  const readerEdit = event.problem.tags.includes("阅读页改写");
  // 改写写入的记录能整体撤回：正文改回原文、这条记录与它的审阅状态一并消失
  if (readerEdit) header.append(element("p", "detail-revert-note", COPY.revertNote));
  const tagsText = event.problem.tags.filter((tag) => tag !== "保留" && tag !== "敏感保留");
  if (tagsText.length) {
    const tags = element("div", "detail-tags");
    for (const tag of tagsText) tags.append(element("span", "tag", tag));
    header.append(tags);
  }
  fragment.append(header, renderReviewStrip(event));

  if (event.compliance) fragment.append(renderSensitivePanel(event.compliance, hidden));
  fragment.append(
    renderDiffView({
      before: readerEdit ? event.reference_text ?? event.change.before : event.change.before,
      after: event.change.after,
      action: event.change.action,
      hidden,
      ...(readerEdit
        ? { heading: "原文与改写后", beforeLabel: "原文（reference）", afterLabel: "改写后（after）" }
        : {}),
    }),
    renderContextView({
      location: event.location,
      event,
      paragraphs: state.chapterData?.text?.paragraphs || [],
      chapter: state.chapterData?.chapter || null,
      textError: state.textError,
      hidden,
    }),
  );
  // 参照原文保持原样：段首全角缩进、开头省略号都是证据，不做 trim
  // 阅读页改写已把 reference_text 放进「原文与改写后」比对，不再重复渲染参照区
  if (!readerEdit && typeof event.reference_text === "string" && event.reference_text !== "") {
    const source = referenceSourceOf(event, state.index?.reference_sources);
    fragment.append(renderReferenceView({
      text: event.reference_text,
      label: source?.label || "",
      sourceId: event.reference_source_id || "",
      official: source?.official || false,
      basis: basisLabel(event, state.index?.reference_sources),
      hidden,
    }));
  }

  if (event.compliance) fragment.append(renderComplianceSection(event.compliance, hidden));
  if (event.conflict) fragment.append(renderConflictSection(event.conflict));
  fragment.append(renderSourceSection(event));
  dom.eventDetail.replaceChildren(fragment);
}
