// 修改前后展示组件：只接收 before/after/action，不读取事件业务结构
import { diffTexts } from "../shared/diff.js";
import { applyHangingIndent, element, sectionHeading } from "../shared/dom.js";
import { displayValue, formatNumber } from "../shared/format.js";
import { SENSITIVE_PLACEHOLDER } from "../shared/labels.js";
import type { DiffOperation } from "../types.js";

const PARA_BREAK = "⏎";

type DiffSide = "left" | "right";

interface DiffViewOptions {
  before?: string | null;
  after?: string | null;
  action?: string | null;
  hidden?: boolean;
  compact?: boolean;
  heading?: string;
  beforeLabel?: string;
  afterLabel?: string;
}

function paragraphBreakMarker(): HTMLElement {
  const marker = element("span", "para-break", PARA_BREAK);
  marker.title = "此处换段";
  return marker;
}

// 按换段标记拆段：标记照画，空片段跳过，每段内容交给调用方决定怎么落节点
function appendBroken(
  container: Element,
  text: string,
  appendPiece: (container: Element, piece: string) => void,
): void {
  text.split(PARA_BREAK).forEach((piece, index) => {
    if (index > 0) container.append(paragraphBreakMarker());
    if (piece) appendPiece(container, piece);
  });
}

function appendWithBreaks(container: Element, text: unknown): void {
  appendBroken(container, String(text ?? ""), (parent, piece) => parent.append(document.createTextNode(piece)));
}

function foldButtonLabel(count: number, expanded: boolean): string {
  return expanded ? "收起" : `展开 · ${formatNumber(count)} 字`;
}

// 折叠按钮后紧跟被折叠的片段：点击只切换显隐与按钮文案
export function toggleFold(control: HTMLElement): void {
  const folded = control.nextElementSibling as HTMLElement | null;
  if (!folded) return;
  const expand = Boolean(folded.hidden);
  folded.hidden = !expand;
  control.setAttribute("aria-expanded", String(expand));
  control.textContent = foldButtonLabel(Array.from(folded.textContent || "").length, expand);
}

function appendFoldableText(container: Element, text: string): void {
  const characters = Array.from(text);
  if (characters.length <= 240) {
    container.append(document.createTextNode(text));
    return;
  }
  const edgeLength = 80;
  const middle = characters.slice(edgeLength, -edgeLength);
  const folded = element("span", "folded-content", middle.join(""));
  folded.hidden = true;
  const button = element("button", "fold-button", foldButtonLabel(middle.length, false));
  button.type = "button";
  button.dataset.action = "toggle-fold";
  button.setAttribute("aria-expanded", "false");
  container.append(document.createTextNode(characters.slice(0, edgeLength).join("")), button, folded, document.createTextNode(characters.slice(-edgeLength).join("")));
}

function appendDiffSide(container: Element, operations: DiffOperation[], side: DiffSide): void {
  for (const operation of operations) {
    if (operation.type === "delete" && side !== "left") continue;
    if (operation.type === "insert" && side !== "right") continue;
    const className = operation.type === "delete" ? "diff-delete" : operation.type === "insert" ? "diff-insert" : null;
    appendBroken(container, operation.text, (parent, piece) => {
      if (className) parent.append(element("mark", className, piece));
      else appendFoldableText(parent, piece);
    });
  }
}

function renderChangeBlock(
  label: string,
  value: string | null | undefined,
  kind: "before" | "after",
  operations: DiffOperation[] | null,
  side: DiffSide,
): HTMLElement {
  const block = element("section", `change-block change-${kind}`);
  block.append(element("div", "change-block-label", label));
  const text = element("p", "change-text");
  if (value === null || value === undefined || value === "") {
    text.append(element("span", "empty-value", "（空）"));
  } else {
    if (operations) appendDiffSide(text, operations, side);
    else appendWithBreaks(text, value);
    applyHangingIndent(text, value);
  }
  block.append(text);
  return block;
}

export function renderDiffView({
  before = "",
  after = "",
  action = "",
  hidden = false,
  compact = false,
  heading = "修改前后",
  beforeLabel = "本地 / 修改前",
  afterLabel = "修改后 / 当前",
}: DiffViewOptions): HTMLElement {
  if (compact) {
    const change = element("div", "inspector-change");
    change.append(
      element("p", "inspector-value", hidden ? SENSITIVE_PLACEHOLDER : displayValue(before)),
      element("span", "inspector-arrow", "→"),
      element("p", "inspector-value", hidden ? SENSITIVE_PLACEHOLDER : displayValue(after)),
    );
    return change;
  }

  const section = element("section", "detail-section");
  section.append(sectionHeading(heading));
  const beforeEmpty = !before;
  const afterEmpty = !after;
  if (beforeEmpty && afterEmpty) {
    section.append(element("div", "notice", "整段或全书级调整，正文没有对应的修改片段。"));
    return section;
  }
  const grid = element("div", beforeEmpty || afterEmpty ? "change-grid single" : "change-grid");
  const operations = !hidden && !beforeEmpty && !afterEmpty ? diffTexts(before, after) : null;
  if (beforeEmpty || afterEmpty) {
    const placeholder = afterEmpty && action === "replace"
      ? "（删除）"
      : afterEmpty && action === "retain"
        ? "（保留原文）"
        : "（无）";
    grid.append(
      renderChangeBlock(beforeLabel, hidden ? SENSITIVE_PLACEHOLDER : before || placeholder, "before", null, "left"),
      renderChangeBlock(afterLabel, hidden ? SENSITIVE_PLACEHOLDER : after || placeholder, "after", null, "right"),
    );
    section.append(grid);
    if (action === "replace" && afterEmpty && !hidden) {
      section.append(element("p", "section-note", "被删的字已不在正文，改前文字取自审阅说明或参照原文。"));
    } else if (action === "retain" && afterEmpty && !hidden) {
      section.append(element("p", "section-note", "保留事件：有意不改，正文保持原样。"));
    }
    return section;
  }
  grid.append(
    renderChangeBlock(beforeLabel, hidden ? SENSITIVE_PLACEHOLDER : before, "before", hidden ? null : operations, "left"),
    renderChangeBlock(afterLabel, hidden ? SENSITIVE_PLACEHOLDER : after, "after", hidden ? null : operations, "right"),
  );
  section.append(grid);
  return section;
}
