// 两页共享页头：保留既有 DOM ID，业务控制器无需区分模板来源
import { loadTemplates } from "../../shared/templates.js";
import { bindThemeToggle } from "../../shared/theme.js";

const templates = await loadTemplates(
  ["app-header-template", "reader-toolbar-template"],
  new URL("./index.html", import.meta.url),
);

class AppHeaderElement extends HTMLElement {
  connectedCallback() {
    if (this.querySelector(".app-header")) return;
    const fragment = templates["app-header-template"].content.cloneNode(true);
    const reader = this.getAttribute("mode") === "reader";
    const header = fragment.querySelector(".app-header");
    const brand = fragment.querySelector("[data-brand]");
    const modeLink = fragment.querySelector("[data-mode-link]");

    fragment.querySelector("[data-brand-seal]").textContent = reader ? "阅" : "校";
    fragment.querySelector("[data-brand-name]").textContent = reader ? "小说校对 · 阅读" : "小说校对";
    fragment.querySelector("#book-title").textContent = reader ? "小说阅读" : "小说校对审阅台";

    if (reader) {
      header.classList.add("reader-header");
      brand.href = "../index.html";
      brand.setAttribute("aria-label", "返回小说校对审阅台");
      const coverButton = fragment.querySelector("#book-cover-button");
      fragment.querySelector("#book-cover").hidden = true;
      const coverHolder = document.createElement("span");
      coverHolder.className = "reader-cover";
      coverHolder.append(...coverButton.childNodes);
      coverButton.replaceWith(coverHolder);
      modeLink.id = "review-link";
      modeLink.href = "../index.html";
      modeLink.textContent = "审阅台";
      // 阅读工具放在书头右侧（.book-heading 之后），随页头常驻，不再随正文滚动
      const tools = fragment.querySelector("[data-header-tools]");
      tools.append(templates["reader-toolbar-template"].content.cloneNode(true));
      tools.hidden = false;
    } else {
      brand.removeAttribute("href");
      modeLink.id = "reader-link";
      modeLink.href = "reader/";
      modeLink.textContent = "阅读";
    }

    this.append(fragment);
    bindThemeToggle(this.querySelector("#theme-toggle"));
  }
}

customElements.define("app-header", AppHeaderElement);
