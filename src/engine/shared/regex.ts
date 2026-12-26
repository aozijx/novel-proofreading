// 书目配置正则：book.json 的 volume_pattern / extra_chapter_pattern 统一按 JS RegExp 语法书写；
// 兼容配置里沿用 Python 的行首内联标志 (?i)/(?m)/(?s)（可组合，如 (?im)），其它标志明确报错
const INLINE_FLAGS = /^\(\?([aiLmsux]+)\)/;
const SUPPORTED_FLAGS = new Set(["i", "m", "s"]);

function splitInlineFlags(pattern: string, flags: string): { source: string; flags: string } {
  let source = pattern;
  const resolved = new Set(flags);
  const inline = INLINE_FLAGS.exec(source);
  if (inline) {
    const letters = inline[1] as string;
    const unsupported = [...letters].filter((letter) => !SUPPORTED_FLAGS.has(letter));
    if (unsupported.length > 0) {
      throw new Error(`配置正则不支持内联标志 (?${letters})：仅支持 (?i)/(?m)/(?s)`);
    }
    source = source.slice(inline[0].length);
    for (const letter of letters) resolved.add(letter);
  }
  return { source, flags: [...resolved].join("") };
}

function compile(source: string, flags: string, pattern: string): RegExp {
  try {
    return new RegExp(source, flags);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`配置正则无法编译：${pattern}（${message}）`);
  }
}

export function compileConfigPattern(pattern: string, flags = ""): RegExp {
  const parsed = splitInlineFlags(pattern, flags);
  return compile(parsed.source, parsed.flags, pattern);
}

// 只在字符串开头匹配（等价于 match 语义）；先拆行首内联标志，再包裹表达式
export function compileConfigMatch(pattern: string): RegExp {
  const parsed = splitInlineFlags(pattern, "");
  return compile(`^(?:${parsed.source})`, parsed.flags, pattern);
}
