// 公共 DOM 小件：阅读视图与审阅视图共用
import { COPY, reviewLabel } from "./labels.js";
import { DEV_DETAIL } from "./dev-detail.js";

// 面板内首个可聚焦元素：目录抽屉、纠错栏与排版侧栏共用同一条规则
export const FOCUSABLE_SELECTOR = 'button, a[href], select, input, summary, [tabindex]:not([tabindex="-1"])';

// 读屏播报：状态节点在外壳，调用方不依赖应用层模块
export function announce(message: string): void {
  const node = document.getElementById("app-status");
  if (node) node.textContent = message;
}

// 就地提示：传空串即收起，所有错误/状态小条共用同一条切换规则
export function setNotice(node: HTMLElement | null | undefined, message: string): void {
  if (!node) return;
  node.textContent = message;
  node.hidden = message === "";
}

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

// 组件模板内按选择器取子节点：缺失时直接报出模板名与选择器，不把 null 带到下游
export function child<T extends Element = HTMLElement>(root: ParentNode, selector: string, label = "模板"): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`${label}缺少元素：${selector}`);
  return node;
}

// 页面初始化时一次收齐所有必要 DOM 引用，缺哪个一并列出，避免时序问题拖到首次交互才炸
export function requireElements<T extends { [K in keyof T]: Element }>(spec: { [K in keyof T]: string }): T {
  const missing: string[] = [];
  const found: Record<string, Element> = {};
  for (const [key, selector] of Object.entries(spec as Record<string, string>)) {
    const node = document.querySelector(selector);
    if (node) found[key] = node;
    else missing.push(`${key}（${selector}）`);
  }
  if (missing.length) throw new Error(`页面缺少必要元素：${missing.join("、")}`);
  return found as T;
}

export function clear(node: Element): void {
  node.replaceChildren();
}

// 当前项标记：导航、模式切换与列表选中共用，审阅写 page、阅读写 true
export function setCurrent(node: Element, current: boolean, value = "page"): void {
  if (current) node.setAttribute("aria-current", value);
  else node.removeAttribute("aria-current");
}

// 状态徽章：两个视图共用同一结构，颜色由 .status-<语义> 决定
export function statusBadge(tone: string, text: string): HTMLSpanElement {
  return element("span", `status-badge status-${tone}`, text);
}

export function reviewBadge(status: string): HTMLElement {
  return statusBadge(status, reviewLabel(status));
}

// 空状态：标题可省略（紧凑列表里只放一句说明）
export function emptyState(title: string, copy: string, compact = false): HTMLDivElement {
  const node = element("div", `empty-state${compact ? " compact" : ""}`);
  if (title) node.append(element("h2", "", title));
  if (copy) node.append(element("p", "", copy));
  return node;
}

// 载入失败：两个视图共用同一结构、同一重试入口，只由 className 决定摆在哪块区域
export function errorState(
  title: string,
  message: string,
  {
    className = "error-state",
    retryLabel = COPY.retry,
    detail = "",
  }: { className?: string; retryLabel?: string; detail?: string } = {},
): HTMLElement {
  const panel = element("section", className === "error-state" ? className : `error-state ${className}`);
  panel.append(element("h2", "", title), element("p", "", message));
  // 原始报错默认收起：线上不出现，开发环境点开才看
  if (DEV_DETAIL && detail) {
    const box = element("details", "error-detail");
    box.append(element("summary", "", COPY.techDetail), element("p", "", detail));
    panel.append(box);
  }
  const retry = element("button", "button secondary", retryLabel);
  retry.type = "button";
  retry.dataset.action = "retry";
  panel.append(retry);
  return panel;
}

export function sectionHeading(title: string, note?: string | null): HTMLDivElement {
  const heading = document.createElement("div");
  heading.className = "section-heading";
  heading.append(element("h3", "", title));
  if (note) heading.append(element("span", "section-note", note));
  return heading;
}

// 段首缩进只在显示层抵消：文本原样交出，diff 入参与构建统计口径一致
function leadingIndent(value: unknown): number {
  if (typeof value !== "string") return 0;
  const match = value.match(/^[\s\u3000]+/);
  return match ? match[0].length : 0;
}

// 两个全角空格是绝大多数情况，样式里已写死 -2em；其它长度才写内联覆盖
export function applyHangingIndent(node: HTMLElement, value: unknown): void {
  const lead = leadingIndent(value);
  if (lead === 0) return;
  node.classList.add("hanging-indent");
  if (lead !== 2) node.style.setProperty("--hanging-indent", `${lead}em`);
}
