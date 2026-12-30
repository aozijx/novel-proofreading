// 统一编辑接口：能力探测、分类词表、应用/撤销与补丁导入；dev 中间件与自托管入口共用
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { loadCategoryMap } from "../engine/ledger/vocabulary.ts";
import { applyEdit, EditError, parseReaderEdit, revertEdit } from "../engine/ops/edit.ts";
import { applyPatch, currentDataVersion, parsePatchFile } from "../engine/edit/patch.ts";
import { isWithin, resolveBook } from "../engine/shared/paths.ts";
import { EDIT_API_VERSION } from "../../shared/contracts/edit.ts";
import type { CategoryVocabulary, EditCapabilities, ReaderEdit } from "../../shared/contracts/edit.ts";
import type { JsendError, JsendFail, JsendSuccess } from "../../shared/contracts/api.ts";
import type { ServerConfig } from "./config.ts";

const MAX_BODY = 1024 * 1024;
const MAX_PATCHES = 50;
const MAX_QUEUE_DEPTH = 8;
const EDIT_HEADER = "x-proofread-edit";

class BodyTooLarge extends Error {}
class QueueFullError extends Error {}

function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const value = host.trim().toLowerCase();
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return end > 0 && value.slice(1, end) === "::1";
  }
  const hostname = value.includes(":") ? value.slice(0, value.lastIndexOf(":")) : value;
  if (hostname === "localhost") return true;
  if (!/^127(?:\.\d{1,3}){3}$/.test(hostname)) return false;
  return hostname.split(".").every((part) => Number(part) <= 255);
}

function viaProxy(req: IncomingMessage): boolean {
  return Boolean(
    req.headers["x-forwarded-for"]
    || req.headers["x-forwarded-host"]
    || req.headers.forwarded
    || req.headers["x-real-ip"],
  );
}

export function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

// JSend 封套：success 用 data 承载结果；fail 用 data 说明请求或前置条件问题；error 用于服务端异常
export function sendSuccess<T>(res: ServerResponse, data: T): void {
  const body: JsendSuccess<T> = { status: "success", data };
  sendJson(res, 200, body);
}

export function sendFail(res: ServerResponse, status: number, message: string, reason?: string): void {
  const data: JsendFail["data"] = reason === undefined ? { message } : { message, reason };
  const body: JsendFail = { status: "fail", data };
  sendJson(res, status, body);
}

export function sendError(res: ServerResponse, status: number, message: string, reason?: string): void {
  const body: JsendError = {
    status: "error",
    message,
    code: status,
    ...(reason === undefined ? {} : { data: { reason } }),
  };
  sendJson(res, status, body);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) reject(new BodyTooLarge("请求体过大"));
      else resolvePromise(Buffer.concat(chunks).toString("utf8"));
    });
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

function equalText(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

function basicMatches(header: string, user: string, password: string): boolean {
  if (!header.toLowerCase().startsWith("basic ")) return false;
  let decoded: string;
  try {
    decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
  } catch {
    return false;
  }
  const separator = decoded.indexOf(":");
  if (separator < 0) return false;
  return equalText(decoded.slice(0, separator), user) && equalText(decoded.slice(separator + 1), password);
}

const AUTH_FAILURE_LIMIT = 20;
const AUTH_FAILURE_WINDOW_MS = 60_000;
const authFailures = new Map<string, { count: number; reset: number }>();

function authClient(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? "unknown";
}

function authorized(req: IncomingMessage, res: ServerResponse, config: ServerConfig): boolean {
  if (config.authMode === "none") return true;
  const client = authClient(req);
  const now = Date.now();
  const failure = authFailures.get(client);
  if (failure && failure.reset > now && failure.count >= AUTH_FAILURE_LIMIT) {
    res.setHeader("Retry-After", String(Math.ceil((failure.reset - now) / 1000)));
    sendFail(res, 429, "鉴权失败次数过多，请稍后再试");
    return false;
  }
  if (failure && failure.reset <= now) authFailures.delete(client);
  const header = String(req.headers.authorization ?? "");
  const ok = config.authMode === "token"
    ? equalText(header, `Bearer ${config.token}`)
    : basicMatches(header, config.basicUser, config.basicPassword);
  if (ok) {
    authFailures.delete(client);
    return true;
  }
  const current = authFailures.get(client);
  if (authFailures.size > 1000) authFailures.clear();
  authFailures.set(client, {
    count: current && current.reset > now ? current.count + 1 : 1,
    reset: current && current.reset > now ? current.reset : now + AUTH_FAILURE_WINDOW_MS,
  });
  if (config.authMode === "basic") res.setHeader("WWW-Authenticate", 'Basic realm="proofread"');
  sendFail(res, 401, "需要鉴权");
  return false;
}

export function capabilitiesFor(config: ServerConfig): EditCapabilities {
  return {
    mode: "server",
    api_version: EDIT_API_VERSION,
    apply: true,
    revert: true,
    patches: config.patchHttp,
    vocabulary: true,
  };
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
let queueDepth = 0;

// 同一进程内串行写盘，避免两个请求同时读改写同一批文件
export function enqueue<T>(task: () => Promise<T>): Promise<T> {
  if (queueDepth >= MAX_QUEUE_DEPTH) return Promise.reject(new QueueFullError("服务繁忙，请稍后重试"));
  queueDepth += 1;
  const run = queue.then(task, task);
  queue = run.then(
    () => { queueDepth -= 1; },
    () => { queueDepth -= 1; },
  );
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
    sendFail(res, 405, "只支持 POST");
    return null;
  }
  if (!sameOrigin(req)) {
    sendFail(res, 403, "请求来源不允许");
    return null;
  }
  if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    sendFail(res, 415, "请求必须为 application/json");
    return null;
  }
  if (req.headers[EDIT_HEADER] !== "1") {
    sendFail(res, 403, "缺少编辑请求头");
    return null;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      res.setHeader("Connection", "close");
      sendFail(res, 413, "请求体过大");
      return null;
    }
    sendFail(res, 400, `请求解析失败：${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    sendFail(res, 400, "请求体应为 JSON 对象");
    return null;
  }
  return payload as Record<string, unknown>;
}

function resolveBookOrSend(book: unknown, res: ServerResponse, config: ServerConfig): string | null {
  if (typeof book !== "string" || book === "") {
    sendFail(res, 400, "缺少 book");
    return null;
  }
  const direct = resolve(config.root, book);
  if (!isWithin(config.root, direct)) {
    sendFail(res, 400, "书籍路径越界");
    return null;
  }
  try {
    return resolveBook(book, config.root);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendFail(res, /越界|符号链接/.test(message) ? 400 : 404, message);
    return null;
  }
}

function sendEditError(res: ServerResponse, error: unknown): void {
  if (error instanceof QueueFullError) {
    sendFail(res, 429, error.message);
    return;
  }
  if (error instanceof EditError) {
    console.error(`[edit] ${error.code}: ${error.message}`);
    if (error.code === "build") {
      sendError(res, 500, "写入失败：重建校验未通过，请查看服务端日志", error.code);
      return;
    }
    sendFail(res, statusFor(error.code), error.message, error.code);
    return;
  }
  console.error("[edit] 未处理异常", error);
  sendError(res, 500, "服务端内部错误");
}

export async function handleEditApi(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/api/edit" && !url.pathname.startsWith("/api/edit/")) return false;
  if (config.authMode === "none" && (viaProxy(req) || !isLoopbackHost(req.headers.host))) {
    sendFail(res, 403, "Host 不允许：none 模式只接受 loopback 直连");
    return true;
  }

  if (url.pathname === "/api/edit/capabilities") {
    if (req.method !== "GET") {
      sendFail(res, 405, "只支持 GET");
      return true;
    }
    sendSuccess(res, capabilitiesFor(config));
    return true;
  }
  if (url.pathname === "/api/edit/vocabulary") {
    if (req.method !== "GET") {
      sendFail(res, 405, "只支持 GET");
      return true;
    }
    sendSuccess(res, vocabulary());
    return true;
  }
  if (url.pathname === "/api/edit/apply") {
    if (!authorized(req, res, config)) return true;
    const body = await readPostBody(req, res);
    if (!body) return true;
    const bookDir = resolveBookOrSend(body.book, res, config);
    if (!bookDir) return true;
    let edit: ReaderEdit;
    try {
      edit = parseReaderEdit(body.edit);
    } catch (error) {
      sendEditError(res, error);
      return true;
    }
    try {
      const result = await enqueue(() => applyEdit(bookDir, edit, { apply: true, outDir: config.distDir }));
      sendSuccess(res, result);
    } catch (error) {
      sendEditError(res, error);
    }
    return true;
  }
  if (url.pathname === "/api/edit/revert") {
    if (!authorized(req, res, config)) return true;
    const body = await readPostBody(req, res);
    if (!body) return true;
    const bookDir = resolveBookOrSend(body.book, res, config);
    if (!bookDir) return true;
    try {
      const result = await enqueue(() => revertEdit(bookDir, { eventId: body.eventId }, { apply: true, outDir: config.distDir }));
      sendSuccess(res, result);
    } catch (error) {
      sendEditError(res, error);
    }
    return true;
  }
  if (url.pathname === "/api/edit/patches") {
    if (!config.patchHttp) {
      sendFail(res, 404, "未知的编辑接口");
      return true;
    }
    if (!authorized(req, res, config)) return true;
    const body = await readPostBody(req, res);
    if (!body) return true;
    let patches;
    try {
      patches = parsePatchFile(body.patch ?? body);
    } catch (error) {
      sendEditError(res, error);
      return true;
    }
    if (patches.length > MAX_PATCHES) {
      sendFail(res, 413, `补丁数量过多（最多 ${MAX_PATCHES} 条）`);
      return true;
    }
    const results: Array<{ id: string; eventId: string; decisionId: string; dataVersion: string }> = [];
    const versions = new Map<string, string>();
    for (const patch of patches) {
      const bookDir = resolveBookOrSend(patch.base.book, res, config);
      if (!bookDir) return true;
      try {
        let baseVersion = versions.get(patch.base.book);
        if (baseVersion === undefined) {
          const version = currentDataVersion(config.distDir, patch.base.book);
          if (version !== null) {
            versions.set(patch.base.book, version);
            baseVersion = version;
          }
        }
        const result = await enqueue(() => applyPatch(bookDir, patch, {
          apply: true,
          outDir: config.distDir,
          ...(baseVersion !== undefined ? { baseDataVersion: baseVersion } : {}),
        }));
        results.push({
          id: patch.id,
          eventId: result.eventId,
          decisionId: result.decisionId,
          dataVersion: result.dataVersion,
        });
      } catch (error) {
        sendEditError(res, error);
        return true;
      }
    }
    sendSuccess(res, { results });
    return true;
  }
  sendFail(res, 404, "未知的编辑接口");
  return true;
}
