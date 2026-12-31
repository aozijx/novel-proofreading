// 阅读视图 · 纠错详情与正文定位
import { ACTION_LABELS, basisLabel, referenceSourceOf } from "../../shared/labels.js";
import { clear, element, reviewBadge } from "../../shared/dom.js";
import { categoryLabel, isLocated } from "../../core/event-model.js";
import { renderDiffView } from "../../components/diff-view.js";
import { renderReferenceView } from "../../components/reference-view.js";
import { chapterHash } from "../../app/router.js";
import { announce } from "../../app/workspace/status.js";
import { renderEventActions } from "../../components/event-actions.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import type { ReaderDom } from "./dom.js";

export function renderInspector(dom: ReaderDom): void {
  const event = state.event;
  dom.inspector.hidden = !event;
  if (!event) {
    clear(dom.inspector);
    return;
  }

  const fragment = document.createDocumentFragment();
  const hidden = isSensitiveHidden(event);
  const heading = element("div", "inspector-heading");
  const titleGroup = element("div");
  const action = event.change.action || "";
  titleGroup.append(
    element("p", "eyebrow", ACTION_LABELS[action] || "校对事件"),
    element("h3", "", categoryLabel(event)),
  );
  heading.append(titleGroup, reviewBadge(event.review.status));
  fragment.append(heading);

  const readerEdit = event.problem.tags.includes("阅读页改写");
  fragment.append(renderDiffView({
    before: readerEdit ? event.reference_text ?? event.change.before : event.change.before,
    after: event.change.after,
    action: event.change.action,
    hidden,
    compact: true,
  }));
  fragment.append(element("p", "inspector-description", hidden
    ? "此事件包含敏感内容，修改前后与处理说明均已隐藏。"
    : event.problem.description || "未记录修改理由。"));

  if (!readerEdit && event.reference_text && !hidden) {
    const source = referenceSourceOf(event, state.index?.reference_sources);
    fragment.append(renderReferenceView({
      text: event.reference_text,
      label: source?.label || "",
      sourceId: event.reference_source_id || "",
      official: source?.official || false,
      basis: basisLabel(event, state.index?.reference_sources),
      compact: true,
    }));
  }

  if (!isLocated(event)) {
    fragment.append(element("p", "inspector-notice", "本条没有可唯一定位的正文区间，请在审阅视图核查来源。"));
  }

  fragment.append(renderEventActions(event, "read"));
  dom.inspector.replaceChildren(fragment);
}

export function selectEvent(dom: ReaderDom, eid?: string | null): void {
  const book = state.book;
  const chapterId = state.chapterRef?.id;
  if (!book || !chapterId || !eid) return;
  const next = chapterHash(book.slug, chapterId, "read", eid);
  if (window.location.hash === next) {
    if (state.event?.eid === eid) scrollToEvent(dom, eid);
  } else {
    window.location.hash = next;
  }
}

export function scrollToEvent(dom: ReaderDom, eid?: string | null): void {
  const event = state.event;
  if (!event || event.eid !== eid) return;
  const target = dom.content.querySelector<HTMLElement>("#active-fragment");
  if (target) {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    target.focus({ preventScroll: true });
    announce(`已定位到 ${categoryLabel(event)}`);
  } else if (isLocated(event)) {
    announce("这一处不在正文里，可以到审阅视图查看");
  } else {
    announce("这条只到章节一级，正文里没有对应段落");
  }
}
