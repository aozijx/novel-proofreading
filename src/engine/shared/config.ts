// 集中配置：默认值只写在这里，命令行的默认参数一律引用本文件
import { readFileSync } from "node:fs";

export interface ProofConfig {
  paths: {
    web: string;
    out: string;
    page: string;
  };
  scan: {
    min_ratio: number;
    min_ratio_fill: number;
  };
  display: {
    context: number;
    limit: number;
  };
  hygiene: {
    skip_dirs: string[];
  };
  reference: {
    source_hints: Record<string, string>;
  };
}

export const DEFAULTS = {
  paths: {
    web: "web",
    out: "dist",
    page: "dist/reviewer.html",
  },
  scan: {
    min_ratio: 0.85,
    min_ratio_fill: 0.95,
  },
  display: {
    context: 10,
    limit: 8,
  },
  hygiene: {
    skip_dirs: [".git", "__pycache__", ".tmp-tool-results", "node_modules", "dist", "dist-ts", ".workbuddy-ai"],
  },
  reference: {
    source_hints: {},
  },
} satisfies ProofConfig;

export type ConfigObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is ConfigObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function mergeConfig<T extends object>(base: T, over: ConfigObject): ConfigObject {
  const result: ConfigObject = {};
  for (const [key, value] of Object.entries(base)) result[key] = value;
  for (const [key, value] of Object.entries(over)) {
    const current = result[key];
    result[key] = isPlainObject(value) && isPlainObject(current) ? mergeConfig(current, value) : value;
  }
  return result;
}

function readString(raw: unknown, key: string, fallback: string, errors: string[]): string {
  if (raw === undefined) return fallback;
  if (typeof raw !== "string" || raw.trim() === "") {
    errors.push(`${key}：应为非空字符串`);
    return fallback;
  }
  return raw;
}

function readRatio(raw: unknown, key: string, fallback: number, errors: string[]): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 1) {
    errors.push(`${key}：应为 0 到 1 之间的数字`);
    return fallback;
  }
  return raw;
}

function readCount(raw: unknown, key: string, fallback: number, errors: string[]): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
    errors.push(`${key}：应为非负整数`);
    return fallback;
  }
  return raw;
}

function readStringList(raw: unknown, key: string, fallback: readonly string[], errors: string[]): string[] {
  if (raw === undefined) return [...fallback];
  if (!Array.isArray(raw)) {
    errors.push(`${key}：应为非空字符串数组`);
    return [...fallback];
  }
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || item.trim() === "") {
      errors.push(`${key}：应为非空字符串数组`);
      return [...fallback];
    }
    result.push(item);
  }
  return result;
}

function readStringMap(
  raw: unknown,
  key: string,
  fallback: Readonly<Record<string, string>>,
  errors: string[],
): Record<string, string> {
  if (raw === undefined) return { ...fallback };
  if (!isPlainObject(raw)) {
    errors.push(`${key}：应为字符串映射`);
    return { ...fallback };
  }
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (name.trim() === "" || typeof value !== "string" || value.trim() === "") {
      errors.push(`${key}.${name}：应为非空字符串`);
      continue;
    }
    result[name] = value;
  }
  return result;
}

// 取一个配置节并检查未知键；节不是对象时记一条错误，字段读取回落到默认值
function readSection(
  merged: ConfigObject,
  name: keyof ProofConfig,
  keys: readonly string[],
  errors: string[],
): ConfigObject {
  const raw = merged[name];
  if (raw === undefined) return {};
  if (!isPlainObject(raw)) {
    errors.push(`${name}：应为对象`);
    return {};
  }
  for (const key of Object.keys(raw)) {
    if (!keys.includes(key)) errors.push(`${name}.${key}：未知配置项`);
  }
  return raw;
}

function readConfig(merged: ConfigObject, source: string): ProofConfig {
  const errors: string[] = [];
  for (const key of Object.keys(merged)) {
    if (!Object.hasOwn(DEFAULTS, key)) errors.push(`${key}：未知配置项`);
  }
  const paths = readSection(merged, "paths", ["web", "out", "page"], errors);
  const scan = readSection(merged, "scan", ["min_ratio", "min_ratio_fill"], errors);
  const display = readSection(merged, "display", ["context", "limit"], errors);
  const hygiene = readSection(merged, "hygiene", ["skip_dirs"], errors);
  const reference = readSection(merged, "reference", ["source_hints"], errors);
  const config: ProofConfig = {
    paths: {
      web: readString(paths.web, "paths.web", DEFAULTS.paths.web, errors),
      out: readString(paths.out, "paths.out", DEFAULTS.paths.out, errors),
      page: readString(paths.page, "paths.page", DEFAULTS.paths.page, errors),
    },
    scan: {
      min_ratio: readRatio(scan.min_ratio, "scan.min_ratio", DEFAULTS.scan.min_ratio, errors),
      min_ratio_fill: readRatio(scan.min_ratio_fill, "scan.min_ratio_fill", DEFAULTS.scan.min_ratio_fill, errors),
    },
    display: {
      context: readCount(display.context, "display.context", DEFAULTS.display.context, errors),
      limit: readCount(display.limit, "display.limit", DEFAULTS.display.limit, errors),
    },
    hygiene: {
      skip_dirs: readStringList(hygiene.skip_dirs, "hygiene.skip_dirs", DEFAULTS.hygiene.skip_dirs, errors),
    },
    reference: {
      source_hints: readStringMap(
        reference.source_hints,
        "reference.source_hints",
        DEFAULTS.reference.source_hints,
        errors,
      ),
    },
  };
  if (errors.length > 0) {
    throw new Error(`配置无效：${source}\n${errors.map((error) => `  - ${error}`).join("\n")}`);
  }
  return config;
}

// 读一份覆盖配置；不给路径就用默认值
export function loadConfig(path?: string | null): ProofConfig {
  if (!path) return DEFAULTS;
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error(`配置文件不存在：${path}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`配置文件不是合法 JSON：${path}（${detail}）`);
  }
  if (!isPlainObject(parsed)) throw new Error(`配置文件必须是 JSON 对象：${path}`);
  return readConfig(mergeConfig(DEFAULTS, parsed), path);
}

export const CONFIG: ProofConfig = loadConfig(process.env.PROOF_CONFIG);

export function getConfigFrom(config: unknown, dotted: string, fallback: unknown = null): unknown {
  let value: unknown = config;
  for (const part of dotted.split(".")) {
    if (!isPlainObject(value) || !Object.hasOwn(value, part)) return fallback;
    value = value[part];
  }
  return value;
}

// 按 `scan.min_ratio` 这种点号路径取值
export function getConfig(dotted: string, fallback: unknown = null): unknown {
  return getConfigFrom(CONFIG, dotted, fallback);
}
