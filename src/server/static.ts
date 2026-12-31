// 自托管静态服务：API 之后、SPA fallback 之前；缓存口径与 docs/guide/deploy.md 对齐
import { createReadStream, lstatSync, statSync } from "node:fs";
import { extname } from "node:path";
import { resolveInside } from "../engine/common/paths.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ServerConfig } from "./config.ts";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
};

export function sendText(res: ServerResponse, status: number, text: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(text);
}

// 直接以文本拒绝请求：静态处理器里各分支统一从这里返回 true（请求已处理）
function reject(res: ServerResponse, status: number, text: string): true {
  sendText(res, status, text);
  return true;
}

function isDataOrAsset(pathname: string): boolean {
  return pathname.startsWith("/data/") || pathname.startsWith("/assets/");
}

function cacheControlFor(pathname: string): string {
  const normalized = pathname.replace(/\/+/g, "/").toLowerCase();
  if (normalized === "/data/books.json") return "no-store";
  if (normalized.startsWith("/data/") || normalized.startsWith("/assets/")) {
    return "public, max-age=31536000, immutable";
  }
  return "no-cache";
}

function serveFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  pathname: string,
): void {
  const stat = statSync(filePath);
  res.statusCode = 200;
  res.setHeader("Content-Type", CONTENT_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream");
  res.setHeader("Content-Length", stat.size);
  res.setHeader("Cache-Control", cacheControlFor(pathname));
  res.setHeader("Accept-Ranges", "none");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.removeHeader("Content-Length");
      res.removeHeader("Accept-Ranges");
      sendText(res, 500, "读取静态文件失败");
    } else {
      res.end();
    }
  });
  stream.pipe(res);
}

export async function handleStatic(
  req: IncomingMessage,
  res: ServerResponse,
  config: ServerConfig,
): Promise<boolean> {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const url = new URL(req.url ?? "/", "http://localhost");
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return reject(res, 400, "无效的请求路径");
  }
  if (pathname.includes("\0")) {
    return reject(res, 400, "无效的请求路径");
  }
  if (pathname.split("/").some((part) => part.startsWith("."))) {
    return reject(res, 404, "未找到");
  }

  // 站点挂载点：子路径部署时先剥离前缀再查文件，前缀之外一律 404
  const siteBase = config.siteBase;
  if (siteBase !== "" && pathname !== siteBase && !pathname.startsWith(`${siteBase}/`)) {
    return reject(res, 404, "未找到");
  }
  const mountPath = siteBase === "" ? pathname : pathname.slice(siteBase.length) || "/";

  let target: string;
  try {
    target = resolveInside(config.distDir, mountPath.replace(/^\/+/, "") || ".");
  } catch {
    return reject(res, 403, "禁止访问该路径");
  }
  if (isDataOrAsset(mountPath)) {
    const normalized = pathname.replace(/\/+/g, "/").toLowerCase();
    if (/^\/data\/[^/]+\/(?:manifest\.json|needs_review\.csv)$/.test(normalized)) {
      return reject(res, 404, "未找到");
    }
  }

  let filePath = target;
  let stat = null;
  try {
    stat = statSync(filePath);
  } catch {
    stat = null;
  }

  const indexFile = (): string | null => {
    try {
      const path = resolveInside(config.distDir, "index.html");
      return statSync(path).isFile() ? path : null;
    } catch {
      return null;
    }
  };

  if (stat?.isDirectory()) {
    // 无目录列表：只有站点根落到 index.html，其余目录直接 404
    if (mountPath !== "/") {
      return reject(res, 404, "未找到");
    }
    const index = indexFile();
    if (!index) {
      return reject(res, 404, "未找到 index.html：请先执行 npm run build");
    }
    filePath = index;
    stat = statSync(filePath);
  }

  if (!stat || !stat.isFile()) {
    if (isDataOrAsset(mountPath) || extname(mountPath) !== "") {
      return reject(res, 404, "未找到");
    }
    // SPA fallback：无扩展名的前端路由回到 index.html
    const index = indexFile();
    if (!index) {
      return reject(res, 404, "未找到 index.html：请先执行 npm run build");
    }
    serveFile(req, res, index, "/index.html");
    return true;
  }

  const extension = extname(filePath).toLowerCase();
  if (!(extension in CONTENT_TYPES)) {
    return reject(res, 404, "未找到");
  }
  if (lstatSync(filePath).isSymbolicLink()) {
    return reject(res, 404, "未找到");
  }
  serveFile(req, res, filePath, mountPath);
  return true;
}
