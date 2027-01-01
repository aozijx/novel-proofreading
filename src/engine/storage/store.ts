// 存储层入口：按配置里的 storage.backend 取后端实现，默认 csv；实例每次调用按当前配置创建
import { CONFIG } from "../common/config.ts";
import { createCsvStore } from "./csv.ts";
import type { Store } from "./types.ts";

const BACKENDS: Readonly<Record<string, () => Store>> = { csv: createCsvStore };

export function storage(backend: string = CONFIG.storage.backend): Store {
  const factory = BACKENDS[backend];
  if (factory === undefined) {
    throw new Error(`未知存储后端：${backend}（可用：${Object.keys(BACKENDS).join(" / ")}）`);
  }
  return factory();
}
