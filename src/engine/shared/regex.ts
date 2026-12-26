// Python 正则口径：把 Python 的 pattern / 内联标志翻译成 JS RegExp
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

// 对应 Python re.match(pattern, text)：只在字符串开头匹配
export function compilePythonMatch(pattern: string): RegExp {
  return compilePythonPattern(`^(?:${pattern})`);
}
