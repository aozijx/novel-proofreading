// 校对类型词表 category_map.json：构建取显示名，校验检查归属自洽
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readJsonFile } from "../io/json.ts";

export interface CategoryMap {
  version?: number;
  description?: string;
  labels?: {
    primary?: Record<string, string>;
    secondary?: Record<string, string>;
  };
  secondary_parent?: Record<string, string>;
  [key: string]: unknown;
}

export interface CategoryLabels {
  primary: Record<string, string>;
  secondary: Record<string, string>;
}

export interface Vocabulary {
  primaries: Set<string>;
  secondaries: Set<string>;
  parents: Record<string, string>;
}

export const CATEGORY_MAP_PATH = join(dirname(fileURLToPath(import.meta.url)), "category_map.json");

export function loadCategoryMap(): CategoryMap {
  return readJsonFile<CategoryMap>(CATEGORY_MAP_PATH);
}

export function labelsOf(categoryMap: CategoryMap): CategoryLabels {
  const labels = categoryMap.labels ?? {};
  return {
    primary: labels.primary ?? {},
    secondary: labels.secondary ?? {},
  };
}

export function loadVocabulary(): Vocabulary {
  const registry = loadCategoryMap();
  const labels = registry.labels ?? {};
  return {
    primaries: new Set(Object.keys(labels.primary ?? {})),
    secondaries: new Set(Object.keys(labels.secondary ?? {})),
    parents: registry.secondary_parent ?? {},
  };
}
