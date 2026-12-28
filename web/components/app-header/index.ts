// 两页共享页头：保留既有 DOM ID，业务控制器无需区分模板来源
import { templatesFromHTML } from "../../shared/templates.js";
import { child } from "../../shared/dom.js";
import appHeaderHtml from "./index.html?raw";
import themeIconsHtml from "./icons.html?raw";
import { bindThemeToggle } from "../../shared/theme.js";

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
    child(fragment, "#theme-toggle", "页头模板").innerHTML = themeIconsHtml;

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
