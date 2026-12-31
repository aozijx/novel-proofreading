// 共享工作区壳层 DOM 结构：一次性收齐页头、目录、遮罩与状态元素
import { whenHeaderReady } from "../../components/app-header/index.js";
import { requireElements } from "../../shared/dom.js";
import type {
  BookListElement,
  SensitiveGateElement,
  VolumeTreeElement,
} from "../../types.js";

export interface WorkspaceDom {
  workspace: HTMLElement;
  skipLink: HTMLAnchorElement;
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
  headerTools: HTMLElement;
  modeRead: HTMLAnchorElement;
  modeReview: HTMLAnchorElement;
  viewRoot: HTMLElement;
  backdrop: HTMLButtonElement;
  sensitiveDialog: SensitiveGateElement;
  status: HTMLElement;
}

let dom: WorkspaceDom | null = null;

export async function initWorkspaceDom(): Promise<WorkspaceDom> {
  await whenHeaderReady();
  dom = requireElements<WorkspaceDom>({
    workspace: "#workspace",
    skipLink: "#skip-link",
    tocPanel: "#toc-panel",
    tocToggle: "#toc-toggle",
    bookList: "#book-list",
    bookTitle: "#book-title",
    bookAuthor: "#book-author",
    bookCover: "#book-cover",
    bookCoverFallback: "#book-cover-fallback",
    bookCoverButton: "#book-cover-button",
    bookStats: "#book-stats",
    volumeList: "#volume-list",
    chapterTotal: "#chapter-total",
    unassignedLink: "#unassigned-link",
    unassignedCount: "#unassigned-count",
    headerTools: "#header-tools",
    modeRead: "#mode-read",
    modeReview: "#mode-review",
    viewRoot: "#view-root",
    backdrop: "#workspace-backdrop",
    sensitiveDialog: "#sensitive-dialog",
    status: "#app-status",
  });
  return dom;
}

export function workspaceDom(): WorkspaceDom {
  if (!dom) throw new Error("工作区尚未初始化");
  return dom;
}
