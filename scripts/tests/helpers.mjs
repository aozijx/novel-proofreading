// 测试公共件：仓库根、产物根、临时目录与固定样本读取
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OUT, ROOT } from "../../src/engine/common/paths.ts";

export { ROOT };

// 测试里的写操作一律把审计流水写到临时文件，不往仓库根 .audit 里掺测试数据
if (process.env.PROOF_AUDIT_FILE === undefined) {
  process.env.PROOF_AUDIT_FILE = join(mkdtempSync(join(tmpdir(), "engine-audit-")), "audit.log");
}

export const DATA_ROOT = join(OUT, "data");
export const HAS_DIST = existsSync(join(DATA_ROOT, "books.json"));
const FIXTURES_DIR = resolve(fileURLToPath(new URL("./fixtures", import.meta.url)));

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
