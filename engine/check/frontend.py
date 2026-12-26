"""前端护栏：CSS 变量、裸色值、px 字号、模块 import、必要文件。"""
from __future__ import annotations

from pathlib import Path
import re

WEB_CSS_LAYOUT = ("base.css", "layout.css", "review.css", "reader.css", "reader-panels.css", "nav.css", "toolbar.css")
HEX_COLOR = re.compile(r"#[0-9a-fA-F]{3,8}\b")
RGB_COLOR = re.compile(r"\b(?:rgba?|hsla?)\(")
PX_FONT = re.compile(r"font-size:\s*[^;]*\d+px")
VAR_DEF = re.compile(r"^\s*(--[\w-]+):", re.M)
VAR_USE = re.compile(r"var\(\s*(--[\w-]+)")

JS_IMPORT = re.compile(r"import\s*(?:\{([^}]*)\}|(\w+))?\s*from\s*\"[^\"]+\"", re.S)
JS_EXPORT_LIST = re.compile(r"export\s*\{([^}]*)\}", re.S)
JS_EXPORT_DEF = re.compile(r"export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)")
JS_LOCAL_DEF = re.compile(r"^(?:export\s+)?(?:async\s+)?(?:function|const|let|class)\s+(\w+)", re.M)


def _js_names(block: str) -> set[str]:
    names = set()
    for part in block.split(","):
        token = part.strip().split(" as ")[-1].strip()
        if token:
            names.add(token)
    return names


def validate_js_imports(web_dir: Path) -> list[str]:
    """模块拆分最容易漏 import：常量在 A 里用了，B 里没引，页面只在特定数据上炸。

    只认「别的模块确实导出的名字」，本地有定义、或用点号取属性的都不算，
    宁可漏报也不误报。
    """
    errors: list[str] = []
    module_paths = []
    for folder in ("review", "reader", "shared", "core", "components"):
        module_paths.extend((web_dir / folder).rglob("*.js"))
    modules = {path.relative_to(web_dir).as_posix(): path.read_text(encoding="utf-8") for path in sorted(module_paths)}
    if not modules:
        return ["web 下没有脚本"]

    exported: dict[str, set[str]] = {}
    owner: dict[str, str] = {}
    for name, text in modules.items():
        names = set(JS_EXPORT_DEF.findall(text))
        for block in JS_EXPORT_LIST.findall(text):
            names |= _js_names(block)
        exported[name] = names
        for token in names:
            owner.setdefault(token, name)

    for name, text in modules.items():
        imported: set[str] = set()
        for block, default in JS_IMPORT.findall(text):
            imported |= _js_names(block)
            if default:
                imported.add(default)
        local = set(JS_LOCAL_DEF.findall(text))
        body = JS_IMPORT.sub("", text)
        for token in sorted(owner):
            if token in imported or token in local or owner[token] == name:
                continue
            # 点号后面的是属性名，字符串里的更不是引用
            if re.search(rf"(?<![\w.$]){re.escape(token)}\b", body) and not re.search(rf"\.\s*{re.escape(token)}\b", body):
                errors.append(f"{name}: 用了 {token} 却没有 import（定义在 {owner[token]}）")
    return errors


def validate_web(web_dir: Path) -> list[str]:
    """前端护栏：变量不悬空、布局文件不写裸色值、字号不用 px、依赖文件齐备。"""
    errors: list[str] = []
    css = {}
    css_paths = []
    for folder in ("styles", "components", "reader"):
        css_paths.extend((web_dir / folder).rglob("*.css"))
    for path in sorted(css_paths):
        css[path.name] = path.read_text(encoding="utf-8")
    if not css:
        return ["web 下没有样式文件"]

    defined = set()
    used: dict[str, str] = {}
    for name, text in css.items():
        defined |= set(VAR_DEF.findall(text))
        for token in VAR_USE.findall(text):
            used.setdefault(token, name)
    for token, name in sorted(used.items()):
        if token not in defined:
            errors.append(f"{name}: var({token}) 没有定义")

    for name in WEB_CSS_LAYOUT:
        text = css.get(name)
        if text is None:
            errors.append(f"缺少样式文件：{name}")
            continue
        for match in HEX_COLOR.finditer(text):
            errors.append(f"{name}: 出现裸色值 {match.group(0)}，请走 tokens.css 变量")
        for match in RGB_COLOR.finditer(text):
            errors.append(f"{name}: 出现裸色值 {match.group(0)}…，请走 tokens.css 变量")
        for match in PX_FONT.finditer(text):
            errors.append(f"{name}: 字号用了 px（{match.group(0)}），应走 rem")

    for relative in ("index.html", "reader/index.html"):
        page = web_dir / relative
        if not page.is_file():
            errors.append(f"缺少 web/{relative}")
            continue
        html = page.read_text(encoding="utf-8")
        if 'rel="icon"' not in html:
            errors.append(f"{relative}: 缺少 favicon，控制台会一直 404")
        if 'name="theme-color"' not in html:
            errors.append(f"{relative}: 缺少 theme-color，移动端浏览器配色会脱节")

    for required in (
        "review/app.js", "review/render.js", "review/shared.js", "review/state.js", "review/api.js",
        "review/app.js", "review/controller.js", "review/detail/index.js",
        "reader/app.js", "reader/controller.js", "styles/tokens.css", "styles/base.css",
        "styles/layout.css", "styles/review.css", "styles/reader.css", "styles/reader-panels.css",
        "styles/toolbar.css",
        "shared/dom.js", "shared/labels.js",
        "shared/diff.js", "shared/theme.js", "shared/theme-bootstrap.js", "shared/reader-bootstrap.js", "shared/format.js", "shared/templates.js",
        "components/app-header/index.js", "components/app-header/index.html",
        "core/data-client.js", "core/route.js", "core/event-model.js", "core/catalog.js", "core/book-model.js",
        "components/navigation/nav.js", "components/navigation/nav.html", "components/navigation/nav.css",
        "components/sensitive-gate/index.js", "components/sensitive-gate/index.html",
        "components/diff-view/index.js", "components/context-view/index.js", "components/reference-view/index.js",
    ):
        if not (web_dir / required).is_file():
            errors.append(f"缺少脚本：{required}")
    errors.extend(validate_js_imports(web_dir))
    return errors
