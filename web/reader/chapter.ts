// 阅读页 · 书头、卷章树与章节信息
import { element, clear } from "../shared/dom.js";
import { formatNumber } from "../shared/format.js";
import { state, dom, chapterHash, allChapters } from "./store.js";
import type { ChapterRef } from "../types.js";

export function renderBook(): void {
  const book = state.book;
  const index = state.index;
  if (!book || !index) return;
  dom.bookList.render({
    books: state.books,
    currentSlug: book.slug,
    hrefFor: (slug) => `#/book/${encodeURIComponent(slug)}`,
  });
  renderHeaderTitle();
  dom.bookProgress.textContent = `共 ${formatNumber(state.volumes.length)} 卷`;
  dom.bookEventTotal.textContent = `${formatNumber(index.stats.events)} 条纠错`;
  dom.chapterTotal.textContent = `${formatNumber(index.stats.chapters)} 章`;

  const fallbackText = book.cover_text || Array.from(book.title)[0] || "书";
  const showFallback = (): void => {
    dom.bookCover.hidden = true;
    dom.bookCover.removeAttribute("src");
    delete dom.bookCover.dataset.src;
    dom.bookCoverFallback.textContent = fallbackText;
    dom.bookCoverFallback.hidden = false;
  };
  if (book.cover) {
    const src = `../${book.cover}`;
    dom.bookCover.onerror = showFallback;
    if (dom.bookCover.dataset.src !== src) {
      dom.bookCover.src = src;
      dom.bookCover.dataset.src = src;
    }
    dom.bookCover.alt = `${book.title}封面`;
    dom.bookCover.hidden = false;
    dom.bookCoverFallback.hidden = true;
  } else {
    showFallback();
  }
}

export function renderVolumes(): void {
  const currentChapterId = state.chapterReference?.id || null;
  const currentVolumeId = state.volumes.find((volume) => (
    volume.chapters.some((chapter) => chapter.id === currentChapterId)
  ))?.id || null;
  dom.volumeList.render({
    volumes: state.volumes,
    currentChapterId,
    currentVolumeId,
    hrefFor: (chapterId) => chapterHash(chapterId),
    eventUnit: "条纠错",
    signature: state.index?.data_version || "",
  });
}

// 页头书名/作者：在章节顶部显示书目信息；滚动进正文后换成当前卷名与章节标题
export function renderHeaderTitle(): void {
  const book = state.book;
  const index = state.index;
  if (!book || !index) return;
  const chapterData = state.chapterData;
  if (dom.workspace.classList.contains("chapter-in-header") && chapterData) {
    const chapter = chapterData.chapter;
    const volume = state.volumes.find((candidate) => candidate.chapters.some((item) => item.id === chapter.id));
    dom.bookAuthor.textContent = volume?.title || chapter.volume_id;
    dom.bookTitle.textContent = chapter.title;
    return;
  }
  dom.bookTitle.textContent = book.title;
  dom.bookAuthor.textContent = `${book.author} · 数据 ${index.data_version.slice(0, 8)}`;
}

export function renderChapter(): void {
  const chapterData = state.chapterData;
  if (!chapterData) return;
  const chapter = chapterData.chapter;
  const volume = state.volumes.find((candidate) => candidate.chapters.some((item) => item.id === chapter.id));
  const chapters = allChapters();
  const currentIndex = chapters.findIndex((item) => item.id === chapter.id);
  const events = chapterData.events;

  dom.chapterKicker.textContent = volume?.title || chapter.volume_id;
  dom.chapterTitle.textContent = chapter.title;
  dom.chapterEventCount.textContent = formatNumber(events.length);
  dom.reviewLink.href = `../index.html${chapterHash(chapter.id, state.event?.eid)}`;
  renderHeaderTitle();

  const previous = chapters[currentIndex - 1];
  const next = chapters[currentIndex + 1];
  renderPager(dom.chapterPager, previous, next);
  renderPager(dom.chapterPagerEnd, previous, next);
}

function renderPager(container: HTMLElement, previous?: ChapterRef, next?: ChapterRef): void {
  clear(container);
  if (previous) {
    const link = element("a", "pager-prev", "← 上一章");
    link.href = chapterHash(previous.id);
    link.title = previous.title;
    container.append(link);
  }
  if (next) {
    const link = element("a", "pager-next", "下一章 →");
    link.href = chapterHash(next.id);
    link.title = next.title;
    container.append(link);
  }
}
