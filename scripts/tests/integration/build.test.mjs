// 构建集成测试：单书构建到临时目录，产物可重复且自洽（不依赖 dist/data 与外部工具）
import test from "node:test";
import assert from "node:assert/strict";
import { captureSnapshot } from "../../../src/engine/cli/baseline.ts";
import { main as assembleMain } from "../../../src/engine/build/assemble.ts";
import { buildFingerprint } from "../../../src/engine/build/meta.ts";
import { withTempDirAsync } from "../helpers.mjs";

test("TS 引擎：单书构建产物可重复且自洽（无封面，不依赖外部工具）", async () => {
  await withTempDirAsync(async (dir) => {
    assert.equal(await assembleMain(["夜明珠", "--out", dir]), 0);
    const first = captureSnapshot(dir);
    const book = first.books["ye-ming-zhu"];
    assert.ok(book);
    assert.equal(book.counts.events, 530);
    assert.equal(book.build_version, buildFingerprint());
    assert.ok(book.file_count > 0);
    assert.equal(await assembleMain(["夜明珠", "--out", dir]), 0);
    assert.deepEqual(captureSnapshot(dir), first);
  });
});
