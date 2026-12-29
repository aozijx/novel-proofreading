// 共享书籍工作区：统一外框（页头信息、目录、统计、卷章树、遮罩与敏感弹窗）与模式切换链接
import { whenHeaderReady } from "../components/app-header/index.js";
import { requireElements } from "../shared/dom.js";
import { formatNumber } from "../shared/format.js";
import { bookHash, chapterHash, unassignedHash } from "./router.js";
import {
  state,
  setExpandedVolume,
  setPendingSensitive,
} from "./store.js";
import type {
  BookEntry,
  BookListElement,
  IndexData,
  SensitiveGateElement,
  VolumeTreeElement,
} from "../types.js";

export interface WorkspaceDom {
  workspace: HTMLElement;
  skipLink: HTMLAnchorElement;
  tocPanel: HTMLElement;
  tocToggle: HTMLButtonElement;
  bookList: BookListElement;
  bookTitle: HTMLElement;
  bookAuthor: HTMLElement;
  bookCover: HTMLImageElement;
  bookCoverFallback: HTMLElement;
  bookCoverButton: HTMLButtonElement;
  bookStats: HTMLElement;
  volumeList: VolumeTreeElement;
  chapterTotal: HTMLElement;
  unassignedLink: HTMLAnchorElement;
  unassignedCount: HTMLElement;
  headerTools: HTMLElement;
  modeRead: HTMLAnchorElement;
  modeReview: HTMLAnchorElement;
  viewRoot: HTMLElement;
  backdrop: HTMLButtonElement;
  sensitiveDialog: SensitiveGateElement;
  status: HTMLElement;
}

let dom: WorkspaceDom | null = null;
let tocTrigger: HTMLElement | null = null;

const FOCUSABLE = "button, a[href], select, input, summary, [tabindex]:not([tabindex=\"-1\"])";

export function workspaceDom(): WorkspaceDom {
  if (!dom) throw new Error("工作区尚未初始化");
  return dom;
}

export async function initWorkspace(): Promise<WorkspaceDom> {
  await whenHeaderReady();
  dom = requireElements<WorkspaceDom>({
    workspace: "#workspace",
    skipLink: "#skip-link",
    tocPanel: "#toc-panel",
    tocToggle: "#toc-toggle",
    bookList: "#book-list",
    bookTitle: "#book-title",
    bookAuthor: "#book-author",
    bookCover: "#book-cover",
    bookCoverFallback: "#book-cover-fallback",
    bookCoverButton: "#book-cover-button",
    bookStats: "#book-stats",
    volumeList: "#volume-list",
    chapterTotal: "#chapter-total",
    unassignedLink: "#unassigned-link",
    unassignedCount: "#unassigned-count",
    headerTools: "#header-tools",
    modeRead: "#mode-read",
    modeReview: "#mode-review",
    viewRoot: "#view-root",
    backdrop: "#workspace-backdrop",
    sensitiveDialog: "#sensitive-dialog",
    status: "#app-status",
  });
  bindWorkspaceEvents(dom);
  return dom;
}

function bindWorkspaceEvents(d: WorkspaceDom): void {
  d.volumeList.addEventListener("volume-toggle", (event) => {
    const detail = (event as CustomEvent<{ volumeId?: string; open?: boolean }>).detail;
    if (detail?.volumeId) setExpandedVolume(detail.volumeId, Boolean(detail.open));
  });
  d.bookList.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[data-slug]");
    if (link && link.dataset.slug === state.book?.slug && state.scope === "chapter") {
      event.preventDefault();
    }
  });
}

export function announce(message: string): void {
  workspaceDom().status.textContent = message;
}

export function setLoading(loading: boolean): void {
  const d = workspaceDom();
  d.workspace.setAttribute("aria-busy", String(loading));
  d.bookList.setAttribute("aria-busy", String(loading));
}

// —— 统一外框渲染：书目、统计、卷章目录、未分章入口与模式切换 ——

export function renderShell(): void {
  const d = workspaceDom();
  const book = state.book;
  const index = state.index;
  if (!book || !index) return;
  d.bookList.render({
    books: state.books,
    currentSlug: book.slug,
    hrefFor: (slug) => bookHash(slug, state.mode),
  });
  renderSkipLink(d);
  renderCover(d, book);
  renderStats(d, index);
  renderVolumes(d, book, index);
  renderHeaderTools();
  renderModeSwitch();
  renderHeaderTitle();
}

// 阅读工具常驻页头右侧，随模式切换增删；切回阅读时沿用已有按钮，不重置面板状态
function renderHeaderTools(): void {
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
  d.headerTools.replaceChildren(toolbar);
}

function renderSkipLink(d: WorkspaceDom): void {
  if (state.mode === "read") {
    d.skipLink.href = "#reader-content";
    d.skipLink.textContent = "跳到正文";
  } else {
    d.skipLink.href = "#event-detail";
    d.skipLink.textContent = "跳到事件详情";
  }
}

// 封面只有两条路：有图就放图，没图或图挂了都落到书名首字。占位字由构建算好，前端不写死
function renderCover(d: WorkspaceDom, book: BookEntry): void {
  const fallbackText = book.cover_text || Array.from(book.title)[0] || "书";
  const showFallback = (): void => {
    d.bookCover.hidden = true;
    d.bookCover.removeAttribute("src");
    delete d.bookCover.dataset.src;
    d.bookCoverFallback.textContent = fallbackText;
    d.bookCoverFallback.hidden = false;
  };
  if (book.cover) {
    d.bookCover.alt = "封面";
    d.bookCover.onerror = showFallback;
    if (d.bookCover.dataset.src !== book.cover) {
      d.bookCover.src = book.cover;
      d.bookCover.dataset.src = book.cover;
    }
    d.bookCover.hidden = false;
    d.bookCoverFallback.hidden = true;
  } else {
    showFallback();
  }
}

export function renderStats(d: WorkspaceDom, index: IndexData): void {
  const stats = index.stats;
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
    const group = document.createElement("div");
    group.className = "stat-item";
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = formatNumber(value);
    group.append(term, detail);
    fragment.append(group);
  }
  d.bookStats.replaceChildren(fragment);
}

export function renderVolumes(d: WorkspaceDom, book: BookEntry, index: IndexData): void {
  d.volumeList.render({
    volumes: state.volumes,
    currentChapterId: state.chapterRef?.id || null,
    currentVolumeId: state.currentVolumeId,
    expandedVolumeIds: state.expandedVolumes,
    hrefFor: (chapterId) => chapterHash(book.slug, chapterId, state.mode),
    eventUnit: state.mode === "read" ? "条纠错" : "条事件",
    signature: `${index.data_version}:${state.mode}`,
  });
  d.chapterTotal.textContent = `${formatNumber(index.stats.chapters)} 章`;

  const count = index.unassigned_events.length;
  d.unassignedLink.hidden = count === 0;
  d.unassignedLink.href = unassignedHash(book.slug);
  const active = state.scope === "unassigned";
  d.unassignedLink.classList.toggle("active", active);
  if (active) d.unassignedLink.setAttribute("aria-current", "page");
  else d.unassignedLink.removeAttribute("aria-current");
  d.unassignedCount.textContent = formatNumber(count);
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
  d.bookAuthor.textContent = `${book.author} · 数据 ${index.data_version.slice(0, 8)}`;
  d.bookAuthor.title = `数据版本 ${index.data_version}`;
}

export function setChapterInHeader(active: boolean): void {
  const d = workspaceDom();
  if (d.workspace.classList.contains("chapter-in-header") === active) return;
  d.workspace.classList.toggle("chapter-in-header", active);
  renderHeaderTitle();
}

// —— 窄屏目录抽屉与共享遮罩 ——

export function isTocOpen(): boolean {
  return workspaceDom().workspace.classList.contains("toc-open");
}

function tocIsDrawer(): boolean {
  return window.matchMedia("(max-width: 48rem)").matches;
}

function syncTocState(): void {
  const d = workspaceDom();
  d.tocToggle.setAttribute("aria-expanded", String(isTocOpen()));
  syncBackdrop();
}

function openToc(trigger: HTMLElement | null): void {
  const d = workspaceDom();
  d.workspace.classList.add("toc-open");
  tocTrigger = trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  syncTocState();
  if (tocIsDrawer()) {
    requestAnimationFrame(() => {
      if (isTocOpen()) d.tocPanel.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    });
  }
}

export function closeToc({ returnFocus = true }: { returnFocus?: boolean } = {}): void {
  const d = workspaceDom();
  if (!isTocOpen()) {
    syncTocState();
    return;
  }
  d.workspace.classList.remove("toc-open");
  const trigger = tocTrigger;
  tocTrigger = null;
  syncTocState();
  if (returnFocus && trigger && document.contains(trigger)) trigger.focus({ preventScroll: true });
}

export function toggleToc(trigger: HTMLElement | null = null): void {
  if (isTocOpen()) closeToc({ returnFocus: false });
  else openToc(trigger);
}

export function syncBackdrop(): void {
  const d = workspaceDom();
  const anyOpen = isTocOpen()
    || d.workspace.classList.contains("issues-open")
    || d.workspace.classList.contains("settings-open");
  d.backdrop.hidden = !anyOpen;
}

export function openSensitiveDialog(eid: string | null): void {
  setPendingSensitive(eid);
  const dialog = workspaceDom().sensitiveDialog;
  dialog.returnValue = "cancel";
  dialog.showModal();
}
