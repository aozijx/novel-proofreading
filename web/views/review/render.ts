// 审阅视图 · 章节标题、翻章、事件列表与列表选中态
import { element, clear, reviewBadge, statusBadge } from "../../shared/dom.js";
import { formatNumber, truncate, displayValue } from "../../shared/format.js";
import { ACTION_LABELS, SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";
import { categoryLabel, groupEventsByCategory } from "../../core/event-model.js";
import { renderChapterPager } from "../../components/chapter-pager/index.js";
import { allChapters } from "../../core/book-model.js";
import { chapterHash, unassignedHash } from "../../app/router.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import { previewValue, showEmpty } from "./shared.js";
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
    dom.chapterTitle.textContent = "没有可展示的章节";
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

  const fragment = document.createDocumentFragment();
  const groups = groupEventsByCategory(state.events);
  const grouped = groups.length > 1;
  for (const group of groups) {
    if (grouped) {
      const heading = element("div", "event-group-title");
      heading.setAttribute("role", "presentation");
      heading.append(
        element("span", "", group.label),
        element("span", "event-group-count", formatNumber(group.events.length)),
      );
      fragment.append(heading);
    }
    for (const event of group.events) fragment.append(createEventItem(event, !grouped));
  }
  dom.eventList.replaceChildren(fragment);
}

function createEventItem(event: ProofEvent, showCategory: boolean): HTMLAnchorElement {
  const hidden = isSensitiveHidden(event);
  const link = element("a", "event-item");
  link.href = eventHref(event.eid);
  link.setAttribute("role", "listitem");
  link.dataset.eid = event.eid;
  if (event.compliance) link.classList.add("sensitive");
  if (state.event?.eid === event.eid) {
    link.classList.add("active");
    link.setAttribute("aria-current", "page");
  }

  const topLine = element("div", "event-item-topline");
  if (showCategory) topLine.append(element("span", "category-label", categoryLabel(event)));
  topLine.append(reviewBadge(event.review.status));
  link.append(topLine);

  if (hidden) {
    link.append(element("p", "event-long-preview", SENSITIVE_PLACEHOLDER));
  } else {
    const before = previewValue(event.change.before);
    const after = previewValue(event.change.after);
    if (!before && !after) {
      link.append(element("p", "event-long-preview", truncate(event.problem.description || "整段调整，无对应正文片段", 60)));
    } else if (!before || !after) {
      link.append(element("p", "event-long-preview", truncate(displayValue(before || after), 60)));
    } else {
      const preview = element("div", "event-change-preview");
      preview.append(
        element("span", "preview-text preview-old", truncate(displayValue(before), 60)),
        element("span", "preview-arrow", "→"),
        element("span", "preview-text", truncate(displayValue(after), 60)),
      );
      link.append(preview);
    }
  }

  const footer = element("div", "event-item-footer");
  // 缺省语义：problem.tags 已在载入边界归一化为数组（缺失即空数组）
  const listTags = event.problem.tags.filter((tag) => tag !== "保留" && tag !== "敏感保留").slice(0, 2);
  const source = element("span", "event-source", listTags.join(" · "));
  source.title = `来源：events.csv 第 ${event.source.row} 行`;
  const action = event.change.action || "";
  const marker = event.compliance
    ? statusBadge("sensitive", "敏感内容")
    : event.location.kind === "unresolved"
      ? statusBadge("unresolved", "定位待确认")
      : element("span", "", ACTION_LABELS[action] || action);
  footer.append(source, marker);
  link.append(footer);
  return link;
}

// 同一章节内切换事件：只更新列表选中态，不重建整个列表
export function updateEventSelection(dom: ReviewDom): void {
  for (const item of dom.eventList.querySelectorAll<HTMLElement>(".event-item")) {
    const active = item.dataset.eid === state.event?.eid;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
}
