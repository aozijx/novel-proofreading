// 章节翻页：阅读与审阅共用同一套上一章 / 下一章链接
import { clear, element } from "../shared/dom.js";
import { chapterHash } from "../app/router.js";
import type { ChapterRef, ViewMode } from "../types.js";

interface ChapterPagerOptions {
  chapters: ChapterRef[];
  currentChapterId: string | null;
  slug: string;
  mode: ViewMode;
  // 只渲染一侧（阅读工具条把上一章 / 下一章分放在工具左右）；不传时两侧都渲染
  side?: "previous" | "next";
}

export function renderChapterPager(container: HTMLElement, { chapters, currentChapterId, slug, mode, side }: ChapterPagerOptions): void {
  clear(container);
  if (!currentChapterId) return;
  const index = chapters.findIndex((chapter) => chapter.id === currentChapterId);
  if (index < 0) return;
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  if (previous && (!side || side === "previous")) {
    const link = element("a", side ? "pager-prev reader-tool" : "pager-prev", "← 上一章");
    link.href = chapterHash(slug, previous.id, mode);
    link.title = previous.title;
    container.append(link);
  }
  if (next && (!side || side === "next")) {
    const link = element("a", side ? "pager-next reader-tool" : "pager-next", "下一章 →");
    link.href = chapterHash(slug, next.id, mode);
    link.title = next.title;
    container.append(link);
  }
}
