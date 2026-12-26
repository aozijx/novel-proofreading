// 阅读页状态、DOM 引用与公共小件
import { REVIEW_LABELS } from "../shared/labels.js";
import { element, query } from "../shared/dom.js";
import { createDataClient } from "../core/data-client.js";
import { parseRoute, makeChapterHash } from "../core/route.js";
import { allChapters as coreAllChapters } from "../core/book-model.js";
import { isLocated, isEventSensitiveHidden } from "../core/event-model.js";
import type {
  BookEntry,
  BookListElement,
  ChapterData,
  ChapterRef,
  IndexData,
  ProofEvent,
  ReaderSettings,
  SensitiveGateElement,
  VolumeRef,
  VolumeTreeElement,
} from "../types.js";

export const SETTINGS_KEY = "proofread:reader-settings";
export const FONT_MIN = 15;
export const FONT_MAX = 28;
export const WIDTH_MIN = 28;
export const WIDTH_MAX = 56;
export const DEFAULT_SETTINGS: ReaderSettings = Object.freeze({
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

function readSettings(): ReaderSettings {
  const settings: ReaderSettings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const saved = raw ? JSON.parse(raw) || {} : null;
    if (saved) {
      Object.assign(settings, saved);
      // 旧版设置没有 preset 字段：留空交给页面按颜色反推，避免把自定义配色误认成「跟随主题」
      if (typeof saved.preset !== "string" || !saved.preset) settings.preset = "";
    } else {
      // 兼容旧版只存字号的键
      const oldFontSize = Number.parseInt(localStorage.getItem("proofread:reader-font-size") || "", 10);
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

export interface ReaderState {
  books: BookEntry[];
  book: BookEntry | null;
  index: IndexData | null;
  volumes: VolumeRef[];
  chapterData: ChapterData | null;
  chapterReference: ChapterRef | null;
  event: ProofEvent | null;
  cache: Map<string, Promise<any>>;
  revealed: Set<string>;
  pendingSensitive: string | null;
  requestId: number;
  settings: ReaderSettings;
}

export interface ReaderDom {
  workspace: HTMLElement;
  main: HTMLElement;
  bookList: BookListElement;
  bookTitle: HTMLElement;
  bookAuthor: HTMLElement;
  bookCover: HTMLImageElement;
  bookCoverFallback: HTMLElement;
  bookProgress: HTMLElement;
  bookEventTotal: HTMLElement;
  volumeList: VolumeTreeElement;
  chapterTotal: HTMLElement;
  chapterKicker: HTMLElement;
  chapterTitle: HTMLElement;
  chapterPager: HTMLElement;
  content: HTMLElement;
  issues: HTMLElement;
  issuesView: HTMLElement;
  chapterEventCount: HTMLElement;
  chapterEvents: HTMLElement;
  inspector: HTMLElement;
  reviewLink: HTMLAnchorElement;
  backdrop: HTMLElement;
  sensitiveDialog: SensitiveGateElement;
  status: HTMLElement;
  settingsPanel: HTMLElement;
  chapterPagerEnd: HTMLElement;
}

export const state: ReaderState = {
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

export const dom: ReaderDom = {
  workspace: query<HTMLElement>("#reader-workspace"),
  main: query<HTMLElement>("#reader-main"),
  bookList: query<BookListElement>("#book-list"),
  bookTitle: query<HTMLElement>("#book-title"),
  bookAuthor: query<HTMLElement>("#book-author"),
  bookCover: query<HTMLImageElement>("#book-cover"),
  bookCoverFallback: query<HTMLElement>("#book-cover-fallback"),
  bookProgress: query<HTMLElement>("#book-progress"),
  bookEventTotal: query<HTMLElement>("#book-event-total"),
  volumeList: query<VolumeTreeElement>("#volume-list"),
  chapterTotal: query<HTMLElement>("#chapter-total"),
  chapterKicker: query<HTMLElement>("#chapter-kicker"),
  chapterTitle: query<HTMLElement>("#chapter-title"),
  chapterPager: query<HTMLElement>("#chapter-pager"),
  content: query<HTMLElement>("#reader-content"),
  issues: query<HTMLElement>("#issues-panel"),
  issuesView: query<HTMLElement>("#issues-view"),
  chapterEventCount: query<HTMLElement>("#chapter-event-count"),
  chapterEvents: query<HTMLElement>("#chapter-events"),
  inspector: query<HTMLElement>("#event-inspector"),
  reviewLink: query<HTMLAnchorElement>("#review-link"),
  backdrop: query<HTMLElement>("#reader-backdrop"),
  sensitiveDialog: query<SensitiveGateElement>("#sensitive-dialog"),
  status: query<HTMLElement>("#reader-status"),
  settingsPanel: query<HTMLElement>("#reader-settings"),
  chapterPagerEnd: query<HTMLElement>("#chapter-pager-end"),
};

const client = createDataClient(state.cache);

export function announce(message: string): void {
  dom.status.textContent = message;
}

export function chapterHash(
  chapterId: string,
  eventId: string | null | undefined = null,
  slug: string | undefined = state.book?.slug,
): string {
  return makeChapterHash(slug || "", chapterId, eventId ?? null);
}

export const fetchJSON = <T = any>(path: string, fresh = false): Promise<T> => (fresh ? client.fresh<T>(path) : client.get<T>(path));

export function allChapters(): ChapterRef[] {
  return coreAllChapters(state.volumes);
}

export function isSensitiveHidden(event: ProofEvent): boolean {
  return isEventSensitiveHidden(event, state.revealed);
}

export { parseRoute, isLocated };

export function reviewBadge(status: string): HTMLElement {
  return element("span", `status-badge status-${status}`, REVIEW_LABELS[status] || status);
}

export function setLoading(loading: boolean): void {
  dom.workspace.setAttribute("aria-busy", String(loading));
  dom.bookList.setAttribute("aria-busy", String(loading));
}
