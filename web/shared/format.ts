// 纯格式化与文本展示工具：不依赖页面状态
const numberFormatter = new Intl.NumberFormat("zh-CN");

export function formatNumber(value?: number | null): string {
  return numberFormatter.format(value ?? 0);
}

export function truncate(text?: string | null, limit = 84): string {
  const characters = Array.from(text || "");
  return characters.length > limit ? `${characters.slice(0, limit).join("")}…` : characters.join("");
}

export function displayValue(value: unknown): string {
  return value === null || value === undefined || value === "" ? "（空）" : String(value);
}
