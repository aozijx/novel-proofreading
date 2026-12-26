// 测试公共件：仓库根、产物根、临时目录与固定样本读取
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OUT, ROOT } from "../../src/engine/shared/paths.ts";

export { ROOT };
export const DATA_ROOT = join(OUT, "data");
export const HAS_DIST = existsSync(join(DATA_ROOT, "books.json"));
export const FIXTURES_DIR = resolve(fileURLToPath(new URL("./fixtures", import.meta.url)));

export function readFixtureJson(name) {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, name), "utf8"));
}

export function withTempDir(run) {
  const dir = mkdtempSync(join(tmpdir(), "engine-test-"));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function withTempDirAsync(run) {
  const dir = mkdtempSync(join(tmpdir(), "engine-test-"));
  try {
    return await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
