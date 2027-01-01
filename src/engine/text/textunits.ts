// 标点与空白的统一口径
import { codePointArray } from "./unicode.ts";
// 中文标点：收窄 span 时修掉句末标点、判断删除点是否落在引号前
const PUNCT = "，。、；：！？…—～·“”‘’（）【】《》「」『』〈〉﹏";
// 段首缩进：全角空格、制表、半角空格都算，比较文本时统一抹掉
const SPACE = " \t\u3000　";
// 删字点遇到这些字符要往后挪，别把空格子标在引号前面
const OPENERS = "“”‘’（）「」『』《》";

function stripChars(text: string, chars: string): string {
  const strip = new Set(Array.from(chars));
  const codePoints = Array.from(text);
  let start = 0;
  let end = codePoints.length;
  while (start < end && strip.has(codePoints[start] as string)) start += 1;
  while (end > start && strip.has(codePoints[end - 1] as string)) end -= 1;
  return codePoints.slice(start, end).join("");
}

// 去掉首尾标点，只留真正要框的字
export function trimPunct(text: string): string {
  return stripChars(text, PUNCT);
}

// 去掉首尾空白（含全角空格）
export function trimSpace(text: string): string {
  return stripChars(text, SPACE);
}

export function isOpener(char: string): boolean {
  return Array.from(char).length === 1 && OPENERS.includes(char);
}

const SENTENCE_ENDS = new Set("。！？…");

export function isSentenceEnd(char: string): boolean {
  return SENTENCE_ENDS.has(char);
}

// 按句末标点取 at 所在整句的字符范围（不含标点在句内，含句末标点）
export function sentenceBounds(chars: readonly string[], at: number): [number, number] {
  let left = -1;
  for (let index = Math.min(at, chars.length) - 1; index >= 0; index -= 1) {
    if (isSentenceEnd(chars[index] as string)) {
      left = index;
      break;
    }
  }
  let right = chars.length;
  for (let index = Math.max(0, at); index < chars.length; index += 1) {
    if (isSentenceEnd(chars[index] as string)) {
      right = index + 1;
      break;
    }
  }
  return [left + 1, right];
}

export function sentenceAt(text: string, at: number): string {
  const chars = codePointArray(text);
  const [start, end] = sentenceBounds(chars, at);
  return chars.slice(start, end).join("");
}
