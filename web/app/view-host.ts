// 视图挂载：同一时刻只保留一个视图实例，模式变化即销毁旧的再建新的
import type { AppView, ViewMode } from "../types.js";
import { isCurrentRequest } from "./store.js";
import { workspaceDom } from "./workspace/dom.js";

const VIEW_LOADERS: Record<ViewMode, () => Promise<(root: HTMLElement) => AppView>> = {
  read: () => import("../views/reader.js").then((module) => module.createReaderView),
  review: () => import("../views/review.js").then((module) => module.createReviewView),
};

let current: AppView | null = null;
let mounted: ViewMode | null = null;

/** 取得当前模式的视图；模式没变直接复用，变了先销毁再动态加载 */
export async function mountView(mode: ViewMode, requestId: number): Promise<AppView | null> {
  if (current?.mode === mode) return current;
  destroyView();
  const createView = await VIEW_LOADERS[mode]();
  if (!isCurrentRequest(requestId)) return null;
  const d = workspaceDom();
  d.workspace.classList.remove("issues-open", "settings-open", "focus-mode", "chapter-in-header");
  d.viewRoot.replaceChildren();
  const view = createView(d.viewRoot);
  current = view;
  mounted = mode;
  return view;
}

export function destroyView(): void {
  current?.destroy();
  current = null;
  mounted = null;
}

export function mountedMode(): ViewMode | null {
  return mounted;
}

export function render(): void {
  current?.render();
}

export function renderSelection(): void {
  current?.renderSelection();
}

export function closePanels(): void {
  current?.closePanels?.();
}

export function onNavigate(): void {
  current?.onNavigate?.();
}

export function afterReveal(eid: string | null): void {
  current?.afterReveal?.(eid);
}
