// patch 模式：离线词表、整段补丁构造与补丁文件导出
import categoryMap from "../../../contracts/category_map.json";
import { categoryVocabularyFromMap } from "../../../contracts/edit.ts";
import type {
  CategoryMapData,
  CategoryVocabulary,
  DropPatch,
  EditPatch,
  EditPatchFile,
  PatchEntry,
  ReaderEdit,
} from "../../../contracts/edit.ts";

// 与服务端、引擎读同一份 contracts/category_map.json，patch 模式无需网络即可选分类
export function offlineCategoryVocabulary(): CategoryVocabulary {
  return categoryVocabularyFromMap(categoryMap as CategoryMapData);
}

export interface ParagraphPatchInput {
  book: string;
  chapterId: string;
  paragraphId: string;
  paragraphText: string;
  afterText: string;
  contentVersion: string;
  category: string;
  subcategory: string;
  description: string;
  reason: string;
}

// 补丁粒度是整段：before=原段、after=当前整段、区间覆盖整段
export function createParagraphPatch(input: ParagraphPatchInput): EditPatch {
  const edit: ReaderEdit = {
    chapter_id: input.chapterId,
    paragraph_id: input.paragraphId,
    paragraph_text: input.paragraphText,
    start: 0,
    end: Array.from(input.paragraphText).length,
    before: input.paragraphText,
    after: input.afterText,
    category: input.category,
    subcategory: input.subcategory,
    description: input.description,
    reason: input.reason,
  };
  return {
    version: 1,
    kind: "edit",
    id: `${input.book}:${input.chapterId}:${input.paragraphId}`,
    base: {
      book: input.book,
      chapter_id: input.chapterId,
      paragraph_id: input.paragraphId,
      paragraph_text: input.paragraphText,
      content_version: input.contentVersion,
    },
    edit,
    created_at: new Date().toISOString(),
  };
}

// 删除补丁：只带书、内容版本与事件 ID，章节与前后文字用于列表展示
export interface DropPatchInput {
  book: string;
  contentVersion: string;
  eventId: string;
  chapterId: string;
  paragraphId: string;
  before: string;
  after: string;
}

export function createDropPatch(input: DropPatchInput): DropPatch {
  return {
    version: 1,
    kind: "drop",
    id: `${input.book}:drop:${input.eventId}`,
    book: input.book,
    content_version: input.contentVersion,
    event_id: input.eventId,
    chapter_id: input.chapterId,
    paragraph_id: input.paragraphId,
    before: input.before,
    after: input.after,
    created_at: new Date().toISOString(),
  };
}

export function patchFileJson(patches: readonly PatchEntry[]): string {
  const file: EditPatchFile = { version: 1, patches: [...patches] };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function downloadPatchFile(patches: readonly PatchEntry[], filename: string): void {
  const blob = new Blob([patchFileJson(patches)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
