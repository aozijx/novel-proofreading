// 阅读页控制器：路由加载、交互绑定与移动端面板
import { clear, element } from "../shared/dom.js";
import {
  state,
  dom,
  announce,
  parseRoute,
  chapterHash,
  fetchJSON,
  setLoading,
  applyReaderRoute,
  setReaderCatalog,
  clearReaderCache,
  setReaderPendingSensitive,
  revealReaderSensitive,
  hideReaderSensitive,
  beginReaderRequest,
  isCurrentReaderRequest,
  readerRequestSignal,
} from "./store.js";
import { loadReaderRoute } from "./loader.js";
import { categoryLabel } from "../core/event-model.js";
import { renderBook, renderVolumes, renderChapter, renderHeaderTitle } from "./chapter.js";
import { renderContent, updateActiveMark } from "./content.js";
import { renderEvents, updateActiveEvent } from "./events.js";
import { renderInspector, selectEvent, scrollToEvent } from "./inspector.js";
import { applyReaderSettings, resetSettings } from "./settings-view.js";
import { closePanels, closeSettings, togglePanel, toggleSettings, syncPanels } from "./panels.js";
import { toggleFocus, restoreFocus } from "./focus.js";
import { requestSensitive } from "./sensitive.js";

// 滚进正文（章头滚出视口）后，页头书名换成当前章节标题；回到章头恢复书目信息
let headerTitleFrame = 0;
function syncChapterInHeader(): void {
  const chapterHeader = dom.main.querySelector<HTMLElement>(".reader-chapter-header");
  if (!chapterHeader) return;
  const scrolled = chapterHeader.getBoundingClientRect().bottom <= dom.main.getBoundingClientRect().top;
  if (scrolled === dom.workspace.classList.contains("chapter-in-header")) return;
  dom.workspace.classList.toggle("chapter-in-header", scrolled);
  renderHeaderTitle();
}

function renderAll(): void {
  renderBook();
  renderVolumes();
  renderChapter();
  renderContent();
  renderEvents();
  renderInspector();
  applyReaderSettings();
}

// 同一章内切换事件：只更新选中高亮、纠错列表选中态与详情，不重建整章正文与目录
function renderSelection(): void {
  const eid = state.event?.eid || null;
  updateActiveMark(eid);
  updateActiveEvent(eid);
  renderInspector();
}

function renderError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  clear(dom.content);
  const panel = element("section", "reader-error");
  panel.append(
    element("h2", "", "章节载入失败"),
    element("p", "", message),
  );
  const retry = element("button", "button secondary", "重新载入");
  retry.type = "button";
  retry.dataset.action = "retry";
  panel.append(retry);
  dom.content.append(panel);
  clear(dom.chapterEvents);
  dom.inspector.hidden = true;
  announce(message);
}

async function loadRoute(): Promise<void> {
  const requestId = beginReaderRequest();
  const signal = readerRequestSignal(requestId);
  setLoading(true);
  try {
    const payload = await loadReaderRoute({
      request: (path, fresh) => fetchJSON(path, fresh, signal ?? undefined),
      existingBooks: state.books,
      currentBook: state.book,
      route: parseRoute(),
    });
    if (!isCurrentReaderRequest(requestId)) return;

    const { books, book, index, volumes, chapterData, chapterReference, event } = payload;
    if (state.books.length === 0) setReaderCatalog(books);
    const events = chapterData.events;
    const sameChapter = state.book?.slug === book.slug
      && state.index?.data_version === index.data_version
      && state.chapterReference?.id === chapterReference.id;
    applyReaderRoute({ book, index, volumes, chapterData, chapterReference, event });
    if (sameChapter) {
      renderSelection();
    } else {
      dom.workspace.classList.remove("chapter-in-header");
      renderAll();
    }
    const canonicalHash = chapterHash(chapterReference.id, event?.eid, book.slug);
    if (window.location.hash !== canonicalHash) history.replaceState(null, "", canonicalHash);
    dom.reviewLink.href = `../index.html${canonicalHash}`;
    document.title = `${chapterData.chapter.title} · ${book.title}`;
    if (sameChapter && event) {
      announce(`已选择第 ${events.indexOf(event) + 1} 条纠错：${categoryLabel(event)}。`);
    } else if (!sameChapter) {
      announce(`已载入 ${chapterData.chapter.title}，本章 ${events.length} 条纠错。`);
    }

    if (event) {
      requestAnimationFrame(() => scrollToEvent(event.eid));
    } else {
      dom.main.scrollTop = 0;
    }
  } catch (error) {
    if (isCurrentReaderRequest(requestId)) renderError(error);
  } finally {
    if (isCurrentReaderRequest(requestId)) setLoading(false);
  }
}

document.addEventListener("click", (event) => {
  const actionNode = (event.target as Element | null)?.closest<HTMLElement>("[data-action]");
  if (!actionNode) return;
  const action = actionNode.dataset.action;
  if (action === "toggle-toc") togglePanel("toc", actionNode);
  if (action === "toggle-issues") togglePanel("issues", actionNode);
  if (action === "toggle-settings") toggleSettings(undefined, actionNode);
  if (action === "close-settings") closeSettings();
  if (action === "toggle-focus") toggleFocus();
  if (action === "reset-settings") resetSettings();
  if (action === "close-panels") closePanels();
  if (action === "retry") loadRoute();
  if (action === "locate-event") scrollToEvent(actionNode.dataset.eid);
  if (action === "request-sensitive") requestSensitive(actionNode.dataset.eid);
  if (action === "hide-sensitive") {
    const eid = actionNode.dataset.eid;
    if (!eid) return;
    hideReaderSensitive(eid);
    renderAll();
    announce("已重新隐藏敏感原文。");
  }
});

dom.content.addEventListener("click", (event) => {
  const mark = (event.target as Element | null)?.closest<HTMLElement>("[data-eid]");
  if (mark) selectEvent(mark.dataset.eid);
});

dom.content.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const mark = (event.target as Element | null)?.closest<HTMLElement>("[data-eid]");
  if (!mark) return;
  event.preventDefault();
  selectEvent(mark.dataset.eid);
});

dom.volumeList.addEventListener("click", (event) => {
  if ((event.target as Element | null)?.closest("a")) closePanels({ returnFocus: false });
});

dom.bookList.addEventListener("click", (event) => {
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[data-slug]");
  if (!link) return;
  if (link.dataset.slug === state.book?.slug) {
    event.preventDefault();
    return;
  }
  clearReaderCache();
  closePanels({ returnFocus: false });
});

dom.sensitiveDialog.addEventListener("close", () => {
  const eid = state.pendingSensitive;
  setReaderPendingSensitive(null);
  if (dom.sensitiveDialog.returnValue !== "confirm" || !eid) return;
  revealReaderSensitive(eid);
  renderAll();
  requestAnimationFrame(() => scrollToEvent(eid));
  announce("敏感原文仅在当前阅读会话中显示。 ");
});

window.addEventListener("hashchange", () => {
  closePanels({ returnFocus: false });
  loadRoute();
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !dom.sensitiveDialog.open) closePanels();
});

export function startReader(): void {
  syncPanels();
  restoreFocus();
  applyReaderSettings();
  dom.main.addEventListener("scroll", () => {
    if (headerTitleFrame) return;
    headerTitleFrame = requestAnimationFrame(() => {
      headerTitleFrame = 0;
      syncChapterInHeader();
    });
  }, { passive: true });
  window.addEventListener("resize", syncChapterInHeader);
  loadRoute();
}
