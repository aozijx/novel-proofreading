// 应用外壳：只放跨页面共用的节点（页面容器、播报、敏感确认），不含任何书目内容
import { requireElements } from "../shared/dom.js";
import type { SensitiveGateElement } from "../types.js";

export interface ShellDom {
  skipLink: HTMLAnchorElement;
  pageRoot: HTMLElement;
  sensitiveDialog: SensitiveGateElement;
  status: HTMLElement;
}

let dom: ShellDom | null = null;

export function initShell(): ShellDom {
  dom = requireElements<ShellDom>({
    skipLink: "#skip-link",
    pageRoot: "#page-root",
    sensitiveDialog: "#sensitive-dialog",
    status: "#app-status",
  });
  return dom;
}

export function shellDom(): ShellDom {
  if (!dom) throw new Error("应用外壳尚未初始化");
  return dom;
}
