// 把 web/ 打成单个自包含 HTML：CSS/JS 内联，构建产物 data/ 下的 JSON 压缩后塞进页面。
// 用途：本地没有 HTTP 服务、或者要发一个可以点的链接时，一个文件就能跑。
// 审阅页模块由 Vite 打成单文件脚本（scripts/bundle_single_page.mjs），fetch 被改写成先查内嵌数据表。
// 数据表用 gzip 压缩后内嵌，页面自己用 DecompressionStream 解开：
// 正文是两百多万字，不压的话单文件二十多 MB，压完只有几 MB。
// 内嵌用 base85（85 个可打印 ASCII，4 字节→5 字符）而不是 base64（3 字节→4 字符）：
// 构建产物不需要人读，少一成体积比看得懂重要。字母表刻意避开了尖括号、`&`、引号、反引号、
// 反斜杠、斜杠这几个在 HTML/JS 里有歧义的字符，于是塞进 <script> 里不用转义，也不会撞出 `</script`。
// 压完再截断补齐的零字节，靠 data-length 记真实长度。
import { spawnSync } from "node:child_process";
import { extname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { isDirectory, isFile, listFilesRecursive, readBytes, readText, toPosixPath, writeText } from "../io/fs.ts";
import { CONFIG } from "../shared/config.ts";
import { OUT, ROOT, WEB, displayPath } from "../shared/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { expectPositionals, optionString, parseArgs } from "../ops/args.ts";

const USAGE = "用法：node src/engine/cli/main.ts page [-o/--out <输出路径>]";

// base85 字母表：可打印 ASCII 去掉 < > & " ' ` \ /，85 个字符，够用且塞进 HTML 不用转义
const EXCLUDED = new Set(["<", ">", "&", '"', "'", "`", "\\", "/"]);
export const ALPHABET = Array.from({ length: 94 }, (_, index) => String.fromCharCode(33 + index))
  .filter((char) => !EXCLUDED.has(char))
  .slice(0, 85)
  .join("");

export function base85Encode(data: Uint8Array): string {
  const padded = Buffer.alloc(data.length + ((4 - (data.length % 4)) % 4));
  Buffer.from(data).copy(padded);
  const chunks: string[] = [];
  for (let index = 0; index < padded.length; index += 4) {
    let value = padded.readUInt32BE(index);
    const digits = ["", "", "", "", ""];
    for (let slot = 4; slot >= 0; slot -= 1) {
      digits[slot] = ALPHABET[value % 85] as string;
      value = Math.floor(value / 85);
    }
    chunks.push(digits.join(""));
  }
  return chunks.join("");
}

// 封面图也内嵌：单页发出去没有服务端，图片路径会 404，换成 data URI 才不破
export function dataUriFor(outDir: string, relativePath: string): string | null {
  const path = join(outDir, relativePath);
  if (!isFile(path)) return null;
  const mime = ({
    webp: "image/webp",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
  } as Record<string, string>)[extname(path).slice(1).toLowerCase()] ?? "application/octet-stream";
  return `data:${mime};base64,${readBytes(path).toString("base64")}`;
}

export function collectData(outDir: string = OUT): Record<string, unknown> {
  const dataDir = join(outDir, "data");
  const payload: Record<string, unknown> = {};
  if (!isDirectory(dataDir)) return payload;
  const files = listFilesRecursive(dataDir)
    .filter((name) => name.endsWith(".json"))
    .toSorted(compareCodePoints);
  for (const name of files) {
    const key = toPosixPath(relative(outDir, join(dataDir, name)));
    payload[key] = JSON.parse(readText(join(dataDir, name)));
  }
  const catalog = payload["data/books.json"];
  if (typeof catalog === "object" && catalog !== null && !Array.isArray(catalog)) {
    const books = (catalog as Record<string, unknown>).books;
    if (Array.isArray(books)) {
      for (const entry of books) {
        if (typeof entry !== "object" || entry === null) continue;
        const record = entry as Record<string, unknown>;
        const cover = record.cover;
        if (typeof cover === "string") {
          const uri = dataUriFor(outDir, cover);
          if (uri) record.cover = uri;
        }
      }
    }
  }
  return payload;
}

// 用 Node + Vite 把审阅页入口打成单文件脚本：TS、?raw 模板与模块合并都交给 Vite
export function bundleReviewScript(): string {
  const bundler = join(ROOT, "scripts", "bundle_single_page.mjs");
  const completed = spawnSync(process.execPath, [bundler], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (completed.error) {
    throw new Error(`单页导出失败：${completed.error.message}`);
  }
  if (completed.status !== 0) {
    const detail = (completed.stderr || completed.stdout || "").trim();
    throw new Error(`单页导出失败：${detail}`);
  }
  return completed.stdout.replaceAll("</script", "<\\/script");
}

const SHIM = `
<script>
  // 单文件版：数据 gzip+base85 内嵌，fetch 先解压再查表；没有服务端也能跑
  (function () {
    var tablePromise = null;
    var ALPHABET = "__ALPHABET__";
    var DIGITS = {};
    for (var d = 0; d < ALPHABET.length; d += 1) DIGITS[ALPHABET.charAt(d)] = d;
    function bytesOf(text, length) {
      // base85：5 字符→4 字节，末组补齐的零字节按真实长度截掉
      var out = new Uint8Array(Math.ceil(text.length / 5) * 4);
      var at = 0;
      for (var i = 0; i < text.length; i += 5) {
        var value = 0;
        for (var j = 0; j < 5; j += 1) value = value * 85 + DIGITS[text.charAt(i + j)];
        out[at] = Math.floor(value / 16777216) % 256;
        out[at + 1] = Math.floor(value / 65536) % 256;
        out[at + 2] = Math.floor(value / 256) % 256;
        out[at + 3] = value % 256;
        at += 4;
      }
      return out.subarray(0, length);
    }
    function loadTable() {
      if (tablePromise) return tablePromise;
      tablePromise = Promise.resolve().then(function () {
        if (typeof DecompressionStream !== "function") {
          throw new Error("当前浏览器不支持 DecompressionStream，解不开内嵌数据；请直接访问 web/ 站点");
        }
        var node = document.getElementById("embedded-data");
        var compressed = bytesOf(node.textContent.trim(), Number(node.getAttribute("data-length")));
        var stream = new Response(compressed).body
          .pipeThrough(new DecompressionStream("gzip"));
        return new Response(stream).text().then(function (text) { return JSON.parse(text); });
      });
      return tablePromise;
    }
    function keyOf(path) {
      var key = String(path).replace(/^\\.\\//, "").split("?")[0].split("#")[0];
      try { key = decodeURI(key); } catch (error) {}
      return key;
    }
    var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
    window.fetch = function (path, options) {
      if (typeof path === "string" && path.indexOf("data/") === 0) {
        return loadTable().then(function (table) {
          var payload = table[keyOf(path)];
          if (payload !== undefined) {
            return {
              ok: true,
              status: 200,
              json: function () { return Promise.resolve(payload); },
              text: function () { return Promise.resolve(JSON.stringify(payload)); },
            };
          }
          return { ok: false, status: 404, json: function () { return Promise.reject(new Error("404")); } };
        });
      }
      if (nativeFetch) return nativeFetch(path, options);
      return Promise.reject(new Error("no fetch"));
    };
  })();
</script>
`;

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [
    {
      name: "out",
      flags: ["-o", "--out"],
      takesValue: true,
      defaultValue: CONFIG.paths.page,
    },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  expectPositionals(parsed, 0, 0, USAGE);
  const out = resolve(ROOT, optionString(parsed, "out"));

  let html = readText(join(WEB, "index.html"));
  const css = [
    "styles/tokens.css",
    "styles/base.css",
    "styles/layout.css",
    "components/navigation/nav.css",
    "styles/review.css",
  ].map((name) => readText(join(WEB, name))).join("\n");
  html = html.replace(/\s*<link rel="stylesheet"[^>]*>/g, "");
  html = html.replace(/\s*<link rel="preload" as="style"[^>]*>/g, "");
  html = html.replace(/\s*<noscript><link[^>]*><\/noscript>/g, "");
  // index.html 里还有一条 <script type="module" src="review/app.ts">：单页版把模块内联了，
  // 这条留着会去请求一个不存在的模块目录，file:// 下直接报 CORS，http 下是 404
  html = html.replace(/\s*<script[^>]*\bsrc="[^"]*"[^>]*><\/script>/g, "");
  const bootstrap = readText(join(WEB, "shared/theme-bootstrap.js"));
  // 用函数返回替换内容，避免内联脚本/CSS/数据里的 `$&`、`$'` 被 String.replace 当成替换模板
  html = html.replace("</head>", () => `<script>\n${bootstrap}\n</script>\n<style>\n${css}\n</style>\n</head>`);

  const scripts = bundleReviewScript();
  const componentTemplates = [
    join(WEB, "components", "app-header", "index.html"),
    join(WEB, "components", "navigation", "nav.html"),
    join(WEB, "components", "sensitive-gate", "index.html"),
  ].map((path) => readText(path)).join("\n");
  const data = collectData();
  const dataJson = JSON.stringify(data);
  // mtime=0：同样的数据每次压出同样的字节，产物可比对（Node gzip 头固定写 0）
  const packed = gzipSync(Buffer.from(dataJson, "utf8"), { level: 9 });
  const dataPacked = base85Encode(packed);
  const shim = SHIM.replace("__ALPHABET__", () => ALPHABET);
  const page = html.replace(
    "</body>",
    () =>
      `${componentTemplates}\n${shim}\n<script type="application/json" id="embedded-data" ` +
      `data-encoding="gzip-base85" data-length="${packed.length}">${dataPacked}</script>\n` +
      `<script type="module">\n${scripts}\n</script>\n</body>`,
  );
  writeText(out, page);
  const rawBytes = Buffer.byteLength(page, "utf8");
  const dataBytes = Buffer.byteLength(dataJson, "utf8");
  const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);
  console.log(
    `[导出] ${displayPath(out)}（${mb(rawBytes)} MB，内嵌 ${Object.keys(data).length} 个 JSON，` +
      `数据 ${mb(dataBytes)} MB → ${mb(dataPacked.length)} MB base85、${mb(packed.length)} MB gzip）`,
  );
  return 0;
}
