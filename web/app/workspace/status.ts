// 状态反馈：读屏播报在外壳，忙碌标记挂在当前工作区
import { shellDom } from "../shell.js";
import { currentWorkspaceDom } from "./dom.js";

export function announce(message: string): void {
  shellDom().status.textContent = message;
}

export function setLoading(loading: boolean): void {
  const d = currentWorkspaceDom();
  if (!d) return;
  d.workspace.setAttribute("aria-busy", String(loading));
  d.bookList.setAttribute("aria-busy", String(loading));
}
