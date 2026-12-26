// 阅读页 · 阅读设置、字号、专注模式与侧栏
import { dom, state, announce, SETTINGS_KEY, DEFAULT_SETTINGS, FONT_MIN, FONT_MAX } from "./store.js";

const NUMERIC_SETTINGS = new Set(["fontSize", "fontWeight", "lineHeight", "letterSpacing", "paragraphGap"]);
const FOCUS_KEY = "proofread:reader-focus";

function persistSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    // 无痕模式仅保留当次设置。
  }
}

function readFocus() {
  try {
    return localStorage.getItem(FOCUS_KEY) === "1";
  } catch {
    return false;
  }
}

function persistFocus(active) {
  try {
    localStorage.setItem(FOCUS_KEY, active ? "1" : "0");
  } catch {
    // 无痕模式仅保留当次状态。
  }
}

function currentInk() {
  return getComputedStyle(document.documentElement).getPropertyValue("--ink").trim() || "#252a27";
}

function currentBackground() {
  return getComputedStyle(document.documentElement).getPropertyValue("--surface").trim() || "#fbfaf7";
}

function clampSettings() {
  const settings = state.settings;
  settings.fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(Number(settings.fontSize) || DEFAULT_SETTINGS.fontSize)));
  settings.fontWeight = Number(settings.fontWeight) || DEFAULT_SETTINGS.fontWeight;
  settings.lineHeight = Number(settings.lineHeight) || DEFAULT_SETTINGS.lineHeight;
  settings.letterSpacing = Number.isFinite(Number(settings.letterSpacing)) ? Number(settings.letterSpacing) : DEFAULT_SETTINGS.letterSpacing;
  settings.paragraphGap = Number(settings.paragraphGap) || DEFAULT_SETTINGS.paragraphGap;
}

function syncSettingsControls() {
  const panel = dom.settingsPanel;
  if (!panel) return;
  const settings = state.settings;
  for (const input of panel.querySelectorAll("[data-setting]")) {
    const key = input.dataset.setting;
    if (key === "color") {
      input.value = settings.color || currentInk();
    } else if (key === "backgroundColor") {
      input.value = settings.backgroundColor || currentBackground();
    } else {
      input.value = String(settings[key] ?? DEFAULT_SETTINGS[key]);
    }
  }
  for (const output of panel.querySelectorAll("[data-output]")) {
    const key = output.dataset.output;
    output.textContent = key === "letterSpacing" ? `${settings[key]}em` : String(settings[key]);
  }
}

export function applyReaderSettings() {
  clampSettings();
  const settings = state.settings;
  const root = document.documentElement;
  root.style.setProperty("--reader-font-size", `${settings.fontSize / 16}rem`);
  root.style.setProperty("--reader-font-family", settings.fontFamily === "sans" ? "var(--font-sans)" : "var(--font-serif)");
  root.style.setProperty("--reader-font-weight", String(settings.fontWeight));
  root.style.setProperty("--reader-line-height", String(settings.lineHeight));
  root.style.setProperty("--reader-letter-spacing", `${settings.letterSpacing}em`);
  root.style.setProperty("--reader-paragraph-gap", `${settings.paragraphGap}em`);
  root.style.setProperty("--reader-ink", settings.color || "var(--ink)");
  root.style.setProperty("--reader-bg", settings.backgroundColor || "var(--surface)");
  syncSettingsControls();
}

export function updateSetting(key, value) {
  if (!(key in DEFAULT_SETTINGS)) return;
  state.settings[key] = NUMERIC_SETTINGS.has(key) ? Number(value) : value;
  persistSettings();
  applyReaderSettings();
  announce("阅读设置已更新。");
}

export function resetSettings() {
  Object.assign(state.settings, DEFAULT_SETTINGS);
  persistSettings();
  applyReaderSettings();
  announce("已恢复默认阅读设置。");
}

let settingsTrigger = null;
let panelTrigger = null;

export function toggleSettings(force, trigger = null) {
  const panel = dom.settingsPanel;
  if (!panel) return;
  const open = force ?? !panel.classList.contains("open");
  if (open) settingsTrigger = trigger || document.activeElement;
  panel.classList.toggle("open", open);
  panel.setAttribute("aria-hidden", String(!open));
  dom.workspace.classList.toggle("settings-open", open);
  for (const button of document.querySelectorAll('[data-action="toggle-settings"]')) {
    button.setAttribute("aria-expanded", String(open));
  }
  if (open) {
    syncSettingsControls();
    // 面板打开后焦点进面板（下一帧等可见性生效）；关闭后回到触发按钮（无障碍：键盘不丢位置）
    requestAnimationFrame(() => {
      if (panel.classList.contains("open")) panel.querySelector("select, input, button")?.focus({ preventScroll: true });
    });
  } else {
    const target = settingsTrigger;
    settingsTrigger = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  }
}

function syncFocusButtons(active) {
  for (const button of document.querySelectorAll('[data-action="toggle-focus"]')) {
    button.setAttribute("aria-pressed", String(active));
  }
}

export function setFocus(active, silent = false) {
  const was = dom.workspace.classList.contains("focus-mode");
  dom.workspace.classList.toggle("focus-mode", active);
  syncFocusButtons(active);
  persistFocus(active);
  if (!silent && was !== active) {
    announce(active ? "已进入专注阅读，两侧栏收起。" : "已退出专注阅读。");
  }
}

export function toggleFocus() {
  setFocus(!dom.workspace.classList.contains("focus-mode"));
}

export function restoreFocus() {
  const active = readFocus();
  dom.workspace.classList.toggle("focus-mode", active);
  syncFocusButtons(active);
}

export function closeSettings() {
  toggleSettings(false);
}

export function closePanels() {
  const wasOpen = dom.workspace.classList.contains("toc-open") || dom.workspace.classList.contains("issues-open");
  dom.workspace.classList.remove("toc-open", "issues-open");
  syncPanels();
  if (wasOpen) {
    const target = panelTrigger;
    panelTrigger = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  }
  closeSettings();
}

export function togglePanel(name, trigger = null) {
  const other = name === "toc-open" ? "issues-open" : "toc-open";
  const opening = !dom.workspace.classList.contains(name);
  dom.workspace.classList.remove(other);
  dom.workspace.classList.toggle(name);
  if (opening) {
    panelTrigger = trigger || document.activeElement;
    setFocus(false, true);
  } else {
    panelTrigger = null;
  }
  syncPanels();
}

export function syncPanels() {
  const tocOpen = dom.workspace.classList.contains("toc-open");
  const issuesOpen = dom.workspace.classList.contains("issues-open");
  document.querySelector('[data-action="toggle-toc"]')?.setAttribute("aria-expanded", String(tocOpen));
  document.querySelector('[data-action="toggle-issues"]')?.setAttribute("aria-expanded", String(issuesOpen));
  dom.backdrop.hidden = !tocOpen && !issuesOpen;
}

export function requestSensitive(eid) {
  state.pendingSensitive = eid;
  dom.sensitiveDialog.returnValue = "cancel";
  dom.sensitiveDialog.showModal();
}

document.addEventListener("input", (event) => {
  const input = event.target.closest?.("[data-setting]");
  if (!input) return;
  updateSetting(input.dataset.setting, input.value);
});

// 点击面板外任意处收起排版面板（不抢焦点：焦点由 closeSettings 交回触发按钮）
document.addEventListener("pointerdown", (event) => {
  if (!dom.settingsPanel?.classList.contains("open")) return;
  const target = event.target;
  if (dom.settingsPanel.contains(target)) return;
  if (target.closest?.('[data-action="toggle-settings"]')) return;
  closeSettings();
});
