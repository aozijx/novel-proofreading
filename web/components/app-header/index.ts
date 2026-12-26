// 两页共享页头：保留既有 DOM ID，业务控制器无需区分模板来源
import { templatesFromHTML } from "../../shared/templates.js";
import { child } from "../../shared/dom.js";
import appHeaderHtml from "./index.html?raw";
import { bindThemeToggle } from "../../shared/theme.js";

// 主题图标不放进模板 HTML：部分开发服务器（如 VS Code Live Server）会向含内联 <svg> 的 HTML 片段注入脚本，
// 导致模板被截断；图标在这里按 DOM 插入，模板保持纯结构。
// 图标取自 Primer Octicons（MIT）：moon-16 / sun-16
const THEME_ICONS = `
  <svg class="icon icon-moon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M9.598 1.591a.749.749 0 0 1 .785-.175 7.001 7.001 0 1 1-8.967 8.967.75.75 0 0 1 .961-.96 5.5 5.5 0 0 0 7.046-7.046.75.75 0 0 1 .175-.786Zm1.616 1.945a7 7 0 0 1-7.678 7.678 5.499 5.499 0 0 1-7.678 7.678Z"/>
  </svg>
  <svg class="icon icon-sun" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M8 12a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-1.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm5.657-8.157a.75.75 0 0 1 0 1.061l-1.061 1.06a.75.75 0 0 1-1.275-.326.749.749 0 0 1 .215-.734l1.06-1.06a.75.75 0 0 1 1.061 0Zm-9.193 9.193a.75.75 0 0 1 0 1.06l-1.06 1.061a.75.75 0 0 1-1.061-1.06l1.06-1.061a.75.75 0 0 1 1.061 0ZM8 0a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V.75A.75.75 0 0 1 8 0ZM3 8a.75.75 0 0 1-.75.75H.75a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 3 8Zm13 0a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 16 8Zm-8 5a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 8 13Zm3.536-1.464a.75.75 0 0 1 1.06 0l1.061 1.06a.75.75 0 0 1-1.06 1.061l-1.061-1.06a.75.75 0 0 1 0-1.061ZM2.343 2.343a.75.75 0 0 1 1.061 0l1.06 1.061a.751.751 0 0 1-.018 1.042.751.751 0 0 1-1.042.018l-1.06-1.06a.75.75 0 0 1 0-1.06Z"/>
  </svg>`;

const templates = templatesFromHTML(
  ["app-header-template", "reader-toolbar-template"],
  appHeaderHtml,
);

class AppHeaderElement extends HTMLElement {
  connectedCallback(): void {
    if (this.querySelector(".app-header")) return;
    const fragment = templates["app-header-template"].content.cloneNode(true) as DocumentFragment;
    const reader = this.getAttribute("mode") === "reader";
    const header = child<HTMLElement>(fragment, ".app-header", "页头模板");
    const brand = child<HTMLAnchorElement>(fragment, "[data-brand]", "页头模板");
    const modeLink = child<HTMLAnchorElement>(fragment, "[data-mode-link]", "页头模板");

    child(fragment, "[data-brand-seal]", "页头模板").textContent = reader ? "阅" : "校";
    child(fragment, "[data-brand-name]", "页头模板").textContent = reader ? "小说阅读" : "小说校对";
    child(fragment, "#book-title", "页头模板").textContent = reader ? "小说阅读" : "小说校对审阅台";
    child(fragment, "#theme-toggle", "页头模板").innerHTML = THEME_ICONS;

    if (reader) {
      header.classList.add("reader-header");
      brand.href = "../index.html";
      brand.setAttribute("aria-label", "返回小说校对审阅台");
      const coverButton = child(fragment, "#book-cover-button", "页头模板");
      child(fragment, "#book-cover", "页头模板").hidden = true;
      const coverHolder = document.createElement("span");
      coverHolder.className = "reader-cover";
      coverHolder.append(...coverButton.childNodes);
      coverButton.replaceWith(coverHolder);
      modeLink.id = "review-link";
      modeLink.href = "../index.html";
      modeLink.textContent = "审阅台";
      // 阅读工具放在书头右侧（.book-heading 之后），随页头常驻，不再随正文滚动
      const tools = child<HTMLElement>(fragment, "[data-header-tools]", "页头模板");
      tools.append(templates["reader-toolbar-template"].content.cloneNode(true));
      tools.hidden = false;
    } else {
      brand.removeAttribute("href");
      modeLink.id = "reader-link";
      modeLink.href = "reader/";
      modeLink.textContent = "阅读";
    }

    this.append(fragment);
    bindThemeToggle(child(this, "#theme-toggle", "页头"));
  }
}

customElements.define("app-header", AppHeaderElement);

// 页面脚本在取 DOM 前等待页头完成升级与渲染：页头里的 #reader-link / #review-link 等是动态生成的
export async function whenHeaderReady(): Promise<void> {
  await customElements.whenDefined("app-header");
  const header = document.querySelector("app-header");
  if (!header || !header.querySelector(".app-header")) {
    throw new Error("页头组件 app-header 未完成初始化");
  }
}
