// 技术细节：命令、文件名、状态码、协议版本只在开发环境出现在界面上；线上只留用户能据以行动的话
export const DEV_DETAIL = Boolean(import.meta.env?.DEV);

function detailText(detail: unknown): string {
  if (detail instanceof Error) return detail.message;
  if (typeof detail === "string") return detail;
  return detail ? String(detail) : "";
}

/** 接在一句人话后面的技术细节，线上为空串 */
export function devSuffix(detail: unknown): string {
  const text = detailText(detail);
  return DEV_DETAIL && text ? `（${text}）` : "";
}

/** 单独一行技术细节，线上为空串，由调用方按空值隐藏 */
export function devNote(detail: string): string {
  return DEV_DETAIL ? detail : "";
}
