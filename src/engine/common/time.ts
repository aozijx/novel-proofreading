// 时间戳：秒级 UTC ISO 字符串（去掉毫秒），构建清单与写回台账共用
export function nowIsoUtcSeconds(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
