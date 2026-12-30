// 阅读页改写：本地写接口调用与分类词表读取
import { parseCategoryVocabulary } from "./validate/vocabulary.js";
import type { CategoryVocabulary, EditResult, ReaderEdit } from "../../shared/contracts/edit.ts";

const EDIT_HEADER = "X-Proofread-Edit";

export function isLocalEditMode(): boolean {
  return window.__PROOFREAD_EDIT__ === "local";
}

function apiUrl(path: string): string {
  return new URL(path, window.location.href).href;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`接口返回不是 JSON（HTTP ${response.status}）`);
  }
}

function errorMessage(payload: unknown): string {
  if (typeof payload === "object" && payload !== null && "error" in payload) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === "string") return error;
  }
  return "";
}

export async function fetchCategoryVocabulary(): Promise<CategoryVocabulary> {
  const response = await fetch(apiUrl("api/edit/vocabulary"), { cache: "no-store" });
  const payload = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(payload) || `读取分类词表失败（HTTP ${response.status}）`);
  return parseCategoryVocabulary(payload);
}

async function postEdit(path: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", [EDIT_HEADER]: "1" },
    body: JSON.stringify(body),
  });
  const payload = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(payload) || `写入失败（HTTP ${response.status}）`);
  if (typeof payload !== "object" || payload === null || (payload as { ok?: unknown }).ok !== true) {
    throw new Error(errorMessage(payload) || "写入失败");
  }
  return payload as Record<string, unknown>;
}

export async function applyReaderEdit(book: string, edit: ReaderEdit): Promise<EditResult> {
  const result = await postEdit("api/edit/apply", { book, edit });
  if (
    typeof result.applied !== "number"
    || typeof result.eventId !== "string"
    || typeof result.decisionId !== "string"
    || typeof result.dataVersion !== "string"
  ) {
    throw new Error("写入接口返回格式不正确");
  }
  return {
    applied: result.applied,
    eventId: result.eventId,
    decisionId: result.decisionId,
    dataVersion: result.dataVersion,
    stats: (result.stats as EditResult["stats"]) ?? { unresolved: 0, needs_review: 0, conflicts: 0 },
  };
}

// 撤销一条阅读页改写：正文还原，事件与决策行删除，随后重建
export async function revertReaderEdit(book: string, eventId: string): Promise<EditResult> {
  const result = await postEdit("api/edit/revert", { book, eventId });
  if (
    typeof result.applied !== "number"
    || typeof result.eventId !== "string"
    || typeof result.dataVersion !== "string"
  ) {
    throw new Error("撤销接口返回格式不正确");
  }
  return {
    applied: result.applied,
    eventId: result.eventId,
    decisionId: "",
    dataVersion: result.dataVersion,
    stats: (result.stats as EditResult["stats"]) ?? { unresolved: 0, needs_review: 0, conflicts: 0 },
  };
}
