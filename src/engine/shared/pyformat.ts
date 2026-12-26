// Python 风格的格式化：错误信息里的 repr / str 与 Python 输出对齐
// （needs_review.csv 与校验报错直接写入产物或终端，措辞需要稳定）

function pyStringRepr(text: string): string {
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

// 等价于 Python repr()（覆盖错误信息里出现的标量、列表、字典）
export function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "string") return pyStringRepr(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(", ")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return `{${entries.map(([key, item]) => `${pyStringRepr(key)}: ${pyRepr(item)}`).join(", ")}}`;
  }
  return String(value);
}

// 等价于 Python str()
export function pyStr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return pyRepr(value);
}

export function pyListRepr(values: readonly unknown[]): string {
  return `[${values.map(pyRepr).join(", ")}]`;
}

// Python dict 的打印形式：{'key': 1, 'other': 2}
export function pyDictRepr(entries: ReadonlyArray<readonly [string, unknown]>): string {
  return `{${entries.map(([key, value]) => `${pyStringRepr(key)}: ${pyRepr(value)}`).join(", ")}}`;
}
