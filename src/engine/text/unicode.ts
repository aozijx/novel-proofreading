// Unicode 口径：按码点计数与切片，JS 默认按 UTF-16 码元；
// 定位与正文模块统一走这里，避免增补平面字符导致偏移差异。

export function codePointLength(text: string): number {
  let count = 0;
  for (const _char of text) count += 1;
  return count;
}

// 按 Unicode 码点切片（支持负下标），等价于 text[start:end]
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

// 按 Unicode 码点逐位比较字符串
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

// 行边界集合：覆盖 \n、\r\n 与常见 Unicode 行分隔符
const LINE_BREAKS = new Set(["\n", "\r", "\v", "\f", "\u001c", "\u001d", "\u001e", "\u0085", "\u2028", "\u2029"]);

// 空白字符集合：按 Unicode 空白去首尾（JS trim 多出 \uFEFF，且缺 \u001c-\u001f / \u0085）
const PY_SPACES = new Set([
  "\t", "\n", "\u000b", "\u000c", "\r", "\u001c", "\u001d", "\u001e", "\u001f",
  " ", "\u0085", "\u00a0", "\u1680", "\u2000", "\u2001", "\u2002", "\u2003",
  "\u2004", "\u2005", "\u2006", "\u2007", "\u2008", "\u2009", "\u200a",
  "\u2028", "\u2029", "\u202f", "\u205f", "\u3000",
]);

// 按 Unicode 空白去首尾
export function stripUnicodeSpace(text: string): string {
  const chars = Array.from(text);
  let start = 0;
  let end = chars.length;
  while (start < end && PY_SPACES.has(chars[start] as string)) start += 1;
  while (end > start && PY_SPACES.has(chars[end - 1] as string)) end -= 1;
  return chars.slice(start, end).join("");
}

export function codePointArray(text: string): string[] {
  return Array.from(text);
}

// 以下为码点数组上的查找 / 前缀 / 包含 / 计数

export function indexOfCodePoints(
  haystack: readonly string[],
  needle: readonly string[],
  from = 0,
): number {
  const start = Math.max(0, from);
  const size = haystack.length;
  const length = needle.length;
  if (length === 0) return Math.min(start, size);
  for (let index = start; index <= size - length; index += 1) {
    let matched = true;
    for (let offset = 0; offset < length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return index;
  }
  return -1;
}

export function startsWithCodePoints(
  haystack: readonly string[],
  needle: readonly string[],
  at: number,
): boolean {
  if (at < 0 || at + needle.length > haystack.length) return false;
  for (let offset = 0; offset < needle.length; offset += 1) {
    if (haystack[at + offset] !== needle[offset]) return false;
  }
  return true;
}

export function includesCodePoints(haystack: readonly string[], needle: readonly string[]): boolean {
  return indexOfCodePoints(haystack, needle) !== -1;
}

// 不重叠计数，可限定在 [0, end) 前缀内
export function countCodePoints(
  haystack: readonly string[],
  needle: readonly string[],
  end?: number,
): number {
  const limit = end === undefined ? haystack.length : Math.max(0, Math.min(end, haystack.length));
  const length = needle.length;
  if (length === 0) return limit + 1;
  let count = 0;
  let index = 0;
  while (index <= limit - length) {
    let matched = true;
    for (let offset = 0; offset < length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      count += 1;
      index += length;
    } else {
      index += 1;
    }
  }
  return count;
}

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
