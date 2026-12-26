// 配置正则兼容：把历史配置里的 Python 内联标志（如 (?i)）翻译成 JS RegExp
// 只覆盖本仓库用到的语法（行首内联标志 (?i) / (?m) / (?s)）；其它语法按 JS 兼容写法直接编译

export function compilePythonPattern(pattern: string, flags = ""): RegExp {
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
export function compilePythonMatch(pattern: string): RegExp {
  return compilePythonPattern(`^(?:${pattern})`);
}
