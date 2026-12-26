// 阅读页 · 阅读设置、字号、专注模式与侧栏
import { dom, state, announce, SETTINGS_KEY, DEFAULT_SETTINGS, FONT_MIN, FONT_MAX, WIDTH_MIN, WIDTH_MAX } from "./store.js";

const NUMERIC_SETTINGS = new Set(["fontSize", "fontWeight", "lineHeight", "letterSpacing", "paragraphGap", "readingWidth"]);
const FOCUS_KEY = "proofread:reader-focus";

// 阅读字体栈：值来自 base.css 的 --font-* 变量，缺省回落宋体
const FONT_FAMILIES = {
  serif: "var(--font-serif)",
  kai: "var(--font-kai)",
  fangsong: "var(--font-fangsong)",
  sans: "var(--font-hei)",
  yahei: "var(--font-sans)",
  youyuan: "var(--font-youyuan)",
  dengxian: "var(--font-dengxian)",
  system: "var(--font-system)",
};

// 正文高亮（错字标记）配色：浅底/深底各一套，换阅读底色时标记跟着走，避免字与底色撞在一起看不清
const LIGHT_MARKS = Object.freeze({
  markBg: "#efd2c4",
  markLine: "#dfb9ae",
  markActive: "#963f33",
  markHover: "#f3e5df",
  sensitiveBg: "#f7f2ec",
  sensitiveInk: "#666b63",
});
const DARK_MARKS = Object.freeze({
  markBg: "#4a3329",
  markLine: "#7d5a4a",
  markActive: "#d3a76b",
  markHover: "#5a3f33",
  sensitiveBg: "#2a2620",
  sensitiveInk: "#a8a49a",
});
const MARK_PROPS = {
  markBg: "--reader-mark-bg",
  markLine: "--reader-mark-line",
  markActive: "--reader-mark-active",
  markHover: "--reader-mark-hover",
  sensitiveBg: "--reader-sensitive-bg",
  sensitiveInk: "--reader-sensitive-ink",
};

// 阅读配色预设：色值对齐 tokens.css 的纸面/墨色；theme 表示跟随站点主题（深浅色自动切换），marks 为 null 时沿用主题变量
const READING_PRESETS = {
  theme: { label: "跟随主题", color: "", backgroundColor: "", marks: null },
  paper: { label: "纸白", color: "#252a27", backgroundColor: "#fbfaf7", marks: LIGHT_MARKS },
  sepia: {
    label: "羊皮",
    color: "#3b3226",
    backgroundColor: "#f4ecd8",
    marks: { ...LIGHT_MARKS, markBg: "#e6cfa8", markLine: "#c9a97a", markActive: "#8a5b20", markHover: "#eedcbc", sensitiveBg: "#efe5d0", sensitiveInk: "#6b5d49" },
  },
  green: {
    label: "护眼",
    color: "#233024",
    backgroundColor: "#e6f0e0",
    marks: { ...LIGHT_MARKS, markBg: "#cfe2c4", markLine: "#a3c093", markActive: "#3d6854", markHover: "#d9ead0", sensitiveBg: "#dfead8", sensitiveInk: "#56604f" },
  },
  night: { label: "夜间", color: "#d8d6cf", backgroundColor: "#1c1f1e", marks: DARK_MARKS },
};

function parseColor(value) {
  const text = String(value || "").trim();
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const raw = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    return [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16));
  }
  const rgb = text.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function isDarkColor(value) {
  const rgb = parseColor(value);
  if (!rgb) return false;
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4;
}

function marksFor(settings) {
  const matched = Object.values(READING_PRESETS).find((preset) => (settings.color || "") === preset.color && (settings.backgroundColor || "") === preset.backgroundColor);
  if (matched) return matched.marks;
  // 自定义颜色：按背景明暗挑一套标记色，保证高亮里的字仍看得清
  return isDarkColor(settings.backgroundColor || currentBackground()) ? DARK_MARKS : LIGHT_MARKS;
}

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
  root.style.setProperty("--reader-font-family", FONT_FAMILIES[settings.fontFamily] || FONT_FAMILIES.serif);
  root.style.setProperty("--reader-font-weight", String(settings.fontWeight));
  root.style.setProperty("--reader-line-height", String(settings.lineHeight));
  root.style.setProperty("--reader-letter-spacing", `${settings.letterSpacing}em`);
  root.style.setProperty("--reader-paragraph-gap", `${settings.paragraphGap}em`);
  root.style.setProperty("--reader-measure", `${settings.readingWidth}em`);
  root.style.setProperty("--reader-text-align", settings.textAlign === "left" ? "left" : "justify");
  root.style.setProperty("--reader-ink", settings.color || "var(--ink)");
  root.style.setProperty("--reader-bg", settings.backgroundColor || "var(--surface)");
  const marks = marksFor(settings);
  for (const [key, prop] of Object.entries(MARK_PROPS)) {
    if (marks) root.style.setProperty(prop, marks[key]);
    else root.style.removeProperty(prop);
  }
  syncSettingsControls();
}

export function applyPreset(name) {
  const preset = READING_PRESETS[name];
  if (!preset) return;
  state.settings.color = preset.color;
  state.settings.backgroundColor = preset.backgroundColor;
  persistSettings();
  applyReaderSettings();
  announce(`阅读配色已切换为${preset.label}。`);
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
