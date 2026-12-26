// 阅读页 · 专注模式：隐藏两侧栏，只保留正文与必要控件
import { announce, dom } from "./store.js";
import { FOCUS_KEY } from "../shared/reader-config.js";

const toggleFocusButtons: HTMLElement[] = Array.from(
  document.querySelectorAll<HTMLElement>('[data-action="toggle-focus"]'),
);

function readFocus(): boolean {
  try {
    return localStorage.getItem(FOCUS_KEY) === "1";
  } catch {
    return false;
  }
}

function persistFocus(active: boolean): void {
  try {
    localStorage.setItem(FOCUS_KEY, active ? "1" : "0");
  } catch {
    // 无痕模式仅保留当次状态。
  }
}

function syncFocusButtons(active: boolean): void {
  for (const button of toggleFocusButtons) {
    button.setAttribute("aria-pressed", String(active));
  }
}

export function setFocus(active: boolean, silent = false): void {
  const was = dom.workspace.classList.contains("focus-mode");
  dom.workspace.classList.toggle("focus-mode", active);
  syncFocusButtons(active);
  persistFocus(active);
  if (!silent && was !== active) {
    announce(active ? "已进入专注阅读，两侧栏收起。" : "已退出专注阅读。");
  }
}

export function toggleFocus(): void {
  setFocus(!dom.workspace.classList.contains("focus-mode"));
}

export function restoreFocus(): void {
  const active = readFocus();
  dom.workspace.classList.toggle("focus-mode", active);
  syncFocusButtons(active);
}
