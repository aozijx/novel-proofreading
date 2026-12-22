// 阅读页 · 纠错详情与正文定位
import { ACTION_LABELS, SENSITIVE_PLACEHOLDER, basisLabel } from "../shared/labels.js";
import { clear, element } from "../shared/dom.js";
import { displayValue } from "../shared/format.js";
import { categoryLabel } from "../core/event-model.js";
import {
  state,
  dom,
  announce,
  chapterHash,
  isLocated,
  isSensitiveHidden,
  reviewBadge,
} from "./store.js";

export function renderInspector() {
  clear(dom.inspector);
  const event = state.event;
  dom.inspector.hidden = !event;
  if (!event) return;

  const hidden = isSensitiveHidden(event);
  const heading = element("div", "inspector-heading");
  const titleGroup = element("div");
  titleGroup.append(
    element("p", "eyebrow", ACTION_LABELS[event.change.action] || "校对事件"),
    element("h3", "", categoryLabel(event)),
  );
  heading.append(titleGroup, reviewBadge(event.review.status));
  dom.inspector.append(heading);

  const change = element("div", "inspector-change");
  change.append(
    element("p", "inspector-value", hidden ? SENSITIVE_PLACEHOLDER : displayValue(event.change.before)),
    element("span", "inspector-arrow", "→"),
    element("p", "inspector-value", hidden ? SENSITIVE_PLACEHOLDER : displayValue(event.change.after)),
  );
  dom.inspector.append(change);
  dom.inspector.append(element("p", "inspector-description", hidden
    ? "此事件包含敏感内容，修改前后与处理说明均已隐藏。"
    : event.problem.description || "未记录修改理由。"));

  if (typeof event.reference_text === "string" && event.reference_text && !hidden) {
    const reference = element("div", "inspector-reference");
    reference.append(
      element("strong", "", `${event.reference_label || "参照来源"}原文 · ${basisLabel(event)}`),
      element("p", "inspector-value", event.reference_text),
    );
    dom.inspector.append(reference);
  }

  if (!isLocated(event)) {
    dom.inspector.append(element("p", "inspector-notice", "本条没有可唯一定位的正文区间，请在审阅台核查来源。"));
  }

  const actions = element("div", "inspector-actions");
  if (isLocated(event)) {
    const locate = element("button", "button secondary", "定位正文");
    locate.type = "button";
    locate.dataset.action = "locate-event";
    locate.dataset.eid = event.eid;
    actions.append(locate);
  }
  if (event.compliance) {
    const sensitive = element("button", `button ${hidden ? "danger" : "secondary"}`, hidden ? "查看敏感原文" : "重新隐藏");
    sensitive.type = "button";
    sensitive.dataset.action = hidden ? "request-sensitive" : "hide-sensitive";
    sensitive.dataset.eid = event.eid;
    actions.append(sensitive);
  }
  const review = element("a", "button secondary", "在审阅台打开");
  review.href = `../index.html${chapterHash(state.chapterData.chapter.id, event.eid)}`;
  actions.append(review);
  dom.inspector.append(actions);
}

export function selectEvent(eid) {
  if (!state.chapterReference) return;
  const next = chapterHash(state.chapterReference.id, eid);
  if (window.location.hash === next) {
    if (state.event?.eid === eid) scrollToEvent(eid);
  } else {
    window.location.hash = next;
  }
}

export function scrollToEvent(eid) {
  if (state.event?.eid !== eid) return;
  const target = document.querySelector("#active-fragment");
  if (target) {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    target.focus({ preventScroll: true });
    announce(`已定位到 ${categoryLabel(state.event)}。`);
  } else if (isLocated(state.event)) {
    announce("当前显示文本中未找到该事件的定位标记，请到审阅台核查。");
  } else {
    announce("本条为章级或未定位记录，没有伪造正文跳转位置。");
  }
}
