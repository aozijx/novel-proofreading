// 应用入口：统一路由、共享书籍工作区与按模式动态加载的阅读 / 审阅视图
import "./styles/components/shared.css";
import "./styles/components/pager.css";
import "./styles/components/badges.css";
import "./styles/components/empty-state.css";
import "./styles/components/forms.css";
import "./styles/components/diff.css";
import "./styles/shell/header.css";
import "./styles/shell/controls.css";
import "./styles/shell/frame.css";
import "./styles/shell/navigation.css";
import "./styles/shell/responsive.css";
import "./components/app-header/index.js";
import "./components/navigation/index.js";
import "./components/patch-dialog/index.js";
import "./components/sensitive-gate/index.js";
import { workspaceDom } from "./app/workspace/dom.js";
import { renderShell } from "./app/workspace/frame.js";
import { renderModeSwitch, setChapterInHeader } from "./app/workspace/header.js";
import { initWorkspace } from "./app/workspace.js";
import { closeToc, openSensitiveDialog, toggleToc } from "./app/workspace/overlays.js";
import { handlePatchAction, refreshPatchUI } from "./app/workspace/patches.js";
import { announce, setLoading } from "./app/workspace/status.js";
import { bookHash, chapterHash, parseRoute, unassignedHash } from "./app/router.js";
import { loadWorkspaceRoute } from "./app/loader.js";
import {
  applyRouteData,
  beginRequest,
  clearCache,
  clearSelection,
  fetchJSON,
  fetchJSONFresh,
  hideSensitive,
  isCurrentRequest,
  requestSignal,
  revealSensitive,
  setCatalog,
  setPendingSensitive,
  state,
} from "./app/store.js";
import { fetchCatalog, findBook } from "./core/catalog.js";
import { getEditCapabilities } from "./core/edit.js";
import { element, errorState } from "./shared/dom.js";
import type { AppView, ViewMode } from "./types.js";

const VIEW_LOADERS: Record<ViewMode, () => Promise<(root: HTMLElement) => AppView>> = {
  read: () => import("./views/reader.js").then((module) => module.createReaderView),
  review: () => import("./views/review.js").then((module) => module.createReviewView),
};

let currentView: AppView | null = null;
let mountedMode: ViewMode | null = null;

async function ensureView(mode: ViewMode, requestId: number): Promise<AppView | null> {
  if (currentView?.mode === mode) return currentView;
  currentView?.destroy();
  currentView = null;
  mountedMode = null;
  const createView = await VIEW_LOADERS[mode]();
  if (!isCurrentRequest(requestId)) return null;
  const d = workspaceDom();
  d.workspace.classList.remove("issues-open", "settings-open", "focus-mode", "chapter-in-header");
  d.viewRoot.replaceChildren();
  const view = createView(d.viewRoot);
  currentView = view;
  mountedMode = mode;
  return view;
}

function canonicalHash(): string {
  const book = state.book;
  if (!book) return window.location.hash;
  if (state.scope === "unassigned") return unassignedHash(book.slug, state.event?.eid ?? null);
  if (state.chapterRef) return chapterHash(book.slug, state.chapterRef.id, state.mode, state.event?.eid ?? null);
  return bookHash(book.slug, state.mode);
}

function renderError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  announce(`载入失败：${message}`);
  currentView?.destroy();
  currentView = null;
  mountedMode = null;
  const d = workspaceDom();
  const holder = element("div", "view-error");
  holder.append(errorState("数据载入失败", message));
  d.viewRoot.replaceChildren(holder);
}

async function loadRoute({ silent = false, full = false }: { silent?: boolean; full?: boolean } = {}): Promise<void> {
  const requestId = beginRequest();
  const signal = requestSignal(requestId);
  const route = parseRoute();
  const previousMode = mountedMode;
  // 这一帧之前焦点是否在导航里：决定渲染完把焦点交给章节标题，别让键盘用户掉回 body
  const cameFromNav = Boolean(document.activeElement?.closest("#toc-panel, .chapter-pager"));
  setLoading(true);
  try {
    const view = await ensureView(route.mode, requestId);
    if (!view) return;
    const switched = previousMode !== route.mode;
    const payload = await loadWorkspaceRoute({
      request: (path) => fetchJSON(path, signal ?? undefined),
      freshRequest: (path) => fetchJSONFresh(path, signal ?? undefined),
      existingBooks: state.books,
      route,
    });
    if (!isCurrentRequest(requestId)) return;

    const sameView = !full
      && !switched
      && state.mode === route.mode
      && state.book?.slug === payload.book.slug
      && state.index?.data_version === payload.index.data_version
      && state.scope === payload.scope
      && (state.chapterRef?.id || null) === (payload.chapterRef?.id || null)
      && state.index?.unassigned_events.length === payload.index.unassigned_events.length;
    if (state.books.length === 0) setCatalog(payload.books);
    applyRouteData({ mode: route.mode, ...payload });

    if (sameView) {
      view.renderSelection();
      renderModeSwitch();
    } else {
      setChapterInHeader(false);
      renderShell();
      view.render();
    }

    const canonical = canonicalHash();
    if (window.location.hash !== canonical) history.replaceState(null, "", canonical);
    const scopeLabel = state.scope === "unassigned" ? "未分章事件" : state.chapterRef?.title || "章节";
    document.title = `${scopeLabel} · ${state.book?.title ?? ""}`;
    const position = state.event ? `，第 ${state.events.indexOf(state.event) + 1} 条事件` : "";
    if (!silent) announce(`${state.book?.title ?? ""} · ${scopeLabel}，共 ${state.events.length} 条事件${position}。`);
    if (cameFromNav) document.querySelector<HTMLElement>("#chapter-title")?.focus();
  } catch (error) {
    if (isCurrentRequest(requestId)) renderError(error);
  } finally {
    if (isCurrentRequest(requestId)) setLoading(false);
  }
}

function bindGlobalEvents(): void {
  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const skipLink = target?.closest<HTMLAnchorElement>("#skip-link");
    if (skipLink) {
      event.preventDefault();
      const href = skipLink.getAttribute("href") ?? "";
      if (href.startsWith("#")) {
        const destination = document.getElementById(href.slice(1));
        if (destination) {
          if (!destination.hasAttribute("tabindex")) destination.setAttribute("tabindex", "-1");
          destination.focus();
        }
      }
      return;
    }
    if (target?.closest("#toc-panel a")) {
      closeToc({ returnFocus: false });
      currentView?.closePanels?.();
    }
    const modeLink = target?.closest<HTMLAnchorElement>(".mode-option");
    if (modeLink?.getAttribute("aria-current") === "page") {
      event.preventDefault();
      return;
    }
    const control = target?.closest<HTMLElement>("[data-action]");
    if (!control) return;
    const action = control.dataset.action;
    if (action !== undefined && (action === "toggle-patches" || action === "close-patches" || action.startsWith("patch-"))) {
      void handlePatchAction(action, control.dataset.key ?? null);
      return;
    }
    if (action === "toggle-toc") {
      toggleToc(control);
    } else if (action === "close-panels") {
      closeToc({ returnFocus: true });
      currentView?.closePanels?.();
    } else if (action === "retry") {
      void loadRoute();
    } else if (action === "request-sensitive" || action === "reveal-sensitive") {
      openSensitiveDialog(control.dataset.eid || state.event?.eid || null);
    } else if (action === "hide-sensitive") {
      const eid = control.dataset.eid || state.event?.eid;
      if (!eid) return;
      hideSensitive(eid);
      currentView?.render();
      announce("敏感原文已重新隐藏。");
    }
  });

  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || workspaceDom().sensitiveDialog.open) return;
    closeToc({ returnFocus: true });
    currentView?.closePanels?.();
  });

  window.addEventListener("hashchange", () => {
    closeToc({ returnFocus: false });
    currentView?.onNavigate?.();
    void loadRoute();
  });

  // 阅读页改写成功后：数据已重建，静默重载当前路由（提示由阅读视图自己播报）
  window.addEventListener("proofread:data-changed", () => {
    void refreshIfStale(true, true);
  });
  window.addEventListener("proofread:patch-added", () => {
    void refreshPatchUI();
  });

  const dialog = workspaceDom().sensitiveDialog;
  dialog.addEventListener("close", () => {
    const pending = state.pendingSensitive;
    setPendingSensitive(null);
    if (dialog.returnValue !== "confirm" || !pending) return;
    revealSensitive(pending);
    currentView?.render();
    currentView?.afterReveal?.(pending);
    announce("已确认，敏感原文仅在当前会话中显示。");
  });
}

// —— 构建更新后自动换数据 ——
// 轮询书目入口（几百字节，no-store），版本号变了就清掉分片缓存、原地重载当前路由，
// 不清空用户所在的章节与事件；被删掉的事件回退到所属章节。
const VERSION_POLL_MS = 60000;
// 切标签、点窗口、定时器三处都会触发，30 秒内的重复查询直接跳过，手动点封面不受限
const VERSION_MIN_GAP_MS = 30000;
let checkingVersion = false;
let lastVersionCheck = 0;
let queuedRefresh: { silent: boolean } | null = null;

async function refreshIfStale(force = false, silent = false): Promise<void> {
  const currentBook = state.book;
  if (!currentBook) return;
  if (checkingVersion) {
    // 正在检查时又来了强制刷新（例如刚写完改写）：等这一轮结束再查一次
    if (force) queuedRefresh = { silent };
    return;
  }
  if (!force && Date.now() - lastVersionCheck < VERSION_MIN_GAP_MS) return;
  checkingVersion = true;
  lastVersionCheck = Date.now();
  const d = workspaceDom();
  d.bookCoverButton.setAttribute("aria-busy", "true");
  try {
    const nextBooks = await fetchCatalog((path) => fetchJSONFresh(path));
    const next = findBook(nextBooks, currentBook.slug);
    if (!next) return;
    const catalogChanged = JSON.stringify(nextBooks) !== JSON.stringify(state.books);
    if (next.data_version === state.index?.data_version) {
      if (catalogChanged) {
        setCatalog(nextBooks);
        renderShell();
        if (force && !silent) announce("书目已更新。");
      } else if (force && !silent) {
        announce("已是最新构建。");
      }
      return;
    }

    const previous = parseRoute();
    setCatalog(nextBooks);
    clearCache();
    // loadRoute 失败时不会覆盖 state，先清掉旧的选中项，才能判断事件是否已被删
    clearSelection();
    await loadRoute({ silent: true, full: true });
    // 事件已被删除时只把地址换成章节地址，不再整页重载一次（重复渲染会闪）
    if (previous.eventId && !state.event) {
      const fallback = previous.unassigned
        ? unassignedHash(currentBook.slug)
        : state.chapterRef
          ? chapterHash(currentBook.slug, state.chapterRef.id, state.mode)
          : null;
      if (fallback) history.replaceState(null, "", fallback);
    }
    // 自动轮询不打扰读屏；手动检查（点封面）才播一次，且不覆盖路由播报
    if (force && !silent) announce(`校对数据已更新到最新构建，共 ${state.events.length} 条事件。`);
  } catch {
    // 构建正在写盘时目录会短暂不可用，下一轮再试
  } finally {
    checkingVersion = false;
    d.bookCoverButton.removeAttribute("aria-busy");
    const queued = queuedRefresh;
    queuedRefresh = null;
    if (queued) void refreshIfStale(true, queued.silent);
  }
}

async function start(): Promise<void> {
  await getEditCapabilities();
  await initWorkspace();
  bindGlobalEvents();
  const d = workspaceDom();
  setInterval(() => {
    if (!document.hidden) void refreshIfStale();
  }, VERSION_POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refreshIfStale();
  });
  window.addEventListener("focus", () => void refreshIfStale());
  d.bookCoverButton.addEventListener("click", () => void refreshIfStale(true));
  await loadRoute();
}

void start();
