// 校验公共件：类型不符时带 JSON 路径报错，解析器只在这里做底层断言
export type JsonObject = Record<string, unknown>;

type Failure = (path: string, message: string) => never;

// 断言工厂：各模块共用这套类型断言，只替换报错前缀（数据校验用「数据格式错误」，阅读配置用自带前缀）
export function createValidators(fail: Failure) {
  function asObject(value: unknown, path: string): JsonObject {
    if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "应为对象");
    return value as JsonObject;
  }

  function asArray(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value)) fail(path, "应为数组");
    return value;
  }

  function asString(value: unknown, path: string): string {
    if (typeof value !== "string") fail(path, "应为字符串");
    return value;
  }

  function asNullableString(value: unknown, path: string): string | null {
    if (value === null || value === undefined) return null;
    return asString(value, path);
  }

  function asOptionalString(value: unknown, path: string): string | undefined {
    if (value === undefined || value === null) return undefined;
    return asString(value, path);
  }

  function asNumber(value: unknown, path: string): number {
    if (typeof value !== "number" || !Number.isFinite(value)) fail(path, "应为数字");
    return value;
  }

  function asBoolean(value: unknown, path: string): boolean {
    if (typeof value !== "boolean") fail(path, "应为布尔值");
    return value;
  }

  function asOptionalBoolean(value: unknown, path: string): boolean | undefined {
    if (value === undefined || value === null) return undefined;
    return asBoolean(value, path);
  }

  function asEnum<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
    if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
      fail(path, `应为 ${allowed.join(" / ")} 之一`);
    }
    return value as T;
  }

  function asNumberRecord(value: unknown, path: string): Record<string, number> {
    const obj = asObject(value, path);
    const result: Record<string, number> = {};
    for (const [key, item] of Object.entries(obj)) result[key] = asNumber(item, `${path}.${key}`);
    return result;
  }

  function parseSpan(value: unknown, path: string): [number, number] | null {
    if (value === null || value === undefined) return null;
    const items = asArray(value, path);
    if (items.length !== 2) fail(path, "应为长度为 2 的区间");
    const start = asNumber(items[0], `${path}[0]`);
    const end = asNumber(items[1], `${path}[1]`);
    if (!Number.isInteger(start) || !Number.isInteger(end)) fail(path, "区间端点应为整数");
    if (start < 0 || end < 0) fail(path, "区间端点不能为负");
    if (end < start) fail(path, "区间终点不能小于起点");
    return [start, end];
  }

  return { asObject, asArray, asString, asNullableString, asOptionalString, asNumber, asBoolean, asOptionalBoolean, asEnum, asNumberRecord, parseSpan };
}

export function fail(path: string, message: string): never {
  throw new Error(`数据格式错误（${path}）：${message}`);
}

export const {
  asObject,
  asArray,
  asString,
  asNullableString,
  asOptionalString,
  asNumber,
  asBoolean,
  asOptionalBoolean,
  asEnum,
  asNumberRecord,
  parseSpan,
} = createValidators(fail);
