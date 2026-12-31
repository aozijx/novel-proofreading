// 构建更新后自动换数据：轮询书目入口，版本号变了就清缓存、原地重载当前路由
import { fetchCatalog, findBook } from "../core/catalog.js";
import { chapterHash, parseRoute, unassignedHash } from "./router.js";
import { clearCache, clearSelection, fetchJSONFresh, setCatalog, state } from "./store.js";
import { loadRoute } from "./route.js";
import { currentWorkspaceDom } from "./workspace/dom.js";
import { renderShell } from "./workspace/frame.js";
import { announce } from "./workspace/status.js";

const VERSION_POLL_MS = 60000;
// 切标签、点窗口、定时器三处都会触发，30 秒内的重复查询直接跳过，手动点封面不受限
const VERSION_MIN_GAP_MS = 30000;
let checkingVersion = false;
let lastVersionCheck = 0;
let queuedRefresh: { silent: boolean } | null = null;

export async function refreshIfStale(force = false, silent = false): Promise<void> {
  const currentBook = state.book;
  if (!currentBook) return;
  if (checkingVersion) {
    // 正在检查时又来了强制刷新（例如刚写完改写）：等这一轮结束再查一次
    if (force) queuedRefresh = { silent };
    return;
  }
  if (!force && Date.now() - lastVersionCheck < VERSION_MIN_GAP_MS) return;
  checkingVersion = true;
  lastVersionCheck = Date.now();
  currentWorkspaceDom()?.bookCoverButton.setAttribute("aria-busy", "true");
  try {
    const nextBooks = await fetchCatalog((path) => fetchJSONFresh(path));
    const next = findBook(nextBooks, currentBook.slug);
    if (!next) return;
    const catalogChanged = JSON.stringify(nextBooks) !== JSON.stringify(state.books);
    if (next.data_version === state.index?.data_version) {
      if (catalogChanged) {
        setCatalog(nextBooks);
        renderShell();
        if (force && !silent) announce("书目已刷新");
      } else if (force && !silent) {
        announce("已经是最新的");
      }
      return;
    }

    const previous = parseRoute();
    setCatalog(nextBooks);
    clearCache();
    // loadRoute 失败时不会覆盖 state，先清掉旧的选中项，才能判断事件是否已被删
    clearSelection();
    await loadRoute({ silent: true, full: true });
    // 事件已被删除时只把地址换成章节地址，不再整页重载一次（重复渲染会闪）
    if (previous.eventId && !state.event) {
      const fallback = previous.unassigned
        ? unassignedHash(currentBook.slug)
        : state.chapterRef
          ? chapterHash(currentBook.slug, state.chapterRef.id, state.mode)
          : null;
      if (fallback) history.replaceState(null, "", fallback);
    }
    // 自动轮询不打扰读屏；手动检查（点封面）才播一次，且不覆盖路由播报
    if (force && !silent) announce(`已同步到最新改动，共 ${state.events.length} 条事件`);
  } catch {
    // 构建正在写盘时目录会短暂不可用，下一轮再试
  } finally {
    checkingVersion = false;
    currentWorkspaceDom()?.bookCoverButton.removeAttribute("aria-busy");
    const queued = queuedRefresh;
    queuedRefresh = null;
    if (queued) void refreshIfStale(true, queued.silent);
  }
}

/** 定时、切回标签、窗口聚焦、点封面四处触发版本检查 */
export function startVersionWatch(): void {
  setInterval(() => {
    if (!document.hidden) void refreshIfStale();
  }, VERSION_POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refreshIfStale();
  });
  window.addEventListener("focus", () => void refreshIfStale());
  // 封面属于工作区，随页面挂载与卸载：由工作区发消息，这里只监听
  window.addEventListener("proofread:check-update", () => void refreshIfStale(true));
}
