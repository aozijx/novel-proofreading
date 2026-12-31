// 路由加载：按地址取数、判断要不要整页重绘，并把结果播报给读屏
import { element, errorState } from "../shared/dom.js";
import { COPY } from "../shared/labels.js";
import { devSuffix } from "../shared/dev-detail.js";
import { errorCopy } from "../shared/errors.js";
import { loadWorkspaceRoute } from "./loader.js";
import { bookHash, chapterHash, parseRoute, unassignedHash } from "./router.js";
import {
  applyRouteData,
  beginRequest,
  fetchJSON,
  fetchJSONFresh,
  isCurrentRequest,
  requestSignal,
  setCatalog,
  state,
} from "./store.js";
import { destroyView, mountView, mountedMode, render, renderSelection } from "./view-host.js";
import { renderShell } from "./workspace/frame.js";
import { renderModeSwitch, setChapterInHeader } from "./workspace/header.js";
import { currentWorkspaceDom } from "./workspace/dom.js";
import { announce, setLoading } from "./workspace/status.js";
import { shellDom } from "./shell.js";

function canonicalHash(): string {
  const book = state.book;
  if (!book) return window.location.hash;
  if (state.scope === "unassigned") return unassignedHash(book.slug, state.event?.eid ?? null);
  if (state.chapterRef) return chapterHash(book.slug, state.chapterRef.id, state.mode, state.event?.eid ?? null);
  return bookHash(book.slug, state.mode);
}

function renderError(error: unknown): void {
  const { message, detail } = errorCopy(error);
  announce(detail ? `${message}${devSuffix(detail)}` : message);
  destroyView();
  // 工作区可能还没挂上（例如书目本身取不到）：那就把错误态直接放进外壳的页面容器
  const host = currentWorkspaceDom()?.viewRoot ?? shellDom().pageRoot;
  const holder = element("div", "view-error");
  holder.append(errorState(COPY.loadFailedTitle, message, { detail }));
  host.replaceChildren(holder);
}

/** 按当前地址重载；静默时只更新界面不播报，full 强制整页重绘 */
export async function loadRoute({ silent = false, full = false }: { silent?: boolean; full?: boolean } = {}): Promise<void> {
  const requestId = beginRequest();
  const signal = requestSignal(requestId);
  const route = parseRoute();
  const previousMode = mountedMode();
  // 这一帧之前焦点是否在导航里：决定渲染完把焦点交给章节标题，别让键盘用户掉回 body
  const cameFromNav = Boolean(document.activeElement?.closest("#toc-panel, .chapter-pager"));
  setLoading(true);
  try {
    const view = await mountView(route.mode, requestId);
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
      renderSelection();
      renderModeSwitch();
    } else {
      setChapterInHeader(false);
      renderShell();
      render();
    }

    const canonical = canonicalHash();
    if (window.location.hash !== canonical) history.replaceState(null, "", canonical);
    const scopeLabel = state.scope === "unassigned" ? "未分章事件" : state.chapterRef?.title || "章节";
    document.title = `${scopeLabel} · ${state.book?.title ?? ""}`;
    const position = state.event ? `，第 ${state.events.indexOf(state.event) + 1} 条事件` : "";
    if (!silent) announce(`${state.book?.title ?? ""} · ${scopeLabel}，共 ${state.events.length} 条事件${position}`);
    if (cameFromNav) document.querySelector<HTMLElement>("#chapter-title")?.focus();
  } catch (error) {
    if (isCurrentRequest(requestId)) renderError(error);
  } finally {
    if (isCurrentRequest(requestId)) setLoading(false);
  }
}
