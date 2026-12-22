// 阅读页 · 字号、移动端侧栏与敏感确认
import { dom, state, announce, FONT_KEY, FONT_MIN, FONT_MAX } from "./store.js";

export function applyFontSize() {
  document.documentElement.style.setProperty("--reader-font-size", `${state.fontSize / 16}rem`);
  dom.fontSizeValue.textContent = String(state.fontSize);
  document.querySelector('[data-action="font-decrease"]').disabled = state.fontSize <= FONT_MIN;
  document.querySelector('[data-action="font-increase"]').disabled = state.fontSize >= FONT_MAX;
}

export function changeFontSize(delta) {
  state.fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, state.fontSize + delta));
  try {
    localStorage.setItem(FONT_KEY, String(state.fontSize));
  } catch {
    // 无痕模式下仅保留当次设置。
  }
  applyFontSize();
  announce(`正文字号 ${state.fontSize}。`);
}

export function closePanels() {
  dom.workspace.classList.remove("toc-open", "issues-open");
  syncPanels();
}

export function togglePanel(name) {
  const other = name === "toc-open" ? "issues-open" : "toc-open";
  dom.workspace.classList.remove(other);
  dom.workspace.classList.toggle(name);
  syncPanels();
}

export function syncPanels() {
  const tocOpen = dom.workspace.classList.contains("toc-open");
  const issuesOpen = dom.workspace.classList.contains("issues-open");
  document.querySelector('[data-action="toggle-toc"]').setAttribute("aria-expanded", String(tocOpen));
  document.querySelector('[data-action="toggle-issues"]').setAttribute("aria-expanded", String(issuesOpen));
  dom.backdrop.hidden = !tocOpen && !issuesOpen;
}

export function requestSensitive(eid) {
  state.pendingSensitive = eid;
  dom.sensitiveDialog.returnValue = "cancel";
  dom.sensitiveDialog.showModal();
}
