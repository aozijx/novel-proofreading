// 阅读页改写：分类词表响应校验（本地接口 /api/edit/vocabulary）
import { createValidators } from "./shared.js";
import type { CategoryOption, CategoryVocabulary, SecondaryCategoryOption } from "../../../shared/contracts/edit.ts";

function fail(path: string, message: string): never {
  throw new Error(`分类词表格式错误（${path}）：${message}`);
}

const { asObject, asArray, asString, asNumber } = createValidators(fail);

function parseOption(value: unknown, path: string): CategoryOption {
  const obj = asObject(value, path);
  return {
    code: asString(obj.code, `${path}.code`),
    label: asString(obj.label, `${path}.label`),
  };
}

function parseSecondary(value: unknown, path: string): SecondaryCategoryOption {
  const obj = asObject(value, path);
  return {
    code: asString(obj.code, `${path}.code`),
    label: asString(obj.label, `${path}.label`),
    parent: asString(obj.parent, `${path}.parent`),
  };
}

export function parseCategoryVocabulary(value: unknown): CategoryVocabulary {
  const obj = asObject(value, "vocabulary");
  return {
    version: asNumber(obj.version, "vocabulary.version"),
    primaries: asArray(obj.primaries, "vocabulary.primaries")
      .map((item, index) => parseOption(item, `vocabulary.primaries[${index}]`)),
    secondaries: asArray(obj.secondaries, "vocabulary.secondaries")
      .map((item, index) => parseSecondary(item, `vocabulary.secondaries[${index}]`)),
  };
}
