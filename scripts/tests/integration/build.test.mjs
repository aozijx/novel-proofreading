// 构建集成测试：单书构建到临时目录，产物可重复且自洽（不依赖 dist/data 与外部工具）
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { captureSnapshot } from "../../../src/engine/cli/baseline.ts";
import { main as buildMain } from "../../../src/engine/cli/build.ts";
import { buildFingerprint } from "../../../src/engine/build/meta.ts";
import { withTempDirAsync } from "../helpers.mjs";

test("构建：单书构建产物可重复且自洽（无封面，不依赖外部工具）", async () => {
  await withTempDirAsync(async (dir) => {
    assert.equal(await buildMain(["夜明珠", "--out", dir]), 0);
    const first = captureSnapshot(dir);
    const book = first.books["ye-ming-zhu"];
    assert.ok(book);
    assert.equal(book.counts.events, 694);
    // 快照只记内容：代码指纹单独从 manifest.json 核对
    assert.match(book.content_version, /^[0-9a-f]{20}$/);
    const manifest = JSON.parse(readFileSync(join(dir, "data/ye-ming-zhu/manifest.json"), "utf8"));
    assert.equal(manifest.build_version, buildFingerprint());
    assert.equal(manifest.content_version, book.content_version);
    assert.ok(book.file_count > 0);
    assert.equal(await buildMain(["夜明珠", "--out", dir]), 0);
    assert.deepEqual(captureSnapshot(dir), first);
  });
});

test("构建：--chapter 与 --changed 增量构建产物与全量一致", async () => {
  await withTempDirAsync(async (dir) => {
    assert.equal(await buildMain(["夜明珠", "--out", dir]), 0);
    const index = JSON.parse(readFileSync(join(dir, "data/ye-ming-zhu/index.json"), "utf8"));
    const chapterId = index.volumes[0].chapters[0].id;
    const full = captureSnapshot(dir);
    assert.equal(await buildMain(["夜明珠", "--out", dir, "--chapter", chapterId]), 0);
    assert.deepEqual(captureSnapshot(dir), full);
    assert.equal(await buildMain(["夜明珠", "--out", dir, "--changed"]), 0);
    assert.deepEqual(captureSnapshot(dir), full);
    await assert.rejects(
      () => buildMain(["夜明珠", "--out", dir, "--chapter", "ch_not_exist"]),
      /找不到章节：ch_not_exist/,
    );
  });
});
