// 异常到单行文本的统一转换：Error 取 message，其余值按字符串展示
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
