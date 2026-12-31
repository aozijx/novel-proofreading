// 阅读页改写的浮动按钮：贴着选区显示，随滚动、缩放与路由切换收起
import { element } from "../../../shared/dom.js";
import type { ReaderDom } from "../dom.js";

export interface ToolButton {
  label: string;
  run(): void;
}

// 浮动按钮贴在选区下方，超出视口时改到上方，并夹在窗口内
export function placeTools(tools: HTMLElement, anchor: DOMRect): void {
  const width = tools.offsetWidth;
  const height = tools.offsetHeight;
  const margin = 8;
  let left = anchor.left;
  let top = anchor.bottom + 6;
  if (top + height + margin > window.innerHeight) top = anchor.top - height - 6;
  left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - width - margin));
  top = Math.min(Math.max(margin, top), Math.max(margin, window.innerHeight - height - margin));
  tools.style.left = `${left}px`;
  tools.style.top = `${top}px`;
}

export function hideTools(dom: ReaderDom): void {
  dom.editTools.hidden = true;
  dom.editTools.replaceChildren();
}

export function showTools(
  dom: ReaderDom,
  signal: AbortSignal,
  buttons: readonly ToolButton[],
  anchor: DOMRect,
): void {
  dom.editTools.replaceChildren();
  for (const item of buttons) {
    const button = element("button", "reader-edit-button", item.label);
    button.type = "button";
    // 不让按钮按下时抢走焦点、把选区收掉；点击仍用已记下的选区信息
    button.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      item.run();
    }, { signal });
    dom.editTools.append(button);
  }
  dom.editTools.hidden = false;
  placeTools(dom.editTools, anchor);
}
