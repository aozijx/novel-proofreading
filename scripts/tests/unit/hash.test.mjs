// 稳定哈希：sha256 与已知向量一致
import test from "node:test";
import assert from "node:assert/strict";
import { sha256Hex } from "../../../src/engine/io/hash.ts";

test("哈希：sha256 与已知向量一致", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256Hex("中文"), sha256Hex(Buffer.from("中文", "utf8")));
});
