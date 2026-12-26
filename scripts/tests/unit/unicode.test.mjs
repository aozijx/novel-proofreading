// Unicode 码点与标点：按码点计数/切片、Python splitlines 边界
import test from "node:test";
import assert from "node:assert/strict";
import { compareCodePoints, codePointLength, codePointSlice, splitLines } from "../../../src/engine/text/unicode.ts";
import { isOpener, trimPunct, trimSpace } from "../../../src/engine/text/textunits.ts";

test("Unicode 与标点：按码点计数/切片、Python splitlines 边界", () => {
  assert.equal(codePointLength("中文"), 2);
  assert.equal(codePointLength("𠀀a"), 2);
  assert.equal("𠀀a".length, 3);
  assert.equal(codePointSlice("𠀀ab", 0, 2), "𠀀a");
  assert.equal(codePointSlice("abc", -2), "bc");
  assert.equal(codePointSlice("abc", 2, 1), "");
  assert.ok(compareCodePoints("𠀀", "\uFFFF") > 0);
  assert.equal(compareCodePoints("a", "a"), 0);
  assert.ok(compareCodePoints("a", "b") < 0);

  assert.deepEqual(splitLines("a\r\nb\u2028c\n"), ["a", "b", "c"]);
  assert.deepEqual(splitLines("\n"), [""]);
  assert.deepEqual(splitLines(""), []);
  assert.deepEqual(splitLines("a\n\nb"), ["a", "", "b"]);
  assert.deepEqual(splitLines("a\u0085b\vc\fd\u001ce"), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(splitLines("a\rb"), ["a", "b"]);

  assert.equal(trimPunct("，测试。"), "测试");
  assert.equal(trimSpace("\u3000 测试 \t"), "测试");
  assert.equal(isOpener("“"), true);
  assert.equal(isOpener("测"), false);
  assert.equal(isOpener("𠀀"), false);
});
