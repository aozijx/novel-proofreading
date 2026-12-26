// 阅读页 · 本章纠错列表
import { element } from "../shared/dom.js";
import { displayValue, truncate } from "../shared/format.js";
import { categoryLabel } from "../core/event-model.js";
import { SENSITIVE_PLACEHOLDER } from "../shared/labels.js";
import { state, dom, chapterHash, isSensitiveHidden, isLocated, reviewBadge } from "./store.js";

// 同一章内切换事件时只切换列表项的选中态，不重建整个列表
export function updateActiveEvent(eid: string | null): void {
  for (const item of dom.chapterEvents.querySelectorAll<HTMLElement>(".reader-event-item")) {
    const active = item.dataset.eid === eid;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
  }
}

export function renderEvents(): void {
  const chapterData = state.chapterData;
  if (!chapterData) return;
  const events = chapterData.events;
  if (events.length === 0) {
    const empty = element("div", "empty-state compact");
    empty.append(element("p", "", "本章没有校对事件，可继续阅读。"));
    dom.chapterEvents.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const event of events) {
    const hidden = isSensitiveHidden(event);
    const link = element("a", `reader-event-item${state.event?.eid === event.eid ? " active" : ""}`);
    link.href = chapterHash(chapterData.chapter.id, event.eid);
    link.setAttribute("role", "listitem");
    link.dataset.eid = event.eid;
    if (state.event?.eid === event.eid) link.setAttribute("aria-current", "true");

    const topLine = element("div", "reader-event-topline");
    topLine.append(element("span", "reader-event-category", categoryLabel(event)), reviewBadge(event.review.status));
    link.append(topLine);

    if (hidden) {
      link.append(element("p", "reader-event-description", SENSITIVE_PLACEHOLDER));
    } else if (event.change.before || event.change.after) {
      const preview = element("div", "reader-event-preview");
      preview.append(
        element("span", "", truncate(displayValue(event.change.before), 40)),
        element("span", "", "→"),
        element("span", "", truncate(displayValue(event.change.after), 40)),
      );
      link.append(preview);
    } else {
      link.append(element("p", "reader-event-description", truncate(event.problem.description || "查看审阅详情", 76)));
    }

    const location = isLocated(event)
      ? `${event.location.pid} · [${event.location.span.join(", ")})`
      : event.location.status === "chapter_only"
        ? "章级记录"
        : event.location.status === "revised"
          ? "作者改稿后"
          : "未定位到正文区间";
    link.append(element("div", "reader-event-location", location));
    fragment.append(link);
  }
  dom.chapterEvents.replaceChildren(fragment);
}
