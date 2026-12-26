// 路径：仓库根、输出目录约束与书目解析
import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { OUT, WEB, dataDirFor, discoverBooks, displayPath, outputDir, resolveBook } from "../../../src/engine/shared/paths.ts";
import { ROOT } from "../helpers.mjs";

test("路径：仓库根、输出目录约束与书目解析", () => {
  assert.equal(displayPath(join(ROOT, "dist", "data")), "dist/data");
  assert.equal(displayPath(ROOT), ".");
  assert.equal(outputDir(), OUT);
  assert.equal(outputDir("dist-test"), resolve(ROOT, "dist-test"));
  assert.throws(() => outputDir(ROOT), /输出目录不能是仓库根或它的父目录/);
  assert.throws(() => outputDir(".."), /输出目录不能是仓库根或它的父目录/);
  assert.throws(() => outputDir(WEB), /输出目录不能是站点源目录 web 的子目录或父目录/);
  assert.throws(() => outputDir("web/assets"), /输出目录不能是站点源目录 web 的子目录或父目录/);

  assert.deepEqual(
    discoverBooks().map((path) => displayPath(path)),
    ["夜明珠", "穷鬼的上下两千年"],
  );
  assert.equal(resolveBook("ye-ming-zhu"), join(ROOT, "夜明珠"));
  assert.equal(resolveBook("夜明珠"), join(ROOT, "夜明珠"));
  assert.throws(() => resolveBook("not-a-book"), /找不到唯一书籍/);
  assert.equal(dataDirFor(join(ROOT, "夜明珠")), join(OUT, "data", "ye-ming-zhu"));
});
