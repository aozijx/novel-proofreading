// 标点与空白的统一口径：与 engine/lib/textunits.py 对齐
// 中文标点：收窄 span 时修掉句末标点、判断删除点是否落在引号前
export const PUNCT = "，。、；：！？…—～·“”‘’（）【】《》「」『』〈〉﹏";
// 段首缩进：全角空格、制表、半角空格都算，比较文本时统一抹掉
export const SPACE = " \t\u3000　";
// 删字点遇到这些字符要往后挪，别把空格子标在引号前面
export const OPENERS = "“”‘’（）「」『』《》";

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
