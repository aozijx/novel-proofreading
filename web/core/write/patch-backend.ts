// patch 模式：离线词表、整段补丁构造与补丁文件导出
import categoryMap from "../../../contracts/category_map.json";
import { categoryVocabularyFromMap } from "../../../contracts/write.ts";
import { PATCH_VERSION } from "../../../contracts/write.ts";
import type {
  CategoryMapData,
  CategoryVocabulary,
  DeleteEventPatch,
  UpdateEventPatch,
  TextPatch,
  PatchFile,
  PatchEntry,
  TextChange,
} from "../../../contracts/write.ts";

// 与服务端、引擎读同一份 contracts/category_map.json，patch 模式无需网络即可选分类
export function offlineCategoryVocabulary(): CategoryVocabulary {
  return categoryVocabularyFromMap(categoryMap as CategoryMapData);
}

export interface TextPatchInput {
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
export function createTextPatch(input: TextPatchInput): TextPatch {
  const change: TextChange = {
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
    version: PATCH_VERSION,
    kind: "text",
    id: `${input.book}:${input.chapterId}:${input.paragraphId}`,
    base: {
      book: input.book,
      chapter_id: input.chapterId,
      paragraph_id: input.paragraphId,
      paragraph_text: input.paragraphText,
      content_version: input.contentVersion,
    },
    change,
    created_at: new Date().toISOString(),
  };
}

// 删除记录补丁：只带书、内容版本与事件 ID，章节与前后文字用于列表展示
export interface DeleteEventPatchInput {
  book: string;
  contentVersion: string;
  eventId: string;
  chapterId: string;
  paragraphId: string;
  before: string;
  after: string;
}

export function createDeleteEventPatch(input: DeleteEventPatchInput): DeleteEventPatch {
  return {
    version: PATCH_VERSION,
    kind: "delete-event",
    id: `${input.book}:delete-event:${input.eventId}`,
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

// 替换记录补丁：带上新的改正文字与分类说明，正文位置由导入时的引擎按原记录反查
export interface UpdateEventPatchInput {
  book: string;
  contentVersion: string;
  eventId: string;
  chapterId: string;
  paragraphId: string;
  before: string;
  after: string;
  category: string;
  subcategory: string;
  description: string;
  reason: string;
}

export function createUpdateEventPatch(input: UpdateEventPatchInput): UpdateEventPatch {
  return {
    version: PATCH_VERSION,
    kind: "update-event",
    id: `${input.book}:update-event:${input.eventId}`,
    book: input.book,
    content_version: input.contentVersion,
    event_id: input.eventId,
    chapter_id: input.chapterId,
    paragraph_id: input.paragraphId,
    before: input.before,
    after: input.after,
    category: input.category,
    subcategory: input.subcategory,
    description: input.description,
    reason: input.reason,
    created_at: new Date().toISOString(),
  };
}

export function patchFileJson(patches: readonly PatchEntry[]): string {
  const file: PatchFile = { version: PATCH_VERSION, patches: [...patches] };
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
