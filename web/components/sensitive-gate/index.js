// 敏感内容确认：审阅页与阅读页共用的原生自定义元素
import { loadTemplates } from "../../shared/templates.js";

const sensitiveTemplates = await loadTemplates(
  ["sensitive-gate-template"],
  new URL("./index.html", import.meta.url),
);

class SensitiveGateElement extends HTMLElement {
  connectedCallback() {
    if (this.dialog) return;
    const fragment = sensitiveTemplates["sensitive-gate-template"].content.cloneNode(true);
    this.dialog = fragment.firstElementChild;
    this.append(fragment);
    this.dialog.addEventListener("close", () => this.dispatchEvent(new Event("close")));
  }

  get open() {
    return Boolean(this.dialog?.open);
  }

  get returnValue() {
    return this.dialog?.returnValue ?? "";
  }

  set returnValue(value) {
    if (this.dialog) this.dialog.returnValue = value;
  }

  showModal() {
    this.dialog?.showModal();
  }

  close(value) {
    this.dialog?.close(value);
  }
}

customElements.define("sensitive-gate", SensitiveGateElement);
