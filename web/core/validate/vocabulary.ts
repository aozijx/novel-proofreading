// 分类词表响应校验（写接口 /api/write/vocabulary）
import { createValidators } from "./shared.js";
import type { CategoryOption, CategoryVocabulary, SecondaryCategoryOption } from "../../../contracts/write.ts";

function fail(path: string, message: string): never {
  throw new Error(`分类词表格式错误（${path}）：${message}`);
}

const { asObject, asArray, asString, asNumber } = createValidators(fail);

// 一级与二级分类都有 code 和 label，共用一个基础解析
function parseCodeLabel(value: unknown, path: string) {
  const obj = asObject(value, path);
  return {
    obj,
    code: asString(obj.code, `${path}.code`),
    label: asString(obj.label, `${path}.label`),
  };
}

function parseOption(value: unknown, path: string): CategoryOption {
  const { code, label } = parseCodeLabel(value, path);
  return { code, label };
}

function parseSecondary(value: unknown, path: string): SecondaryCategoryOption {
  const { obj, code, label } = parseCodeLabel(value, path);
  return { code, label, parent: asString(obj.parent, `${path}.parent`) };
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
