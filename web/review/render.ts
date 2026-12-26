// 渲染层：只负责把 state 变成 DOM，不发起请求
import { state, dom, announce, ACTION_LABELS, SENSITIVE_PLACEHOLDER } from "./state.js";
import { element, clear, formatNumber, truncate, displayValue, previewValue, isSensitiveHidden, reviewBadge, showEmpty } from "./shared.js";
import { categoryLabel, groupEventsByCategory } from "../core/event-model.js";
import type { BookEntry, ChapterRef, ProofEvent } from "../types.js";
import "../components/navigation/nav.js";

import { renderDetail } from "./detail/index.js";
export { renderDetail };

export function chapterHash(chapterId: string, slug: string = state.book!.slug): string {
  return `#/book/${encodeURIComponent(slug)}/chapter/${encodeURIComponent(chapterId)}`;
}

export function unassignedHash(slug: string = state.book!.slug): string {
  return `#/book/${encodeURIComponent(slug)}/unassigned`;
}

export function eventHash(eid: string): string {
  const base = state.scope === "unassigned"
    ? unassignedHash()
    : chapterHash(state.chapterData!.chapter.id);
  return `${base}/event/${encodeURIComponent(eid)}`;
}

function updateReaderLink(): void {
  if (!dom.readerLink) return;
  const slug = state.book!.slug;
  const hash = state.scope === "unassigned"
    ? `#/book/${encodeURIComponent(slug)}`
    : state.event
      ? eventHash(state.event.eid)
      : state.chapterData
        ? chapterHash(state.chapterData.chapter.id)
        : `#/book/${encodeURIComponent(slug)}`;
  dom.readerLink.href = `reader/${hash}`;
}

export function renderAll(): void {
  renderBook();
  renderStats();
  renderVolumes();
  renderChapterHeader();
  renderEventList();
  renderDetail();
  updateReaderLink();
}

// 同一章节内切换事件：只更新列表选中态、详情与阅读入口，不重建书目、统计、目录与列表
export function renderSelection(): void {
  for (const item of dom.eventList.querySelectorAll<HTMLElement>(".event-item")) {
    const active = item.dataset.eid === state.event?.eid;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  renderDetail();
  updateReaderLink();
}

function renderBook(): void {
  const book = state.book!;
  const index = state.index!;
  dom.bookList.render({
    books: state.books,
    currentSlug: book.slug,
    hrefFor: (slug) => `#/book/${encodeURIComponent(slug)}`,
  });
  dom.bookTitle.textContent = book.title;
  dom.bookAuthor.textContent = book.author;
  dom.bookAuthor.title = `数据版本 ${index.data_version}`;
  dom.chapterTotal.textContent = `${formatNumber(index.stats.chapters)} 章`;
  dom.bookCoverButton.hidden = false;
  renderCover(book);
}

// 封面只有两条路：有图就放图，没图或图挂了都落到书名首字。占位字由构建算好，前端不写死

function renderCover(book: BookEntry): void {
  const showFallback = (): void => {
    dom.bookCover.hidden = true;
    dom.bookCover.removeAttribute("src");
    delete dom.bookCover.dataset.src;
    dom.bookCoverFallback.hidden = false;
    dom.bookCoverFallback.textContent = book.cover_text || Array.from(book.title)[0] || "书";
  };
  const showImage = (src: string): void => {
    dom.bookCover.alt = "封面";
    dom.bookCover.onerror = showFallback;
    if (dom.bookCover.dataset.src !== src) {
      dom.bookCover.src = src;
      dom.bookCover.dataset.src = src;
    }
    dom.bookCover.hidden = false;
    dom.bookCoverFallback.hidden = true;
  };
  if (book.cover) showImage(book.cover);
  else showFallback();
}

function renderStats(): void {
  const stats = state.index!.stats;
  const entries: [string, number | undefined][] = [
    ["校对事件", stats.events],
    ["待复核", stats.needs_review],
    ["定位待确认", stats.unresolved],
    ["敏感事件", stats.sensitive],
  ];
  const fragment = document.createDocumentFragment();
  for (const [label, value] of entries) {
    // 0 的项不占版面，只保留事件总数，避免侧栏被一排 0 撑满
    if (label !== "校对事件" && !value) continue;
    const group = element("div", "stat-item");
    group.append(element("dt", "", label), element("dd", "", formatNumber(value)));
    fragment.append(group);
  }
  dom.bookStats.replaceChildren(fragment);
}

function renderVolumes(): void {
  const index = state.index!;
  dom.volumeList.render({
    volumes: state.volumes,
    currentChapterId: state.chapterData?.chapter.id || null,
    currentVolumeId: state.currentVolumeId,
    hrefFor: (chapterId) => chapterHash(chapterId),
    eventUnit: "条事件",
    signature: index.data_version || "",
  });

  const count = index.unassigned_events.length;
  dom.unassignedLink.hidden = count === 0;
  dom.unassignedLink.href = unassignedHash();
  dom.unassignedLink.classList.toggle("active", state.scope === "unassigned");
  if (state.scope === "unassigned") dom.unassignedLink.setAttribute("aria-current", "page");
  else dom.unassignedLink.removeAttribute("aria-current");
  dom.unassignedCount.textContent = formatNumber(count);
}

function renderChapterHeader(): void {
  const pager = document.createDocumentFragment();
  const applyPager = (): void => dom.chapterPager.replaceChildren(pager);
  if (state.scope === "unassigned") {
    applyPager();
    dom.chapterKicker.textContent = "全书 · 未分配定位";
    dom.chapterTitle.textContent = "未分章事件";
    return;
  }
  if (!state.chapterData) {
    dom.chapterKicker.textContent = "事件列表";
    dom.chapterTitle.textContent = "没有可展示的章节";
    applyPager();
    return;
  }

  const { chapter } = state.chapterData;
  const volume = state.volumes.find((candidate) => candidate.id === chapter.volume_id);
  dom.chapterKicker.textContent = volume?.title || chapter.volume_id;
  dom.chapterTitle.textContent = chapter.title;

  const chapters: ChapterRef[] = state.volumes.flatMap((item) => item.chapters || []);
  const currentIndex = chapters.findIndex((item) => item.id === chapter.id);
  const previous = chapters[currentIndex - 1];
  const next = chapters[currentIndex + 1];
  if (previous) {
    const link = element("a", "pager-prev", "← 上一章");
    link.href = chapterHash(previous.id);
    link.title = previous.title;
    pager.append(link);
  }
  if (next) {
    const link = element("a", "pager-next", "下一章 →");
    link.href = chapterHash(next.id);
    link.title = next.title;
    pager.append(link);
  }
  applyPager();
}

export function renderEventList(): void {
  if (state.events.length === 0) {
    showEmpty(dom.eventList, "本章没有校对事件", "可从左侧目录选择带事件数量的章节。", true);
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
  link.href = eventHash(event.eid);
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
  source.title = `来源：${event.source.origin || "events.csv"} 第 ${event.source.row} 行`;
  const action = event.change.action || "";
  const markerText = event.compliance
    ? "敏感内容"
    : event.location.status === "unresolved"
      ? "定位待确认"
      : ACTION_LABELS[action] || action;
  footer.append(source, element("span", event.compliance ? "sensitive-mini-label" : "", markerText));
  link.append(footer);
  return link;
}

export function renderError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  announce(`载入失败：${message}`);
  showEmpty(dom.eventList, "暂时无法读取事件", "请检查静态服务和 JSON 分片后重试。", true);
  clear(dom.eventDetail);
  const panel = element("section", "error-state");
  const retry = element("button", "button danger", "重新载入");
  retry.type = "button";
  retry.dataset.action = "retry";
  panel.append(element("h2", "", "数据载入失败"), element("p", "", message), retry);
  dom.eventDetail.append(panel);
}
