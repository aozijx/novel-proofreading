// 阅读页 · 阅读设置、字号、专注模式与侧栏
import { dom, state, announce, SETTINGS_KEY, DEFAULT_SETTINGS, FONT_MIN, FONT_MAX } from "./store.js";
import { getTheme, setTheme } from "../shared/theme.js";

const NUMERIC_SETTINGS = new Set(["fontSize", "fontWeight", "lineHeight", "letterSpacing", "paragraphGap"]);

function persistSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    // 无痕模式仅保留当次设置。
  }
}

function currentInk() {
  return getComputedStyle(document.documentElement).getPropertyValue("--ink").trim() || "#252a27";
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
    if (key === "theme") {
      input.value = getTheme();
    } else if (key === "color") {
      input.value = settings.color || currentInk();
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
  dom.fontSizeValue.textContent = String(settings.fontSize);
  for (const button of document.querySelectorAll('[data-action="font-decrease"]')) {
    button.disabled = settings.fontSize <= FONT_MIN;
  }
  for (const button of document.querySelectorAll('[data-action="font-increase"]')) {
    button.disabled = settings.fontSize >= FONT_MAX;
  }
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

export function changeFontSize(delta) {
  state.settings.fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, state.settings.fontSize + delta));
  persistSettings();
  applyReaderSettings();
  announce(`正文字号 ${state.settings.fontSize}。`);
}

export function toggleSettings(force) {
  const panel = dom.settingsPanel;
  if (!panel) return;
  const open = force ?? !panel.classList.contains("open");
  panel.classList.toggle("open", open);
  panel.setAttribute("aria-hidden", String(!open));
  for (const button of document.querySelectorAll('[data-action="toggle-settings"]')) {
    button.setAttribute("aria-expanded", String(open));
  }
  if (open) syncSettingsControls();
}

function syncFocusButtons(active) {
  for (const button of document.querySelectorAll('[data-action="toggle-focus"]')) {
    button.setAttribute("aria-pressed", String(active));
    button.textContent = active ? "退出专注" : "专注";
  }
}

export function setFocus(active, silent = false) {
  const was = dom.workspace.classList.contains("focus-mode");
  dom.workspace.classList.toggle("focus-mode", active);
  syncFocusButtons(active);
  if (!silent && was !== active) {
    announce(active ? "已进入专注阅读，两侧栏收起。" : "已退出专注阅读。");
  }
}

export function toggleFocus() {
  setFocus(!dom.workspace.classList.contains("focus-mode"));
}

export function closeSettings() {
  toggleSettings(false);
}

export function closePanels() {
  dom.workspace.classList.remove("toc-open", "issues-open");
  syncPanels();
}

export function togglePanel(name) {
  const other = name === "toc-open" ? "issues-open" : "toc-open";
  const opening = !dom.workspace.classList.contains(name);
  dom.workspace.classList.remove(other);
  dom.workspace.classList.toggle(name);
  if (opening) setFocus(false, true);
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

document.addEventListener("themechange", syncSettingsControls);
document.addEventListener("input", (event) => {
  const input = event.target.closest?.("[data-setting]");
  if (!input) return;
  if (input.dataset.setting === "theme") {
    setTheme(input.value);
  } else {
    updateSetting(input.dataset.setting, input.value);
  }
});
