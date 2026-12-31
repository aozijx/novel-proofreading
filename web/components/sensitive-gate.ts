// 敏感内容确认：审阅视图与阅读视图共用的原生自定义元素
import { templatesFromHTML } from "../shared/templates.js";
import sensitiveGateHtml from "./sensitive-gate/index.html?raw";

const sensitiveTemplates = templatesFromHTML(
  ["sensitive-gate-template"],
  sensitiveGateHtml,
);

class SensitiveGateElement extends HTMLElement {
  private dialog: HTMLDialogElement | null = null;

  connectedCallback(): void {
    if (this.dialog) return;
    const fragment = sensitiveTemplates["sensitive-gate-template"].content.cloneNode(true) as DocumentFragment;
    const dialog = fragment.firstElementChild;
    if (!(dialog instanceof HTMLDialogElement)) throw new Error("敏感确认模板缺少 <dialog> 元素");
    this.dialog = dialog;
    this.append(fragment);
    dialog.addEventListener("close", () => this.dispatchEvent(new Event("close")));
  }

  get open(): boolean {
    return Boolean(this.dialog?.open);
  }

  get returnValue(): string {
    return this.dialog?.returnValue ?? "";
  }

  set returnValue(value: string) {
    if (this.dialog) this.dialog.returnValue = value;
  }

  showModal(): void {
    this.dialog?.showModal();
  }

  close(value?: string): void {
    this.dialog?.close(value);
  }
}

customElements.define("sensitive-gate", SensitiveGateElement);
