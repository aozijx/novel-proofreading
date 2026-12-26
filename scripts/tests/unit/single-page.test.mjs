// 单页导出：base85 编码长度与边界
import test from "node:test";
import assert from "node:assert/strict";
import { base85Encode } from "../../../src/engine/build/singlePage.ts";

test("单页导出：base85 编码按 4 字节分组输出 5 字符", () => {
  assert.equal(base85Encode(Buffer.from([0, 0, 0, 0])).length, 5);
  assert.equal(base85Encode(Buffer.from([1, 2, 3])).length, 5);
});
