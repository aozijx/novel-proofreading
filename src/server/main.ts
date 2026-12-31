// 自托管写服务入口：API 优先，其次静态资源，最后 SPA fallback
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { loadServerConfig } from "./config.ts";
import { handleWriteApi } from "./write-api.ts";
import { sendError, sendFail } from "./jsend.ts";
import { handleStatic } from "./static.ts";
import type { ServerConfig } from "./config.ts";

export function createRequestHandler(config: ServerConfig) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    void (async () => {
      try {
        if (await handleWriteApi(req, res, config)) return;
        if (await handleStatic(req, res, config)) return;
        if (req.method !== "GET" && req.method !== "HEAD") {
          sendFail(res, 405, "只支持 GET / HEAD");
          return;
        }
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.end("未找到");
      } catch (error) {
        console.error("[serve] 未处理异常", error);
        if (res.headersSent) {
          res.end();
          return;
        }
        sendError(res, 500, "服务端内部错误");
      }
    })();
  };
}

export function createServerFor(config: ServerConfig): Server {
  const server = createServer(createRequestHandler(config));
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  return server;
}

function main(): void {
  let config: ServerConfig;
  try {
    config = loadServerConfig(process.env);
  } catch (error) {
    console.error(`[serve] 启动失败：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }
  const server = createServerFor(config);
  server.on("error", (error) => {
    console.error(`[serve] 监听失败：${error.message}`);
    process.exitCode = 1;
  });
  server.listen(config.port, config.host, () => {
    const address = server.address();
    const actualPort = typeof address === "object" && address !== null ? address.port : config.port;
    const displayHost = config.host.includes(":") ? `[${config.host}]` : config.host;
    console.log(
      `[serve] 监听 http://${displayHost}:${actualPort} · 鉴权 ${config.authMode} · 根 ${config.root} · 静态 ${config.distDir}`,
    );
    if (config.authMode !== "none" && !["localhost", "127.0.0.1", "::1"].includes(config.host)) {
      console.warn("[serve] 警告：非 loopback 监听且为明文 HTTP，请置于 TLS 反向代理之后");
    }
  });
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry) main();
