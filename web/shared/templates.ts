// 组件模板加载：页面内已内嵌模板时直接用，否则解析传入的 HTML 文本
function collect(ids: readonly string[], holder: ParentNode): Record<string, HTMLTemplateElement> {
  const loaded: Record<string, HTMLTemplateElement> = {};
  for (const id of ids) {
    const node = holder.querySelector<HTMLTemplateElement>(`#${id}`);
    if (!node) throw new Error(`组件模板缺少 #${id}`);
    loaded[id] = node;
  }
  return loaded;
}

function parseTemplates(ids: readonly string[], html: string): Record<string, HTMLTemplateElement> {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return collect(ids, holder);
}

export function templatesFromHTML<const T extends readonly string[]>(
  ids: T,
  html: string,
): Record<T[number], HTMLTemplateElement> {
  const found: Record<string, HTMLTemplateElement> = {};
  for (const id of ids) {
    const node = document.getElementById(id);
    if (node) found[id] = node as HTMLTemplateElement;
  }
  if (Object.keys(found).length === ids.length) return found as Record<T[number], HTMLTemplateElement>;
  return parseTemplates(ids, html) as Record<T[number], HTMLTemplateElement>;
}

export async function loadTemplates<const T extends readonly string[]>(
  ids: T,
  url: string | URL,
): Promise<Record<T[number], HTMLTemplateElement>> {
  const found: Record<string, HTMLTemplateElement> = {};
  for (const id of ids) {
    const node = document.getElementById(id);
    if (node) found[id] = node as HTMLTemplateElement;
  }
  if (Object.keys(found).length === ids.length) return found as Record<T[number], HTMLTemplateElement>;

  const response = await fetch(url);
  if (!response.ok) throw new Error(`无法读取组件模板：HTTP ${response.status}`);
  return parseTemplates(ids, await response.text()) as Record<T[number], HTMLTemplateElement>;
}
