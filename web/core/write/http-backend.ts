// server 模式：HTTP 写接口、分类词表与鉴权头
import { writeApiHref } from "./api-base.ts";
import { parseCategoryVocabulary } from "../validate/vocabulary.js";
import { devSuffix } from "../../shared/dev-detail.js";
import type { CategoryVocabulary, WriteResult, TextChange, EventUpdate } from "../../../contracts/write.ts";

const WRITE_HEADER = "X-Proofread-Write";
const TOKEN_KEY = "proofread:write-token";

function apiUrl(path: string): string {
  return writeApiHref(path);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storedToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

function errorMessage(payload: unknown): string {
  if (!isRecord(payload)) return "";
  if (payload.status === "fail" && isRecord(payload.data) && typeof payload.data.message === "string") {
    return payload.data.message;
  }
  if (payload.status === "error" && typeof payload.message === "string") return payload.message;
  return "";
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`服务返回的不是数据${devSuffix(`HTTP ${response.status}，解析失败`)}`);
  }
}

// 401 时：Basic 交给浏览器；token 模式提示输入一次并保存到 localStorage
async function requestWithAuth(path: string, init: RequestInit): Promise<Response> {
  const url = apiUrl(path);
  const token = storedToken();
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response = await fetch(url, { ...init, headers });
  if (response.status !== 401) return response;
  const challenge = response.headers.get("www-authenticate") ?? "";
  if (challenge.toLowerCase().startsWith("basic")) {
    throw new Error("这一页要先登录才能编辑，刷新后会弹出登录框");
  }
  const entered = window.prompt("这一页开启了编辑保护，请输入编辑口令：");
  if (!entered) return response;
  try {
    window.localStorage.setItem(TOKEN_KEY, entered);
  } catch {
    // 隐私模式下只在本页使用
  }
  headers.Authorization = `Bearer ${entered}`;
  response = await fetch(url, { ...init, headers });
  return response;
}

export async function fetchCategoryVocabulary(): Promise<CategoryVocabulary> {
  const response = await requestWithAuth("vocabulary", { cache: "no-store" });
  const payload = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(payload) || `分类读不到${devSuffix(`HTTP ${response.status}`)}`);
  if (!isRecord(payload) || payload.status !== "success") {
    throw new Error(errorMessage(payload) || `分类数据不对${devSuffix("响应不是 success 包")}`);
  }
  return parseCategoryVocabulary(payload.data);
}

async function postWrite(path: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await requestWithAuth(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", [WRITE_HEADER]: "1" },
    body: JSON.stringify(body),
  });
  const payload = await readJson(response);
  if (!response.ok) throw new Error(errorMessage(payload) || `没能写入${devSuffix(`HTTP ${response.status}`)}`);
  if (!isRecord(payload) || payload.status !== "success" || !isRecord(payload.data)) {
    throw new Error(errorMessage(payload) || `没能写入${devSuffix("响应不是 success 包")}`);
  }
  return payload.data;
}

export async function writeText(book: string, change: TextChange): Promise<WriteResult> {
  const result = await postWrite("text", { book, change });
  if (
    typeof result.applied !== "number"
    || typeof result.eventId !== "string"
    || typeof result.decisionId !== "string"
    || typeof result.dataVersion !== "string"
  ) {
    throw new Error(`写入结果不完整${devSuffix("text 返回缺字段")}`);
  }
  return {
    applied: result.applied,
    eventId: result.eventId,
    decisionId: result.decisionId,
    dataVersion: result.dataVersion,
    stats: (result.stats as WriteResult["stats"]) ?? { unresolved: 0, needs_review: 0, conflicts: 0 },
  };
}

export async function updateEvent(book: string, update: EventUpdate): Promise<WriteResult> {
  const result = await postWrite("update-event", { book, update });
  if (
    typeof result.applied !== "number"
    || typeof result.eventId !== "string"
    || typeof result.decisionId !== "string"
    || typeof result.dataVersion !== "string"
  ) {
    throw new Error(`写入结果不完整${devSuffix("update-event 返回缺字段")}`);
  }
  return {
    applied: result.applied,
    eventId: result.eventId,
    decisionId: result.decisionId,
    dataVersion: result.dataVersion,
    stats: (result.stats as WriteResult["stats"]) ?? { unresolved: 0, needs_review: 0, conflicts: 0 },
  };
}

export async function restoreText(book: string, eventId: string): Promise<WriteResult> {
  const result = await postWrite("restore-text", { book, eventId });
  if (
    typeof result.applied !== "number"
    || typeof result.eventId !== "string"
    || typeof result.dataVersion !== "string"
  ) {
    throw new Error("还原接口返回格式不正确");
  }
  return {
    applied: result.applied,
    eventId: result.eventId,
    decisionId: "",
    dataVersion: result.dataVersion,
    stats: (result.stats as WriteResult["stats"]) ?? { unresolved: 0, needs_review: 0, conflicts: 0 },
  };
}

export async function deleteEvent(book: string, eventId: string): Promise<WriteResult> {
  const result = await postWrite("delete-event", { book, eventId });
  if (
    typeof result.applied !== "number"
    || typeof result.eventId !== "string"
    || typeof result.dataVersion !== "string"
  ) {
    throw new Error("删除接口返回格式不正确");
  }
  return {
    applied: result.applied,
    eventId: result.eventId,
    decisionId: "",
    dataVersion: result.dataVersion,
    stats: (result.stats as WriteResult["stats"]) ?? { unresolved: 0, needs_review: 0, conflicts: 0 },
  };
}
