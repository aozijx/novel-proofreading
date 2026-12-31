// 页头壳：跳过链接、阅读工具、模式切换与随滚动切换的页头标题
import { bookHash, chapterHash, unassignedHash } from "../router.js";
import { state } from "../store.js";
import { workspaceDom, type WorkspaceDom } from "./dom.js";
import { mountPatchButton } from "./patches.js";
import { DEV_DETAIL } from "../../shared/dev-detail.js";

// 阅读工具常驻页头右侧，随模式切换增删；切回阅读时沿用已有按钮，不重置面板状态
export function renderHeaderTools(): void {
  const d = workspaceDom();
  if (state.mode !== "read") {
    d.headerTools.replaceChildren();
    return;
  }
  if (d.headerTools.querySelector(".reader-tools")) return;
  const toolbar = document.createElement("div");
  toolbar.className = "reader-tools";
  toolbar.setAttribute("role", "toolbar");
  toolbar.setAttribute("aria-label", "阅读工具");
  const focusActive = d.workspace.classList.contains("focus-mode");
  const tools: { action: string; label: string; shortLabel?: string; attrs: Record<string, string> }[] = [
    { action: "toggle-issues", label: "本章纠错", shortLabel: "纠错", attrs: { "aria-controls": "issues-panel", "aria-expanded": "false" } },
    { action: "toggle-settings", label: "排版", attrs: { "aria-controls": "reader-settings", "aria-expanded": "false" } },
    { action: "toggle-focus", label: "专注", attrs: { "aria-pressed": String(focusActive) } },
  ];
  for (const tool of tools) {
    const button = document.createElement("button");
    button.className = "reader-tool";
    button.type = "button";
    button.dataset.action = tool.action;
    if (tool.shortLabel) {
      const full = document.createElement("span");
      full.className = "tool-label-full";
      full.textContent = tool.label;
      const short = document.createElement("span");
      short.className = "tool-label-short";
      short.textContent = tool.shortLabel;
      button.append(full, short);
    } else {
      button.textContent = tool.label;
    }
    for (const [name, value] of Object.entries(tool.attrs)) button.setAttribute(name, value);
    toolbar.append(button);
  }
  mountPatchButton(toolbar);
  d.headerTools.replaceChildren(toolbar);
}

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
