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
  gutter: number;
  textAlign: "justify" | "left";
  color: string;
  backgroundColor: string;
  preset: ReadingPresetName;
}

export type NumericSettingKey = "fontSize" | "fontWeight" | "lineHeight" | "letterSpacing" | "paragraphGap" | "readingWidth" | "gutter";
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
  step: number;
}

export interface FontFamily {
  label: string;
  stack: string;
}

export interface FontWeightOption {
  value: number;
  label: string;
}

// 排版设置控件：顺序、标签、单位与选项全部来自 reader-config.json，界面只按描述渲染
export type SettingControlKey =
  | "fontSize"
  | "fontFamily"
  | "fontWeight"
  | "lineHeight"
  | "letterSpacing"
  | "paragraphGap"
  | "readingWidth"
  | "gutter"
  | "textAlign";

export type SelectSettingKey = "fontFamily" | "fontWeight" | "textAlign";

export interface SettingOption {
  value: string;
  label: string;
}

export interface RangeSettingControl {
  key: Exclude<SettingControlKey, SelectSettingKey>;
  label: string;
  kind: "range";
  range: SettingRange;
}

export interface SelectSettingControl {
  key: SelectSettingKey;
  label: string;
  kind: "select";
  options: readonly SettingOption[];
}

export type SettingControl = RangeSettingControl | SelectSettingControl;

export interface ReaderConfig {
  settingsKey: string;
  focusKey: string;
  defaults: ReaderSettings;
  ranges: Record<RangedSettingKey, SettingRange>;
  fontWeights: FontWeightOption[];
  fonts: Record<FontFamilyKey, FontFamily>;
  presets: Record<ReadingPresetKey, ReadingPreset>;
  controls: readonly SettingControl[];
}
