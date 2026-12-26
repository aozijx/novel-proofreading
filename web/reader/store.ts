// 阅读页状态、DOM 引用与公共小件
import { REVIEW_LABELS } from "../shared/labels.js";
import { element, requireElements } from "../shared/dom.js";
import { createDataClient } from "../core/data-client.js";
import { parseRoute, makeChapterHash } from "../core/route.js";
import { createRequestGate } from "../core/request-gate.js";
import { allChapters as coreAllChapters } from "../core/book-model.js";
import { isLocated, isEventSensitiveHidden } from "../core/event-model.js";
import { whenHeaderReady } from "../components/app-header/index.js";
import { readSettings } from "./settings-model.js";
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

export interface ReaderState {
  books: BookEntry[];
  book: BookEntry | null;
  index: IndexData | null;
  volumes: VolumeRef[];
  chapterData: ChapterData | null;
  chapterReference: ChapterRef | null;
  event: ProofEvent | null;
  cache: Map<string, Promise<unknown>>;
  revealed: Set<string>;
  pendingSensitive: string | null;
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
  settings: readSettings(),
};

await whenHeaderReady();

export const dom: ReaderDom = requireElements<ReaderDom>({
  workspace: "#reader-workspace",
  main: "#reader-main",
  bookList: "#book-list",
  bookTitle: "#book-title",
  bookAuthor: "#book-author",
  bookCover: "#book-cover",
  bookCoverFallback: "#book-cover-fallback",
  bookProgress: "#book-progress",
  bookEventTotal: "#book-event-total",
  volumeList: "#volume-list",
  chapterTotal: "#chapter-total",
  chapterKicker: "#chapter-kicker",
  chapterTitle: "#chapter-title",
  chapterPager: "#chapter-pager",
  content: "#reader-content",
  issues: "#issues-panel",
  issuesView: "#issues-view",
  chapterEventCount: "#chapter-event-count",
  chapterEvents: "#chapter-events",
  inspector: "#event-inspector",
  reviewLink: "#review-link",
  backdrop: "#reader-backdrop",
  sensitiveDialog: "#sensitive-dialog",
  status: "#reader-status",
  settingsPanel: "#reader-settings",
  chapterPagerEnd: "#chapter-pager-end",
});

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

export const fetchJSON = (path: string, fresh = false, signal?: AbortSignal): Promise<unknown> => {
  if (fresh) return signal ? client.fresh(path, { signal }) : client.fresh(path);
  return signal ? client.get(path, { signal }) : client.get(path);
};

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

// —— 状态转换：控制器只通过以下函数改 state，路由、选中事件与敏感会话各自有明确入口 ——
export interface ReaderRouteData {
  book: BookEntry;
  index: IndexData;
  volumes: VolumeRef[];
  chapterData: ChapterData;
  chapterReference: ChapterRef;
  event: ProofEvent | null;
}

function applyReaderRoute(data: ReaderRouteData): void {
  Object.assign(state, data);
}

function setReaderCatalog(books: BookEntry[]): void {
  state.books = books;
}

function clearReaderCache(): void {
  state.cache.clear();
}

function selectReaderEvent(event: ProofEvent | null): void {
  state.event = event;
}

function setReaderPendingSensitive(eid: string | null): void {
  state.pendingSensitive = eid;
}

function revealReaderSensitive(eid: string): void {
  state.revealed.add(eid);
}

function hideReaderSensitive(eid: string): void {
  state.revealed.delete(eid);
}

const requests = createRequestGate();

function beginReaderRequest(): number {
  return requests.begin();
}

function isCurrentReaderRequest(requestId: number): boolean {
  return requests.isCurrent(requestId);
}

function readerRequestSignal(requestId: number): AbortSignal | null {
  return requests.signal(requestId);
}

export {
  applyReaderRoute,
  setReaderCatalog,
  clearReaderCache,
  selectReaderEvent,
  setReaderPendingSensitive,
  revealReaderSensitive,
  hideReaderSensitive,
  beginReaderRequest,
  isCurrentReaderRequest,
  readerRequestSignal,
};
