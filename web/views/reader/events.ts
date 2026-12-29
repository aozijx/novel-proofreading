// 阅读视图 · 本章纠错列表
import { element, emptyState } from "../../shared/dom.js";
import {
  appendEventPreview,
  createEventLink,
  createEventTopLine,
  eventStatusBadge,
  renderGroupedEvents,
  syncEventSelection,
} from "../../components/event-item/index.js";
import { chapterHash } from "../../app/router.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import { assertNever } from "../../shared/never.js";
import type { ProofEvent } from "../../types.js";
import type { ReaderDom } from "./dom.js";

// 同一章内切换事件时只切换列表项的选中态，不重建整个列表
export function updateActiveEvent(dom: ReaderDom, eid: string | null): void {
  syncEventSelection(dom.chapterEvents, ".reader-event-item", eid, "true");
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
  const link = createEventLink(event, {
    href: chapterHash(book?.slug || "", chapterId, "read", event.eid),
    className: "reader-event-item",
    selected: state.event?.eid === event.eid,
    ariaCurrent: "true",
  });
  const status = eventStatusBadge(event);
  link.append(createEventTopLine(event, {
    topLineClass: "reader-event-topline",
    categoryClass: "reader-event-category",
    showCategory,
    badgesClass: "event-badges",
    extraBadges: status ? [status] : [],
  }));
  appendEventPreview(link, event, {
    hidden,
    descriptionClass: "reader-event-description",
    descriptionLimit: 76,
    descriptionFallback: "查看审阅详情",
    previewClass: "reader-event-preview",
    previewLimit: 40,
    oneSidedPreview: true,
  });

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

  renderGroupedEvents(dom.chapterEvents, events, {
    groupClass: "reader-event-group",
    countClass: "reader-event-group-count",
    item: (event, showCategory) => createEventItem(event, chapterData.chapter.id, showCategory),
  });
}
