// 审阅页外框渲染：书头与封面、统计、卷章目录、章头翻页与阅读入口
import { state, dom } from "../state.js";
import { element } from "../../shared/dom.js";
import { formatNumber } from "../../shared/format.js";
import type { BookEntry, ChapterRef } from "../../types.js";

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

export function updateReaderLink(): void {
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

export function renderBook(): void {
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

export function renderStats(): void {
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

export function renderVolumes(): void {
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

export function renderChapterHeader(): void {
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
