// 阅读页改写门面：按能力探测结果分派到 HTTP 或 patch 后端
import { getEditCapabilities } from "./edit/capabilities.js";
import * as http from "./edit/http-backend.js";
import * as patch from "./edit/patch-backend.js";
import type { CategoryVocabulary, EditResult, ReaderEdit } from "../../shared/contracts/edit.ts";

export {
  canApplyEdit,
  canRevertEdit,
  currentEditCapabilities,
  detectCapabilities,
  editMode,
  getEditCapabilities,
  normalizeCapabilities,
  resetEditCapabilities,
} from "./edit/capabilities.js";

export {
  createParagraphPatch,
  downloadPatchFile,
  markPatchExported as markReaderPatchExported,
  offlineCategoryVocabulary,
  patchFileJson,
  removePatch as removeReaderPatch,
  savePatch as saveReaderPatch,
} from "./edit/patch-backend.js";
export { listPatches as listReaderPatches } from "./edit/patch-backend.js";
export { patchKey, mergePatch } from "./edit/patch-store.js";

export async function fetchCategoryVocabulary(): Promise<CategoryVocabulary> {
  const capabilities = await getEditCapabilities();
  if (capabilities.mode === "patch") return patch.offlineCategoryVocabulary();
  if (capabilities.mode !== "server") throw new Error("当前为只读模式，不能选择分类");
  return http.fetchCategoryVocabulary();
}

export async function applyReaderEdit(book: string, edit: ReaderEdit): Promise<EditResult> {
  const capabilities = await getEditCapabilities();
  if (capabilities.mode !== "server" || !capabilities.apply) {
    throw new Error("当前模式不支持直接写入");
  }
  return http.applyReaderEdit(book, edit);
}

export async function revertReaderEdit(book: string, eventId: string): Promise<EditResult> {
  const capabilities = await getEditCapabilities();
  if (capabilities.mode !== "server" || !capabilities.revert) {
    throw new Error("当前模式不支持撤销改写");
  }
  return http.revertReaderEdit(book, eventId);
}
