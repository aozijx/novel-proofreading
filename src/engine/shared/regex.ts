// 书目配置正则：book.json 的 volume_pattern / extra_chapter_pattern 统一按 JS RegExp 语法书写；
// 不支持 Python 风格的行首内联标志（如 (?i)），遇到时给出明确报错
const INLINE_FLAGS = /^\(\?([aiLmsux]+)\)/;

function rejectInlineFlags(pattern: string): void {
  const inline = INLINE_FLAGS.exec(pattern);
  if (inline) {
    throw new Error(`配置正则不支持内联标志 (?${inline[1] as string})：请改用 JS RegExp 语法（忽略大小写可用 [Aa] 等字符类）`);
  }
}

function compile(source: string, pattern: string): RegExp {
  try {
    return new RegExp(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`配置正则无法编译：${pattern}（${message}）`);
  }
}

export function compileConfigPattern(pattern: string): RegExp {
  rejectInlineFlags(pattern);
  return compile(pattern, pattern);
}

// 只在字符串开头匹配（等价于 match 语义）
export function compileConfigMatch(pattern: string): RegExp {
  rejectInlineFlags(pattern);
  return compile(`^(?:${pattern})`, pattern);
}
