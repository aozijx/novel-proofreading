// 统一页头：品牌、封面与书目信息、阅读/审阅切换、主题切换；页面内容由共享工作区与视图填充
import { templatesFromHTML } from "../../shared/templates.js";
import { child } from "../../shared/dom.js";
import appHeaderHtml from "./index.html?raw";
import themeIconsHtml from "./icons.html?raw";
import { bindThemeToggle } from "../../shared/theme.js";

const templates = templatesFromHTML(["app-header-template"], appHeaderHtml);

class AppHeaderElement extends HTMLElement {
  connectedCallback(): void {
    if (this.querySelector(".app-header")) return;
    const fragment = templates["app-header-template"].content.cloneNode(true) as DocumentFragment;
    child(fragment, "#theme-toggle", "页头模板").innerHTML = themeIconsHtml;
    this.append(fragment);
    bindThemeToggle(child(this, "#theme-toggle", "页头"));
  }
}

customElements.define("app-header", AppHeaderElement);

// 页面脚本在取 DOM 前等待页头完成升级与渲染：页头里的 #book-title / #mode-read 等是动态生成的
export async function whenHeaderReady(): Promise<void> {
  await customElements.whenDefined("app-header");
  const header = document.querySelector("app-header");
  if (!header || !header.querySelector(".app-header")) {
    throw new Error("页头组件 app-header 未完成初始化");
  }
}
