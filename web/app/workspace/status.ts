// 共享壳层状态反馈：读屏播报与加载态标记
import { workspaceDom } from "./dom.js";

export function announce(message: string): void {
  workspaceDom().status.textContent = message;
}

export function setLoading(loading: boolean): void {
  const d = workspaceDom();
  d.workspace.setAttribute("aria-busy", String(loading));
  d.bookList.setAttribute("aria-busy", String(loading));
}
