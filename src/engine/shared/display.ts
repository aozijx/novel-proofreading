// 终端与报错文案的展示格式：只用于错误信息、日志与对照表，不参与数据计算。
// 字符串沿用历史单引号 repr 写法，避免已有报错与表格文案发生无意义变化。

function quoteString(text: string): string {
  const hasSingle = text.includes("'");
  const hasDouble = text.includes('"');
  const quote = hasSingle && !hasDouble ? '"' : "'";
  let out = quote;
  for (const char of text) {
    if (char === "\\") out += "\\\\";
    else if (char === quote) out += `\\${quote}`;
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else {
      const codePoint = char.codePointAt(0) as number;
      if (codePoint < 0x20 || codePoint === 0x7f) {
        out += `\\x${codePoint.toString(16).padStart(2, "0")}`;
      } else if (codePoint < 0x7f || codePoint >= 0xa0) {
        out += char;
      } else {
        out += `\\x${codePoint.toString(16).padStart(2, "0")}`;
      }
    }
  }
  return out + quote;
}

// 标量、列表、字典的展示文本：字符串带引号，None/True/False 沿用历史写法
export function quoteText(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "string") return quoteString(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return `[${value.map(quoteText).join(", ")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return `{${entries.map(([key, item]) => `${quoteString(key)}: ${quoteText(item)}`).join(", ")}}`;
  }
  return String(value);
}

// 不带引号的展示文本
export function displayText(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return quoteText(value);
}

export function listText(values: readonly unknown[]): string {
  return `[${values.map(quoteText).join(", ")}]`;
}

// 字典展示文本：{'key': 1, 'other': 2}
export function dictText(entries: ReadonlyArray<readonly [string, unknown]>): string {
  return `{${entries.map(([key, value]) => `${quoteString(key)}: ${quoteText(value)}`).join(", ")}}`;
}
