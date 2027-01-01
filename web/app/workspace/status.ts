// 状态反馈：忙碌标记挂在当前工作区
import { currentWorkspaceDom } from "./dom.js";

export function setLoading(loading: boolean): void {
  const d = currentWorkspaceDom();
  if (!d) return;
  d.workspace.setAttribute("aria-busy", String(loading));
  d.bookList.setAttribute("aria-busy", String(loading));
}
