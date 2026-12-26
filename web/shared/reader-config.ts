// 阅读设置共享配置：默认值、范围、字体与配色预设只在此处定义。
// reader-bootstrap.js 由 Vite 插件注入同一份 JSON，TS 模块直接导入，避免两处各维护一套。
import raw from "./reader-config.json";
import type { FontFamilyKey, ReaderSettings, ReadingPresetKey, ReadingPresetName } from "../types.js";

export interface ReadingPreset {
  label: string;
  color: string;
  backgroundColor: string;
}

export interface SettingRange {
  min: number;
  max: number;
}

export const SETTINGS_KEY: string = raw.settingsKey;
export const FOCUS_KEY: string = raw.focusKey;
export const LEGACY_FONT_SIZE_KEY: string = raw.legacyFontSizeKey;

export const FONT_FAMILIES: Record<FontFamilyKey, string> = raw.fonts as Record<FontFamilyKey, string>;
export const READING_PRESETS: Record<ReadingPresetKey, ReadingPreset> = raw.presets as Record<ReadingPresetKey, ReadingPreset>;
export const RANGES = raw.ranges;

export const FONT_MIN = RANGES.fontSize.min;
export const FONT_MAX = RANGES.fontSize.max;
export const WIDTH_MIN = RANGES.readingWidth.min;
export const WIDTH_MAX = RANGES.readingWidth.max;

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontSize: raw.defaults.fontSize,
  fontFamily: raw.defaults.fontFamily as FontFamilyKey,
  fontWeight: raw.defaults.fontWeight,
  lineHeight: raw.defaults.lineHeight,
  letterSpacing: raw.defaults.letterSpacing,
  paragraphGap: raw.defaults.paragraphGap,
  readingWidth: raw.defaults.readingWidth,
  textAlign: raw.defaults.textAlign === "left" ? "left" : "justify",
  color: raw.defaults.color,
  backgroundColor: raw.defaults.backgroundColor,
  preset: raw.defaults.preset as ReadingPresetName,
};

export function isFontFamilyKey(value: string): value is FontFamilyKey {
  return Object.prototype.hasOwnProperty.call(FONT_FAMILIES, value);
}

export function isPresetKey(value: string): value is ReadingPresetKey {
  return Object.prototype.hasOwnProperty.call(READING_PRESETS, value);
}

export function isPresetName(value: string): value is ReadingPresetName {
  return value === "custom" || value === "" || isPresetKey(value);
}
