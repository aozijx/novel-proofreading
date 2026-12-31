// 阅读视图 · 排版设置的界面层：把设置写到 CSS 变量与控件，并处理排版控件交互
import { announce } from "../../app/workspace/status.js";
import {
  DEFAULT_SETTINGS,
  FONT_FAMILIES,
  READING_PRESETS,
  isPresetKey,
} from "../../shared/reader-config.js";
import {
  applySetting,
  clampSettings,
  isEditableSettingKey,
  persistSettings,
} from "./settings-model.js";
import { renderSettingControls } from "./settings-controls.js";
import type { ReaderSettings, ReadingPresetName } from "../../types.js";

export interface SettingsView {
  apply(): void;
  syncControls(): void;
  reset(): void;
}

export function createSettingsView(body: HTMLElement, settings: ReaderSettings, signal: AbortSignal): SettingsView {
  // 控件渲染进 #reader-settings-body，面板表头与其内边距容器保持不变；之后再统一收集输入与输出节点
  renderSettingControls(body);
  const root = document.documentElement;
  const settingInputs = Array.from(body.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]"));
  const outputMap = new Map<string, HTMLElement>();
  for (const output of body.querySelectorAll<HTMLElement>("[data-output]")) {
    if (output.dataset.output) outputMap.set(output.dataset.output, output);
  }
  const presetButtons = Array.from(body.querySelectorAll<HTMLButtonElement>("[data-preset]"));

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

  function resolvePresetName(): ReadingPresetName {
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
    const activeName = resolvePresetName();
    for (const button of presetButtons) {
      if (!isPresetKey(button.dataset.preset || "")) continue;
      button.setAttribute("aria-pressed", String(button.dataset.preset === activeName));
    }
  }

  function formatOutput(key: string, value: string | number): string {
    if (key === "letterSpacing") return `${value}em`;
    if (key === "readingWidth") return `${value} 字`;
    if (key === "gutter") return `${value}rem`;
    return String(value);
  }

  function syncOutput(key: string): void {
    const output = outputMap.get(key);
    if (!output) return;
    const value = isEditableSettingKey(key) ? settings[key] : "";
    output.textContent = formatOutput(key, value);
  }

  function syncControls(): void {
    for (const input of settingInputs) {
      const key = input.dataset.setting;
      if (!key) continue;
      if (key === "color") input.value = settings.color || currentInk();
      else if (key === "backgroundColor") input.value = settings.backgroundColor || currentBackground();
      else if (isEditableSettingKey(key)) input.value = String(settings[key] ?? DEFAULT_SETTINGS[key]);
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

  function apply(): void {
    clampSettings(settings);
    const presetName = resolvePresetName();
    const custom = presetName === "custom";

    const desired: Record<string, string> = {
      "--reader-font-size": `${settings.fontSize / 16}rem`,
      "--reader-font-family": FONT_FAMILIES[settings.fontFamily] || FONT_FAMILIES.serif,
      "--reader-font-weight": String(settings.fontWeight),
      "--reader-line-height": String(settings.lineHeight),
      "--reader-letter-spacing": `${settings.letterSpacing}em`,
      "--reader-paragraph-gap": `${settings.paragraphGap}em`,
      "--reader-measure": `${settings.readingWidth}em`,
      "--reader-gutter": `${settings.gutter}rem`,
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

  function applyPreset(name?: string): void {
    if (!name || !isPresetKey(name)) return;
    const preset = READING_PRESETS[name];
    settings.preset = name;
    settings.color = preset.color;
    settings.backgroundColor = preset.backgroundColor;
    clampSettings(settings);
    persistSettings(settings);
    apply();
    syncControls();
    announce(`配色已切换为${preset.label}`);
  }

  function updateSetting(
    key: string | undefined,
    value: string | number,
    { persist = true, notify = true }: { persist?: boolean; notify?: boolean } = {},
  ): void {
    if (!key || !isEditableSettingKey(key)) return;
    applySetting(settings, key, value);
    if (key === "color" || key === "backgroundColor") settings.preset = "custom";
    clampSettings(settings);
    if (persist) persistSettings(settings);
    apply();
    syncOutput(key);
    if (key === "color" || key === "backgroundColor") syncPresets();
    if (notify) announce("阅读设置已更新");
  }

  function reset(): void {
    Object.assign(settings, DEFAULT_SETTINGS);
    persistSettings(settings);
    apply();
    syncControls();
    announce("已恢复默认阅读设置");
  }

  function settingInputOf(event: Event): HTMLInputElement | HTMLSelectElement | null {
    return (event.target as Element | null)?.closest<HTMLInputElement | HTMLSelectElement>("[data-setting]") ?? null;
  }

  document.addEventListener("input", (event) => {
    const input = settingInputOf(event);
    if (!input) return;
    // 拖动滑块时只即时预览，不反复写 localStorage 或播报
    updateSetting(input.dataset.setting, input.value, { persist: false, notify: false });
  }, { signal });

  document.addEventListener("change", (event) => {
    const input = settingInputOf(event);
    if (!input) return;
    updateSetting(input.dataset.setting, input.value);
  }, { signal });

  document.addEventListener("click", (event) => {
    const preset = (event.target as Element | null)?.closest<HTMLElement>("[data-preset]");
    if (!preset) return;
    applyPreset(preset.dataset.preset);
  }, { signal });

  // 自定义配色且未指定背景色时，高亮按站点主题明暗取；主题切换后重算一次
  document.addEventListener("themechange", () => {
    if (resolvePresetName() === "custom") apply();
  }, { signal });

  return { apply, syncControls, reset };
}
