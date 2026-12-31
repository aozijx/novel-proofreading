// 写接口基址 = 部署挂载点 + api/write。
// 挂载点来自 vite 的 base（运行时出口就是 import.meta.env.BASE_URL），与页面所在路径无关：
// 页面挂在子路径、有没有尾斜杠、是否注入 <base>、hash 路由是什么，都不影响请求目标。
import { WRITE_API_SEGMENT } from "../../../contracts/api.ts";

const mount = import.meta.env.BASE_URL;
// base 为 "./"（相对）时按站点根处理，接口仍在根路径下
const prefix = (mount.startsWith("/") ? mount : "/").replace(/\/+$/, "");

export const API_BASE = `${prefix}/${WRITE_API_SEGMENT}`;

// 拼接接口地址：基址是站内绝对路径，因此 baseUrl 只提供 origin（传页面地址也一样）
export function writeApiHref(path: string, baseUrl?: string): string {
  const target = `${API_BASE}/${path}`;
  const base = baseUrl ?? (typeof location !== "undefined" ? location.href : "");
  return base === "" ? target : new URL(target, base).href;
}
