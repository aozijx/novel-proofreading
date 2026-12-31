// 共享工作区壳层入口：初始化外框 DOM 并绑定壳层事件
import { setExpandedVolume, state } from "./store.js";
import { initWorkspaceDom, type WorkspaceDom } from "./workspace/dom.js";

function bindWorkspaceEvents(d: WorkspaceDom): void {
  d.volumeList.addEventListener("volume-toggle", (event) => {
    const detail = (event as CustomEvent<{ volumeId?: string; open?: boolean }>).detail;
    if (detail?.volumeId) setExpandedVolume(detail.volumeId, Boolean(detail.open));
  });
  d.bookList.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[data-slug]");
    if (link && link.dataset.slug === state.book?.slug && state.scope === "chapter") {
      event.preventDefault();
    }
  });
}

export async function initWorkspace(): Promise<WorkspaceDom> {
  const d = await initWorkspaceDom();
  bindWorkspaceEvents(d);
  return d;
}
