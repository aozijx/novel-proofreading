// 前端护栏：CSS 变量、裸色值、px 字号、模块 import、必要文件；与 engine/check/frontend.py 对齐
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { compareCodePoints } from "../text/unicode.ts";

const WEB_CSS_LAYOUT = ["base.css", "layout.css", "review.css", "reader.css", "reader-panels.css", "nav.css", "toolbar.css"];
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/g;
const RGB_COLOR = /\b(?:rgba?|hsla?)\(/g;
const PX_FONT = /font-size:\s*[^;]*\d+px/g;
const VAR_DEF = /^\s*(--[\w-]+):/gm;
const VAR_USE = /var\(\s*(--[\w-]+)/g;
const JS_IMPORT = /import\s*(?:\{([^}]*)\}|(\w+))?\s*from\s*"[^"]+"/gs;
const JS_REEXPORT = /export\s*(?:type\s*)?\{[^}]*\}\s*from\s*"[^"]+"/gs;
const JS_EXPORT_LIST = /export\s*\{([^}]*)\}/gs;
const JS_EXPORT_DEF = /export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/g;
const JS_LOCAL_DEF = /^(?:export\s+)?(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm;

function collectFiles(root: string, extension: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(extension)) files.push(full);
    }
  };
  walk(root);
  return files.sort(compareCodePoints);
}

function findAll(pattern: RegExp, text: string): RegExpExecArray[] {
  pattern.lastIndex = 0;
  return [...text.matchAll(pattern)];
}

function jsNames(block: string): Set<string> {
  const names = new Set<string>();
  for (const part of block.split(",")) {
    const token = (part.trim().split(" as ").pop() ?? "").trim();
    if (token) names.add(token);
  }
  return names;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// 模块拆分最容易漏 import：只认「别的模块确实导出的名字」，本地有定义、或用点号取属性的都不算
export function validateJsImports(webDir: string): string[] {
  const errors: string[] = [];
  const modulePaths: string[] = [];
  for (const folder of ["review", "reader", "shared", "core", "components", "types"]) {
    modulePaths.push(...collectFiles(join(webDir, folder), ".ts"));
  }
  modulePaths.push(join(webDir, "types.ts"));
  const modules = new Map<string, string>();
  for (const path of modulePaths.sort(compareCodePoints)) {
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const relativePath = path.slice(webDir.length + 1).replaceAll("\\", "/");
    modules.set(relativePath, text);
  }
  if (modules.size === 0) return ["web 下没有脚本"];

  const owner = new Map<string, string>();
  for (const [name, text] of modules) {
    const names = new Set<string>(findAll(JS_EXPORT_DEF, text).map((match) => match[1] as string));
    for (const match of findAll(JS_EXPORT_LIST, text)) {
      for (const token of jsNames(match[1] ?? "")) names.add(token);
    }
    for (const token of names) {
      if (!owner.has(token)) owner.set(token, name);
    }
  }

  for (const [name, text] of modules) {
    const imported = new Set<string>();
    for (const match of findAll(JS_IMPORT, text)) {
      for (const token of jsNames(match[1] ?? "")) imported.add(token);
      if (match[2]) imported.add(match[2]);
    }
    const local = new Set<string>(findAll(JS_LOCAL_DEF, text).map((match) => match[1] as string));
    const body = text.replace(JS_REEXPORT, "").replace(JS_IMPORT, "");
    for (const token of [...owner.keys()].sort(compareCodePoints)) {
      if (imported.has(token) || local.has(token) || owner.get(token) === name) continue;
      const escaped = escapeRegExp(token);
      const direct = new RegExp(`(?<![\\w.$])${escaped}\\b`);
      const dotted = new RegExp(`\\.\\s*${escaped}\\b`);
      // 点号后面的是属性名，字符串里的更不是引用
      if (direct.test(body) && !dotted.test(body)) {
        errors.push(`${name}: 用了 ${token} 却没有 import（定义在 ${owner.get(token) as string}）`);
      }
    }
  }
  return errors;
}

// 前端护栏：变量不悬空、布局文件不写裸色值、字号不用 px、依赖文件齐备
export function validateWeb(webDir: string): string[] {
  const errors: string[] = [];
  const css = new Map<string, string>();
  const cssPaths: string[] = [];
  for (const folder of ["styles", "components", "reader"]) {
    cssPaths.push(...collectFiles(join(webDir, folder), ".css"));
  }
  for (const path of cssPaths.sort(compareCodePoints)) {
    css.set(basename(path), readFileSync(path, "utf8"));
  }
  if (css.size === 0) return ["web 下没有样式文件"];

  const defined = new Set<string>();
  const used = new Map<string, string>();
  for (const [name, text] of css) {
    for (const match of findAll(VAR_DEF, text)) defined.add(match[1] as string);
    for (const match of findAll(VAR_USE, text)) {
      const token = match[1] as string;
      if (!used.has(token)) used.set(token, name);
    }
  }
  for (const token of [...used.keys()].sort(compareCodePoints)) {
    if (!defined.has(token)) {
      errors.push(`${used.get(token) as string}: var(${token}) 没有定义`);
    }
  }

  for (const name of WEB_CSS_LAYOUT) {
    const text = css.get(name);
    if (text === undefined) {
      errors.push(`缺少样式文件：${name}`);
      continue;
    }
    for (const match of findAll(HEX_COLOR, text)) {
      errors.push(`${name}: 出现裸色值 ${match[0]}，请走 tokens.css 变量`);
    }
    for (const match of findAll(RGB_COLOR, text)) {
      errors.push(`${name}: 出现裸色值 ${match[0]}…，请走 tokens.css 变量`);
    }
    for (const match of findAll(PX_FONT, text)) {
      errors.push(`${name}: 字号用了 px（${match[0]}），应走 rem`);
    }
  }

  for (const relative of ["index.html", "reader/index.html"]) {
    const page = join(webDir, relative);
    let html: string;
    try {
      html = readFileSync(page, "utf8");
    } catch {
      errors.push(`缺少 web/${relative}`);
      continue;
    }
    if (!html.includes('rel="icon"')) {
      errors.push(`${relative}: 缺少 favicon，控制台会一直 404`);
    }
    if (!html.includes('name="theme-color"')) {
      errors.push(`${relative}: 缺少 theme-color，移动端浏览器配色会脱节`);
    }
  }

  for (const required of [
    "types.ts",
    "types/catalog.ts", "types/chapter.ts", "types/components.ts", "types/event.ts",
    "types/route.ts", "types/settings.ts",
    "review/app.ts", "review/render.ts", "review/shared.ts", "review/state.ts", "review/api.ts",
    "review/controller.ts", "review/loader.ts", "review/detail/index.ts", "review/detail/panels.ts",
    "reader/app.ts", "reader/controller.ts", "reader/loader.ts", "reader/store.ts", "reader/settings-model.ts",
    "reader/settings-view.ts", "reader/focus.ts", "reader/panels.ts", "reader/sensitive.ts",
    "reader/chapter.ts", "reader/content.ts", "reader/events.ts", "reader/inspector.ts",
    "styles/tokens.css", "styles/base.css",
    "styles/layout.css", "styles/review.css", "styles/reader.css", "styles/reader-panels.css",
    "styles/toolbar.css",
    "shared/dom.ts", "shared/labels.ts", "shared/reader-config.json", "shared/reader-config.ts",
    "shared/diff.ts", "shared/theme.ts", "shared/theme-bootstrap.js", "shared/reader-bootstrap.js", "shared/format.ts", "shared/templates.ts",
    "components/app-header/index.ts", "components/app-header/index.html",
    "core/data-client.ts", "core/route.ts", "core/event-model.ts", "core/catalog.ts", "core/book-model.ts",
    "core/request-gate.ts",
    "core/validate.ts", "core/validate/shared.ts", "core/validate/catalog.ts", "core/validate/event.ts", "core/validate/chapter.ts",
    "components/navigation/nav.ts", "components/navigation/nav.html", "components/navigation/nav.css",
    "components/sensitive-gate/index.ts", "components/sensitive-gate/index.html",
    "components/diff-view/index.ts", "components/context-view/index.ts", "components/reference-view/index.ts",
  ]) {
    try {
      readFileSync(join(webDir, required));
    } catch {
      errors.push(`缺少脚本：${required}`);
    }
  }
  errors.push(...validateJsImports(webDir));
  return errors;
}
