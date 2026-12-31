// 待导出补丁对话框：patch 模式按需挂载，模板随组件目录自带
import { templatesFromHTML } from "../shared/templates.js";
import patchDialogHtml from "./patch-dialog/index.html?raw";

const templates = templatesFromHTML(["patch-dialog-template"], patchDialogHtml);

class PatchDialogElement extends HTMLElement {
  connectedCallback(): void {
    if (this.querySelector("#patch-dialog")) return;
    this.append(templates["patch-dialog-template"].content.cloneNode(true));
  }
}

customElements.define("patch-dialog", PatchDialogElement);
