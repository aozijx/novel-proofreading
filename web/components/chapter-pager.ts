// 章节翻页：阅读与审阅共用同一套上一章 / 下一章链接
import { clear, element } from "../shared/dom.js";
import { chapterHash } from "../app/router.js";
import type { ChapterRef } from "../../contracts/index.ts";
import type { ViewMode } from "../types.js";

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
  const appendLink = (chapter: ChapterRef | undefined, direction: "previous" | "next", label: string): void => {
    if (!chapter || (side && side !== direction)) return;
    const className = direction === "previous" ? "pager-prev" : "pager-next";
    const link = element("a", side ? `${className} reader-tool` : className, label);
    link.href = chapterHash(slug, chapter.id, mode);
    link.title = chapter.title;
    container.append(link);
  };
  appendLink(chapters[index - 1], "previous", "← 上一章");
  appendLink(chapters[index + 1], "next", "下一章 →");
}
