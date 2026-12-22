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
