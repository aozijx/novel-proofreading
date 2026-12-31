// 真实产物集成测试：需要完整 dist/data（先执行 npm run build 或 npm run build:data）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { captureSnapshot, compareSnapshots } from "../../../src/engine/cli/baseline.ts";
import { readJson, stringifyJson } from "../../../src/engine/io/json.ts";
import { OUT, discoverBooks } from "../../../src/engine/common/paths.ts";
import { buildFingerprint } from "../../../src/engine/build/meta.ts";
import { checkBook as checkTablesBook, checkRegistry } from "../../../src/engine/ledger/tables.ts";
import { validateBook } from "../../../src/engine/validate/products.ts";
import { DATA_ROOT, HAS_DIST, ROOT } from "../helpers.mjs";

const NEED_DIST = { skip: !HAS_DIST && "缺少 dist/data：请先执行 npm run build 或 npm run build:data" };

test("JSON：真实产物可被序列化器逐字节重写", NEED_DIST, () => {
  let checked = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (full.endsWith(".json")) {
        const raw = readFileSync(full, "utf8");
        assert.equal(`${stringifyJson(JSON.parse(raw))}\n`, raw, `JSON 重序列化不一致：${full}`);
        checked += 1;
      }
    }
  };
  walk(DATA_ROOT);
  assert.ok(checked > 1200, `期望检查到 1200+ 个 JSON，实际 ${checked}`);
});

test("产物快照：当前 dist/data 可生成快照且差异定位有效", NEED_DIST, () => {
  const current = captureSnapshot(OUT);
  assert.equal(current.schema_version, 3);
  assert.equal(current.books["ye-ming-zhu"].counts.events, 694);
  assert.equal(current.books["qiong-gui"].counts.events, 691);
  assert.equal(current.books["ye-ming-zhu"].digests.locations.length, 64);
  assert.equal(current.books["qiong-gui"].digests.texts.length, 64);

  const tampered = structuredClone(current);
  tampered.books["ye-ming-zhu"].digests.locations = "0".repeat(64);
  const diffs = compareSnapshots(current, tampered);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].path, "books.ye-ming-zhu.digests.locations");
});

test("校验层：三表与统一产物校验在真实仓库通过", NEED_DIST, async () => {
  assert.deepEqual(checkRegistry(), []);
  assert.deepEqual(checkTablesBook(join(ROOT, "夜明珠")), []);
  assert.deepEqual(checkTablesBook(join(ROOT, "穷鬼的上下两千年")), []);
  for (const slug of ["ye-ming-zhu", "qiong-gui"]) {
    const bookDir = discoverBooks().find((dir) => readJson(join(dir, "book.json")).slug === slug);
    assert.ok(bookDir, slug);
    const result = await validateBook(bookDir);
    assert.deepEqual(result.errors, [], slug);
    assert.equal(result.expected.events, slug === "ye-ming-zhu" ? 694 : 691);
    assert.ok(result.metrics.index_bytes > 0 && result.metrics.index_gzip_bytes > 0, slug);
    assert.ok(Array.isArray(result.warnings), slug);
  }
  const manifest = readJson(join(DATA_ROOT, "qiong-gui/manifest.json"));
  assert.equal(manifest.build_version, buildFingerprint());
});
