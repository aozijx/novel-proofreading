// 阅读页 · 阅读设置、字号、专注模式与侧栏
import { dom, state, announce, SETTINGS_KEY, DEFAULT_SETTINGS, FONT_MIN, FONT_MAX, WIDTH_MIN, WIDTH_MAX } from "./store.js";

const NUMERIC_SETTINGS = new Set(["fontSize", "fontWeight", "lineHeight", "letterSpacing", "paragraphGap", "readingWidth"]);
const FOCUS_KEY = "proofread:reader-focus";

// 阅读配色预设：色值对齐 tokens.css 的纸面/墨色；theme 表示跟随站点主题（深浅色自动切换）
const READING_PRESETS = {
  theme: { color: "", backgroundColor: "" },
  paper: { color: "#252a27", backgroundColor: "#fbfaf7" },
  sepia: { color: "#3b3226", backgroundColor: "#f4ecd8" },
  green: { color: "#233024", backgroundColor: "#e6f0e0" },
  night: { color: "#d8d6cf", backgroundColor: "#1c1f1e" },
};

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
  settings.readingWidth = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(Number(settings.readingWidth) || DEFAULT_SETTINGS.readingWidth)));
  if (settings.textAlign !== "left") settings.textAlign = DEFAULT_SETTINGS.textAlign;
}

function syncPresets() {
  const panel = dom.settingsPanel;
  if (!panel) return;
  const settings = state.settings;
  for (const button of panel.querySelectorAll("[data-preset]")) {
    const preset = READING_PRESETS[button.dataset.preset];
    if (!preset) continue;
    const active = (settings.color || "") === preset.color && (settings.backgroundColor || "") === preset.backgroundColor;
    button.setAttribute("aria-pressed", String(active));
  }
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
    if (key === "letterSpacing") output.textContent = `${settings[key]}em`;
    else if (key === "readingWidth") output.textContent = `${settings[key]} 字`;
    else output.textContent = String(settings[key]);
  }
  syncPresets();
}

export function applyReaderSettings() {
  clampSettings();
  const settings = state.settings;
  const root = document.documentElement;
  root.style.setProperty("--reader-font-size", `${settings.fontSize / 16}rem`);
  root.style.setProperty("--reader-font-family", settings.fontFamily === "sans" ? "var(--font-sans)" : settings.fontFamily === "kai" ? "var(--font-kai)" : "var(--font-serif)");
  root.style.setProperty("--reader-font-weight", String(settings.fontWeight));
  root.style.setProperty("--reader-line-height", String(settings.lineHeight));
  root.style.setProperty("--reader-letter-spacing", `${settings.letterSpacing}em`);
  root.style.setProperty("--reader-paragraph-gap", `${settings.paragraphGap}em`);
  root.style.setProperty("--reader-measure", `${settings.readingWidth}em`);
  root.style.setProperty("--reader-text-align", settings.textAlign === "left" ? "left" : "justify");
  root.style.setProperty("--reader-ink", settings.color || "var(--ink)");
  root.style.setProperty("--reader-bg", settings.backgroundColor || "var(--surface)");
  syncSettingsControls();
}

export function applyPreset(name) {
  const preset = READING_PRESETS[name];
  if (!preset) return;
  state.settings.color = preset.color;
  state.settings.backgroundColor = preset.backgroundColor;
  persistSettings();
  applyReaderSettings();
  announce(`阅读配色已切换为${name === "theme" ? "跟随主题" : name === "paper" ? "纸白" : name === "sepia" ? "羊皮" : name === "green" ? "护眼" : "夜间"}。`);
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

// 排版设置占用右侧栏：打开后替换「随章校记」内容；窄屏时随纠错抽屉一起滑出
function setSettingsOpen(open, { restoreFocus = true } = {}) {
  const panel = dom.settingsPanel;
  if (!panel) return;
  const wasOpen = dom.workspace.classList.contains("settings-open");
  dom.workspace.classList.toggle("settings-open", open);
  panel.hidden = !open;
  if (dom.issuesView) dom.issuesView.hidden = open;
  for (const button of document.querySelectorAll('[data-action="toggle-settings"]')) {
    button.setAttribute("aria-expanded", String(open));
  }
  syncPanels();
  if (open) {
    if (!wasOpen) {
      dom.workspace.classList.remove("toc-open", "issues-open");
      // 专注模式下不退出专注：只让右栏滑出（CSS 的 focus-mode.settings-open 只展开这一栏）
      syncPanels();
      syncSettingsControls();
      // 打开后焦点进面板（下一帧等显示生效）；关闭后回到触发按钮（无障碍：键盘不丢位置）
      requestAnimationFrame(() => {
        if (!panel.hidden) panel.querySelector("select, input, button")?.focus({ preventScroll: true });
      });
    }
  } else if (restoreFocus && wasOpen) {
    const target = settingsTrigger;
    settingsTrigger = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  } else {
    settingsTrigger = null;
  }
}

export function toggleSettings(force, trigger = null) {
  const open = force ?? !dom.workspace.classList.contains("settings-open");
  if (open && !dom.workspace.classList.contains("settings-open")) {
    settingsTrigger = trigger || document.activeElement;
  }
  setSettingsOpen(open);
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

export function closeSettings(options) {
  setSettingsOpen(false, options);
}

export function closePanels() {
  const wasOpen = dom.workspace.classList.contains("toc-open") || dom.workspace.classList.contains("issues-open");
  const settingsWasOpen = dom.workspace.classList.contains("settings-open");
  dom.workspace.classList.remove("toc-open", "issues-open");
  if (settingsWasOpen) closeSettings();
  syncPanels();
  if (wasOpen) {
    const target = panelTrigger;
    panelTrigger = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  }
}

export function togglePanel(name, trigger = null) {
  const other = name === "toc-open" ? "issues-open" : "toc-open";
  const opening = !dom.workspace.classList.contains(name);
  // 切到目录/纠错时若排版设置占着右栏，先换回纠错视图（不回焦，焦点留在刚点的按钮上）
  if (dom.workspace.classList.contains("settings-open")) closeSettings({ restoreFocus: false });
  dom.workspace.classList.remove(other);
  dom.workspace.classList.toggle(name);
  if (opening) {
    panelTrigger = trigger || document.activeElement;
  } else {
    panelTrigger = null;
  }
  syncPanels();
}

export function syncPanels() {
  const tocOpen = dom.workspace.classList.contains("toc-open");
  const issuesOpen = dom.workspace.classList.contains("issues-open");
  const settingsOpen = dom.workspace.classList.contains("settings-open");
  document.querySelector('[data-action="toggle-toc"]')?.setAttribute("aria-expanded", String(tocOpen));
  document.querySelector('[data-action="toggle-issues"]')?.setAttribute("aria-expanded", String(issuesOpen));
  dom.backdrop.hidden = !tocOpen && !issuesOpen && !settingsOpen;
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

document.addEventListener("click", (event) => {
  const preset = event.target.closest?.("[data-preset]");
  if (!preset) return;
  applyPreset(preset.dataset.preset);
});
