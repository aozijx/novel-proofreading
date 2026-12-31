// JSend 响应封套：success / fail / error 的统一 JSON 写出
import type { ServerResponse } from "node:http";
import type { JsendError, JsendFail, JsendSuccess } from "../../shared/contracts/api.ts";

export function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

// success 用 data 承载结果；fail 用 data 说明请求或前置条件问题；error 用于服务端异常
export function sendSuccess<T>(res: ServerResponse, data: T): void {
  const body: JsendSuccess<T> = { status: "success", data };
  sendJson(res, 200, body);
}

export function sendFail(res: ServerResponse, status: number, message: string, reason?: string): void {
  const data: JsendFail["data"] = reason === undefined ? { message } : { message, reason };
  const body: JsendFail = { status: "fail", data };
  sendJson(res, status, body);
}

export function sendError(res: ServerResponse, status: number, message: string, reason?: string): void {
  const body: JsendError = {
    status: "error",
    message,
    code: status,
    ...(reason === undefined ? {} : { data: { reason } }),
  };
  sendJson(res, status, body);
}
