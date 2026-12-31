// 侧栏壳：封面、书目统计、卷章目录与未分章入口
import { formatNumber } from "../../shared/format.js";
import { chapterHash, unassignedHash } from "../router.js";
import { state } from "../store.js";
import type { BookEntry, IndexData } from "../../types.js";
import type { WorkspaceDom } from "./dom.js";

// 封面统一用无图模式打底：书名首字占位一直在底下，真封面加载成功后盖上去
export function renderCover(d: WorkspaceDom, book: BookEntry): void {
  d.bookCoverFallback.textContent = book.cover_text || Array.from(book.title)[0] || "书";
  d.bookCoverFallback.hidden = false;

  const img = d.bookCover;

  const clearImage = (): void => {
    img.onload = null;
    img.onerror = null;
    img.hidden = true;
    img.removeAttribute("src");
    delete img.dataset.src;
  };

  if (!book.cover) {
    clearImage();
    return;
  }

  if (img.dataset.src === book.cover) {
    if (!img.hidden) return;
    if (img.complete) {
      if (img.naturalWidth > 0) img.hidden = false;
      return;
    }
  }

  img.alt = "封面";
  img.hidden = true;
  img.dataset.src = book.cover;
  img.onload = (): void => {
    if (img.dataset.src === book.cover) img.hidden = false;
  };
  img.onerror = (): void => {
    if (img.dataset.src === book.cover) clearImage();
  };
  img.src = book.cover;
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
