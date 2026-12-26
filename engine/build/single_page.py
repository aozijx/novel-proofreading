#!/usr/bin/env python3
"""把 web/ 打成单个自包含 HTML：CSS/JS 内联，构建产物 data/ 下的 JSON 压缩后塞进页面。

用途：本地没有 HTTP 服务、或者要发一个可以点的链接时，一个文件就能跑。
模块按依赖顺序拼成一段 module 脚本；fetch 被改写成先查内嵌数据表。

数据表用 gzip 压缩后内嵌，页面自己用 DecompressionStream 解开：
正文是两百多万字，不压的话单文件二十多 MB，压完只有几 MB。

内嵌用 base85（85 个可打印 ASCII，4 字节→5 字符）而不是 base64（3 字节→4 字符）：
构建产物不需要人读，少一成体积比看得懂重要。字母表刻意避开了尖括号、`&`、引号、反引号、反斜杠、斜杠
这几个在 HTML/JS 里有歧义的字符，于是塞进 <script> 里不用转义，也不会撞出 `</script`。
压完再截断补齐的零字节，靠 data-length 记真实长度。
"""

from __future__ import annotations

from pathlib import Path
import base64
import gzip
import json
import re

from ..config import get
from ..lib.paths import DATA, OUT as BUILD_OUT, WEB

ROOT = Path(__file__).resolve().parents[2]

# base85 字母表：可打印 ASCII 去掉 < > & " ' ` \ /，85 个字符，够用且塞进 HTML 不用转义
ALPHABET = "".join(c for c in map(chr, range(33, 127)) if c not in '<>&"\'`\\/')[:85]

MODULE_ORDER = [
    "shared/dom.js",
    "shared/format.js",
    "shared/labels.js",
    "shared/theme.js",
    "shared/diff.js",
    "shared/templates.js",
    "components/app-header/index.js",
    "core/event-model.js",
    "core/route.js",
    "core/data-client.js",
    "core/book-model.js",
    "components/navigation/nav.js",
    "components/diff-view/index.js",
    "components/context-view/index.js",
    "components/reference-view/index.js",
    "components/sensitive-gate/index.js",
    "review/state.js",
    "review/shared.js",
    "review/api.js",
    "review/detail/panels.js",
    "review/detail/index.js",
    "review/render.js",
    "review/controller.js",
    "review/app.js",
]


RAW_HTML_IMPORT = re.compile(r'^import\s+(\w+)\s+from\s+"([^"]+\.html)\?raw";?\s*$', re.M)


def inline_raw_html_imports(source: str, base: Path) -> str:
    """单页版把 `import x from "./x.html?raw"` 还原成字符串常量，模板已内嵌在页面里。"""
    def replace(match: re.Match[str]) -> str:
        name, relative = match.groups()
        html = (base / relative).read_text(encoding="utf-8")
        return f"const {name} = {json.dumps(html, ensure_ascii=False)};"
    return RAW_HTML_IMPORT.sub(replace, source)


def strip_module_source(source: str) -> str:
    lines = source.splitlines()
    kept: list[str] = []
    skipping_import = False
    skipping_export_block = False
    for line in lines:
        stripped = line.strip()
        if skipping_import:
            if re.search(r'from\s+"[^"]+";?\s*$', stripped):
                skipping_import = False
            continue
        if skipping_export_block:
            if stripped.startswith("};"):
                skipping_export_block = False
            continue
        if stripped.startswith("import "):
            if not re.search(r'from\s+"[^"]+";?\s*$', stripped) and not re.search(r'^import\s+"[^"]+";?$', stripped):
                skipping_import = True
            continue
        if stripped.startswith("export {"):
            if not stripped.endswith("};"):
                skipping_export_block = True
            continue
        stripped = re.sub(r"^export (async function|function|const|let|class) ", r"\1 ", stripped)
        kept.append(stripped)
    return "\n".join(kept)


def base85_encode(data: bytes) -> str:
    """4 字节→5 字符。末尾不足 4 字节按零补齐，真实长度由调用方另记。"""
    padded = data + b"\0" * (-len(data) % 4)
    chunks = []
    for index in range(0, len(padded), 4):
        value = int.from_bytes(padded[index:index + 4], "big")
        digits = [""] * 5
        for slot in range(4, -1, -1):
            value, remainder = divmod(value, 85)
            digits[slot] = ALPHABET[remainder]
        chunks.append("".join(digits))
    return "".join(chunks)


def data_uri_for(relative: str) -> str | None:
    """封面图也内嵌：单页发出去没有服务端，图片路径会 404，换成 data URI 才不破。"""
    path = BUILD_OUT / relative
    if not path.is_file():
        return None
    mime = {"webp": "image/webp", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg"}.get(
        path.suffix.lower().lstrip("."), "application/octet-stream"
    )
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"


def collect_data() -> dict[str, object]:
    payload: dict[str, object] = {}
    for path in sorted(DATA.rglob("*.json")):
        payload[str(path.relative_to(BUILD_OUT)).replace("\\", "/")] = json.loads(path.read_text(encoding="utf-8"))
    catalog = payload.get("data/books.json")
    if isinstance(catalog, dict):
        for entry in catalog.get("books", []):
            cover = entry.get("cover")
            if isinstance(cover, str):
                uri = data_uri_for(cover)
                if uri:
                    entry["cover"] = uri
    return payload


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="cli.py page", description="把 web/ 打成单个自包含 HTML")
    parser.add_argument("-o", "--out", default=get("paths.page"), help="输出路径（相对仓库根），默认见 config.paths.page")
    args = parser.parse_args(argv)
    out = ROOT / args.out

    html = (WEB / "index.html").read_text(encoding="utf-8")

    css = "\n".join(
        (WEB / name).read_text(encoding="utf-8")
        for name in (
            "styles/tokens.css", "styles/base.css", "styles/layout.css",
            "components/navigation/nav.css", "styles/review.css",
        )
    )
    html = re.sub(r'\s*<link rel="stylesheet"[^>]*>', "", html)
    html = re.sub(r'\s*<link rel="preload" as="style"[^>]*>', "", html)
    html = re.sub(r"\s*<noscript><link[^>]*></noscript>", "", html)
    # index.html 里还有一条 <script type="module" src="review/app.js">：单页版把模块内联了，
    # 这条留着会去请求一个不存在的模块目录，file:// 下直接报 CORS，http 下是 404
    html = re.sub(r'\s*<script[^>]*\bsrc="[^"]*"[^>]*></script>', "", html)
    bootstrap = (WEB / "shared/theme-bootstrap.js").read_text(encoding="utf-8")
    html = html.replace("</head>", f"<script>\n{bootstrap}\n</script>\n<style>\n{css}\n</style>\n</head>", 1)

    scripts = "\n\n".join(
        strip_module_source(inline_raw_html_imports((WEB / name).read_text(encoding="utf-8"), (WEB / name).parent))
        for name in MODULE_ORDER
    )
    component_templates = "\n".join(path.read_text(encoding="utf-8") for path in (
        WEB / "components" / "app-header" / "index.html",
        WEB / "components" / "navigation" / "nav.html",
        WEB / "components" / "sensitive-gate" / "index.html",
    ))
    data_json = json.dumps(collect_data(), ensure_ascii=False, separators=(",", ":"))
    # mtime=0：同样的数据每次压出同样的字节，产物可比对
    packed = gzip.compress(data_json.encode("utf-8"), compresslevel=9, mtime=0)
    data_packed = base85_encode(packed)

    shim = r"""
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
      var key = String(path).replace(/^\.\//, "").split("?")[0].split("#")[0];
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
"""
    shim = shim.replace("__ALPHABET__", ALPHABET)
    page = html.replace(
        "</body>",
        f'{component_templates}\n{shim}\n<script type="application/json" id="embedded-data" '
        f'data-encoding="gzip-base85" data-length="{len(packed)}">{data_packed}</script>\n'
        f'<script type="module">\n{scripts}\n</script>\n</body>',
        1,
    )
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page, encoding="utf-8")
    raw = page.encode("utf-8")
    print(
        f"[导出] {out.relative_to(ROOT)}（{len(raw) / 1024 / 1024:.1f} MB，"
        f"内嵌 {len(json.loads(data_json))} 个 JSON，数据 {len(data_json) / 1024 / 1024:.1f} MB → "
        f"{len(data_packed) / 1024 / 1024:.1f} MB base85、{len(packed) / 1024 / 1024:.1f} MB gzip）"
    )
    return 0
