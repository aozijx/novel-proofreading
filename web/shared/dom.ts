// 公共 DOM 小件：审阅页与阅读页共用
export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string | number | null,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function query<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`缺少页面元素：${selector}`);
  return node;
}

export function queryOptional<T extends Element>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

export function clear(node: Element): void {
  node.replaceChildren();
}

export function sectionHeading(title: string, note?: string | null): HTMLDivElement {
  const heading = document.createElement("div");
  heading.className = "section-heading";
  heading.append(element("h3", "", title));
  if (note) heading.append(element("span", "section-note", note));
  return heading;
}

// 段首缩进只在显示层抵消：文本原样交出，diff 入参与构建统计口径一致
export function leadingIndent(value: unknown): number {
  if (typeof value !== "string") return 0;
  const match = value.match(/^[\s\u3000]+/);
  return match ? match[0].length : 0;
}

// 两个全角空格是绝大多数情况，样式里已写死 -2em；其它长度才写内联覆盖
export function applyHangingIndent(node: HTMLElement, value: unknown): void {
  const lead = leadingIndent(value);
  if (lead === 0) return;
  node.classList.add("hanging-indent");
  if (lead !== 2) node.style.textIndent = `-${lead}em`;
}
