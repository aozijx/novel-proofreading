// 阅读视图 · 专注模式：收起共享目录与纠错侧栏，只保留正文与必要控件
import { workspaceDom } from "../../app/workspace/dom.js";
import { announce } from "../../app/workspace/status.js";
import { FOCUS_KEY } from "../../shared/reader-config.js";

function focusButtons(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-action="toggle-focus"]'));
}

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
  for (const button of focusButtons()) button.setAttribute("aria-pressed", String(active));
}

export function isFocusMode(): boolean {
  return workspaceDom().workspace.classList.contains("focus-mode");
}

function setFocus(active: boolean, silent = false): void {
  const workspace = workspaceDom().workspace;
  const was = workspace.classList.contains("focus-mode");
  workspace.classList.toggle("focus-mode", active);
  syncFocusButtons(active);
  persistFocus(active);
  if (!silent && was !== active) {
    announce(active ? "已进入专注阅读，两侧栏收起。" : "已退出专注阅读。");
  }
}

export function toggleFocus(): void {
  setFocus(!isFocusMode());
}

export function restoreFocus(): void {
  const active = readFocus();
  workspaceDom().workspace.classList.toggle("focus-mode", active);
  syncFocusButtons(active);
}
