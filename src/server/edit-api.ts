// 统一编辑接口路由：能力探测、分类词表、应用/撤销与补丁导入；dev 中间件与自托管入口共用
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { applyEdit, dropEdit, revertEdit } from "../engine/ops/edit.ts";
import { EditError } from "../engine/write/errors.ts";
import { parseReaderEdit } from "../engine/write/input.ts";
import { applyPatch, currentContentVersion, parsePatchFile } from "../engine/write/patch.ts";
import { isWithin, resolveBook } from "../engine/common/paths.ts";
import { isDropPatch } from "../../contracts/edit.ts";
import type { ReaderEdit } from "../../contracts/edit.ts";
import type { ServerConfig } from "./config.ts";
import { authorized } from "./auth.ts";
import { capabilitiesFor } from "./capabilities.ts";
import { sendError, sendFail, sendSuccess } from "./jsend.ts";
import { enqueue, QueueFullError } from "./queue.ts";
import { isLoopbackHost, readPostBody, viaProxy } from "./request.ts";
import { vocabulary } from "./vocabulary.ts";

const MAX_PATCHES = 50;

function statusFor(code: string): number {
  if (code === "invalid") return 400;
  if (code === "stale" || code === "conflict" || code === "state") return 409;
  return 500;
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
  // 基址由挂载点推出（根站点 /api/edit，/novel/ 站点 /novel/api/edit），不硬编码
  const base = config.apiBase;
  if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return false;
  const route = url.pathname === base ? "" : url.pathname.slice(base.length + 1);
  if (config.authMode === "none" && (viaProxy(req) || !isLoopbackHost(req.headers.host))) {
    sendFail(res, 403, "Host 不允许：none 模式只接受 loopback 直连");
    return true;
  }

  if (route === "capabilities") {
    if (req.method !== "GET") {
      sendFail(res, 405, "只支持 GET");
      return true;
    }
    sendSuccess(res, capabilitiesFor(config));
    return true;
  }
  if (route === "vocabulary") {
    if (req.method !== "GET") {
      sendFail(res, 405, "只支持 GET");
      return true;
    }
    sendSuccess(res, vocabulary());
    return true;
  }
  if (route === "apply") {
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
  if (route === "revert") {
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
  if (route === "drop") {
    if (!authorized(req, res, config)) return true;
    const body = await readPostBody(req, res);
    if (!body) return true;
    const bookDir = resolveBookOrSend(body.book, res, config);
    if (!bookDir) return true;
    try {
      const result = await enqueue(() => dropEdit(bookDir, { eventId: body.eventId }, { apply: true, outDir: config.distDir }));
      sendSuccess(res, result);
    } catch (error) {
      sendEditError(res, error);
    }
    return true;
  }
  if (route === "patches") {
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
      // 删除补丁没有 base，书与版本直接挂在条目上
      const slug = isDropPatch(patch) ? patch.book : patch.base.book;
      const bookDir = resolveBookOrSend(slug, res, config);
      if (!bookDir) return true;
      try {
        let baseVersion = versions.get(slug);
        if (baseVersion === undefined) {
          const version = currentContentVersion(config.distDir, slug);
          if (version !== null) {
            versions.set(slug, version);
            baseVersion = version;
          }
        }
        const result = await enqueue(() => applyPatch(bookDir, patch, {
          apply: true,
          outDir: config.distDir,
          ...(baseVersion !== undefined ? { baseContentVersion: baseVersion } : {}),
        }));
        results.push({
          id: patch.id,
          eventId: result.eventId,
          decisionId: "decisionId" in result ? result.decisionId : "",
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
