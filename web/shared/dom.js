// 公共 DOM 小件：审阅页与阅读页共用
export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export function clear(node) {
  node.replaceChildren();
}

export function sectionHeading(title, note) {
  const heading = document.createElement("div");
  heading.className = "section-heading";
  heading.append(element("h3", "", title));
  if (note) heading.append(element("span", "section-note", note));
  return heading;
}

// 段首缩进只在显示层抵消：文本原样交出，diff 入参与构建统计口径一致
export function leadingIndent(value) {
  if (typeof value !== "string") return 0;
  const match = value.match(/^[\s\u3000]+/);
  return match ? match[0].length : 0;
}

export function applyHangingIndent(node, value) {
  const lead = leadingIndent(value);
  if (lead === 0) return;
  node.classList.add("hanging-indent");
  node.style.textIndent = `-${lead}em`;
}
