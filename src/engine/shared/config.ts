// 集中配置：与 engine/config.py 对齐，默认值只写在这里
import { readFileSync } from "node:fs";
// 集中配置结构：与 engine/config.py 的 DEFAULTS 对齐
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

export const DEFAULTS: ProofConfig = {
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
    skip_dirs: [".git", "__pycache__", ".tmp-tool-results", "node_modules", "dist"],
  },
  reference: {
    source_hints: {},
  },
};

export type ConfigObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is ConfigObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function mergeConfig(base: ConfigObject, over: ConfigObject): ConfigObject {
  const result: ConfigObject = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const current = result[key];
    result[key] = isPlainObject(value) && isPlainObject(current) ? mergeConfig(current, value) : value;
  }
  return result;
}

// 读一份覆盖配置；不给路径或文件不存在就用默认值（与 Python load 一致）
export function loadConfig(path?: string | null): ProofConfig {
  if (!path) return DEFAULTS;
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error(`配置文件不存在：${path}`);
  }
  const parsed: unknown = JSON.parse(text);
  if (!isPlainObject(parsed)) throw new Error(`配置文件必须是 JSON 对象：${path}`);
  return mergeConfig(DEFAULTS as unknown as ConfigObject, parsed) as unknown as ProofConfig;
}

export const CONFIG: ProofConfig = loadConfig(process.env.PROOF_CONFIG);

export function getConfigFrom(config: ConfigObject, dotted: string, fallback: unknown = null): unknown {
  let value: unknown = config;
  for (const part of dotted.split(".")) {
    if (!isPlainObject(value) || !Object.hasOwn(value, part)) return fallback;
    value = value[part];
  }
  return value;
}

// 按 `scan.min_ratio` 这种点号路径取值
export function getConfig(dotted: string, fallback: unknown = null): unknown {
  return getConfigFrom(CONFIG as unknown as ConfigObject, dotted, fallback);
}
