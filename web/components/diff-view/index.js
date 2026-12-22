// 修改前后展示组件：只接收 before/after/action，不读取事件业务结构
import { diffTexts } from "../../shared/diff.js";
import { applyHangingIndent, element, sectionHeading } from "../../shared/dom.js";
import { displayValue, formatNumber } from "../../shared/format.js";
import { SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";

const PARA_BREAK = "⏎";

function paragraphBreakMarker() {
  const marker = element("span", "para-break", PARA_BREAK);
  marker.title = "此处换段";
  return marker;
}

function appendWithBreaks(container, text, wrap) {
  String(text ?? "").split(PARA_BREAK).forEach((piece, index) => {
    if (index > 0) container.append(paragraphBreakMarker());
    if (piece) container.append(wrap ? wrap(piece) : document.createTextNode(piece));
  });
}

function appendFoldableText(container, text) {
  const characters = Array.from(text);
  if (characters.length <= 240) {
    container.append(document.createTextNode(text));
    return;
  }
  const edgeLength = 80;
  const middle = characters.slice(edgeLength, -edgeLength);
  const folded = element("span", "folded-content", middle.join(""));
  folded.hidden = true;
  const button = element("button", "fold-button", `展开相同内容 · ${formatNumber(middle.length)} 字`);
  button.type = "button";
  button.dataset.action = "toggle-fold";
  button.setAttribute("aria-expanded", "false");
  container.append(document.createTextNode(characters.slice(0, edgeLength).join("")), button, folded, document.createTextNode(characters.slice(-edgeLength).join("")));
}

function appendDiffSide(container, operations, side) {
  const markFor = (operation) => {
    if (operation.type === "delete" && side === "left") return "diff-delete";
    if (operation.type === "insert" && side === "right") return "diff-insert";
    return null;
  };
  for (const operation of operations) {
    if (operation.type === "delete" && side !== "left") continue;
    if (operation.type === "insert" && side !== "right") continue;
    const className = markFor(operation);
    operation.text.split(PARA_BREAK).forEach((piece, index) => {
      if (index > 0) container.append(paragraphBreakMarker());
      if (!piece) return;
      if (className) container.append(element("mark", className, piece));
      else appendFoldableText(container, piece);
    });
  }
}

function renderChangeBlock(label, value, kind, operations, side) {
  const block = element("section", `change-block change-${kind}`);
  block.append(element("div", "change-block-label", label));
  const text = element("p", "change-text");
  if (value === null || value === undefined || value === "") {
    text.append(element("span", "empty-value", "（空）"));
  } else if (operations) {
    appendDiffSide(text, operations, side);
    applyHangingIndent(text, value);
  } else {
    appendWithBreaks(text, value);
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
}) {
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
      section.append(element("p", "section-note", "被删的字正文里已经不存在，改前文字取自审阅说明或参照原文。"));
    } else if (action === "retain" && afterEmpty && !hidden) {
      section.append(element("p", "section-note", "保留事件：这一处有意不改，正文维持原样。"));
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
