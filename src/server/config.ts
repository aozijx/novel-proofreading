// 自托管写服务配置：WRITE_ROOT / WRITE_DIST_DIR / 监听地址 / 鉴权 / 补丁 HTTP 开关 / 站点挂载点
import { resolve } from "node:path";
import { existsSync, realpathSync } from "node:fs";
import { ROOT, isWithin } from "../engine/common/paths.ts";
import { writeApiBasePath, siteBasePath } from "../../contracts/api.ts";

export type AuthMode = "none" | "token" | "basic";

export interface ServerConfig {
  root: string;
  distDir: string;
  host: string;
  port: number;
  authMode: AuthMode;
  token: string;
  basicUser: string;
  basicPassword: string;
  patchHttp: boolean;
  // 站点挂载点前缀（"" = 根，"/novel" = 子路径），静态服务按它剥离 URL 前缀
  siteBase: string;
  // 写接口基址（挂载点 + api/write）；与前端 import.meta.env.BASE_URL 推出的值必然一致
  apiBase: string;
}

export const DEFAULT_PORT = 4174;

export function isLoopback(host: string): boolean {
  const value = host.trim().toLowerCase();
  if (value === "localhost" || value === "::1" || value === "0:0:0:0:0:0:0:1") return true;
  return /^127(?:\.\d{1,3}){3}$/.test(value);
}

function readAuthMode(raw: string | undefined): AuthMode {
  const value = (raw ?? "none").trim().toLowerCase();
  if (value === "none" || value === "token" || value === "basic") return value;
  throw new Error(`WRITE_AUTH_MODE 只支持 none / token / basic，当前为：${raw}`);
}

export function loadServerConfig(
  env: Record<string, string | undefined>,
  defaultRoot: string = ROOT,
): ServerConfig {
  const root = resolve(env.WRITE_ROOT || defaultRoot);
  const distDir = resolve(root, env.WRITE_DIST_DIR || "dist");
  if (distDir === root || !isWithin(root, distDir)) {
    throw new Error(`WRITE_DIST_DIR 必须落在 WRITE_ROOT 内且不能是根目录：${env.WRITE_DIST_DIR ?? "dist"}`);
  }
  const realRoot = existsSync(root) ? realpathSync(root) : root;
  if (existsSync(distDir)) {
    const realDist = realpathSync(distDir);
    if (!isWithin(realRoot, realDist)) {
      throw new Error(`WRITE_DIST_DIR 的真实路径越出 WRITE_ROOT：${env.WRITE_DIST_DIR ?? "dist"}`);
    }
  }

  const host = (env.WRITE_HOST || "127.0.0.1").trim();
  if (host === "") throw new Error("WRITE_HOST 不能为空");
  const portText = env.WRITE_PORT || String(DEFAULT_PORT);
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`WRITE_PORT 必须是 1-65535 的整数：${portText}`);
  }

  const authMode = readAuthMode(env.WRITE_AUTH_MODE);
  const token = env.WRITE_TOKEN || "";
  const basicUser = env.WRITE_BASIC_USER || "";
  const basicPassword = env.WRITE_BASIC_PASSWORD || "";
  if (authMode === "token" && token === "") throw new Error("WRITE_AUTH_MODE=token 需要 WRITE_TOKEN");
  if (authMode === "basic" && (basicUser === "" || basicPassword === "")) {
    throw new Error("WRITE_AUTH_MODE=basic 需要 WRITE_BASIC_USER 与 WRITE_BASIC_PASSWORD");
  }
  if (authMode === "none" && !isLoopback(host)) {
    throw new Error(`WRITE_AUTH_MODE=none 只能绑定 loopback 地址，当前 WRITE_HOST=${host}`);
  }

  const patchHttp = (env.WRITE_PATCH_HTTP || "off").trim().toLowerCase() === "on";
  // 挂载点一处配置决定两端：静态前缀与接口基址都由 SITE_BASE 推出
  const siteBase = siteBasePath(env.SITE_BASE);

  return {
    root,
    distDir,
    siteBase,
    apiBase: writeApiBasePath(env.SITE_BASE),
    host,
    port,
    authMode,
    token,
    basicUser,
    basicPassword,
    patchHttp,
  };
}
