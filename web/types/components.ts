// 展示组件接口与自定义元素类型
import type { BookEntry } from "../../contracts/catalog.ts";
import type { VolumeRef } from "../../contracts/chapter.ts";

export interface DiffOperation {
  type: "equal" | "delete" | "insert";
  text: string;
}

export interface BookListOptions {
  books: BookEntry[];
  currentSlug?: string | null;
  hrefFor: (slug: string) => string;
}

export interface VolumeTreeOptions {
  volumes: VolumeRef[];
  currentChapterId?: string | null;
  currentVolumeId?: string | null;
  expandedVolumeIds?: ReadonlySet<string>;
  hrefFor: (chapterId: string) => string;
  eventUnit?: string;
  signature?: string;
}

export interface BookListElement extends HTMLElement {
  render(options: BookListOptions): void;
}

export interface VolumeTreeElement extends HTMLElement {
  render(options: VolumeTreeOptions): void;
}

export interface SensitiveGateElement extends HTMLElement {
  open: boolean;
  returnValue: string;
  showModal(): void;
  close(value?: string): void;
}
