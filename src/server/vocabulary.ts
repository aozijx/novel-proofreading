// 分类词表响应：引擎词表经共享适配函数转换成前端的 CategoryVocabulary
import { loadCategoryMap } from "../engine/ledger/vocabulary.ts";
import { categoryVocabularyFromMap } from "../../shared/contracts/edit.ts";
import type { CategoryVocabulary } from "../../shared/contracts/edit.ts";

export function vocabulary(): CategoryVocabulary {
  return categoryVocabularyFromMap(loadCategoryMap());
}
