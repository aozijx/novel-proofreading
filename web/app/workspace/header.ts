// 页头壳：跳过链接、模式切换与随滚动切换的页头标题（阅读工具已移到阅读视图自己的工具条）
import { bookHash, chapterHash, unassignedHash } from "../router.js";
import { state } from "../store.js";
import { workspaceDom, type WorkspaceDom } from "./dom.js";
import { DEV_DETAIL } from "../../shared/dev-detail.js";

export function renderSkipLink(d: WorkspaceDom): void {
  if (state.mode === "read") {
    d.skipLink.href = "#reader-content";
    d.skipLink.textContent = "跳到正文";
  } else {
    d.skipLink.href = "#event-detail";
    d.skipLink.textContent = "跳到事件详情";
  }
}

function setModeLink(link: HTMLAnchorElement, href: string, current: boolean): void {
  link.href = href;
  if (current) link.setAttribute("aria-current", "page");
  else link.removeAttribute("aria-current");
}

// 模式切换保留当前章节与选中事件；未分章范围没有阅读视图，阅读入口回到书目默认章节
export function renderModeSwitch(): void {
  const d = workspaceDom();
  const book = state.book;
  if (!book) return;
  const slug = book.slug;
  const chapterId = state.chapterRef?.id || null;
  const eventId = state.event?.eid || null;
  const readHref = chapterId ? chapterHash(slug, chapterId, "read", eventId) : bookHash(slug, "read");
  const reviewHref = state.scope === "unassigned"
    ? unassignedHash(slug, eventId)
    : chapterId
      ? chapterHash(slug, chapterId, "review", eventId)
      : bookHash(slug, "review");
  setModeLink(d.modeRead, readHref, state.mode === "read");
  setModeLink(d.modeReview, reviewHref, state.mode === "review");
}

// 阅读视图滚进正文后页头换成当前章节标题与卷名；回到章头恢复书目信息
export function renderHeaderTitle(): void {
  const d = workspaceDom();
  const book = state.book;
  const index = state.index;
  if (!book || !index) return;
  if (state.mode === "read" && d.workspace.classList.contains("chapter-in-header") && state.chapterData) {
    const chapter = state.chapterData.chapter;
    const volume = state.volumes.find((candidate) => candidate.chapters.some((item) => item.id === chapter.id));
    d.bookAuthor.textContent = volume?.title || chapter.volume_id;
    d.bookAuthor.title = "";
    d.bookTitle.textContent = chapter.title;
    return;
  }
  d.bookTitle.textContent = book.title;
  // 数据版本属于排障信息：只在开发环境挂在作者后面，线上只显示作者
  d.bookAuthor.textContent = DEV_DETAIL ? `${book.author} · 数据 ${index.content_version.slice(0, 8)}` : book.author;
  d.bookAuthor.title = DEV_DETAIL ? `数据版本（内容）${index.content_version}` : "";
}

export function setChapterInHeader(active: boolean): void {
  const d = workspaceDom();
  if (d.workspace.classList.contains("chapter-in-header") === active) return;
  d.workspace.classList.toggle("chapter-in-header", active);
  renderHeaderTitle();
}
