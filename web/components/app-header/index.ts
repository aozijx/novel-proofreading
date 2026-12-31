// 应用外壳页头：品牌、主题与两个空槽；书目页把封面/书名/作者与页面操作挂进槽里，首页不用填
import { templatesFromHTML } from "../../shared/templates.js";
import { child } from "../../shared/dom.js";
import appHeaderHtml from "./index.html?raw";
import { bindThemeToggle } from "../../shared/theme.js";

const templates = templatesFromHTML(["app-header-template"], appHeaderHtml);

class AppHeaderElement extends HTMLElement {
  connectedCallback(): void {
    if (this.querySelector(".app-header")) return;
    const fragment = templates["app-header-template"].content.cloneNode(true) as DocumentFragment;
    this.append(fragment);
    bindThemeToggle(child(this, "#theme-toggle", "页头"));
  }
}

customElements.define("app-header", AppHeaderElement);

function headerElement(): HTMLElement {
  const header = document.querySelector<HTMLElement>("app-header");
  if (!header) throw new Error("页头组件 app-header 不在页面上");
  return header;
}

// 页面把书目信息与自己的操作装进页头槽位；卸载时清空，页头回到纯外壳状态
export function mountHeaderContent(book: Node, actions: Node): void {
  const header = headerElement();
  const bookSlot = child<HTMLElement>(header, "#header-book-slot", "页头");
  const actionsSlot = child<HTMLElement>(header, "#header-actions-slot", "页头");
  bookSlot.replaceChildren(book);
  actionsSlot.replaceChildren(actions);
  bookSlot.hidden = false;
}

export function clearHeaderContent(): void {
  const header = headerElement();
  child<HTMLElement>(header, "#header-book-slot", "页头").replaceChildren();
  child<HTMLElement>(header, "#header-book-slot", "页头").hidden = true;
  child<HTMLElement>(header, "#header-actions-slot", "页头").replaceChildren();
}

// 页面脚本在取 DOM 前等待页头完成升级与渲染
export async function whenHeaderReady(): Promise<void> {
  await customElements.whenDefined("app-header");
  const header = document.querySelector("app-header");
  if (!header || !header.querySelector(".app-header")) {
    throw new Error("页头组件 app-header 未完成初始化");
  }
}
