// 阅读工具条：纠错 / 目录 / 排版 + 待导出，贴在正文上方常驻，不再占用共享页头
import { mountPatchButton } from "../../app/workspace/patches.js";
import type { ReaderDom } from "./dom.js";

interface ToolSpec {
  action: string;
  label: string;
  attrs: Record<string, string>;
}

// 排序按使用频率：目录在前，其后纠错 / 排版，待导出只在有补丁时由 mountPatchButton 追加
const TOOLS: ToolSpec[] = [
  { action: "toggle-toc", label: "目录", attrs: { "aria-label": "打开目录", "aria-controls": "toc-panel", "aria-expanded": "false" } },
  { action: "toggle-issues", label: "纠错", attrs: { "aria-label": "本章纠错", "aria-controls": "issues-panel", "aria-expanded": "false" } },
  { action: "toggle-settings", label: "排版", attrs: { "aria-controls": "reader-settings", "aria-expanded": "false" } },
];

export function renderReaderTools(dom: ReaderDom): void {
  const buttons = TOOLS.map((tool) => {
    const button = document.createElement("button");
    button.className = "reader-tool";
    button.type = "button";
    button.textContent = tool.label;
    button.dataset.action = tool.action;
    for (const [name, value] of Object.entries(tool.attrs)) button.setAttribute(name, value);
    return button;
  });
  dom.tools.replaceChildren(...buttons);
  mountPatchButton(dom.tools);
}
