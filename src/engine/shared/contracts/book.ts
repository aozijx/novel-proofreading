// 书籍配置 book.json 契约（前后端共享）
export type Visibility = "private" | "public";
export type VolumeMode = "manual" | "auto";

export interface BookSources {
  main_text: string;
  chapters_csv: string;
  events_csv: string;
  review_csv: string;
}

export interface ReferenceSourceConfig {
  label?: string;
  official?: boolean;
}

export interface VirtualVolumeConfig {
  max_chapters?: number;
  max_characters?: number;
}

export interface BookConfig {
  slug: string;
  title: string;
  author: string;
  visibility: Visibility;
  volume_mode: VolumeMode;
  cover?: string;
  sources: BookSources;
  virtual_volume?: VirtualVolumeConfig;
  extra_chapter_pattern?: string;
  volume_pattern?: string;
  reference_sources?: Record<string, ReferenceSourceConfig>;
  // book.json 允许额外键（如 qidian 采集配置），构建时原样参与 data_version 指纹
  [key: string]: unknown;
}
