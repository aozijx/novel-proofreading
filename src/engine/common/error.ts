// 异常到单行文本的统一转换：Error 取 message，其余值按字符串展示
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 写路径的领域错误：服务端按 code 映射响应状态，CLI 按 code 决定退出说明
export type WriteErrorCode = "invalid" | "stale" | "conflict" | "state" | "build";

export class WriteError extends Error {
  readonly code: WriteErrorCode;

  constructor(code: WriteErrorCode, message: string) {
    super(message);
    this.name = "WriteError";
    this.code = code;
  }
}
