// 渲染层：只负责把 state 变成 DOM，不发起请求
import { state, dom, announce, TYPE_LABELS, SENSITIVE_PLACEHOLDER } from "./state.js";
import { element, clear, formatNumber, truncate, displayValue, previewValue, isSensitiveHidden, reviewBadge, showEmpty } from "./shared.js";

import { renderDetail } from "./detail.js";
export { renderDetail };

function categoryLabel(event) {
  const { primary, secondary } = event.problem.category;
  return [primary || "未分类", secondary].filter(Boolean).join(" / ");
}

export function chapterHash(chapterId, slug = state.book.slug) {
  return `#/book/${encodeURIComponent(slug)}/chapter/${encodeURIComponent(chapterId)}`;
}

export function unassignedHash(slug = state.book.slug) {
  return `#/book/${encodeURIComponent(slug)}/unassigned`;
}

export function eventHash(eid) {
  const base = state.scope === "unassigned"
    ? unassignedHash()
    : chapterHash(state.chapterData.chapter.id);
  return `${base}/event/${encodeURIComponent(eid)}`;
}

export function renderAll() {
  renderBook();
  renderStats();
  renderVolumes();
  renderChapterHeader();
  renderEventList();
  renderDetail();
}

function renderBook() {
  clear(dom.bookSelect);
  for (const book of state.books) {
    const option = element("option", "", book.title);
    option.value = book.slug;
    dom.bookSelect.append(option);
  }
  dom.bookSelect.value = state.book.slug;
  dom.bookTitle.textContent = state.book.title;
  dom.bookAuthor.textContent = `${state.book.author} · ${formatNumber(state.index.stats.chapters)} 章`;
  dom.bookAuthor.title = `数据版本 ${state.index.data_version}`;
  dom.bookCoverButton.hidden = false;
  renderCover(state.book);
}

// 封面只有两条路：有图就放图，没图或图挂了都落到书名首字。占位字由构建算好，前端不写死

function renderCover(book) {
  const showFallback = () => {
    dom.bookCover.hidden = true;
    dom.bookCover.removeAttribute("src");
    dom.bookCoverFallback.hidden = false;
    dom.bookCoverFallback.textContent = book.cover_text || Array.from(book.title)[0] || "书";
  };
  const showImage = (src) => {
    dom.bookCover.alt = "封面";
    dom.bookCover.onerror = showFallback;
    dom.bookCover.src = src;
    dom.bookCover.hidden = false;
    dom.bookCoverFallback.hidden = true;
  };
  if (book.cover) showImage(book.cover);
  else showFallback();
}

function renderStats() {
  clear(dom.bookStats);
  const entries = [
    ["校对事件", state.index.stats.events],
    ["待复核", state.index.stats.needs_review],
    ["定位待确认", state.index.stats.unresolved],
    ["敏感事件", state.index.stats.sensitive],
  ];
  for (const [label, value] of entries) {
    // 0 的项不占版面，只保留事件总数，避免侧栏被一排 0 撑满
    if (label !== "校对事件" && !value) continue;
    const group = element("div", "stat-item");
    group.append(element("dt", "", label), element("dd", "", formatNumber(value)));
    dom.bookStats.append(group);
  }
}

function renderVolumes() {
  clear(dom.volumeList);
  if (state.volumes.length === 0) {
    dom.volumeList.append(element("p", "loading-copy", "本书没有卷章目录。"));
  }
  for (const volume of state.volumes) {
    const details = element("details", "volume-group");
    details.open = volume.id === state.currentVolumeId;
    const summary = element("summary");
    summary.append(
      element("span", "volume-title", volume.title),
      element("span", "volume-count", `${formatNumber(volume.chapters.length)} 章`),
    );
    const chapterList = element("div", "chapter-list");
    // 只在展开时生成章节链接：480 章的目录一次全建会有万余个节点
    const fillChapters = () => {
      if (chapterList.childElementCount > 0) return;
      const fragment = document.createDocumentFragment();
      for (const chapter of volume.chapters) {
        const link = element("a", "chapter-link");
        link.href = chapterHash(chapter.id);
        link.title = chapter.title;
        if (state.chapterData?.chapter.id === chapter.id) {
          link.classList.add("active");
          link.setAttribute("aria-current", "page");
        }
        const count = element("span", `chapter-event-count${chapter.event_count ? " has-events" : ""}`, chapter.event_count ? String(chapter.event_count) : "");
        count.setAttribute("aria-label", `${chapter.event_count} 条事件`);
        link.append(element("span", "chapter-link-title", chapter.title), count);
        fragment.append(link);
      }
      chapterList.append(fragment);
    };
    details.addEventListener("toggle", () => {
      if (details.open) fillChapters();
    });
    if (details.open) fillChapters();
    details.append(summary, chapterList);
    dom.volumeList.append(details);
  }

  const count = state.index.unassigned_events?.length || 0;
  dom.unassignedLink.hidden = count === 0;
  dom.unassignedLink.href = unassignedHash();
  dom.unassignedLink.classList.toggle("active", state.scope === "unassigned");
  if (state.scope === "unassigned") dom.unassignedLink.setAttribute("aria-current", "page");
  else dom.unassignedLink.removeAttribute("aria-current");
  dom.unassignedCount.textContent = formatNumber(count);
}

function renderChapterHeader() {
  clear(dom.chapterMeta);
  clear(dom.chapterPager);
  if (state.scope === "unassigned") {
    dom.chapterKicker.textContent = "全书 · 未分配定位";
    dom.chapterTitle.textContent = "未分章事件";
    dom.chapterMeta.append(element("span", "", `${formatNumber(state.events.length)} 条事件`));
    return;
  }
  if (!state.chapterData) {
    dom.chapterKicker.textContent = "事件列表";
    dom.chapterTitle.textContent = "没有可展示的章节";
    return;
  }

  const { chapter, paragraphs } = state.chapterData;
  const volume = state.volumes.find((candidate) => candidate.id === chapter.volume_id);
  dom.chapterKicker.textContent = volume?.title || chapter.volume_id;
  dom.chapterTitle.textContent = chapter.title;
  dom.chapterMeta.append(
    element("span", "", `${formatNumber(state.events.length)} 条事件`),
    element("span", "", `${formatNumber(chapter.paragraph_count ?? paragraphs.length)} 段正文`),
  );

  const chapters = state.volumes.flatMap((item) => item.chapters);
  const currentIndex = chapters.findIndex((item) => item.id === chapter.id);
  const previous = chapters[currentIndex - 1];
  const next = chapters[currentIndex + 1];
  if (previous) {
    const link = element("a", "", "← 上一章");
    link.href = chapterHash(previous.id);
    link.title = previous.title;
    dom.chapterPager.append(link);
  }
  if (next) {
    const link = element("a", "", "下一章 →");
    link.href = chapterHash(next.id);
    link.title = next.title;
    dom.chapterPager.append(link);
  }
}

export function renderEventList() {
  clear(dom.eventList);
  if (state.events.length === 0) {
    showEmpty(dom.eventList, "本章没有校对事件", "可从左侧目录选择带事件数量的章节。", true);
    return;
  }

  for (const event of state.events) {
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
    topLine.append(element("span", "category-label", categoryLabel(event)));
    topLine.append(reviewBadge(event.review.status));
    link.append(topLine);

    if (hidden) {
      link.append(element("p", "event-long-preview", SENSITIVE_PLACEHOLDER));
    } else if (event.type === "short") {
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
    } else {
      link.append(element("p", "event-long-preview", truncate(event.problem.description || "查看长段双栏对照", 76)));
    }

    const footer = element("div", "event-item-footer");
    const listTags = event.problem.tags.filter((tag) => tag !== "保留" && tag !== "敏感保留").slice(0, 2);
    const source = element("span", "event-source", listTags.join(" · "));
    source.title = `来源：${event.source.origin} 第 ${event.source.row} 行`;
    const markerText = event.compliance
      ? "敏感内容"
      : event.location.status === "unresolved"
        ? "定位待确认"
        : TYPE_LABELS[event.type] || event.type;
    footer.append(source, element("span", event.compliance ? "sensitive-mini-label" : "", markerText));
    link.append(footer);
    dom.eventList.append(link);
  }
}

export function renderError(error) {
  announce(`载入失败：${error.message}`);
  showEmpty(dom.eventList, "暂时无法读取事件", "请检查静态服务和 JSON 分片后重试。", true);
  clear(dom.eventDetail);
  const panel = element("section", "error-state");
  const retry = element("button", "button danger", "重新载入");
  retry.type = "button";
  retry.dataset.action = "retry";
  panel.append(element("h2", "", "数据载入失败"), element("p", "", error.message), retry);
  dom.eventDetail.append(panel);
}
