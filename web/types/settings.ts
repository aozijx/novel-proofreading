// 阅读设置类型：字体、配色预设与可编辑字段
export type FontFamilyKey = "serif" | "kai" | "fangsong" | "sans" | "yahei" | "youyuan" | "dengxian" | "system";
export type ReadingPresetKey = "theme" | "paper" | "sepia" | "green" | "night";
export type ReadingPresetName = ReadingPresetKey | "custom" | "";

export interface ReaderSettings {
  fontSize: number;
  fontFamily: FontFamilyKey;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  paragraphGap: number;
  readingWidth: number;
  textAlign: "justify" | "left";
  color: string;
  backgroundColor: string;
  preset: ReadingPresetName;
}

export type NumericSettingKey = "fontSize" | "fontWeight" | "lineHeight" | "letterSpacing" | "paragraphGap" | "readingWidth";
export type RangedSettingKey = Exclude<NumericSettingKey, "fontWeight">;
export type ColorSettingKey = "color" | "backgroundColor";
export type EditableSettingKey = Exclude<keyof ReaderSettings, "preset">;

export interface ReadingPreset {
  label: string;
  color: string;
  backgroundColor: string;
}

export interface SettingRange {
  min: number;
  max: number;
}

export interface ReaderConfig {
  settingsKey: string;
  focusKey: string;
  legacyFontSizeKey: string;
  defaults: ReaderSettings;
  ranges: Record<RangedSettingKey, SettingRange>;
  fontWeights: number[];
  fonts: Record<FontFamilyKey, string>;
  presets: Record<ReadingPresetKey, ReadingPreset>;
}
