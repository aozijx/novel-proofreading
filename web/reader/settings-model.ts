// 阅读设置的纯数据层：读取、归一化、范围收敛、更新与持久化；不碰 DOM，也不依赖页面状态
import {
  DEFAULT_SETTINGS,
  FONT_WEIGHTS,
  LEGACY_FONT_SIZE_KEY,
  RANGES,
  SETTINGS_KEY,
  isFontFamilyKey,
  isPresetName,
} from "../shared/reader-config.js";
import type {
  ColorSettingKey,
  EditableSettingKey,
  NumericSettingKey,
  ReaderSettings,
} from "../types.js";

const NUMERIC_KEYS: readonly NumericSettingKey[] = [
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "paragraphGap",
  "readingWidth",
];
const EDITABLE_KEYS: readonly EditableSettingKey[] = [
  "fontSize",
  "fontFamily",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "paragraphGap",
  "readingWidth",
  "textAlign",
  "color",
  "backgroundColor",
];

export function isEditableSettingKey(key: string): key is EditableSettingKey {
  return (EDITABLE_KEYS as readonly string[]).includes(key);
}

function isNumericKey(key: EditableSettingKey): key is NumericSettingKey {
  return (NUMERIC_KEYS as readonly string[]).includes(key);
}

function isColorKey(key: EditableSettingKey): key is ColorSettingKey {
  return key === "color" || key === "backgroundColor";
}

function clampNumber(value: unknown, range: { min: number; max: number }, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(range.max, Math.max(range.min, number));
}

// 颜色只接受空串、#rgb/#rrggbb 与 rgb()/rgba()；非法值回落空串，避免把坏值写进 CSS 变量
export function normalizeColor(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text) return "";
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text)) return text;
  if (/^rgba?\(\s*\d{1,3}\s*[, ]\s*\d{1,3}\s*[, ]\s*\d{1,3}(\s*[,/]\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(text)) return text;
  return "";
}

function normalizeWeight(value: unknown): number {
  const number = Number(value);
  return FONT_WEIGHTS.includes(number) ? number : DEFAULT_SETTINGS.fontWeight;
}

function normalizeSaved(saved: Record<string, unknown>): Partial<ReaderSettings> {
  const result: Partial<ReaderSettings> = {};
  for (const key of NUMERIC_KEYS) {
    if (key === "fontWeight") continue;
    const value = saved[key];
    if (value === undefined || value === null) continue;
    const numeric = Number(value);
    if (Number.isFinite(numeric)) result[key] = numeric;
  }
  if (saved.fontWeight !== undefined && saved.fontWeight !== null) {
    result.fontWeight = normalizeWeight(saved.fontWeight);
  }
  if (typeof saved.fontFamily === "string" && isFontFamilyKey(saved.fontFamily)) result.fontFamily = saved.fontFamily;
  if (saved.textAlign === "left" || saved.textAlign === "justify") result.textAlign = saved.textAlign;
  if (typeof saved.color === "string") result.color = normalizeColor(saved.color);
  if (typeof saved.backgroundColor === "string") result.backgroundColor = normalizeColor(saved.backgroundColor);
  if (typeof saved.preset === "string") result.preset = isPresetName(saved.preset) ? saved.preset : "";
  return result;
}

export function clampSettings(settings: ReaderSettings): void {
  settings.fontSize = Math.round(clampNumber(settings.fontSize, RANGES.fontSize, DEFAULT_SETTINGS.fontSize));
  settings.fontWeight = normalizeWeight(settings.fontWeight);
  settings.lineHeight = clampNumber(settings.lineHeight, RANGES.lineHeight, DEFAULT_SETTINGS.lineHeight);
  settings.letterSpacing = clampNumber(settings.letterSpacing, RANGES.letterSpacing, DEFAULT_SETTINGS.letterSpacing);
  settings.paragraphGap = clampNumber(settings.paragraphGap, RANGES.paragraphGap, DEFAULT_SETTINGS.paragraphGap);
  settings.readingWidth = Math.round(clampNumber(settings.readingWidth, RANGES.readingWidth, DEFAULT_SETTINGS.readingWidth));
  if (settings.textAlign !== "left") settings.textAlign = DEFAULT_SETTINGS.textAlign;
  if (!isFontFamilyKey(settings.fontFamily)) settings.fontFamily = DEFAULT_SETTINGS.fontFamily;
  if (!isPresetName(settings.preset)) settings.preset = "";
  settings.color = normalizeColor(settings.color);
  settings.backgroundColor = normalizeColor(settings.backgroundColor);
}

export function readSettings(): ReaderSettings {
  const settings: ReaderSettings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      const saved: Record<string, unknown> = typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
      Object.assign(settings, normalizeSaved(saved));
      // 旧版设置没有 preset 字段：留空交给页面按颜色反推，避免把自定义配色误认成「跟随主题」
      if (typeof saved.preset !== "string" || !saved.preset) settings.preset = "";
    } else {
      // 兼容旧版只存字号的键
      const oldFontSize = Number.parseInt(localStorage.getItem(LEGACY_FONT_SIZE_KEY) || "", 10);
      if (Number.isFinite(oldFontSize)) settings.fontSize = oldFontSize;
    }
  } catch {
    // 无法读取存储时使用默认设置。
  }
  clampSettings(settings);
  return settings;
}

export function persistSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 无痕模式仅保留当次设置。
  }
}

// 把来自控件的字符串/数字写入设置：类型不符直接忽略，数值在 clampSettings 中收敛
export function applySetting(settings: ReaderSettings, key: EditableSettingKey, raw: string | number): void {
  if (isNumericKey(key)) {
    const numeric = Number(raw);
    if (Number.isFinite(numeric)) settings[key] = numeric;
    return;
  }
  if (isColorKey(key)) {
    settings[key] = normalizeColor(String(raw));
    return;
  }
  if (key === "fontFamily") {
    const value = String(raw);
    if (isFontFamilyKey(value)) settings.fontFamily = value;
    return;
  }
  if (key === "textAlign") {
    settings.textAlign = raw === "left" ? "left" : "justify";
  }
}
