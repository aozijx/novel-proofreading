// 纯格式化与文本展示工具：不依赖页面状态
const numberFormatter = new Intl.NumberFormat("zh-CN");

export function formatNumber(value) {
  return numberFormatter.format(value ?? 0);
}

export function truncate(text, limit = 84) {
  const characters = Array.from(text || "");
  return characters.length > limit ? `${characters.slice(0, limit).join("")}…` : characters.join("");
}

export function displayValue(value) {
  return value === null || value === undefined || value === "" ? "（空）" : value;
}
