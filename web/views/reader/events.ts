// 阅读视图 · 本章纠错列表
import { element, emptyState } from "../../shared/dom.js";
import {
  appendEventPreview,
  createEventLink,
  createEventTopLine,
  eventStatusBadge,
  renderGroupedEvents,
  syncEventSelection,
} from "../../components/event-item.js";
import { chapterHash } from "../../app/router.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import { locationLabel } from "../../core/event-model.js";
import type { ProofEvent } from "../../../contracts/index.ts";
import type { ReaderDom } from "./dom.js";

// 同一章内切换事件时只切换列表项的选中态，不重建整个列表
export function updateActiveEvent(dom: ReaderDom, eid: string | null): void {
  syncEventSelection(dom.chapterEvents, ".reader-event-item", eid, "true");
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
  const head = element("div", "reader-event-head");
  head.append(
    element("div", "reader-event-location", locationLabel(event)),
    createEventTopLine(event, {
      topLineClass: "reader-event-topline",
      categoryClass: "reader-event-category",
      showCategory,
      badgesClass: "event-badges",
      extraBadges: status ? [status] : [],
    }),
  );
  link.append(head);
  appendEventPreview(link, event, {
    hidden,
    descriptionClass: "reader-event-description",
    descriptionLimit: 76,
    descriptionFallback: "查看审阅详情",
    previewClass: "reader-event-preview",
    previewLimit: 40,
    oneSidedPreview: true,
  });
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
