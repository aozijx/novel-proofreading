// 阅读视图 · 纠错详情与正文定位
import { ACTION_LABELS, basisLabel, referenceSourceOf } from "../../shared/labels.js";
import { clear, element, reviewBadge } from "../../shared/dom.js";
import { categoryLabel, isLocated } from "../../core/event-model.js";
import { renderDiffView } from "../../components/diff-view/index.js";
import { renderReferenceView } from "../../components/reference-view/index.js";
import { chapterHash } from "../../app/router.js";
import { announce } from "../../app/workspace/status.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import { isLocalEditMode } from "../../core/edit-client.js";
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

  const actions = element("div", "inspector-actions");
  if (isLocated(event)) {
    const locate = element("button", "button secondary", "定位正文");
    locate.type = "button";
    locate.dataset.action = "locate-event";
    locate.dataset.eid = event.eid;
    actions.append(locate);
  }
  // 撤销只对本地 dev 写入的阅读页改写开放：正文还原并删除当时追加的两行
  if (readerEdit && isLocalEditMode()) {
    const revert = element("button", "button secondary", "撤销改写");
    revert.type = "button";
    revert.dataset.action = "revert-edit";
    revert.dataset.eid = event.eid;
    actions.append(revert);
  }
  if (event.compliance) {
    const sensitive = element("button", `button ${hidden ? "danger" : "secondary"}`, hidden ? "查看敏感原文" : "重新隐藏");
    sensitive.type = "button";
    sensitive.dataset.action = hidden ? "request-sensitive" : "hide-sensitive";
    sensitive.dataset.eid = event.eid;
    actions.append(sensitive);
  }
  const review = element("a", "button secondary", "在审阅视图打开");
  const chapterId = state.chapterRef?.id;
  const book = state.book;
  review.href = book && chapterId ? chapterHash(book.slug, chapterId, "review", event.eid) : "#/";
  actions.append(review);
  fragment.append(actions);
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
    announce(`已定位到 ${categoryLabel(event)}。`);
  } else if (isLocated(event)) {
    announce("当前显示文本中未找到该事件的定位标记，请到审阅视图核查。");
  } else {
    announce("本条为章级或未定位记录，没有伪造正文跳转位置。");
  }
}
