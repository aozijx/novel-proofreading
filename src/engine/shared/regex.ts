// 书目配置正则：book.json 的 volume_pattern / extra_chapter_pattern 沿用行首内联标志（(?i)/(?m)/(?s)）
// 这是配置格式约定，只翻译这三种标志；其它写法按 JS RegExp 直接编译

export function compileConfigPattern(pattern: string, flags = ""): RegExp {
  let source = pattern;
  let resolvedFlags = flags;
  const inline = /^\(\?([aiLmsux]+)\)/.exec(source);
  if (inline) {
    const letters = inline[1] as string;
    source = source.slice(inline[0].length);
    if (letters.includes("i")) resolvedFlags += "i";
    if (letters.includes("m")) resolvedFlags += "m";
    if (letters.includes("s")) resolvedFlags += "s";
  }
  return new RegExp(source, resolvedFlags);
}

// 只在字符串开头匹配（等价于 match 语义）
export function compileConfigMatch(pattern: string): RegExp {
  return compileConfigPattern(`^(?:${pattern})`);
}
