// 书目工作区 DOM：每个阅读/审阅页面各一份，外壳里不再有这些节点
import type { BookListElement, VolumeTreeElement } from "../../types.js";

export interface WorkspaceDom {
  workspace: HTMLElement;
  tocPanel: HTMLElement;
  tocToggle: HTMLButtonElement;
  bookList: BookListElement;
  bookTitle: HTMLElement;
  bookAuthor: HTMLElement;
  bookCover: HTMLImageElement;
  bookCoverFallback: HTMLElement;
  bookCoverButton: HTMLButtonElement;
  bookStats: HTMLElement;
  volumeList: VolumeTreeElement;
  chapterTotal: HTMLElement;
  unassignedLink: HTMLAnchorElement;
  unassignedCount: HTMLElement;
  modeRead: HTMLAnchorElement;
  modeReview: HTMLAnchorElement;
  viewRoot: HTMLElement;
  backdrop: HTMLButtonElement;
}

let dom: WorkspaceDom | null = null;

function pick<T extends Element = HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`书目工作区缺少 ${selector}`);
  return node;
}

export function createWorkspaceDom(): WorkspaceDom {
  dom = {
    workspace: pick(".workspace"),
    tocPanel: pick("#toc-panel"),
    tocToggle: pick<HTMLButtonElement>("#toc-toggle"),
    bookList: pick<BookListElement>("#book-list"),
    bookTitle: pick("#book-title"),
    bookAuthor: pick("#book-author"),
    bookCover: pick<HTMLImageElement>("#book-cover"),
    bookCoverFallback: pick("#book-cover-fallback"),
    bookCoverButton: pick<HTMLButtonElement>("#book-cover-button"),
    bookStats: pick("#book-stats"),
    volumeList: pick<VolumeTreeElement>("#volume-list"),
    chapterTotal: pick("#chapter-total"),
    unassignedLink: pick<HTMLAnchorElement>("#unassigned-link"),
    unassignedCount: pick("#unassigned-count"),
    modeRead: pick<HTMLAnchorElement>("#mode-read"),
    modeReview: pick<HTMLAnchorElement>("#mode-review"),
    viewRoot: pick("#view-root"),
    backdrop: pick<HTMLButtonElement>("#workspace-backdrop"),
  };
  return dom;
}

export function clearWorkspaceDom(): void {
  dom = null;
}

// 当前挂载的书目工作区；没有挂载时返回 null，调用方自己决定降级
export function currentWorkspaceDom(): WorkspaceDom | null {
  return dom;
}

export function workspaceDom(): WorkspaceDom {
  if (!dom) throw new Error("书目工作区尚未挂载");
  return dom;
}
