// Unicode 口径：Python str 按码点计数与切片，JS 默认按 UTF-16 码元；
// 迁移定位/正文模块时统一走这里，避免增补平面字符导致偏移差异。

export function codePointLength(text: string): number {
  let count = 0;
  for (const _char of text) count += 1;
  return count;
}

// 等价于 Python 的 text[start:end]（支持负下标，按 Unicode 码点切片）
export function codePointSlice(text: string, start: number, end?: number): string {
  const chars = Array.from(text);
  const length = chars.length;
  const normalize = (value: number): number => {
    const index = value < 0 ? length + value : value;
    return Math.max(0, Math.min(length, index));
  };
  const from = normalize(start);
  const to = end === undefined ? length : normalize(end);
  if (to <= from) return "";
  return chars.slice(from, to).join("");
}

// 等价于 Python 字符串比较：按 Unicode 码点逐位比较
export function compareCodePoints(left: string, right: string): number {
  const a = Array.from(left);
  const b = Array.from(right);
  const shared = Math.min(a.length, b.length);
  for (let index = 0; index < shared; index += 1) {
    const x = (a[index] as string).codePointAt(0) as number;
    const y = (b[index] as string).codePointAt(0) as number;
    if (x !== y) return x - y;
  }
  return a.length - b.length;
}

// Python 的 str.splitlines() 边界集合（比 JS 的 \n / \r 多出 Unicode 行分隔符）
const LINE_BREAKS = new Set(["\n", "\r", "\v", "\f", "\u001c", "\u001d", "\u001e", "\u0085", "\u2028", "\u2029"]);

export function splitLines(text: string): string[] {
  const lines: string[] = [];
  let start = 0;
  let index = 0;
  while (index < text.length) {
    const char = text[index] as string;
    if (!LINE_BREAKS.has(char)) {
      index += 1;
      continue;
    }
    lines.push(text.slice(start, index));
    index += char === "\r" && text[index + 1] === "\n" ? 2 : 1;
    start = index;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}
