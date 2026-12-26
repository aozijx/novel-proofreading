// JSON 序列化、规范化排序与读写
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalHash, canonicalJson, chapterHash, readJson, stringifyJson, writeJson } from "../../../src/engine/io/json.ts";
import { withTempDir } from "../helpers.mjs";

test("JSON：紧凑写盘、规范化排序与哈希与 Python 一致", () => {
  assert.equal(stringifyJson({ a: 1, b: "中文" }), '{"a":1,"b":"中文"}');
  assert.equal(
    canonicalJson({ b: 1, a: { d: "中文", c: [3, 2, 1] } }),
    '{"a":{"c":[3,2,1],"d":"中文"},"b":1}',
  );
  // 以下两个哈希由 Python engine.lib.io.canonical_hash / chapter_hash 算出
  assert.equal(canonicalHash({ b: 1, a: { d: "中文", c: [3, 2, 1] } }), "7d46f11fa2aa2d056ced4e32b19ec1677acc2fbb6183c644cb19c7c55405956b");
  assert.equal(
    chapterHash({ paragraphs: [{ text: "第一段" }, { text: "第二段" }] }),
    "3e99e7e843e51d0675fa6ddeb661061824b42b4d27e15cdb30e2cee453bc7e37",
  );
  withTempDir((dir) => {
    const target = join(dir, "nested", "sample.json");
    writeJson(target, { b: "值", a: [1, 2] });
    assert.equal(readFileSync(target, "utf8"), '{"b":"值","a":[1,2]}\n');
    assert.deepEqual(readJson(target), { b: "值", a: [1, 2] });
  });
});
