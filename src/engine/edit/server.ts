// 本地写接口：仅由 Vite 开发服务器挂载；读取分类词表、应用单条阅读页改写
import type { IncomingMessage, ServerResponse } from "node:http";
import { loadCategoryMap } from "../ledger/vocabulary.ts";
import { applyEdit, EditError, parseReaderEdit, revertEdit } from "../ops/edit.ts";
import { resolveBook } from "../shared/paths.ts";
import type { CategoryVocabulary, ReaderEdit } from "../../../shared/contracts/edit.ts";

const MAX_BODY = 1024 * 1024;
const EDIT_HEADER = "x-proofread-edit";

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function vocabulary(): CategoryVocabulary {
  const map = loadCategoryMap();
  const labels = map.labels ?? {};
  return {
    version: map.version ?? 0,
    primaries: Object.entries(labels.primary ?? {}).map(([code, label]) => ({ code, label })),
    secondaries: Object.entries(labels.secondary ?? {}).map(([code, label]) => ({
      code,
      label,
      parent: map.secondary_parent?.[code] ?? "",
    })),
  };
}

let queue: Promise<unknown> = Promise.resolve();

// 同一进程内串行写盘，避免两个请求同时读改写同一批文件
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(() => undefined, () => undefined);
  return run;
}

function statusFor(code: string): number {
  if (code === "invalid") return 400;
  if (code === "stale" || code === "conflict" || code === "state") return 409;
  return 500;
}

// 所有 POST 共用同一套入口校验；失败时已回好响应，返回 null
async function readPostBody(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<Record<string, unknown> | null> {
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "只支持 POST" });
    return null;
  }
  if (!sameOrigin(req)) {
    sendJson(res, 403, { ok: false, error: "请求来源不允许" });
    return null;
  }
  if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    sendJson(res, 415, { ok: false, error: "请求必须为 application/json" });
    return null;
  }
  if (req.headers[EDIT_HEADER] !== "1") {
    sendJson(res, 403, { ok: false, error: "缺少编辑请求头" });
    return null;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (error) {
    sendJson(res, 400, {
      ok: false,
      error: `请求解析失败：${error instanceof Error ? error.message : String(error)}`,
    });
    return null;
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    sendJson(res, 400, { ok: false, error: "请求体应为 JSON 对象" });
    return null;
  }
  return payload as Record<string, unknown>;
}

function resolveBookOrSend(book: unknown, res: ServerResponse): string | null {
  if (typeof book !== "string" || book === "") {
    sendJson(res, 400, { ok: false, error: "缺少 book" });
    return null;
  }
  try {
    return resolveBook(book);
  } catch (error) {
    sendJson(res, 404, { ok: false, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

function sendEditError(res: ServerResponse, error: unknown): void {
  if (error instanceof EditError) {
    sendJson(res, statusFor(error.code), { ok: false, error: error.message, code: error.code });
    return;
  }
  sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
}

export async function handleEdit(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/edit")) return false;
  if (url.pathname === "/api/edit/status") {
    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "只支持 GET" });
      return true;
    }
    sendJson(res, 200, { ok: true, version: 1 });
    return true;
  }
  if (url.pathname === "/api/edit/vocabulary") {
    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "只支持 GET" });
      return true;
    }
    sendJson(res, 200, vocabulary());
    return true;
  }
  if (url.pathname === "/api/edit/apply") {
    const body = await readPostBody(req, res);
    if (!body) return true;
    const bookDir = resolveBookOrSend(body.book, res);
    if (!bookDir) return true;
    let edit: ReaderEdit;
    try {
      edit = parseReaderEdit(body.edit);
    } catch (error) {
      sendEditError(res, error);
      return true;
    }
    try {
      const result = await enqueue(() => applyEdit(bookDir, edit, { apply: true }));
      sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      sendEditError(res, error);
    }
    return true;
  }
  if (url.pathname === "/api/edit/revert") {
    const body = await readPostBody(req, res);
    if (!body) return true;
    const bookDir = resolveBookOrSend(body.book, res);
    if (!bookDir) return true;
    try {
      const result = await enqueue(() => revertEdit(bookDir, { eventId: body.eventId }, { apply: true }));
      sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      sendEditError(res, error);
    }
    return true;
  }
  sendJson(res, 404, { ok: false, error: "未知的编辑接口" });
  return true;
}
