// 按出现次数统计并按码点排序，构建产物与产物校验共用同一口径
import { compareCodePoints } from "../text/unicode.ts";

export function incrementCount<K>(counts: Map<K, number>, key: K): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

export function countBySorted(keys: readonly string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  const result: Record<string, number> = {};
  for (const key of [...counts.keys()].toSorted(compareCodePoints)) result[key] = counts.get(key) as number;
  return result;
}
