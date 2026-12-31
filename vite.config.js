// Vite 只负责前端：web/ 为源码根，构建产物写入 dist/；书籍数据由引擎生成在 dist/data/。
import { createReadStream, existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { WRITE_API_SEGMENT, normalizeSiteBase, siteBasePath } from "./contracts/api.ts";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const webRoot = resolve(projectRoot, "web");
const outDir = resolve(projectRoot, "dist");
const dataDir = resolve(outDir, "data");

const CONTENT_TYPES = {
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

const readerBootstrapPath = resolve(webRoot, "shared/reader-bootstrap.js");
const readerConfigPath = resolve(webRoot, "shared/reader-config.json");

// 首屏主题/阅读设置脚本必须同步执行，保持普通 <script> 并直接内联进 HTML，避免闪屏与产物 404。
// 阅读设置预置脚本与前端模块共用 reader-config.json：这里把同一份配置注入内联脚本。
function inlineBootstraps() {
  return {
    name: "proofread-inline-bootstraps",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        return html.replace(/<script src="([^"]+)"><\/script>/g, (match, src) => {
          const filePath = resolve(dirname(ctx.filename), src);
          if (!filePath.startsWith(webRoot + sep)) return match;
          let code = readFileSync(filePath, "utf8").trim();
          if (filePath === readerBootstrapPath) {
            code = `var __READER_CONFIG__ = ${readFileSync(readerConfigPath, "utf8").trim()};\n${code}`;
          }
          return `<script>\n${code}\n</script>`;
        });
      },
    },
  };
}

// 开发服务器把 /data/* 映射到引擎生成的 dist/data/*；构建后由静态服务器直接提供同一路径
function generatedData() {
  return {
    name: "proofread-generated-data",
    configureServer(server) {
      server.middlewares.use("/data", (req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        let pathname;
        try {
          pathname = decodeURIComponent((req.url || "/").split("?")[0]);
        } catch {
          res.statusCode = 400;
          res.end("无效的数据路径");
          return;
        }
        if (pathname.split("/").some((part) => part.startsWith("."))) {
          res.statusCode = 404;
          res.end("未找到");
          return;
        }
        if (/^\/(?:data\/)?[^/]+\/(?:manifest\.json|needs_review\.csv)$/i.test(pathname.replace(/\/+/g, "/"))) {
          res.statusCode = 404;
          res.end("未找到");
          return;
        }
        const filePath = resolve(dataDir, `.${pathname}`);
        if (filePath !== dataDir && !filePath.startsWith(dataDir + sep)) {
          res.statusCode = 403;
          res.end("禁止访问数据目录之外的文件");
          return;
        }
        const realDataDir = existsSync(dataDir) ? realpathSync(dataDir) : dataDir;
        try {
          if (lstatSync(filePath).isSymbolicLink()) {
            res.statusCode = 403;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end("禁止访问符号链接");
            return;
          }
          const realFilePath = realpathSync(filePath);
          if (realFilePath !== realDataDir && !realFilePath.startsWith(realDataDir + sep)) {
            res.statusCode = 403;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end("禁止访问数据目录之外的文件");
            return;
          }
          const stat = statSync(filePath);
          if (!stat.isFile()) throw new Error("not a file");
          res.statusCode = 200;
          res.setHeader("Content-Type", CONTENT_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream");
          res.setHeader("Content-Length", stat.size);
          res.setHeader("Cache-Control", "no-store");
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          createReadStream(filePath).pipe(res);
        } catch {
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(`未找到 ${pathname}：请先执行 npm run build:data 生成书籍数据`);
        }
      });
    },
  };
}

// 本地写接口：只在开发服务器挂载；构建与静态托管不提供写入口
function writeApi(apiBase, mountPrefix, mountBase) {
  const apiEntry = pathToFileURL(resolve(projectRoot, "src/server/write-api.ts")).href;
  const configEntry = pathToFileURL(resolve(projectRoot, "src/server/config.ts")).href;
  // 子路径开发时 vite 可能先剥掉 base 再进插件中间件，两种形态都接受，统一改写成完整基址
  const candidates = mountPrefix !== "" && apiBase.startsWith(mountPrefix)
    ? [apiBase, apiBase.slice(mountPrefix.length)]
    : [apiBase];
  return {
    name: "proofread-write-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const raw = req.url || "";
        const pathname = raw.split("?")[0];
        const match = candidates
          .map((candidate) => (pathname === candidate
            ? { rest: "" }
            : pathname.startsWith(`${candidate}/`) ? { rest: pathname.slice(candidate.length) } : null))
          .find((hit) => hit !== null);
        if (!match) {
          next();
          return;
        }
        req.url = `${apiBase}${match.rest}${raw.slice(pathname.length)}`;
        try {
          const { handleWriteApi } = await import(apiEntry);
          const { loadServerConfig } = await import(configEntry);
          const config = loadServerConfig({
            ...process.env,
            WRITE_ROOT: projectRoot,
            WRITE_HOST: "127.0.0.1",
            SITE_BASE: mountBase,
          }, projectRoot);
          const handled = await handleWriteApi(req, res, config);
          if (!handled) next();
        } catch (error) {
          if (res.headersSent) {
            res.end();
            return;
          }
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          // JSend error 封套：服务端异常用 message 说明，code 与 HTTP 状态码一致
          res.end(JSON.stringify({
            status: "error",
            message: error instanceof Error ? error.message : String(error),
            code: 500,
          }));
        }
      });
    },
  };
}

// 部署挂载点：vite 的 base 与接口基址都由 SITE_BASE 一处推出（缺省 ./，即随页面相对）。
// 前端只用 import.meta.env.BASE_URL 读同一真源，不再从页面位置推导接口地址。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, projectRoot, "");
  const base = normalizeSiteBase(env.SITE_BASE);
  const mountPrefix = siteBasePath(env.SITE_BASE);
  const apiBase = `${mountPrefix}/${WRITE_API_SEGMENT}`;
  return {
    root: webRoot,
    base,
    publicDir: false,
    appType: "spa",
    plugins: [inlineBootstraps(), generatedData(), writeApi(apiBase, mountPrefix, base)],
    server: {
      open: true,
      port: 5173,
      fs: {
        allow: [projectRoot],
      },
      // 启动时预热应用入口与两个按需加载的视图，首次打开少等模块转换
      warmup: {
        clientFiles: [
          resolve(webRoot, "app.ts"),
          resolve(webRoot, "views/reader.ts"),
          resolve(webRoot, "views/review.ts"),
          resolve(webRoot, "shared/templates.ts"),
        ],
      },
    },
    preview: {
      open: true,
      port: 4173,
    },
    build: {
      outDir,
      emptyOutDir: true,
      // Vite 8 默认基线：Chrome/Edge 111+、Firefox 114+、Safari 16.4+（比 es2022 新）
      target: "baseline-widely-available",
      // 页面只有图标与封面，小资源内联成 data URI，减少首屏请求
      assetsInlineLimit: 4096,
      rollupOptions: {
        input: resolve(webRoot, "index.html"),
      },
    },
  };
});
