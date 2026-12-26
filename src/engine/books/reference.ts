// 参照来源：book.json 里 reference_sources 的唯一读取口，认标签、认正版、按路径猜来源
import { join } from "node:path";
import { readJsonFile } from "../io/json.ts";
import { getConfig } from "../shared/config.ts";
import type { BookConfig, ReferenceSourceInfo } from "../shared/contracts/index.ts";

// 来源 ID → {source_id, label, official}，缺 label 时退回 ID
export function sourcesOf(book: BookConfig): Record<string, ReferenceSourceInfo> {
  const result: Record<string, ReferenceSourceInfo> = {};
  for (const [sourceId, config] of Object.entries(book.reference_sources ?? {})) {
    result[sourceId] = {
      source_id: sourceId,
      label: config.label ?? sourceId,
      official: Boolean(config.official),
    };
  }
  return result;
}

export function labelOf(book: BookConfig, sourceId: string): string {
  const config = (book.reference_sources ?? {})[sourceId];
  return config?.label ?? sourceId;
}

export function officialOf(book: BookConfig, sourceId: string): boolean {
  const config = (book.reference_sources ?? {})[sourceId];
  return Boolean(config?.official);
}

// 从路径猜参照来源：先按 reference_sources 键匹配，再看配置里的提示
export function guessSource(bookDir: string, path: string): string {
  const haystack = path;
  const book = readJsonFile<BookConfig>(join(bookDir, "book.json"));
  const keys = Object.keys(book.reference_sources ?? {});
  const hits = keys.filter((key) => haystack.includes(key));
  if (hits.length > 0) {
    let best = hits[0] as string;
    for (const hit of hits) if (hit.length > best.length) best = hit;
    return best;
  }
  const hints = getConfig("reference.source_hints") as Record<string, string> | null;
  for (const [needle, source] of Object.entries(hints ?? {})) {
    if (haystack.includes(needle)) return source;
  }
  return "";
}
