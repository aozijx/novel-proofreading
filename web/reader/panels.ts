// 阅读页 · 阅读设置、字号、专注模式与侧栏
import { dom, state, announce, SETTINGS_KEY, DEFAULT_SETTINGS, FONT_MIN, FONT_MAX, WIDTH_MIN, WIDTH_MAX } from "./store.js";
import type { ReaderSettings } from "../types.js";

const NUMERIC_SETTINGS = new Set<string>(["fontSize", "fontWeight", "lineHeight", "letterSpacing", "paragraphGap", "readingWidth"]);
const FOCUS_KEY = "proofread:reader-focus";

// 阅读字体栈：值来自 base.css 的 --font-* 变量，缺省回落宋体
const FONT_FAMILIES: Record<string, string> = {
  serif: "var(--font-serif)",
  kai: "var(--font-kai)",
  fangsong: "var(--font-fangsong)",
  sans: "var(--font-hei)",
  yahei: "var(--font-sans)",
  youyuan: "var(--font-youyuan)",
  dengxian: "var(--font-dengxian)",
  system: "var(--font-system)",
};

interface ReadingPreset {
  label: string;
  color: string;
  backgroundColor: string;
}

// 阅读配色预设：色值与高亮配色都定义在 styles/tokens.css，JS 只切 html 上的 data-reading-preset；
// theme 表示跟随站点主题（深浅色自动切换），自定义颜色走 preset=custom + data-reading-marks
const READING_PRESETS: Record<string, ReadingPreset> = {
  theme: { label: "跟随主题", color: "", backgroundColor: "" },
  paper: { label: "纸白", color: "#252a27", backgroundColor: "#fbfaf7" },
  sepia: { label: "羊皮", color: "#3b3226", backgroundColor: "#f4ecd8" },
  green: { label: "护眼", color: "#233024", backgroundColor: "#e6f0e0" },
  night: { label: "夜间", color: "#d8d6cf", backgroundColor: "#1c1f1e" },
};

const root = document.documentElement;

// 缓存 DOM 引用与已写入的 CSS 变量，避免每次交互重复查询和写入
const settingsPanel = dom.settingsPanel;
const settingInputs: (HTMLInputElement | HTMLSelectElement)[] = settingsPanel
  ? Array.from(settingsPanel.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]"))
  : [];
const outputMap = new Map<string, HTMLElement>();
if (settingsPanel) {
  for (const output of settingsPanel.querySelectorAll<HTMLElement>("[data-output]")) {
    if (output.dataset.output) outputMap.set(output.dataset.output, output);
  }
}
const presetButtons: HTMLButtonElement[] = settingsPanel
  ? Array.from(settingsPanel.querySelectorAll<HTMLButtonElement>("[data-preset]"))
  : [];
const toggleSettingsButtons: HTMLElement[] = Array.from(document.querySelectorAll<HTMLElement>('[data-action="toggle-settings"]'));
const toggleFocusButtons: HTMLElement[] = Array.from(document.querySelectorAll<HTMLElement>('[data-action="toggle-focus"]'));
const toggleTocButton = document.querySelector<HTMLElement>('[data-action="toggle-toc"]');
const toggleIssuesButton = document.querySelector<HTMLElement>('[data-action="toggle-issues"]');

const appliedVars = new Map<string, string>();
let appliedPreset = "";
let appliedMarks = "";

function parseColor(value?: string | null): number[] | null {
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

function isDarkColor(value?: string | null): boolean {
  const rgb = parseColor(value);
  if (!rgb) return false;
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4;
}

function resolvePresetName(settings: ReaderSettings): string {
  if (settings.preset === "custom" || READING_PRESETS[settings.preset]) return settings.preset;
  const color = settings.color || "";
  const background = settings.backgroundColor || "";
  for (const [name, preset] of Object.entries(READING_PRESETS)) {
    if (color === preset.color && background === preset.backgroundColor) return name;
  }
  return "custom";
}

function persistSettings(): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    // 无痕模式仅保留当次设置。
  }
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

function currentInk(): string {
  return getComputedStyle(root).getPropertyValue("--ink").trim() || "#252a27";
}

function currentBackground(): string {
  return getComputedStyle(root).getPropertyValue("--surface").trim() || "#fbfaf7";
}

function clampSettings(): void {
  const settings = state.settings;
  settings.fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(Number(settings.fontSize) || DEFAULT_SETTINGS.fontSize)));
  settings.fontWeight = Number(settings.fontWeight) || DEFAULT_SETTINGS.fontWeight;
  settings.lineHeight = Number(settings.lineHeight) || DEFAULT_SETTINGS.lineHeight;
  settings.letterSpacing = Number.isFinite(Number(settings.letterSpacing)) ? Number(settings.letterSpacing) : DEFAULT_SETTINGS.letterSpacing;
  settings.paragraphGap = Number(settings.paragraphGap) || DEFAULT_SETTINGS.paragraphGap;
  settings.readingWidth = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(Number(settings.readingWidth) || DEFAULT_SETTINGS.readingWidth)));
  if (settings.textAlign !== "left") settings.textAlign = DEFAULT_SETTINGS.textAlign;
}

function syncPresets(): void {
  const activeName = resolvePresetName(state.settings);
  for (const button of presetButtons) {
    if (!READING_PRESETS[button.dataset.preset || ""]) continue;
    button.setAttribute("aria-pressed", String(button.dataset.preset === activeName));
  }
}

function formatOutput(key: string, value: string | number): string {
  if (key === "letterSpacing") return `${value}em`;
  if (key === "readingWidth") return `${value} 字`;
  return String(value);
}

function syncOutput(key: string): void {
  const output = outputMap.get(key);
  if (output) output.textContent = formatOutput(key, state.settings[key] ?? "");
}

function syncSettingsControls(): void {
  if (!settingsPanel) return;
  const settings = state.settings;
  for (const input of settingInputs) {
    const key = input.dataset.setting;
    if (!key) continue;
    if (key === "color") input.value = settings.color || currentInk();
    else if (key === "backgroundColor") input.value = settings.backgroundColor || currentBackground();
    else input.value = String(settings[key] ?? DEFAULT_SETTINGS[key]);
  }
  for (const key of outputMap.keys()) syncOutput(key);
  syncPresets();
}

function setVar(name: string, value: string): void {
  if (appliedVars.get(name) === value) return;
  root.style.setProperty(name, value);
  appliedVars.set(name, value);
}

function removeVar(name: string): void {
  if (!appliedVars.has(name)) return;
  root.style.removeProperty(name);
  appliedVars.delete(name);
}

export function applyReaderSettings(): void {
  clampSettings();
  const settings = state.settings;
  const presetName = resolvePresetName(settings);
  const custom = presetName === "custom";

  const desired: Record<string, string> = {
    "--reader-font-size": `${settings.fontSize / 16}rem`,
    "--reader-font-family": FONT_FAMILIES[settings.fontFamily] || FONT_FAMILIES.serif,
    "--reader-font-weight": String(settings.fontWeight),
    "--reader-line-height": String(settings.lineHeight),
    "--reader-letter-spacing": `${settings.letterSpacing}em`,
    "--reader-paragraph-gap": `${settings.paragraphGap}em`,
    "--reader-measure": `${settings.readingWidth}em`,
    "--reader-text-align": settings.textAlign === "left" ? "left" : "justify",
  };
  // 预设配色的文字、背景与高亮全部由 tokens.css 提供；只有自定义颜色才写这两个内联变量
  if (custom) {
    if (settings.color) desired["--reader-ink"] = settings.color;
    if (settings.backgroundColor) desired["--reader-bg"] = settings.backgroundColor;
  }
  for (const [name, value] of Object.entries(desired)) setVar(name, value);
  if (!custom || !settings.color) removeVar("--reader-ink");
  if (!custom || !settings.backgroundColor) removeVar("--reader-bg");

  if (appliedPreset !== presetName) {
    root.dataset.readingPreset = presetName;
    appliedPreset = presetName;
  }
  const marks = custom
    ? (isDarkColor(settings.backgroundColor || currentBackground()) ? "dark" : "light")
    : "";
  if (appliedMarks !== marks) {
    if (marks) root.dataset.readingMarks = marks;
    else delete root.dataset.readingMarks;
    appliedMarks = marks;
  }
}

export function applyPreset(name?: string): void {
  if (!name) return;
  const preset = READING_PRESETS[name];
  if (!preset) return;
  state.settings.preset = name;
  state.settings.color = preset.color;
  state.settings.backgroundColor = preset.backgroundColor;
  persistSettings();
  applyReaderSettings();
  syncSettingsControls();
  announce(`阅读配色已切换为${preset.label}。`);
}

export function updateSetting(
  key: string | undefined,
  value: string | number,
  { persist = true, notify = true }: { persist?: boolean; notify?: boolean } = {},
): void {
  if (!key) return;
  if (!(key in DEFAULT_SETTINGS) || key === "preset") return;
  state.settings[key] = NUMERIC_SETTINGS.has(key) ? Number(value) : value;
  if (key === "color" || key === "backgroundColor") state.settings.preset = "custom";
  if (persist) persistSettings();
  applyReaderSettings();
  syncOutput(key);
  if (key === "color" || key === "backgroundColor") syncPresets();
  if (notify) announce("阅读设置已更新。");
}

export function resetSettings(): void {
  Object.assign(state.settings, DEFAULT_SETTINGS);
  persistSettings();
  applyReaderSettings();
  syncSettingsControls();
  announce("已恢复默认阅读设置。");
}

let settingsTrigger: HTMLElement | null = null;
let panelTrigger: HTMLElement | null = null;

// 排版设置占用右侧栏：打开后替换「随章校记」内容；窄屏时随纠错抽屉一起滑出
function setSettingsOpen(open: boolean, { restoreFocus = true }: { restoreFocus?: boolean } = {}): void {
  const panel = settingsPanel;
  if (!panel) return;
  const wasOpen = dom.workspace.classList.contains("settings-open");
  dom.workspace.classList.toggle("settings-open", open);
  panel.hidden = !open;
  if (dom.issuesView) dom.issuesView.hidden = open;
  for (const button of toggleSettingsButtons) {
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
        if (!panel.hidden) panel.querySelector<HTMLElement>("select, input, button")?.focus({ preventScroll: true });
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

export function toggleSettings(force?: boolean, trigger: HTMLElement | null = null): void {
  const open = force ?? !dom.workspace.classList.contains("settings-open");
  if (open && !dom.workspace.classList.contains("settings-open")) {
    settingsTrigger = trigger || (document.activeElement as HTMLElement | null);
  }
  setSettingsOpen(open);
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

export function closeSettings(options?: { restoreFocus?: boolean }): void {
  setSettingsOpen(false, options);
}

export function closePanels(): void {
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

export function togglePanel(name: "toc-open" | "issues-open", trigger: HTMLElement | null = null): void {
  const other = name === "toc-open" ? "issues-open" : "toc-open";
  const opening = !dom.workspace.classList.contains(name);
  // 切到目录/纠错时若排版设置占着右栏，先换回纠错视图（不回焦，焦点留在刚点的按钮上）
  if (dom.workspace.classList.contains("settings-open")) closeSettings({ restoreFocus: false });
  dom.workspace.classList.remove(other);
  dom.workspace.classList.toggle(name);
  if (opening) {
    panelTrigger = trigger || (document.activeElement as HTMLElement | null);
  } else {
    panelTrigger = null;
  }
  syncPanels();
}

export function syncPanels(): void {
  const tocOpen = dom.workspace.classList.contains("toc-open");
  const issuesOpen = dom.workspace.classList.contains("issues-open");
  const settingsOpen = dom.workspace.classList.contains("settings-open");
  toggleTocButton?.setAttribute("aria-expanded", String(tocOpen));
  toggleIssuesButton?.setAttribute("aria-expanded", String(issuesOpen));
  dom.backdrop.hidden = !tocOpen && !issuesOpen && !settingsOpen;
}

export function requestSensitive(eid?: string | null): void {
  state.pendingSensitive = eid || null;
  dom.sensitiveDialog.returnValue = "cancel";
  dom.sensitiveDialog.showModal();
}

document.addEventListener("input", (event) => {
  const input = (event.target as Element | null)?.closest<HTMLInputElement | HTMLSelectElement>("[data-setting]");
  if (!input) return;
  // 拖动滑块时只即时预览，不反复写 localStorage 或播报
  updateSetting(input.dataset.setting, input.value, { persist: false, notify: false });
});

document.addEventListener("change", (event) => {
  const input = (event.target as Element | null)?.closest<HTMLInputElement | HTMLSelectElement>("[data-setting]");
  if (!input) return;
  updateSetting(input.dataset.setting, input.value);
});

document.addEventListener("click", (event) => {
  const preset = (event.target as Element | null)?.closest<HTMLElement>("[data-preset]");
  if (!preset) return;
  applyPreset(preset.dataset.preset);
});

// 自定义配色且未指定背景色时，高亮按站点主题明暗取；主题切换后重算一次
document.addEventListener("themechange", () => {
  if (resolvePresetName(state.settings) === "custom") applyReaderSettings();
});
