// 阅读页改写门面：按能力探测结果分派到 HTTP 或 patch 后端
import { getEditCapabilities } from "./edit/capabilities.js";
import * as http from "./edit/http-backend.js";
import * as patch from "./edit/patch-backend.js";
import type { CategoryVocabulary, EditResult, ReaderEdit } from "../../contracts/edit.ts";

export {
  canApplyEdit,
  canDropEvent,
  canRevertEdit,
  currentEditCapabilities,
  detectCapabilities,
  editMode,
  getEditCapabilities,
  normalizeCapabilities,
  resetEditCapabilities,
} from "./edit/capabilities.js";

export {
  createDropPatch,
  createParagraphPatch,
  downloadPatchFile,
  offlineCategoryVocabulary,
  patchFileJson,
} from "./edit/patch-backend.js";

export {
  deleteStoredPatch as removeReaderPatch,
  listStoredPatches as listReaderPatches,
  markStoredPatchExported as markReaderPatchExported,
  mergePatch,
  patchKey,
  saveStoredPatch as saveReaderPatch,
} from "./edit/patch-store.js";

export async function fetchCategoryVocabulary(): Promise<CategoryVocabulary> {
  const capabilities = await getEditCapabilities();
  if (capabilities.mode === "patch") return patch.offlineCategoryVocabulary();
  if (capabilities.mode !== "server") throw new Error("当前是只读模式，选不了分类");
  return http.fetchCategoryVocabulary();
}

export async function applyReaderEdit(book: string, edit: ReaderEdit): Promise<EditResult> {
  const capabilities = await getEditCapabilities();
  if (capabilities.mode !== "server" || !capabilities.apply) {
    throw new Error("当前不能直接写入");
  }
  return http.applyReaderEdit(book, edit);
}

export async function dropReaderEvent(book: string, eventId: string): Promise<EditResult> {
  const capabilities = await getEditCapabilities();
  if (capabilities.mode !== "server" || !capabilities.drop) {
    throw new Error("当前不能删除记录");
  }
  return http.dropReaderEvent(book, eventId);
}

export async function revertReaderEdit(book: string, eventId: string): Promise<EditResult> {
  const capabilities = await getEditCapabilities();
  if (capabilities.mode !== "server" || !capabilities.revert) {
    throw new Error("当前不能撤销改写");
  }
  return http.revertReaderEdit(book, eventId);
}
