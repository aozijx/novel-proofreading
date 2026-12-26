// 审阅页控制器：路由加载、交互绑定、构建版本轮询
import {
  state,
  dom,
  announce,
  setLoading,
  applyReviewRoute,
  setReviewCatalog,
  clearReviewSelection,
  clearReviewCache,
  setReviewPendingSensitive,
  revealReviewSensitive,
  hideReviewSensitive,
  beginReviewRequest,
  isCurrentReviewRequest,
} from "./state.js";
import { parseRoute, fetchJSON, fetchJSONFresh } from "./api.js";
import { formatNumber } from "./shared.js";
import { parseCatalog, parseChapterData, parseIndex, parseTextPayload } from "../core/validate.js";
import type { ChapterData, ChapterRef, ProofEvent, VolumeRef } from "../types.js";
import {
  chapterHash,
  unassignedHash,
  eventHash,
  renderAll,
  renderSelection,
  renderEventList,
  renderDetail,
  renderError,
} from "./render.js";

async function loadRoute({ silent = false, full = false }: { silent?: boolean; full?: boolean } = {}): Promise<void> {
  const requestId = beginReviewRequest();
  // 这一帧之前焦点是否在导航里：决定渲染完把焦点交给章节标题，别让键盘用户掉回 body
  const cameFromNav = Boolean(document.activeElement?.closest("#volume-list, #chapter-pager, #unassigned-link"));
  setLoading(true);
  try {
    if (state.books.length === 0) {
      const catalog = parseCatalog(await fetchJSONFresh("data/books.json"));
      setReviewCatalog(catalog.books);
    }
    if (state.books.length === 0) throw new Error("books.json 中没有可展示的书籍。");

    const route = parseRoute();
    const slug = route.slug || state.books[0]?.slug;
    if (!slug) throw new Error("books.json 中没有可展示的书籍。");
    const book = state.books.find((candidate) => candidate.slug === slug);
    if (!book) throw new Error(`找不到书目：${slug}`);

    const index = parseIndex(await fetchJSON(`${book.data_path}?v=${encodeURIComponent(book.data_version)}`));
    const dataBase = book.data_path.replace(/index\.json$/, "");
    const cacheTag = `v=${encodeURIComponent(index.data_version)}`;
    // 卷目录已内联在 index.json，省掉 5 个卷索引请求
    const volumes = index.volumes;

    let currentVolume: VolumeRef | null = null;
    let chapterReference: ChapterRef | null = null;
    if (!route.unassigned) {
      if (route.chapterId) {
        for (const volume of volumes) {
          const match = volume.chapters.find((chapter) => chapter.id === route.chapterId);
          if (match) {
            currentVolume = volume;
            chapterReference = match;
            break;
          }
        }
        if (!chapterReference) throw new Error(`找不到章节：${route.chapterId}`);
      } else {
        currentVolume = volumes.find((volume) => volume.chapters.some((chapter) => chapter.event_count > 0)) || volumes[0] || null;
        chapterReference = currentVolume?.chapters.find((chapter) => chapter.event_count > 0) || currentVolume?.chapters[0] || null;
      }
    }

    let chapterData: ChapterData | null = null;
    let events: ProofEvent[] = [];
    if (route.unassigned) {
      events = index.unassigned_events;
    } else if (chapterReference) {
      // 审阅页只取事件分片（volumes/），正文分片（texts/）不再随章下载
      chapterData = parseChapterData(await fetchJSON(`${dataBase}${chapterReference.file}?${cacheTag}`));
      events = chapterData.events;
      // 正文上下文按需取：选中的事件有定位（located）才去拿本段正文，没事件或全未定位就不取
      const candidate = route.eventId
        ? events.find((item) => item.eid === route.eventId)
        : events[0];
      if (candidate?.location.status === "located" && chapterReference.text_file) {
        try {
          chapterData.text = parseTextPayload(await fetchJSON(`${dataBase}${chapterReference.text_file}?${cacheTag}`));
        } catch {
          // 正文只是上下文展示：拿不到就按无段落渲染，不影响事件列表与审阅
          chapterData.text = null;
        }
      }
    }

    const event = route.eventId
      ? events.find((candidate) => candidate.eid === route.eventId) || null
      : events[0] || null;
    if (route.eventId && !event) throw new Error(`当前章节中找不到事件：${route.eventId}`);

    if (!isCurrentReviewRequest(requestId)) return;

    const scope = route.unassigned ? "unassigned" : "chapter";
    const sameView = !full
      && state.book?.slug === book.slug
      && state.index?.data_version === index.data_version
      && state.scope === scope
      && (state.chapterData?.chapter.id || null) === (chapterData?.chapter.id || null)
      && state.index?.unassigned_events.length === index.unassigned_events.length;
    applyReviewRoute({
      book,
      index,
      volumes,
      chapterData,
      events,
      event,
      scope,
      currentVolumeId: currentVolume?.id || null,
    });

    if (sameView) renderSelection();
    else renderAll();
    const canonicalHash = event
      ? eventHash(event.eid)
      : route.unassigned
        ? unassignedHash()
        : chapterData
          ? chapterHash(chapterData.chapter.id)
          : `#/book/${encodeURIComponent(slug)}`;
    if (window.location.hash !== canonicalHash) history.replaceState(null, "", canonicalHash);
    const scopeLabel = route.unassigned ? "未分章事件" : chapterData?.chapter.title || "章节";
    document.title = `${scopeLabel} · ${book.title}`;
    const position = event ? `，第 ${events.indexOf(event) + 1} 条事件` : "";
    if (!silent) announce(`${book.title} · ${scopeLabel}，共 ${events.length} 条事件${position}。`);
    if (cameFromNav) dom.chapterTitle.focus();
  } catch (error) {
    if (isCurrentReviewRequest(requestId)) renderError(error);
  } finally {
    if (isCurrentReviewRequest(requestId)) setLoading(false);
  }
}

window.addEventListener("hashchange", () => loadRoute());

dom.eventDetail.addEventListener("click", (event) => {
  const target = event.target as Element | null;
  const control = target?.closest<HTMLElement>("[data-action]");
  if (!control) return;
  const action = control.dataset.action;
  if (action === "retry") {
    loadRoute();
  } else if (action === "reveal-sensitive" && state.event) {
    setReviewPendingSensitive(state.event.eid);
    dom.sensitiveDialog.returnValue = "";
    dom.sensitiveDialog.showModal();
  } else if (action === "hide-sensitive" && state.event) {
    hideReviewSensitive(state.event.eid);
    renderEventList();
    renderDetail();
    announce("敏感原文已重新隐藏。");
  } else if (action === "toggle-fold") {
    const folded = control.nextElementSibling as HTMLElement | null;
    const expand = folded?.hidden;
    if (!folded) return;
    folded.hidden = !expand;
    control.setAttribute("aria-expanded", String(expand));
    control.textContent = expand ? "收起相同内容" : `展开相同内容 · ${formatNumber(Array.from(folded.textContent || "").length)} 字`;
  }
});

dom.sensitiveDialog.addEventListener("close", () => {
  const pending = state.pendingSensitive;
  if (dom.sensitiveDialog.returnValue === "confirm" && pending) {
    revealReviewSensitive(pending);
    renderEventList();
    renderDetail();
    announce("已确认，敏感原文仅在当前内部审阅会话中显示。");
    dom.eventDetail.querySelector<HTMLElement>('[data-action="hide-sensitive"]')?.focus({ preventScroll: true });
  }
  setReviewPendingSensitive(null);
});

// —— 构建更新后自动换数据 ——
// 轮询书目入口（几百字节，no-store），版本号变了就清掉分片缓存、原地重载当前路由，
// 不清空用户所在的章节与事件；被删掉的事件回退到所属章节。
const VERSION_POLL_MS = 60000;
// 切标签、点窗口、定时器三处都会触发，30 秒内的重复查询直接跳过，手动点封面不受限
const VERSION_MIN_GAP_MS = 30000;
let checkingVersion = false;
let lastVersionCheck = 0;

async function refreshIfStale(force = false): Promise<void> {
  const currentBook = state.book;
  if (checkingVersion || !currentBook) return;
  if (!force && Date.now() - lastVersionCheck < VERSION_MIN_GAP_MS) return;
  checkingVersion = true;
  lastVersionCheck = Date.now();
  dom.bookCoverButton.setAttribute("aria-busy", "true");
  try {
    const catalog = parseCatalog(await fetchJSONFresh("data/books.json"));
    const nextBooks = catalog.books;
    const next = nextBooks.find((candidate) => candidate.slug === currentBook.slug);
    if (!next) return;
    if (next.data_version === state.index?.data_version) {
      if (force) announce("已是最新构建。");
      return;
    }

    const previous = parseRoute();
    setReviewCatalog(nextBooks);
    clearReviewCache();
    // loadRoute 失败时不会覆盖 state，先清掉旧的选中项，才能判断事件是否已被删
    clearReviewSelection();
    await loadRoute({ silent: true, full: true });
    if (previous.eventId && !state.event) {
      const fallback = previous.unassigned
        ? unassignedHash()
        : state.chapterData
          ? chapterHash(state.chapterData.chapter.id)
          : null;
      if (fallback) {
        history.replaceState(null, "", fallback);
        await loadRoute({ silent: true, full: true });
      }
    }
    // 自动轮询不打扰读屏；手动检查（点封面）才播一次，且不覆盖路由播报
    if (force) announce(`校对数据已更新到最新构建，共 ${state.events.length} 条事件。`);
  } catch {
    // 构建正在写盘时目录会短暂不可用，下一轮再试
  } finally {
    checkingVersion = false;
    dom.bookCoverButton.removeAttribute("aria-busy");
  }
}

setInterval(() => {
  if (!document.hidden) refreshIfStale();
}, VERSION_POLL_MS);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshIfStale();
});
window.addEventListener("focus", () => refreshIfStale());
dom.bookCoverButton.addEventListener("click", () => refreshIfStale(true));

export function startReview(): void {
  loadRoute();
}
