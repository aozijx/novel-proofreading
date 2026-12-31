// 校对类型词表 category_map.json：构建取显示名，校验检查归属自洽
// 词表按代码模块位置定位到检出根的 contracts/category_map.json，不随 WRITE_ROOT 变化；
// 服务端写入校验、构建校验与 /api/write/vocabulary 下发始终是同一份文件
import { join } from "node:path";
import { readJsonFile } from "../io/json.ts";
import { ROOT } from "../common/paths.ts";
import type { CategoryMapData } from "../../../contracts/write.ts";

export interface CategoryLabels {
  primary: Record<string, string>;
  secondary: Record<string, string>;
}

interface Vocabulary {
  primaries: Set<string>;
  secondaries: Set<string>;
  parents: Record<string, string>;
}

// 按模块位置定位代码检出根：改词表要改检出里的 contracts/category_map.json，不是 WRITE_ROOT 下的副本
const CATEGORY_MAP_PATH = join(ROOT, "contracts", "category_map.json");

export function loadCategoryMap(): CategoryMapData {
  return readJsonFile<CategoryMapData>(CATEGORY_MAP_PATH);
}

export function labelsOf(categoryMap: CategoryMapData): CategoryLabels {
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
