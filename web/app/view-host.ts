// 视图挂载：阅读与审阅是平级页面，各自带一份书目工作区；模式不变就复用，变了整页换
import type { AppView, ViewMode } from "../types.js";
import { isCurrentRequest } from "./store.js";
import { shellDom } from "./shell.js";
import { type BookWorkspace, mountWorkspace } from "./workspace.js";

const VIEW_LOADERS: Record<ViewMode, () => Promise<(root: HTMLElement) => AppView>> = {
  read: () => import("../views/reader.js").then((module) => module.createReaderView),
  review: () => import("../views/review.js").then((module) => module.createReviewView),
};

let current: AppView | null = null;
let mounted: ViewMode | null = null;
let workspace: BookWorkspace | null = null;

/** 取得当前模式的视图；模式没变直接复用，变了先销毁工作区与视图，再挂新的 */
export async function mountView(mode: ViewMode, requestId: number): Promise<AppView | null> {
  if (current?.mode === mode) return current;
  destroyView();
  workspace = mountWorkspace(shellDom().pageRoot);
  const createView = await VIEW_LOADERS[mode]();
  if (!isCurrentRequest(requestId)) {
    workspace.destroy();
    workspace = null;
    return null;
  }
  const view = createView(workspace.dom.viewRoot);
  current = view;
  mounted = mode;
  return view;
}

export function activeWorkspace(): BookWorkspace | null {
  return workspace;
}

export function destroyView(): void {
  current?.destroy();
  current = null;
  mounted = null;
  workspace?.destroy();
  workspace = null;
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
