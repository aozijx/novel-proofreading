// 审阅页状态与 DOM 引用：文案词表从 shared/labels.js 统一取
import { query } from "../shared/dom.js";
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
  SensitiveGateElement,
  VolumeRef,
  VolumeTreeElement,
} from "../types.js";

export type ReviewScope = "chapter" | "unassigned";

export interface ReviewState {
  books: BookEntry[];
  book: BookEntry | null;
  index: IndexData | null;
  volumes: VolumeRef[];
  chapterData: ChapterData | null;
  events: ProofEvent[];
  event: ProofEvent | null;
  scope: ReviewScope;
  currentVolumeId: string | null;
  cache: Map<string, Promise<any>>;
  revealed: Set<string>;
  requestId: number;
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
  events: [],
  event: null,
  scope: "chapter",
  currentVolumeId: null,
  cache: new Map(),
  revealed: new Set(),
  requestId: 0,
  pendingSensitive: null,
};

await customElements.whenDefined("app-header");

const dom: ReviewDom = {
  workspace: query<HTMLElement>("#workspace"),
  bookList: query<BookListElement>("#book-list"),
  bookTitle: query<HTMLElement>("#book-title"),
  bookAuthor: query<HTMLElement>("#book-author"),
  bookCover: query<HTMLImageElement>("#book-cover"),
  bookCoverFallback: query<HTMLElement>("#book-cover-fallback"),
  bookCoverButton: query<HTMLButtonElement>("#book-cover-button"),
  readerLink: query<HTMLAnchorElement>("#reader-link"),
  bookStats: query<HTMLElement>("#book-stats"),
  volumeList: query<VolumeTreeElement>("#volume-list"),
  chapterTotal: query<HTMLElement>("#chapter-total"),
  unassignedLink: query<HTMLAnchorElement>("#unassigned-link"),
  unassignedCount: query<HTMLElement>("#unassigned-count"),
  chapterKicker: query<HTMLElement>("#chapter-kicker"),
  chapterTitle: query<HTMLElement>("#chapter-title"),
  chapterPager: query<HTMLElement>("#chapter-pager"),
  eventList: query<HTMLElement>("#event-list"),
  eventDetail: query<HTMLElement>("#event-detail"),
  sensitiveDialog: query<SensitiveGateElement>("#sensitive-dialog"),
  appStatus: query<HTMLElement>("#app-status"),
};

function announce(message: string): void {
  dom.appStatus.textContent = message;
}

function setLoading(loading: boolean): void {
  dom.workspace.setAttribute("aria-busy", String(loading));
  dom.bookList.setAttribute("aria-busy", String(loading));
}

export {
  state,
  dom,
  announce,
  setLoading,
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
