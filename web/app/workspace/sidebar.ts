// 侧栏壳：封面、书目统计、卷章目录与未分章入口
import { formatNumber } from "../../shared/format.js";
import { chapterHash, unassignedHash } from "../router.js";
import { state } from "../store.js";
import { DEV_DETAIL } from "../../shared/dev-detail.js";
import type { BookEntry, IndexData } from "../../types.js";
import type { WorkspaceDom } from "./dom.js";

// 封面只有两条路：有图就放图，没图或图挂了都落到书名首字。占位字由构建算好，前端不写死
export function renderCover(d: WorkspaceDom, book: BookEntry): void {
  const fallbackText = book.cover_text || Array.from(book.title)[0] || "书";
  const showFallback = (): void => {
    d.bookCover.hidden = true;
    d.bookCover.removeAttribute("src");
    delete d.bookCover.dataset.src;
    d.bookCoverFallback.textContent = fallbackText;
    d.bookCoverFallback.hidden = false;
  };
  if (book.cover) {
    d.bookCover.alt = "封面";
    d.bookCover.onerror = showFallback;
    if (d.bookCover.dataset.src !== book.cover) {
      d.bookCover.src = book.cover;
      d.bookCover.dataset.src = book.cover;
    }
    d.bookCover.hidden = false;
    d.bookCoverFallback.hidden = true;
  } else {
    showFallback();
  }
}

export function renderStats(d: WorkspaceDom, index: IndexData): void {
  const stats = index.stats;
  const entries: [string, number | undefined][] = [
    ["校对事件", stats.events],
    ["待复核", stats.needs_review],
    ["定位待确认", stats.unresolved],
    ["敏感事件", stats.sensitive],
  ];
  const fragment = document.createDocumentFragment();
  for (const [label, value] of entries) {
    // 0 的项不占版面，只保留事件总数，避免侧栏被一排 0 撑满
    if (label !== "校对事件" && !value) continue;
    const group = document.createElement("div");
    group.className = "stat-item";
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = formatNumber(value);
    group.append(term, detail);
    fragment.append(group);
  }
  // 数据版本属于排障信息：放在统计最下面，只在开发环境出现
  if (DEV_DETAIL) {
    const group = document.createElement("div");
    group.className = "stat-item stat-dev";
    const term = document.createElement("dt");
    term.textContent = "数据版本";
    const detail = document.createElement("dd");
    detail.textContent = index.content_version.slice(0, 8);
    detail.title = `内容版本 ${index.content_version}`;
    group.append(term, detail);
    fragment.append(group);
  }
  d.bookStats.replaceChildren(fragment);
}

export function renderVolumes(d: WorkspaceDom, book: BookEntry, index: IndexData): void {
  d.volumeList.render({
    volumes: state.volumes,
    currentChapterId: state.chapterRef?.id || null,
    currentVolumeId: state.currentVolumeId,
    expandedVolumeIds: state.expandedVolumes,
    hrefFor: (chapterId) => chapterHash(book.slug, chapterId, state.mode),
    eventUnit: state.mode === "read" ? "条纠错" : "条事件",
    signature: `${index.data_version}:${state.mode}`,
  });
  d.chapterTotal.textContent = `${formatNumber(index.stats.chapters)} 章`;

  const count = index.unassigned_events.length;
  d.unassignedLink.hidden = count === 0;
  d.unassignedLink.href = unassignedHash(book.slug);
  const active = state.scope === "unassigned";
  d.unassignedLink.classList.toggle("active", active);
  if (active) d.unassignedLink.setAttribute("aria-current", "page");
  else d.unassignedLink.removeAttribute("aria-current");
  d.unassignedCount.textContent = formatNumber(count);
}
