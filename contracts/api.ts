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
  // 机器可读的失败原因（如 WriteError 的 code）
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

// ---- 部署挂载点 ----
// 站点挂在哪个路径下只声明一处（SITE_BASE）：vite 的 base、自托管服务端的静态前缀与接口前缀都由它推出。
// 前端从 import.meta.env.BASE_URL 读同一个值，不从页面位置（location / document.baseURI）推导。

export const SITE_BASE_DEFAULT = "./";

// 接口相对挂载点的固定段：基址 = 挂载点 + api/write
export const WRITE_API_SEGMENT = "api/write";

// 规范化挂载点：留空取默认；接受 "./"、"/"、"/novel/"（缺尾斜杠补齐）；拒绝协议地址与 ..
export function normalizeSiteBase(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (value === "" || value === "." || value === "./") return SITE_BASE_DEFAULT;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    throw new Error(`SITE_BASE 只能是站内路径，当前为：${value}`);
  }
  if (!value.startsWith("/")) {
    throw new Error(`SITE_BASE 必须以 / 开头或写作 ./，当前为：${value}`);
  }
  if (value.split("/").some((part) => part === "..")) {
    throw new Error(`SITE_BASE 不能包含 ..，当前为：${value}`);
  }
  const trimmed = value.replace(/\/+$/, "");
  return trimmed === "" ? "/" : `${trimmed}/`;
}

// 挂载点的路径前缀形式，供服务端匹配与剥离 URL 前缀：根站点为 ""
export function siteBasePath(raw: string | undefined): string {
  const base = normalizeSiteBase(raw);
  return base === SITE_BASE_DEFAULT ? "" : base.replace(/\/+$/, "");
}

// 写接口基址 = 挂载点 + api/write（根站点即 /api/write，/novel/ 站点即 /novel/api/write）
export function writeApiBasePath(raw: string | undefined): string {
  return `${siteBasePath(raw)}/${WRITE_API_SEGMENT}`;
}
