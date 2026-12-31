// 写接口请求读取与入口校验：请求体大小、POST / 同源 / JSON 类型 / 写请求头、loopback Host 判定
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendFail } from "./jsend.ts";

const MAX_BODY = 1024 * 1024;
const WRITE_HEADER = "x-proofread-write";

class BodyTooLarge extends Error {}

export function isLoopbackHost(host: string | undefined): boolean {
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

export function viaProxy(req: IncomingMessage): boolean {
  return Boolean(
    req.headers["x-forwarded-for"]
    || req.headers["x-forwarded-host"]
    || req.headers.forwarded
    || req.headers["x-real-ip"],
  );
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

// 所有 POST 共用同一套入口校验；失败时已回好响应，返回 null
export async function readPostBody(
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
  if (req.headers[WRITE_HEADER] !== "1") {
    sendFail(res, 403, "缺少写请求头");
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
