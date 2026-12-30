// patch 模式：离线词表、整段补丁构造、待导出列表与文件导出
import categoryMap from "../../../src/engine/ledger/category_map.json";
import { parseCategoryVocabulary } from "../validate/vocabulary.js";
import {
  deleteStoredPatch,
  listStoredPatches,
  markStoredPatchExported,
  saveStoredPatch,
} from "./patch-store.js";
import type {
  CategoryVocabulary,
  EditPatch,
  EditPatchFile,
  ReaderEdit,
  StoredEditPatch,
} from "../../../shared/contracts/edit.ts";

// 与服务端 ops/edit.ts 读同一份 category_map.json，patch 模式无需网络即可选分类
export function offlineCategoryVocabulary(): CategoryVocabulary {
  const map = categoryMap as {
    version?: number;
    labels?: {
      primary?: Record<string, string>;
      secondary?: Record<string, string>;
    };
    secondary_parent?: Record<string, string>;
  };
  const labels = map.labels ?? {};
  return parseCategoryVocabulary({
    version: map.version ?? 0,
    primaries: Object.entries(labels.primary ?? {}).map(([code, label]) => ({ code, label })),
    secondaries: Object.entries(labels.secondary ?? {}).map(([code, label]) => ({
      code,
      label,
      parent: map.secondary_parent?.[code] ?? "",
    })),
  });
}

export interface ParagraphPatchInput {
  book: string;
  chapterId: string;
  paragraphId: string;
  paragraphText: string;
  afterText: string;
  dataVersion: string;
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
    id: `${input.book}:${input.chapterId}:${input.paragraphId}`,
    base: {
      book: input.book,
      chapter_id: input.chapterId,
      paragraph_id: input.paragraphId,
      paragraph_text: input.paragraphText,
      data_version: input.dataVersion,
    },
    edit,
    created_at: new Date().toISOString(),
  };
}

export async function savePatch(patch: EditPatch): Promise<EditPatch> {
  return saveStoredPatch(patch);
}

export async function listPatches(book?: string): Promise<StoredEditPatch[]> {
  return listStoredPatches(book);
}

export async function removePatch(key: string): Promise<void> {
  return deleteStoredPatch(key);
}

export async function markPatchExported(key: string): Promise<void> {
  return markStoredPatchExported(key);
}

export function patchFileJson(patches: readonly EditPatch[]): string {
  const file: EditPatchFile = { version: 1, patches: [...patches] };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function downloadPatchFile(patches: readonly EditPatch[], filename: string): void {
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
