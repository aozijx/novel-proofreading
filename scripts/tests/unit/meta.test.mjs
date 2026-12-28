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
    "shared/contracts/catalog.ts",
    "src/engine/build/assemble.ts",
    "src/engine/build/payload.ts",
    "src/engine/proofread/events.ts",
    "src/engine/ledger/category_map.json",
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
    "web/types/catalog.ts",
  ]) {
    assert.equal(inputs.includes(excluded), false, `不应包含 ${excluded}`);
  }
});
