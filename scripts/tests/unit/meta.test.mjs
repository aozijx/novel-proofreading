// 构建指纹：只覆盖数据构建入口可达模块与全部 JSON，CLI 与交互命令不改变 build_version
import test from "node:test";
import assert from "node:assert/strict";
import { relative } from "node:path";
import { fingerprintInputs } from "../../../src/engine/build/meta.ts";
import { compareCodePoints } from "../../../src/engine/text/unicode.ts";
import { ROOT } from "../helpers.mjs";

test("构建指纹：只覆盖构建入口可达模块与全部 JSON", () => {
  const inputs = fingerprintInputs().map((path) => relative(ROOT, path).replaceAll("\\", "/"));
  assert.deepEqual(inputs, [...inputs].toSorted(compareCodePoints), "输入应按相对路径码点排序");

  for (const required of [
    "contracts/catalog.ts",
    "src/engine/build/assemble.ts",
    "src/engine/build/payload.ts",
    "src/engine/proofread/events.ts",
    "contracts/category_map.json",
    "src/engine/validate/schemas/event.schema.json",
  ]) {
    assert.ok(inputs.includes(required), `应包含 ${required}`);
  }

  for (const excluded of [
    "src/engine/cli/main.ts",
    "src/engine/cli/build.ts",
    "src/engine/cli/baseline.ts",
    "src/engine/ops/args.ts",
    "src/engine/ops/locate.ts",
    "src/engine/validate/hygiene.ts",
    "src/engine/ledger/tables.ts",
    "web/types.ts",
  ]) {
    assert.equal(inputs.includes(excluded), false, `不应包含 ${excluded}`);
  }
});

test("构建指纹：输入清单快照（含 contracts 词表与 common 目录，增删输入须同步更新）", () => {
  const inputs = fingerprintInputs().map((path) => relative(ROOT, path).replaceAll("\\", "/"));
  assert.deepEqual(inputs, [
    "contracts/book.ts",
    "contracts/catalog.ts",
    "contracts/category_map.json",
    "contracts/chapter.ts",
    "contracts/event.ts",
    "contracts/index.ts",
    "contracts/json.ts",
    "contracts/write.ts",
    "src/engine/audit/log.ts",
    "src/engine/books/cover.ts",
    "src/engine/books/reference.ts",
    "src/engine/build/assemble.ts",
    "src/engine/build/commit.ts",
    "src/engine/build/incremental.ts",
    "src/engine/build/manifest.ts",
    "src/engine/build/meta.ts",
    "src/engine/build/model.ts",
    "src/engine/build/payload.ts",
    "src/engine/common/config.ts",
    "src/engine/common/constants/index.ts",
    "src/engine/common/counts.ts",
    "src/engine/common/display.ts",
    "src/engine/common/error.ts",
    "src/engine/common/lock.ts",
    "src/engine/common/paths.ts",
    "src/engine/common/regex.ts",
    "src/engine/common/time.ts",
    "src/engine/io/csv.ts",
    "src/engine/io/fs.ts",
    "src/engine/io/hash.ts",
    "src/engine/io/json.ts",
    "src/engine/ledger/inputs.ts",
    "src/engine/ledger/rows.ts",
    "src/engine/ledger/vocabulary.ts",
    "src/engine/proofread/conflicts.ts",
    "src/engine/proofread/events.ts",
    "src/engine/proofread/locate.ts",
    "src/engine/proofread/match.ts",
    "src/engine/storage/csv.ts",
    "src/engine/storage/store.ts",
    "src/engine/storage/types.ts",
    "src/engine/text/parse.ts",
    "src/engine/text/textunits.ts",
    "src/engine/text/unicode.ts",
    "src/engine/validate/json-schema.ts",
    "src/engine/validate/products.ts",
    "src/engine/validate/schemas.ts",
    "src/engine/validate/schemas/book.schema.json",
    "src/engine/validate/schemas/event.schema.json",
    "src/engine/write/journal.ts",
  ]);
});
