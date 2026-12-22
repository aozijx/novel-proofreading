// 阅读页状态、DOM 引用与公共小件
import { REVIEW_LABELS } from "../shared/labels.js";
import { element } from "../shared/dom.js";
import { createDataClient } from "../core/data-client.js";
import { parseRoute, makeChapterHash } from "../core/route.js";
import { allChapters as coreAllChapters } from "../core/book-model.js";
import { isLocated, isEventSensitiveHidden } from "../core/event-model.js";

export const FONT_KEY = "proofread:reader-font-size";
export const FONT_MIN = 17;
export const FONT_MAX = 22;

function readFontSize() {
  try {
    const saved = Number.parseInt(localStorage.getItem(FONT_KEY), 10);
    if (Number.isFinite(saved)) return Math.min(FONT_MAX, Math.max(FONT_MIN, saved));
  } catch {
    // 无法读取存储时使用默认字号。
  }
  return 18;
}

export const state = {
  books: [],
  book: null,
  index: null,
  volumes: [],
  chapterData: null,
  chapterReference: null,
  event: null,
  cache: new Map(),
  revealed: new Set(),
  pendingSensitive: null,
  requestId: 0,
  fontSize: readFontSize(),
};

export const dom = {
  workspace: document.querySelector("#reader-workspace"),
  main: document.querySelector("#reader-main"),
  bookList: document.querySelector("#book-list"),
  bookTitle: document.querySelector("#book-title"),
  bookAuthor: document.querySelector("#book-author"),
  bookCover: document.querySelector("#book-cover"),
  bookCoverFallback: document.querySelector("#book-cover-fallback"),
  bookProgress: document.querySelector("#book-progress"),
  bookEventTotal: document.querySelector("#book-event-total"),
  volumeList: document.querySelector("#volume-list"),
  chapterKicker: document.querySelector("#chapter-kicker"),
  chapterTitle: document.querySelector("#chapter-title"),
  chapterMeta: document.querySelector("#chapter-meta"),
  chapterPager: document.querySelector("#chapter-pager"),
  content: document.querySelector("#reader-content"),
  issues: document.querySelector("#issues-panel"),
  chapterEventCount: document.querySelector("#chapter-event-count"),
  chapterEvents: document.querySelector("#chapter-events"),
  inspector: document.querySelector("#event-inspector"),
  reviewLink: document.querySelector("#review-link"),
  backdrop: document.querySelector("#reader-backdrop"),
  sensitiveDialog: document.querySelector("#sensitive-dialog"),
  status: document.querySelector("#reader-status"),
  fontSizeValue: document.querySelector("#font-size-value"),
};

const client = createDataClient(state.cache);

export function announce(message) {
  dom.status.textContent = message;
}

export function chapterHash(chapterId, eventId = null, slug = state.book?.slug) {
  return makeChapterHash(slug, chapterId, eventId);
}

export const fetchJSON = (path, fresh = false) => (fresh ? client.fresh(path) : client.get(path));

export function allChapters() {
  return coreAllChapters(state.volumes);
}

export function isSensitiveHidden(event) {
  return isEventSensitiveHidden(event, state.revealed);
}

export { parseRoute, isLocated };

export function reviewBadge(status) {
  return element("span", `status-badge status-${status}`, REVIEW_LABELS[status] || status);
}

export function setLoading(loading) {
  dom.workspace.setAttribute("aria-busy", String(loading));
  dom.bookList.setAttribute("aria-busy", String(loading));
}
