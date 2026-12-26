// 阅读设置的纯数据层：读取、归一化、范围收敛与持久化；不碰 DOM，也不依赖页面状态
import {
  DEFAULT_SETTINGS,
  LEGACY_FONT_SIZE_KEY,
  RANGES,
  SETTINGS_KEY,
  isFontFamilyKey,
  isPresetName,
} from "../shared/reader-config.js";
import type { ReaderSettings } from "../types.js";

function clampNumber(value: unknown, range: { min: number; max: number }, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(range.max, Math.max(range.min, number));
}

function normalizeSaved(saved: Record<string, unknown>): Partial<ReaderSettings> {
  const result: Partial<ReaderSettings> = {};
  const numericKeys = ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "paragraphGap", "readingWidth"] as const;
  for (const key of numericKeys) {
    const value = Number(saved[key]);
    if (saved[key] !== undefined && saved[key] !== null && Number.isFinite(value)) result[key] = value;
  }
  if (typeof saved.fontFamily === "string" && isFontFamilyKey(saved.fontFamily)) result.fontFamily = saved.fontFamily;
  if (saved.textAlign === "left" || saved.textAlign === "justify") result.textAlign = saved.textAlign;
  if (typeof saved.color === "string") result.color = saved.color;
  if (typeof saved.backgroundColor === "string") result.backgroundColor = saved.backgroundColor;
  if (typeof saved.preset === "string") result.preset = isPresetName(saved.preset) ? saved.preset : "";
  return result;
}

export function clampSettings(settings: ReaderSettings): void {
  settings.fontSize = Math.round(clampNumber(settings.fontSize, RANGES.fontSize, DEFAULT_SETTINGS.fontSize));
  settings.fontWeight = Number(settings.fontWeight) || DEFAULT_SETTINGS.fontWeight;
  settings.lineHeight = clampNumber(settings.lineHeight, RANGES.lineHeight, DEFAULT_SETTINGS.lineHeight);
  settings.letterSpacing = clampNumber(settings.letterSpacing, RANGES.letterSpacing, DEFAULT_SETTINGS.letterSpacing);
  settings.paragraphGap = clampNumber(settings.paragraphGap, RANGES.paragraphGap, DEFAULT_SETTINGS.paragraphGap);
  settings.readingWidth = Math.round(clampNumber(settings.readingWidth, RANGES.readingWidth, DEFAULT_SETTINGS.readingWidth));
  if (settings.textAlign !== "left") settings.textAlign = DEFAULT_SETTINGS.textAlign;
  if (!isFontFamilyKey(settings.fontFamily)) settings.fontFamily = DEFAULT_SETTINGS.fontFamily;
  if (!isPresetName(settings.preset)) settings.preset = "";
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
