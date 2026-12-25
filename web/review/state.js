// 审阅页状态与 DOM 引用：文案词表从 shared/labels.js 统一取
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

const state = {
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

const dom = {
  workspace: document.querySelector("#workspace"),
  bookList: document.querySelector("#book-list"),
  bookTitle: document.querySelector("#book-title"),
  bookAuthor: document.querySelector("#book-author"),
  bookCover: document.querySelector("#book-cover"),
  bookCoverFallback: document.querySelector("#book-cover-fallback"),
  bookCoverButton: document.querySelector("#book-cover-button"),
  readerLink: document.querySelector("#reader-link"),
  bookStats: document.querySelector("#book-stats"),
  volumeList: document.querySelector("#volume-list"),
  chapterTotal: document.querySelector("#chapter-total"),
  unassignedLink: document.querySelector("#unassigned-link"),
  unassignedCount: document.querySelector("#unassigned-count"),
  chapterKicker: document.querySelector("#chapter-kicker"),
  chapterTitle: document.querySelector("#chapter-title"),
  chapterMeta: document.querySelector("#chapter-meta"),
  chapterPager: document.querySelector("#chapter-pager"),
  eventList: document.querySelector("#event-list"),
  eventDetail: document.querySelector("#event-detail"),
  sensitiveDialog: document.querySelector("#sensitive-dialog"),
  appStatus: document.querySelector("#app-status"),
};

function announce(message) {
  dom.appStatus.textContent = message;
}

function setLoading(loading) {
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
