// 写接口门面：按能力探测结果分派到 HTTP 或 patch 后端
import { getWriteCapabilities } from "./write/capabilities.js";
import * as http from "./write/http-backend.js";
import * as patch from "./write/patch-backend.js";
import type { CategoryVocabulary, WriteResult, TextChange, EventUpdate } from "../../contracts/write.ts";

export {
  canWriteText,
  canDeleteEvent,
  canRestoreText,
  currentWriteCapabilities,
  detectCapabilities,
  writeMode,
  getWriteCapabilities,
  normalizeCapabilities,
  resetWriteCapabilities,
} from "./write/capabilities.js";

export {
  createDeleteEventPatch,
  createTextPatch,
  createUpdateEventPatch,
  downloadPatchFile,
  offlineCategoryVocabulary,
  patchFileJson,
} from "./write/patch-backend.js";

export {
  deleteStoredPatch as deletePatch,
  listStoredPatches as listPatches,
  markStoredPatchExported as markPatchExported,
  mergePatch,
  patchKey,
  saveStoredPatch as savePatch,
} from "./write/patch-store.js";

export async function fetchCategoryVocabulary(): Promise<CategoryVocabulary> {
  const capabilities = await getWriteCapabilities();
  if (capabilities.mode === "patch") return patch.offlineCategoryVocabulary();
  if (capabilities.mode !== "server") throw new Error("当前是只读模式，选不了分类");
  return http.fetchCategoryVocabulary();
}

export async function writeText(book: string, edit: TextChange): Promise<WriteResult> {
  const capabilities = await getWriteCapabilities();
  if (capabilities.mode !== "server" || !capabilities.write_text) {
    throw new Error("当前不能直接写入");
  }
  return http.writeText(book, edit);
}

export async function updateEvent(book: string, update: EventUpdate): Promise<WriteResult> {
  const capabilities = await getWriteCapabilities();
  if (capabilities.mode !== "server" || !capabilities.write_text) {
    throw new Error("当前不能直接写入");
  }
  return http.updateEvent(book, update);
}

export async function deleteEvent(book: string, eventId: string): Promise<WriteResult> {
  const capabilities = await getWriteCapabilities();
  if (capabilities.mode !== "server" || !capabilities.delete_event) {
    throw new Error("当前不能删除记录");
  }
  return http.deleteEvent(book, eventId);
}

export async function restoreText(book: string, eventId: string): Promise<WriteResult> {
  const capabilities = await getWriteCapabilities();
  if (capabilities.mode !== "server" || !capabilities.restore_text) {
    throw new Error("当前不能撤销改写");
  }
  return http.restoreText(book, eventId);
}
