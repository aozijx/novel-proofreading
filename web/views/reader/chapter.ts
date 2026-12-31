// 阅读视图 · 章节标题、卷名与翻章
import { formatNumber } from "../../shared/format.js";
import { renderChapterPager } from "../../components/chapter-pager.js";
import { state } from "../../app/store.js";
import { allChapters } from "../../core/book-model.js";
import type { ReaderDom } from "./dom.js";

export function renderChapter(dom: ReaderDom): void {
  const chapterData = state.chapterData;
  const book = state.book;
  if (!chapterData || !book) return;
  const chapter = chapterData.chapter;
  const volume = state.volumes.find((candidate) => candidate.chapters.some((item) => item.id === chapter.id));
  dom.chapterKicker.textContent = volume?.title || chapter.volume_id;
  dom.chapterTitle.textContent = chapter.title;
  dom.chapterEventCount.textContent = formatNumber(chapterData.events.length);

  const options = {
    chapters: allChapters(state.volumes),
    currentChapterId: chapter.id,
    slug: book.slug,
    mode: "read" as const,
  };
  renderChapterPager(dom.chapterPagerPrev, { ...options, side: "previous" });
  renderChapterPager(dom.chapterPagerNext, { ...options, side: "next" });
}
