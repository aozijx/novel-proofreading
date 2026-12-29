// 阅读视图 · 本章纠错列表
import { element, emptyState, reviewBadge, statusBadge } from "../../shared/dom.js";
import { displayValue, truncate } from "../../shared/format.js";
import { categoryLabel, groupEventsByCategory } from "../../core/event-model.js";
import { SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";
import { chapterHash } from "../../app/router.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import { assertNever } from "../../shared/never.js";
import type { ProofEvent } from "../../types.js";
import type { ReaderDom } from "./dom.js";

// 同一章内切换事件时只切换列表项的选中态，不重建整个列表
export function updateActiveEvent(dom: ReaderDom, eid: string | null): void {
  for (const item of dom.chapterEvents.querySelectorAll<HTMLElement>(".reader-event-item")) {
    const active = item.dataset.eid === eid;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
  }
}

function locationLabel(event: ProofEvent): string {
  const location = event.location;
  switch (location.kind) {
    case "single":
      return `${location.pid} · [${location.span.join(", ")})`;
    case "multi":
      return `${location.parts.length} 段跨段改动`;
    case "deletion":
      return `${location.pid} · 删除点 ${location.deletion.at}`;
    case "chapter_only":
      return "章级记录";
    case "revised":
      return "作者改稿后";
    case "unresolved":
    case "unassigned":
      return "未定位到正文区间";
    default:
      return assertNever(location);
  }
}

function createEventItem(event: ProofEvent, chapterId: string, showCategory: boolean): HTMLAnchorElement {
  const book = state.book;
  const hidden = isSensitiveHidden(event);
  const link = element("a", `reader-event-item${state.event?.eid === event.eid ? " active" : ""}`);
  link.href = chapterHash(book?.slug || "", chapterId, "read", event.eid);
  link.setAttribute("role", "listitem");
  link.dataset.eid = event.eid;
  if (state.event?.eid === event.eid) link.setAttribute("aria-current", "true");

  const topLine = element("div", "reader-event-topline");
  if (showCategory) topLine.append(element("span", "reader-event-category", categoryLabel(event)));
  const badges = element("span", "event-badges");
  badges.append(reviewBadge(event.review.status));
  if (event.compliance) badges.append(statusBadge("sensitive", "敏感内容"));
  else if (event.location.kind === "unresolved") badges.append(statusBadge("unresolved", "定位待确认"));
  topLine.append(badges);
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

  link.append(element("div", "reader-event-location", locationLabel(event)));
  return link;
}

export function renderEvents(dom: ReaderDom): void {
  const chapterData = state.chapterData;
  if (!chapterData) return;
  const events = chapterData.events;
  if (events.length === 0) {
    dom.chapterEvents.replaceChildren(emptyState("", "本章没有校对事件，可继续阅读。", true));
    return;
  }

  const fragment = document.createDocumentFragment();
  const groups = groupEventsByCategory(events);
  const grouped = groups.length > 1;
  for (const group of groups) {
    if (grouped) {
      const heading = element("div", "reader-event-group");
      heading.setAttribute("role", "presentation");
      heading.append(
        element("span", "", group.label),
        element("span", "reader-event-group-count", String(group.events.length)),
      );
      fragment.append(heading);
    }
    for (const event of group.events) fragment.append(createEventItem(event, chapterData.chapter.id, !grouped));
  }
  dom.chapterEvents.replaceChildren(fragment);
}
