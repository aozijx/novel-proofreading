// 审阅页状态与 DOM 引用：文案词表从 shared/labels.js 统一取
import { requireElements } from "../shared/dom.js";
import { whenHeaderReady } from "../components/app-header/index.js";
import { createRequestGate } from "../core/request-gate.js";
import {
  REVIEW_LABELS,
  EXECUTION_LABELS,
  ACTION_LABELS,
  LOCATION_LABELS,
  BASIS_LABELS,
  RULE_SOURCE_LABELS,
  RISK_LABELS,
  VISIBILITY_LABELS,
  APPROVAL_LABELS,
  PLATFORM_LABELS,
  SENSITIVE_PLACEHOLDER,
  basisLabel,
} from "../shared/labels.js";
import type {
  BookEntry,
  BookListElement,
  ChapterData,
  IndexData,
  ProofEvent,
  ReviewScope,
  SensitiveGateElement,
  VolumeRef,
  VolumeTreeElement,
} from "../types.js";

export type { ReviewScope };

export interface ReviewState {
  books: BookEntry[];
  book: BookEntry | null;
  index: IndexData | null;
  volumes: VolumeRef[];
  chapterData: ChapterData | null;
  textError: string | null;
  events: ProofEvent[];
  event: ProofEvent | null;
  scope: ReviewScope;
  currentVolumeId: string | null;
  cache: Map<string, Promise<unknown>>;
  revealed: Set<string>;
  pendingSensitive: string | null;
}

export interface ReviewDom {
  workspace: HTMLElement;
  bookList: BookListElement;
  bookTitle: HTMLElement;
  bookAuthor: HTMLElement;
  bookCover: HTMLImageElement;
  bookCoverFallback: HTMLElement;
  bookCoverButton: HTMLButtonElement;
  readerLink: HTMLAnchorElement;
  bookStats: HTMLElement;
  volumeList: VolumeTreeElement;
  chapterTotal: HTMLElement;
  unassignedLink: HTMLAnchorElement;
  unassignedCount: HTMLElement;
  chapterKicker: HTMLElement;
  chapterTitle: HTMLElement;
  chapterPager: HTMLElement;
  eventList: HTMLElement;
  eventDetail: HTMLElement;
  sensitiveDialog: SensitiveGateElement;
  appStatus: HTMLElement;
}

const state: ReviewState = {
  books: [],
  book: null,
  index: null,
  volumes: [],
  chapterData: null,
  textError: null,
  events: [],
  event: null,
  scope: "chapter",
  currentVolumeId: null,
  cache: new Map(),
  revealed: new Set(),
  pendingSensitive: null,
};

await whenHeaderReady();

const dom: ReviewDom = requireElements<ReviewDom>({
  workspace: "#workspace",
  bookList: "#book-list",
  bookTitle: "#book-title",
  bookAuthor: "#book-author",
  bookCover: "#book-cover",
  bookCoverFallback: "#book-cover-fallback",
  bookCoverButton: "#book-cover-button",
  readerLink: "#reader-link",
  bookStats: "#book-stats",
  volumeList: "#volume-list",
  chapterTotal: "#chapter-total",
  unassignedLink: "#unassigned-link",
  unassignedCount: "#unassigned-count",
  chapterKicker: "#chapter-kicker",
  chapterTitle: "#chapter-title",
  chapterPager: "#chapter-pager",
  eventList: "#event-list",
  eventDetail: "#event-detail",
  sensitiveDialog: "#sensitive-dialog",
  appStatus: "#app-status",
});

function announce(message: string): void {
  dom.appStatus.textContent = message;
}

function setLoading(loading: boolean): void {
  dom.workspace.setAttribute("aria-busy", String(loading));
  dom.bookList.setAttribute("aria-busy", String(loading));
}

// —— 状态转换：控制器只通过以下函数改 state，路由、选中项与敏感会话各自有明确入口 ——
export interface ReviewRouteData {
  book: BookEntry;
  index: IndexData;
  volumes: VolumeRef[];
  chapterData: ChapterData | null;
  textError: string | null;
  events: ProofEvent[];
  event: ProofEvent | null;
  scope: ReviewScope;
  currentVolumeId: string | null;
}

function applyReviewRoute(data: ReviewRouteData): void {
  Object.assign(state, data);
}

function setReviewCatalog(books: BookEntry[]): void {
  state.books = books;
}

function clearReviewSelection(): void {
  state.event = null;
  state.events = [];
}

function clearReviewCache(): void {
  state.cache.clear();
}

function setReviewPendingSensitive(eid: string | null): void {
  state.pendingSensitive = eid;
}

function revealReviewSensitive(eid: string): void {
  state.revealed.add(eid);
}

function hideReviewSensitive(eid: string): void {
  state.revealed.delete(eid);
}

const requests = createRequestGate();

function beginReviewRequest(): number {
  return requests.begin();
}

function isCurrentReviewRequest(requestId: number): boolean {
  return requests.isCurrent(requestId);
}

function reviewRequestSignal(requestId: number): AbortSignal | null {
  return requests.signal(requestId);
}

export {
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
  reviewRequestSignal,
  basisLabel,
  REVIEW_LABELS,
  EXECUTION_LABELS,
  ACTION_LABELS,
  LOCATION_LABELS,
  BASIS_LABELS,
  RULE_SOURCE_LABELS,
  RISK_LABELS,
  VISIBILITY_LABELS,
  APPROVAL_LABELS,
  PLATFORM_LABELS,
  SENSITIVE_PLACEHOLDER,
};
