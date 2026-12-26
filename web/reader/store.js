// 阅读页状态、DOM 引用与公共小件
import { REVIEW_LABELS } from "../shared/labels.js";
import { element } from "../shared/dom.js";
import { createDataClient } from "../core/data-client.js";
import { parseRoute, makeChapterHash } from "../core/route.js";
import { allChapters as coreAllChapters } from "../core/book-model.js";
import { isLocated, isEventSensitiveHidden } from "../core/event-model.js";

export const SETTINGS_KEY = "proofread:reader-settings";
export const FONT_MIN = 15;
export const FONT_MAX = 28;
export const WIDTH_MIN = 28;
export const WIDTH_MAX = 56;
export const DEFAULT_SETTINGS = Object.freeze({
  fontSize: 18,
  fontFamily: "serif",
  fontWeight: 400,
  lineHeight: 2,
  letterSpacing: 0.015,
  paragraphGap: 1.25,
  readingWidth: 42,
  textAlign: "justify",
  color: "",
  backgroundColor: "",
  preset: "theme",
});

function readSettings() {
  const settings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const saved = raw ? JSON.parse(raw) || {} : null;
    if (saved) {
      Object.assign(settings, saved);
      // 旧版设置没有 preset 字段：留空交给页面按颜色反推，避免把自定义配色误认成「跟随主题」
      if (typeof saved.preset !== "string" || !saved.preset) settings.preset = "";
    } else {
      // 兼容旧版只存字号的键
      const oldFontSize = Number.parseInt(localStorage.getItem("proofread:reader-font-size"), 10);
      if (Number.isFinite(oldFontSize)) settings.fontSize = oldFontSize;
    }
  } catch {
    // 无法读取存储时使用默认设置。
  }
  settings.fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, Number(settings.fontSize) || DEFAULT_SETTINGS.fontSize));
  settings.fontWeight = Number(settings.fontWeight) || DEFAULT_SETTINGS.fontWeight;
  settings.lineHeight = Number(settings.lineHeight) || DEFAULT_SETTINGS.lineHeight;
  settings.letterSpacing = Number.isFinite(Number(settings.letterSpacing))
    ? Number(settings.letterSpacing)
    : DEFAULT_SETTINGS.letterSpacing;
  settings.paragraphGap = Number(settings.paragraphGap) || DEFAULT_SETTINGS.paragraphGap;
  settings.readingWidth = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(Number(settings.readingWidth) || DEFAULT_SETTINGS.readingWidth)));
  if (settings.textAlign !== "left") settings.textAlign = DEFAULT_SETTINGS.textAlign;
  return settings;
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
  settings: readSettings(),
};

await customElements.whenDefined("app-header");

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
  chapterTotal: document.querySelector("#chapter-total"),
  chapterKicker: document.querySelector("#chapter-kicker"),
  chapterTitle: document.querySelector("#chapter-title"),
  chapterPager: document.querySelector("#chapter-pager"),
  content: document.querySelector("#reader-content"),
  issues: document.querySelector("#issues-panel"),
  issuesView: document.querySelector("#issues-view"),
  chapterEventCount: document.querySelector("#chapter-event-count"),
  chapterEvents: document.querySelector("#chapter-events"),
  inspector: document.querySelector("#event-inspector"),
  reviewLink: document.querySelector("#review-link"),
  backdrop: document.querySelector("#reader-backdrop"),
  sensitiveDialog: document.querySelector("#sensitive-dialog"),
  status: document.querySelector("#reader-status"),
  settingsPanel: document.querySelector("#reader-settings"),
  chapterPagerEnd: document.querySelector("#chapter-pager-end"),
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
