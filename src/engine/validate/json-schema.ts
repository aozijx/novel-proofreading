// JSON Schema（Draft 2020-12）运行时校验：交给 Ajv 编译与校验，对外仍返回统一的路径 + 文案
import Ajv2020 from "ajv/dist/2020.js";
import type { ValidateFunction } from "ajv";
import { quoteText } from "../shared/display.ts";

export interface SchemaIssue {
  path: Array<string | number>;
  message: string;
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
const compiled = new WeakMap<object, ValidateFunction>();

function compile(schema: unknown): ValidateFunction {
  if (typeof schema === "object" && schema !== null) {
    const cached = compiled.get(schema);
    if (cached) return cached;
    const validate = ajv.compile(schema);
    compiled.set(schema, validate);
    return validate;
  }
  return ajv.compile(schema as boolean);
}

function pathOf(instancePath: string): Array<string | number> {
  if (!instancePath) return [];
  return instancePath
    .split("/")
    .slice(1)
    .map((segment) => {
      const decoded = segment.replaceAll("~1", "/").replaceAll("~0", "~");
      return /^\d+$/.test(decoded) ? Number(decoded) : decoded;
    });
}

export function formatSchemaPath(path: ReadonlyArray<string | number>): string {
  const parts = path.map((part) => (typeof part === "number" ? String(part) : quoteText(part)));
  return `[${parts.join(", ")}]`;
}

export function validateSchema(root: unknown, value: unknown): SchemaIssue[] {
  const validate = compile(root);
  if (validate(value)) return [];
  return (validate.errors ?? []).map((error) => ({
    path: pathOf(error.instancePath),
    message: error.message ?? "invalid",
  }));
}
