// 阅读页控制器：路由加载、渲染编排与页头标题随滚动切换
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
  beginReaderRequest,
  isCurrentReaderRequest,
  readerRequestSignal,
} from "./store.js";
import { loadReaderRoute } from "./loader.js";
import { categoryLabel } from "../core/event-model.js";
import { renderBook, renderVolumes, renderChapter, renderHeaderTitle } from "./chapter.js";
import { renderContent, updateActiveMark } from "./content.js";
import { renderEvents, updateActiveEvent } from "./events.js";
import { renderInspector, scrollToEvent } from "./inspector.js";
import { applyReaderSettings } from "./settings-view.js";
import { syncPanels } from "./panels.js";
import { restoreFocus } from "./focus.js";
import { bindReaderInteractions } from "./interactions.js";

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

export function startReader(): void {
  syncPanels();
  restoreFocus();
  applyReaderSettings();
  bindReaderInteractions({ loadRoute, renderAll });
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
