// 组件模板加载：页面内已内嵌模板时直接用，否则解析传入的 HTML 文本
function collect(ids, holder) {
  const loaded = {};
  for (const id of ids) {
    const node = holder.querySelector(`#${id}`);
    if (!node) throw new Error(`组件模板缺少 #${id}`);
    loaded[id] = node;
  }
  return loaded;
}

function parseTemplates(ids, html) {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return collect(ids, holder);
}

export function templatesFromHTML(ids, html) {
  const found = {};
  for (const id of ids) {
    const node = document.getElementById(id);
    if (node) found[id] = node;
  }
  if (Object.keys(found).length === ids.length) return found;
  return parseTemplates(ids, html);
}

export async function loadTemplates(ids, url) {
  const found = {};
  for (const id of ids) {
    const node = document.getElementById(id);
    if (node) found[id] = node;
  }
  if (Object.keys(found).length === ids.length) return found;

  const response = await fetch(url);
  if (!response.ok) throw new Error(`无法读取组件模板：HTTP ${response.status}`);
  return parseTemplates(ids, await response.text());
}
