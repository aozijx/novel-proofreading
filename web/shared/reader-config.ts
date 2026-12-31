// 阅读设置共享配置：默认值、范围、字体与配色预设、排版控件描述只在此处定义，并在载入时做结构检查。
// reader-bootstrap.js 由 Vite 插件注入同一份 JSON，前端模块直接导入，避免两处各维护一套。
import rawConfig from "./reader-config.json";
import { createValidators } from "../core/validate/shared.js";
import type {
  FontFamily,
  FontFamilyKey,
  FontWeightOption,
  ReaderConfig,
  ReaderSettings,
  ReadingPreset,
  ReadingPresetKey,
  SettingControl,
  SettingControlKey,
  SettingOption,
  SettingRange,
  SelectSettingKey,
  RangedSettingKey,
} from "../types.js";

const FONT_KEYS: readonly FontFamilyKey[] = ["serif", "kai", "fangsong", "sans", "yahei", "youyuan", "dengxian", "system"];
const PRESET_KEYS: readonly ReadingPresetKey[] = ["theme", "paper", "sepia", "green", "night"];
const RANGE_KEYS: readonly RangedSettingKey[] = ["fontSize", "lineHeight", "letterSpacing", "paragraphGap", "readingWidth", "gutter"];
const CONTROL_KEYS: readonly SettingControlKey[] = [
  "fontSize",
  "fontFamily",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "paragraphGap",
  "readingWidth",
  "gutter",
  "textAlign",
];
const SELECT_KEYS: readonly SelectSettingKey[] = ["fontFamily", "fontWeight", "textAlign"];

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
  const step = asNumber(obj.step, `${path}.step`);
  if (min > max) failConfig(`${path}.min 不能大于 max`);
  if (step <= 0) failConfig(`${path}.step 应为正数`);
  return { min, max, step };
}

function parseFonts(value: unknown): Record<FontFamilyKey, FontFamily> {
  const obj = asRecord(value, "fonts");
  const result = {} as Record<FontFamilyKey, FontFamily>;
  for (const key of FONT_KEYS) {
    const item = asRecord(obj[key], `fonts.${key}`);
    result[key] = {
      label: asString(item.label, `fonts.${key}.label`),
      stack: asString(item.stack, `fonts.${key}.stack`),
    };
  }
  return result;
}

function parseWeights(value: unknown): FontWeightOption[] {
  if (!Array.isArray(value) || value.length === 0) failConfig("fontWeights 应为非空数组");
  const result = value.map((item, index) => {
    const obj = asRecord(item, `fontWeights[${index}]`);
    return {
      value: asNumber(obj.value, `fontWeights[${index}].value`),
      label: asString(obj.label, `fontWeights[${index}].label`),
    };
  });
  if (new Set(result.map((item) => item.value)).size !== result.length) failConfig("fontWeights 的字重不能重复");
  return result;
}

function parseOptions(value: unknown, path: string): SettingOption[] {
  if (!Array.isArray(value) || value.length === 0) failConfig(`${path} 应为非空数组`);
  return value.map((item, index) => {
    const obj = asRecord(item, `${path}[${index}]`);
    return {
      value: asString(obj.value, `${path}[${index}].value`),
      label: asString(obj.label, `${path}[${index}].label`),
    };
  });
}

// 下拉控件的候选：字体与字重取自各自配置，对齐方式的 options 取自控件描述并校验取值
function controlOptions(
  key: SelectSettingKey,
  item: Record<string, unknown>,
  path: string,
  fonts: Record<FontFamilyKey, FontFamily>,
  weights: readonly FontWeightOption[],
): SettingOption[] {
  if (key === "fontFamily") return FONT_KEYS.map((font) => ({ value: font, label: fonts[font].label }));
  if (key === "fontWeight") return weights.map((weight) => ({ value: String(weight.value), label: weight.label }));
  const options = parseOptions(item.options, `${path}.options`);
  for (const option of options) {
    if (option.value !== "justify" && option.value !== "left") failConfig(`${path}.options 的取值应为 justify / left 之一`);
  }
  return options;
}

// 排版设置控件顺序与文案：界面按这份描述渲染，不再在 HTML 里重复抄一遍范围与选项
function parseControls(
  value: unknown,
  fonts: Record<FontFamilyKey, FontFamily>,
  weights: readonly FontWeightOption[],
  ranges: Record<RangedSettingKey, SettingRange>,
): SettingControl[] {
  if (!Array.isArray(value) || value.length === 0) failConfig("controls 应为非空数组");
  const seen = new Set<string>();
  return value.map((item, index) => {
    const path = `controls[${index}]`;
    const obj = asRecord(item, path);
    const key = asString(obj.key, `${path}.key`);
    if (!(CONTROL_KEYS as readonly string[]).includes(key)) failConfig(`${path}.key 应为 ${CONTROL_KEYS.join(" / ")} 之一`);
    if (seen.has(key)) failConfig(`${path}.key 重复：${key}`);
    seen.add(key);
    const label = asString(obj.label, `${path}.label`);
    const kind = asString(obj.kind, `${path}.kind`);
    if (kind === "range") {
      if (!(RANGE_KEYS as readonly string[]).includes(key)) failConfig(`${path}.key 没有对应范围：${key}`);
      const rangeKey = key as RangedSettingKey;
      return { key: rangeKey, label, kind, range: ranges[rangeKey] };
    }
    if (kind !== "select") failConfig(`${path}.kind 应为 range / select 之一`);
    if (!(SELECT_KEYS as readonly string[]).includes(key)) failConfig(`${path}.key 不能作为下拉控件：${key}`);
    return { key: key as SelectSettingKey, label, kind, options: controlOptions(key as SelectSettingKey, obj, path, fonts, weights) };
  });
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
    gutter: asNumber(obj.gutter, "defaults.gutter"),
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
  const fontWeights = parseWeights(obj.fontWeights);
  return {
    settingsKey: asString(obj.settingsKey, "settingsKey"),
    focusKey: asString(obj.focusKey, "focusKey"),
    defaults: parseDefaults(obj.defaults),
    ranges,
    fontWeights,
    fonts,
    presets: parsePresets(obj.presets),
    controls: parseControls(obj.controls, fonts, fontWeights, ranges),
  };
}

const READER_CONFIG: ReaderConfig = parseReaderConfig(rawConfig as unknown);

export const SETTINGS_KEY = READER_CONFIG.settingsKey;
export const FOCUS_KEY = READER_CONFIG.focusKey;

// 字体栈按字体键拍平，界面只需要栈；字体标签随控件描述走
export const FONT_FAMILIES: Record<FontFamilyKey, string> = Object.fromEntries(
  FONT_KEYS.map((key) => [key, READER_CONFIG.fonts[key].stack]),
) as Record<FontFamilyKey, string>;

export const READING_PRESETS: Record<ReadingPresetKey, ReadingPreset> = READER_CONFIG.presets;
export const RANGES = READER_CONFIG.ranges;
export const FONT_WEIGHTS: readonly number[] = READER_CONFIG.fontWeights.map((item) => item.value);
export const SETTING_CONTROLS: readonly SettingControl[] = READER_CONFIG.controls;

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
