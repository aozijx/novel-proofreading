// JSON Schema（Draft 2020-12 子集）运行时校验：覆盖 engine/schemas/*.json 用到的关键字
// 报错文案与路径尽量对齐 Python jsonschema，便于两套引擎的校验输出对照
import { canonicalJson } from "../io/json.ts";
import { pyRepr } from "../shared/pyformat.ts";
import { compilePythonPattern } from "../shared/regex.ts";
import { codePointLength } from "../text/unicode.ts";

export interface SchemaIssue {
  path: Array<string | number>;
  message: string;
}

type SchemaObject = { [key: string]: unknown };

function isSchemaObject(value: unknown): value is SchemaObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return isSchemaObject(value);
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case "object":
      return isPlainObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    default:
      return true;
  }
}

function resolveRef(root: unknown, ref: string): unknown {
  if (!ref.startsWith("#/")) return undefined;
  let current: unknown = root;
  for (const rawPart of ref.slice(2).split("/")) {
    const part = rawPart.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!isSchemaObject(current) || !Object.hasOwn(current, part)) return undefined;
    current = current[part];
  }
  return current;
}

export function formatSchemaPath(path: ReadonlyArray<string | number>): string {
  const parts = path.map((part) => (typeof part === "number" ? String(part) : pyRepr(part)));
  return `[${parts.join(", ")}]`;
}

export function validateSchema(root: unknown, value: unknown): SchemaIssue[] {
  const issues: SchemaIssue[] = [];

  const check = (schema: unknown, instance: unknown, path: Array<string | number>): void => {
    if (schema === true) return;
    if (schema === false) {
      issues.push({ path: [...path], message: `False schema does not allow ${pyRepr(instance)}` });
      return;
    }
    if (!isSchemaObject(schema)) return;

    for (const keyword of Object.keys(schema)) {
      const rule = schema[keyword];
      switch (keyword) {
        case "$ref": {
          if (typeof rule === "string") {
            const target = resolveRef(root, rule);
            if (target === undefined) throw new Error(`无法解析 schema 引用：${rule}`);
            check(target, instance, path);
          }
          break;
        }
        case "type": {
          const types = Array.isArray(rule)
            ? rule.filter((item): item is string => typeof item === "string")
            : typeof rule === "string"
              ? [rule]
              : [];
          if (types.length > 0 && !types.some((type) => matchesType(instance, type))) {
            const listed = types.map((type) => `'${type}'`).join(", ");
            issues.push({ path: [...path], message: `${pyRepr(instance)} is not of type ${listed}` });
          }
          break;
        }
        case "enum": {
          if (Array.isArray(rule)) {
            const target = canonicalJson(instance);
            if (!rule.some((candidate) => canonicalJson(candidate) === target)) {
              const listed = rule.map((candidate) => pyRepr(candidate)).join(", ");
              issues.push({ path: [...path], message: `${pyRepr(instance)} is not one of [${listed}]` });
            }
          }
          break;
        }
        case "required": {
          if (isPlainObject(instance) && Array.isArray(rule)) {
            for (const name of rule) {
              if (typeof name === "string" && !Object.hasOwn(instance, name)) {
                issues.push({ path: [...path], message: `${pyRepr(name)} is a required property` });
              }
            }
          }
          break;
        }
        case "properties": {
          if (isPlainObject(instance) && isSchemaObject(rule)) {
            for (const [prop, subschema] of Object.entries(rule)) {
              if (Object.hasOwn(instance, prop)) check(subschema, instance[prop], [...path, prop]);
            }
          }
          break;
        }
        case "additionalProperties": {
          if (isPlainObject(instance)) {
            const declared = isSchemaObject(schema.properties) ? Object.keys(schema.properties) : [];
            const extras = Object.keys(instance).filter((key) => !declared.includes(key));
            if (rule === false) {
              if (extras.length > 0) {
                const detail = extras.length === 1
                  ? `(${pyRepr(extras[0])} was unexpected)`
                  : `(${extras.map((key) => pyRepr(key)).join(", ")} were unexpected)`;
                issues.push({ path: [...path], message: `Additional properties are not allowed ${detail}` });
              }
            } else if (isSchemaObject(rule)) {
              for (const key of extras) check(rule, instance[key], [...path, key]);
            }
          }
          break;
        }
        case "pattern": {
          if (typeof instance === "string" && typeof rule === "string") {
            if (!compilePythonPattern(rule).test(instance)) {
              issues.push({ path: [...path], message: `${pyRepr(instance)} does not match ${pyRepr(rule)}` });
            }
          }
          break;
        }
        case "minLength": {
          if (typeof instance === "string" && typeof rule === "number" && codePointLength(instance) < rule) {
            issues.push({ path: [...path], message: `${pyRepr(instance)} is too short` });
          }
          break;
        }
        case "minimum": {
          if (typeof instance === "number" && typeof rule === "number" && instance < rule) {
            issues.push({ path: [...path], message: `${pyRepr(instance)} is less than the minimum of ${rule}` });
          }
          break;
        }
        case "minItems": {
          if (Array.isArray(instance) && typeof rule === "number" && instance.length < rule) {
            issues.push({ path: [...path], message: `${pyRepr(instance)} is too short` });
          }
          break;
        }
        case "maxItems": {
          if (Array.isArray(instance) && typeof rule === "number" && instance.length > rule) {
            issues.push({ path: [...path], message: `${pyRepr(instance)} is too long` });
          }
          break;
        }
        case "uniqueItems": {
          if (Array.isArray(instance) && rule === true) {
            const seen = new Set<string>();
            let unique = true;
            for (const item of instance) {
              const key = canonicalJson(item);
              if (seen.has(key)) {
                unique = false;
                break;
              }
              seen.add(key);
            }
            if (!unique) {
              issues.push({ path: [...path], message: `${pyRepr(instance)} has non-unique elements` });
            }
          }
          break;
        }
        case "items": {
          if (Array.isArray(instance) && (isSchemaObject(rule) || typeof rule === "boolean")) {
            for (let index = 0; index < instance.length; index += 1) {
              check(rule, instance[index], [...path, index]);
            }
          }
          break;
        }
        default:
          break;
      }
    }
  };

  check(root, value, []);
  return issues;
}
