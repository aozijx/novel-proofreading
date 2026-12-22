// 详情 · 修改前后：逐字 diff、换段记号与折叠
import { diffTexts } from "../../shared/diff.js";
import { element } from "../../shared/dom.js";
import { formatNumber } from "../../shared/format.js";
import { applyHangingIndent, sectionHeading } from "../shared.js";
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
    // 另一侧独有的字不属于这一侧：不画标记也不能当正文塞进来，
    // 否则「地→的」这种一字替换两侧都会渲染成「地的」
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

export function renderChangeSection(event, hidden) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("修改前后"));
  const beforeEmpty = !event.change.before;
  const afterEmpty = !event.change.after;
  if (beforeEmpty && afterEmpty) {
    section.append(element("div", "notice", "整段或全书级调整，正文没有对应的修改片段。"));
    return section;
  }
  const grid = element("div", beforeEmpty || afterEmpty ? "change-grid single" : "change-grid");
  // 两侧都有内容才做逐字 diff：改前的删字标删除线，改后的新字标插入线
  const operations = !hidden && !beforeEmpty && !afterEmpty ? diffTexts(event.change.before, event.change.after) : null;
  if (beforeEmpty || afterEmpty) {
    // 单侧文本：另一侧没有字可摆，给一句实话，不要拿正文冒充改前
    const placeholder = afterEmpty && event.change.action === "replace"
      ? "（删除）"
      : afterEmpty && event.change.action === "retain"
        ? "（保留原文）"
        : "（无）";
    grid.append(
      renderChangeBlock(
        "本地 / 修改前",
        hidden ? SENSITIVE_PLACEHOLDER : event.change.before || placeholder,
        "before",
        null,
        "left",
      ),
      renderChangeBlock(
        "修改后 / 当前",
        hidden ? SENSITIVE_PLACEHOLDER : event.change.after || placeholder,
        "after",
        null,
        "right",
      ),
    );
    section.append(grid);
    if (event.change.action === "replace" && afterEmpty && !hidden) {
      section.append(
        element("p", "section-note", "被删的字正文里已经不存在，改前文字取自审阅说明或参照原文。"),
      );
    } else if (event.change.action === "retain" && afterEmpty && !hidden) {
      section.append(element("p", "section-note", "保留事件：这一处有意不改，正文维持原样。"));
    }
    return section;
  }
  grid.append(
    renderChangeBlock("本地 / 修改前", hidden ? SENSITIVE_PLACEHOLDER : event.change.before, "before", hidden ? null : operations, "left"),
    renderChangeBlock("修改后 / 当前", hidden ? SENSITIVE_PLACEHOLDER : event.change.after, "after", hidden ? null : operations, "right"),
  );
  section.append(grid);
  return section;
}
