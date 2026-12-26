// 阅读页 · 设置的界面层：把 state.settings 应用到 CSS 变量与控件，并处理排版控件交互
import { announce, dom, state } from "./store.js";
import {
  DEFAULT_SETTINGS,
  FONT_FAMILIES,
  READING_PRESETS,
  isFontFamilyKey,
  isPresetKey,
} from "../shared/reader-config.js";
import { clampSettings, persistSettings } from "./settings-model.js";
import type { ReaderSettings, ReadingPresetName } from "../types.js";

const NUMERIC_SETTINGS = new Set<keyof ReaderSettings>([
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "paragraphGap",
  "readingWidth",
]);
const SETTING_KEYS = new Set<string>(Object.keys(DEFAULT_SETTINGS));

function isSettingKey(key: string): key is keyof ReaderSettings {
  return SETTING_KEYS.has(key);
}

const root = document.documentElement;
// 缓存 DOM 引用与已写入的 CSS 变量，避免每次交互重复查询和写入
const settingsPanel = dom.settingsPanel;
const settingInputs: (HTMLInputElement | HTMLSelectElement)[] = Array.from(
  settingsPanel.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]"),
);
const outputMap = new Map<string, HTMLElement>();
for (const output of settingsPanel.querySelectorAll<HTMLElement>("[data-output]")) {
  if (output.dataset.output) outputMap.set(output.dataset.output, output);
}
const presetButtons: HTMLButtonElement[] = Array.from(
  settingsPanel.querySelectorAll<HTMLButtonElement>("[data-preset]"),
);

const appliedVars = new Map<string, string>();
let appliedPreset = "";
let appliedMarks = "";

function parseColor(value?: string | null): number[] | null {
  const text = String(value || "").trim();
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  const hexBody = hex?.[1];
  if (hexBody) {
    const raw = hexBody.length === 3 ? hexBody.replace(/./g, (c) => c + c) : hexBody;
    return [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16));
  }
  const rgb = text.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (rgb) return [Number(rgb[1] ?? 0), Number(rgb[2] ?? 0), Number(rgb[3] ?? 0)];
  return null;
}

function isDarkColor(value?: string | null): boolean {
  const rgb = parseColor(value);
  if (!rgb) return false;
  const luminance = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (luminance[0] ?? 0) + 0.7152 * (luminance[1] ?? 0) + 0.0722 * (luminance[2] ?? 0) < 0.4;
}

function resolvePresetName(settings: ReaderSettings): ReadingPresetName {
  if (settings.preset === "custom" || isPresetKey(settings.preset)) return settings.preset;
  const color = settings.color || "";
  const background = settings.backgroundColor || "";
  for (const [name, preset] of Object.entries(READING_PRESETS)) {
    if (color === preset.color && background === preset.backgroundColor) return name as ReadingPresetName;
  }
  return "custom";
}

function currentInk(): string {
  return getComputedStyle(root).getPropertyValue("--ink").trim() || "#252a27";
}

function currentBackground(): string {
  return getComputedStyle(root).getPropertyValue("--surface").trim() || "#fbfaf7";
}

function syncPresets(): void {
  const activeName = resolvePresetName(state.settings);
  for (const button of presetButtons) {
    if (!isPresetKey(button.dataset.preset || "")) continue;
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
  if (!output) return;
  const value = isSettingKey(key) ? state.settings[key] : "";
  output.textContent = formatOutput(key, value);
}

export function syncSettingsControls(): void {
  const settings = state.settings;
  for (const input of settingInputs) {
    const key = input.dataset.setting;
    if (!key) continue;
    if (key === "color") input.value = settings.color || currentInk();
    else if (key === "backgroundColor") input.value = settings.backgroundColor || currentBackground();
    else if (isSettingKey(key)) input.value = String(settings[key] ?? DEFAULT_SETTINGS[key]);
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
  clampSettings(state.settings);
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

function assignSetting(key: keyof ReaderSettings, raw: string | number): void {
  const settings = state.settings;
  if (key === "fontFamily") {
    const value = String(raw);
    if (isFontFamilyKey(value)) settings.fontFamily = value;
  } else if (key === "textAlign") {
    settings.textAlign = raw === "left" ? "left" : "justify";
  } else if (key === "color" || key === "backgroundColor") {
    settings[key] = String(raw);
  } else if (key !== "preset" && NUMERIC_SETTINGS.has(key)) {
    const numeric = Number(raw);
    if (Number.isFinite(numeric)) settings[key] = numeric;
  }
}

export function applyPreset(name?: string): void {
  if (!name || !isPresetKey(name)) return;
  const preset = READING_PRESETS[name];
  state.settings.preset = name;
  state.settings.color = preset.color;
  state.settings.backgroundColor = preset.backgroundColor;
  persistSettings(state.settings);
  applyReaderSettings();
  syncSettingsControls();
  announce(`阅读配色已切换为${preset.label}。`);
}

export function updateSetting(
  key: string | undefined,
  value: string | number,
  { persist = true, notify = true }: { persist?: boolean; notify?: boolean } = {},
): void {
  if (!key || key === "preset" || !isSettingKey(key)) return;
  assignSetting(key, value);
  if (key === "color" || key === "backgroundColor") state.settings.preset = "custom";
  if (persist) persistSettings(state.settings);
  applyReaderSettings();
  syncOutput(key);
  if (key === "color" || key === "backgroundColor") syncPresets();
  if (notify) announce("阅读设置已更新。");
}

export function resetSettings(): void {
  Object.assign(state.settings, DEFAULT_SETTINGS);
  persistSettings(state.settings);
  applyReaderSettings();
  syncSettingsControls();
  announce("已恢复默认阅读设置。");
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
