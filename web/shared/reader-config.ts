// 阅读设置共享配置：默认值、范围、字体与配色预设只在此处定义，并在载入时做结构检查。
// reader-bootstrap.js 由 Vite 插件注入同一份 JSON，前端模块直接导入，避免两处各维护一套。
import rawConfig from "./reader-config.json";
import { createValidators } from "../core/validate/shared.js";
import type {
  FontFamilyKey,
  ReaderConfig,
  ReaderSettings,
  ReadingPreset,
  ReadingPresetKey,
  SettingRange,
  RangedSettingKey,
} from "../types.js";

const FONT_KEYS: readonly FontFamilyKey[] = ["serif", "kai", "fangsong", "sans", "yahei", "youyuan", "dengxian", "system"];
const PRESET_KEYS: readonly ReadingPresetKey[] = ["theme", "paper", "sepia", "green", "night"];
const RANGE_KEYS: readonly RangedSettingKey[] = ["fontSize", "lineHeight", "letterSpacing", "paragraphGap", "readingWidth"];

// 阅读配置的报错前缀固定，类型断言复用数据校验的同一套实现
const { asObject: asRecord, asString, asNumber } = createValidators((path, message) => {
  throw new Error(`阅读配置格式错误（reader-config.json）：${path} ${message}`);
});

function failConfig(message: string): never {
  throw new Error(`阅读配置格式错误（reader-config.json）：${message}`);
}

function parseRange(value: unknown, path: string): SettingRange {
  const obj = asRecord(value, path);
  const min = asNumber(obj.min, `${path}.min`);
  const max = asNumber(obj.max, `${path}.max`);
  if (min > max) failConfig(`${path}.min 不能大于 max`);
  return { min, max };
}

function parseFonts(value: unknown): Record<FontFamilyKey, string> {
  const obj = asRecord(value, "fonts");
  const result = {} as Record<FontFamilyKey, string>;
  for (const key of FONT_KEYS) result[key] = asString(obj[key], `fonts.${key}`);
  return result;
}

function parsePresets(value: unknown): Record<ReadingPresetKey, ReadingPreset> {
  const obj = asRecord(value, "presets");
  const result = {} as Record<ReadingPresetKey, ReadingPreset>;
  for (const key of PRESET_KEYS) {
    const item = asRecord(obj[key], `presets.${key}`);
    result[key] = {
      label: asString(item.label, `presets.${key}.label`),
      color: asString(item.color, `presets.${key}.color`),
      backgroundColor: asString(item.backgroundColor, `presets.${key}.backgroundColor`),
    };
  }
  return result;
}

function isFontKey(value: string): value is FontFamilyKey {
  return (FONT_KEYS as readonly string[]).includes(value);
}

function isPresetNameValue(value: string): value is ReaderSettings["preset"] {
  return value === "" || value === "custom" || (PRESET_KEYS as readonly string[]).includes(value);
}

function parseDefaults(value: unknown): ReaderSettings {
  const obj = asRecord(value, "defaults");
  const fontFamily = asString(obj.fontFamily, "defaults.fontFamily");
  if (!isFontKey(fontFamily)) failConfig(`defaults.fontFamily 应为 ${FONT_KEYS.join(" / ")} 之一`);
  const textAlign = asString(obj.textAlign, "defaults.textAlign");
  if (textAlign !== "left" && textAlign !== "justify") failConfig("defaults.textAlign 应为 left / justify 之一");
  const preset = asString(obj.preset, "defaults.preset");
  if (!isPresetNameValue(preset)) failConfig(`defaults.preset 应为 ${PRESET_KEYS.join(" / ")} / custom / 空串 之一`);
  return {
    fontSize: asNumber(obj.fontSize, "defaults.fontSize"),
    fontFamily,
    fontWeight: asNumber(obj.fontWeight, "defaults.fontWeight"),
    lineHeight: asNumber(obj.lineHeight, "defaults.lineHeight"),
    letterSpacing: asNumber(obj.letterSpacing, "defaults.letterSpacing"),
    paragraphGap: asNumber(obj.paragraphGap, "defaults.paragraphGap"),
    readingWidth: asNumber(obj.readingWidth, "defaults.readingWidth"),
    textAlign,
    color: asString(obj.color, "defaults.color"),
    backgroundColor: asString(obj.backgroundColor, "defaults.backgroundColor"),
    preset,
  };
}

export function parseReaderConfig(value: unknown): ReaderConfig {
  const obj = asRecord(value, "根");
  const fonts = parseFonts(obj.fonts);
  const rangesRaw = asRecord(obj.ranges, "ranges");
  const ranges = {} as Record<RangedSettingKey, SettingRange>;
  for (const key of RANGE_KEYS) ranges[key] = parseRange(rangesRaw[key], `ranges.${key}`);
  const weightsRaw = obj.fontWeights;
  if (!Array.isArray(weightsRaw) || weightsRaw.length === 0) failConfig("fontWeights 应为非空数字数组");
  const fontWeights = weightsRaw.map((item, index) => asNumber(item, `fontWeights[${index}]`));
  return {
    settingsKey: asString(obj.settingsKey, "settingsKey"),
    focusKey: asString(obj.focusKey, "focusKey"),
    defaults: parseDefaults(obj.defaults),
    ranges,
    fontWeights,
    fonts,
    presets: parsePresets(obj.presets),
  };
}

const READER_CONFIG: ReaderConfig = parseReaderConfig(rawConfig as unknown);

export const SETTINGS_KEY = READER_CONFIG.settingsKey;
export const FOCUS_KEY = READER_CONFIG.focusKey;

export const FONT_FAMILIES: Record<FontFamilyKey, string> = READER_CONFIG.fonts;
export const READING_PRESETS: Record<ReadingPresetKey, ReadingPreset> = READER_CONFIG.presets;
export const RANGES = READER_CONFIG.ranges;
export const FONT_WEIGHTS: readonly number[] = READER_CONFIG.fontWeights;

export const DEFAULT_SETTINGS: ReaderSettings = READER_CONFIG.defaults;

export function isFontFamilyKey(value: string): value is FontFamilyKey {
  return Object.hasOwn(FONT_FAMILIES, value);
}

export function isPresetKey(value: string): value is ReadingPresetKey {
  return Object.hasOwn(READING_PRESETS, value);
}

export function isPresetName(value: string): value is ReaderSettings["preset"] {
  return value === "custom" || value === "" || isPresetKey(value);
}
