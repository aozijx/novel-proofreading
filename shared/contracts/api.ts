// JSend 响应封套（规范：https://github.com/omniti-labs/jsend）
// - success：{ status: "success", data }，data 承载返回数据
// - fail：{ status: "fail", data }，data 说明请求数据或前置条件为何不满足
// - error：{ status: "error", message, code?, data? }，服务端处理异常
// 直接由 src/server 与 web/ 引用，不从 index.ts 再导出，避免进入引擎构建指纹

export interface JsendSuccess<T> {
  status: "success";
  data: T;
}

export interface JsendFailData {
  // 可直接展示给用户的中文说明
  message: string;
  // 机器可读的失败原因（如 EditError 的 code）
  reason?: string;
}

export interface JsendFail {
  status: "fail";
  data: JsendFailData;
}

export interface JsendError {
  status: "error";
  message: string;
  // 与 HTTP 状态码一致的数字码
  code?: number;
  data?: unknown;
}

export type JsendResponse<T> = JsendSuccess<T> | JsendFail | JsendError;
