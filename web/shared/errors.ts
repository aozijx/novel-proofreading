// 错误文案分层：线上只留一句能据以行动的话，原始信息只在开发环境作为技术细节展示
import { DEV_DETAIL } from "./dev-detail.js";

const CJK = /[\u4e00-\u9fa5]/;

export const LOAD_FAILED_TIP = "这次没能打开，点「再试一次」；一直这样请刷新页面。";
const NETWORK_TIP = "没能连上服务器，检查网络后再试。";
const SERVER_TIP = "服务器这次没给出内容，稍后重试。";
const SAVE_FAILED_TIP = "这次没保存成功，稍后再试。";

export interface ErrorCopy {
  /** 给用户看的一句话 */
  message: string;
  /** 原始信息，只进开发环境的技术细节 */
  detail: string;
}

function rawText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return error ? String(error) : "";
}

/** 把任意错误换成「人话 + 技术细节」；已经是中文人话的（校验、领域规则）原样返回 */
export function errorCopy(error: unknown, fallback: string = LOAD_FAILED_TIP): ErrorCopy {
  const raw = rawText(error).trim();
  if (!raw) return { message: fallback, detail: "" };
  if (CJK.test(raw)) return { message: raw, detail: "" };
  if (/fetch|network|load failed|timeout|timed out/i.test(raw)) return { message: NETWORK_TIP, detail: raw };
  if (/\b[45]\d\d\b/.test(raw)) return { message: SERVER_TIP, detail: raw };
  return { message: fallback, detail: raw };
}

/** 保存/撤销这类就地报错：人话后面按环境补一句原始信息 */
export function saveErrorCopy(error: unknown, fallback: string = SAVE_FAILED_TIP): string {
  const copy = errorCopy(error, fallback);
  return DEV_DETAIL && copy.detail ? `${copy.message}（${copy.detail}）` : copy.message;
}
