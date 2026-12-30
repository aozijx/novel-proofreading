// 壳层抽屉与弹窗：窄屏目录抽屉、共享遮罩与敏感确认弹窗入口
import { FOCUSABLE_SELECTOR } from "../../shared/dom.js";
import { setPendingSensitive } from "../store.js";
import { workspaceDom } from "./dom.js";

let tocTrigger: HTMLElement | null = null;

function isTocOpen(): boolean {
  return workspaceDom().workspace.classList.contains("toc-open");
}

function tocIsDrawer(): boolean {
  return window.matchMedia("(max-width: 48rem)").matches;
}

function syncTocState(): void {
  const d = workspaceDom();
  d.tocToggle.setAttribute("aria-expanded", String(isTocOpen()));
  syncBackdrop();
}

function openToc(trigger: HTMLElement | null): void {
  const d = workspaceDom();
  d.workspace.classList.add("toc-open");
  tocTrigger = trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  syncTocState();
  if (tocIsDrawer()) {
    requestAnimationFrame(() => {
      if (isTocOpen()) d.tocPanel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus({ preventScroll: true });
    });
  }
}

export function closeToc({ returnFocus = true }: { returnFocus?: boolean } = {}): void {
  const d = workspaceDom();
  if (!isTocOpen()) {
    syncTocState();
    return;
  }
  d.workspace.classList.remove("toc-open");
  const trigger = tocTrigger;
  tocTrigger = null;
  syncTocState();
  if (returnFocus && trigger && document.contains(trigger)) trigger.focus({ preventScroll: true });
}

export function toggleToc(trigger: HTMLElement | null = null): void {
  if (isTocOpen()) closeToc({ returnFocus: false });
  else openToc(trigger);
}

export function syncBackdrop(): void {
  const d = workspaceDom();
  const anyOpen = isTocOpen()
    || d.workspace.classList.contains("issues-open")
    || d.workspace.classList.contains("settings-open");
  d.backdrop.hidden = !anyOpen;
}

export function openSensitiveDialog(eid: string | null): void {
  setPendingSensitive(eid);
  const dialog = workspaceDom().sensitiveDialog;
  dialog.returnValue = "cancel";
  dialog.showModal();
}
