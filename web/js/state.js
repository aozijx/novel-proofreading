// 共享状态、文案与通用工具：所有模块从这里取 state / dom，避免循环引用
const REVIEW_LABELS = {
  pending: "待审阅",
  approved: "已通过",
  rejected: "已驳回",
  needs_review: "待复核",
  needs_author: "待作者确认",
  false_positive: "误报",
  retained: "保留",
};

const EXECUTION_LABELS = {
  not_applied: "未执行",
  applied: "已执行",
  verified: "已核验",
  failed: "执行失败",
  rolled_back: "已回滚",
};

const ACTION_LABELS = {
  replace: "替换",
  retain: "保留",
  insert: "补入",
  delete: "删除",
  mask: "遮蔽",
  blank: "留白",
};

const TYPE_LABELS = {
  short: "单句对照",
  paragraph: "段落对照",
  chapter: "整章对照",
  title: "标题对照",
  author_note: "作者的话",
  volume: "卷标题",
};

const LOCATION_LABELS = {
  located: "已定位",
  unresolved: "定位待确认",
  chapter_only: "按章级记录",
  revised: "作者改稿后",
  not_applicable: "不适用",
  unassigned: "未定位",
};

const BASIS_LABELS = {
  source_conflict: "来源冲突",
  uncertain: "尚不确定",
  editorial: "编辑规范",
};

function basisLabel(event) {
  const basis = event.problem.basis;
  const label = event.reference_label || "来源";
  if (basis === "also_wrong") return `${label}同错`;
  if (basis === "matched_source") return `${label}对照`;
  if (basis === "no_source") return event.reference_label ? `无${label}原文` : "无参照原文";
  return BASIS_LABELS[basis] || basis;
}

const RULE_SOURCE_LABELS = {
  qidian: "起点",
  original: "原始文本",
  editorial: "编辑规范",
  uncertain: "待确认",
};

const RISK_LABELS = {
  low: "低",
  medium: "中",
  high: "高",
  critical: "严重",
};

const VISIBILITY_LABELS = {
  public: "公开",
  internal: "仅内部",
  restricted: "受限",
};

const APPROVAL_LABELS = {
  pending: "待审批",
  approved: "已批准",
  rejected: "已拒绝",
};

const PLATFORM_LABELS = {
  original: "原始版本",
  custom: "自定义平台",
};

const SENSITIVE_PLACEHOLDER = "[敏感内容已隐藏]";
const numberFormatter = new Intl.NumberFormat("zh-CN");

const state = {
  books: [],
  book: null,
  index: null,
  volumes: [],
  chapterData: null,
  events: [],
  event: null,
  compare: null,
  scope: "chapter",
  currentVolumeId: null,
  cache: new Map(),
  revealed: new Set(),
  requestId: 0,
  pendingSensitive: null,
};

const dom = {
  workspace: document.querySelector("#workspace"),
  bookSelect: document.querySelector("#book-select"),
  bookTitle: document.querySelector("#book-title"),
  bookAuthor: document.querySelector("#book-author"),
  bookCover: document.querySelector("#book-cover"),
  bookCoverFallback: document.querySelector("#book-cover-fallback"),
  bookCoverButton: document.querySelector("#book-cover-button"),
  bookStats: document.querySelector("#book-stats"),
  volumeList: document.querySelector("#volume-list"),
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
  dom.bookSelect.disabled = loading || state.books.length === 0;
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
  TYPE_LABELS,
  LOCATION_LABELS,
  BASIS_LABELS,
  RULE_SOURCE_LABELS,
  RISK_LABELS,
  VISIBILITY_LABELS,
  APPROVAL_LABELS,
  PLATFORM_LABELS,
  SENSITIVE_PLACEHOLDER,
  numberFormatter,
};
