// 阅读页改写：最小改动核与请求形状校验
import test from "node:test";
import assert from "node:assert/strict";
import { changeCore } from "../../../shared/contracts/edit.ts";
import { EditError } from "../../../src/engine/write/errors.ts";
import { parseReaderEdit } from "../../../src/engine/write/input.ts";

test("阅读页改写：最小改动核按 Unicode 码点计算", () => {
  assert.deepEqual(changeCore("有点", "优点"), { prefixLength: 0, beforeCore: "有", afterCore: "优" });
  assert.deepEqual(changeCore("有点", "有点儿"), { prefixLength: 2, beforeCore: "", afterCore: "儿" });
  assert.deepEqual(changeCore("有点", ""), { prefixLength: 0, beforeCore: "有点", afterCore: "" });
  assert.deepEqual(changeCore("𠀀甲", "𠀀乙"), { prefixLength: 1, beforeCore: "甲", afterCore: "乙" });
  assert.deepEqual(changeCore("相同", "相同"), { prefixLength: 2, beforeCore: "", afterCore: "" });
});

test("阅读页改写：请求形状校验", () => {
  assert.throws(() => parseReaderEdit(null), EditError);
  assert.throws(() => parseReaderEdit({ chapter_id: "c" }), EditError);
  assert.throws(
    () => parseReaderEdit({
      chapter_id: "c", paragraph_id: "p", paragraph_text: "t", start: 0.5, end: 1,
      before: "t", after: "u", category: "style", subcategory: "", description: "", reason: "",
    }),
    EditError,
  );
  const edit = parseReaderEdit({
    chapter_id: "c", paragraph_id: "p", paragraph_text: "t", start: 0, end: 1,
    before: "t", after: "u", category: "style", subcategory: "", description: "", reason: "",
  });
  assert.equal(edit.after, "u");
  assert.equal(edit.start, 0);
});
