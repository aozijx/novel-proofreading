// 审阅视图 · 章节标题、翻章、事件列表与列表选中态
import { displayTags } from "../../core/event-model.js";
import { element, clear } from "../../shared/dom.js";
import { ACTION_LABELS } from "../../shared/labels.js";
import { devNote } from "../../shared/dev-detail.js";
import { renderChapterPager } from "../../components/chapter-pager.js";
import {
  appendEventPreview,
  createEventLink,
  createEventTopLine,
  eventStatusBadge,
  renderGroupedEvents,
  syncEventSelection,
} from "../../components/event-item.js";
import { allChapters } from "../../core/book-model.js";
import { chapterHash, unassignedHash } from "../../app/router.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import { showEmpty } from "./shared.js";
import type { ProofEvent } from "../../types.js";
import type { ReviewDom } from "./dom.js";

export function renderChapterHeader(dom: ReviewDom): void {
  const book = state.book;
  if (!book) return;
  if (state.scope === "unassigned") {
    clear(dom.chapterPager);
    dom.chapterKicker.textContent = "全书 · 未分配定位";
    dom.chapterTitle.textContent = "未分章事件";
    return;
  }
  const chapter = state.chapterRef;
  if (!chapter) {
    clear(dom.chapterPager);
    dom.chapterKicker.textContent = "事件列表";
    dom.chapterTitle.textContent = "没有章节";
    return;
  }
  const volume = state.volumes.find((candidate) => candidate.id === state.currentVolumeId)
    || state.volumes.find((candidate) => candidate.chapters.some((item) => item.id === chapter.id));
  dom.chapterKicker.textContent = volume?.title || "";
  dom.chapterTitle.textContent = chapter.title;
  renderChapterPager(dom.chapterPager, {
    chapters: allChapters(state.volumes),
    currentChapterId: chapter.id,
    slug: book.slug,
    mode: "review",
  });
}

function eventHref(eid: string): string {
  const book = state.book;
  if (!book) return "#/";
  if (state.scope === "unassigned") return unassignedHash(book.slug, eid);
  return state.chapterRef ? chapterHash(book.slug, state.chapterRef.id, "review", eid) : "#/";
}

export function renderEventList(dom: ReviewDom): void {
  if (state.events.length === 0) {
    const title = state.scope === "unassigned" ? "没有未分章事件" : "本章没有校对事件";
    showEmpty(dom.eventList, title, "可从左侧目录选择带事件数量的章节。", true);
    return;
  }
  renderGroupedEvents(dom.eventList, state.events, {
    groupClass: "event-group-title",
    countClass: "event-group-count",
    item: createEventItem,
  });
}

function createEventItem(event: ProofEvent, showCategory: boolean): HTMLAnchorElement {
  const hidden = isSensitiveHidden(event);
  const link = createEventLink(event, {
    href: eventHref(event.eid),
    className: "event-item",
    selected: state.event?.eid === event.eid,
    ariaCurrent: "page",
    sensitiveClass: "sensitive",
  });
  link.append(createEventTopLine(event, {
    topLineClass: "event-item-topline",
    categoryClass: "category-label",
    showCategory,
  }));
  appendEventPreview(link, event, {
    hidden,
    descriptionClass: "event-long-preview",
    descriptionLimit: 60,
    descriptionFallback: "整段调整，无对应正文片段",
    previewClass: "event-change-preview",
    previewLimit: 60,
    oldClass: "preview-text preview-old",
    arrowClass: "preview-arrow",
    textClass: "preview-text",
    trimEdge: true,
    oneSidedPreview: false,
  });

  const footer = element("div", "event-item-footer");
  // 缺省语义：problem.tags 已在载入边界归一化为数组（缺失即空数组）
  const listTags = displayTags(event).slice(0, 2);
  const source = element("span", "event-source", listTags.join(" · "));
  source.title = devNote(`来源第 ${event.source.row} 行`);
  const action = event.change.action || "";
  const marker = eventStatusBadge(event) ?? element("span", "", ACTION_LABELS[action] || action);
  footer.append(source, marker);
  link.append(footer);
  return link;
}

// 同一章节内切换事件：只更新列表选中态，不重建整个列表
export function updateEventSelection(dom: ReviewDom): void {
  syncEventSelection(dom.eventList, ".event-item", state.event?.eid ?? null, "page");
}
