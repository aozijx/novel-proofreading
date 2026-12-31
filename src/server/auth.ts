// 写接口鉴权：token / basic 比对（时序安全）与来源失败限流
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { sendFail } from "./jsend.ts";
import type { ServerConfig } from "./config.ts";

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

export function authorized(req: IncomingMessage, res: ServerResponse, config: ServerConfig): boolean {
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
