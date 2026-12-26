// 交互命令：事件 ID、句级取句、收敛分词与扫描映射
import test from "node:test";
import assert from "node:assert/strict";
import { idsFor, parseSpan } from "../../../src/engine/ops/event.ts";
import { sentenceAt } from "../../../src/engine/ops/review.ts";
import { coreDiff, snapToWord, tokens } from "../../../src/engine/ops/trim.ts";
import { han, rawMapOf, scanSentence } from "../../../src/engine/ops/scan.ts";

test("交互命令：事件 ID、句级取句、收敛分词与扫描映射", () => {
  assert.deepEqual(
    idsFor([{
      chapter_id: "ch012", paragraph_id: "ch012-p003", start_offset: 10, end_offset: 12,
      before_text: "良久", after_text: "好久", subcategory: "",
    }])[0],
    ["ev_c6febb5f", "dec_c6febb5f"],
  );
  assert.deepEqual(parseSpan("10:12"), [10, 12]);
  assert.throws(() => parseSpan("10-12"), /区间写成 开始:结束/);
  assert.throws(() => parseSpan("12:10"), /0 <= start < end/);

  assert.equal(sentenceAt("甲。乙丙！丁", 3), "乙丙！");
  assert.deepEqual(coreDiff("拖掉鞋", "脱掉鞋"), ["拖", "脱"]);
  assert.deepEqual(
    tokens("脱掉鞋靠").map((item) => [item.start, item.end, item.word, item.wordLike]),
    [[0, 2, "脱掉", true], [2, 4, "鞋靠", false]],
  );
  assert.deepEqual(snapToWord("脱掉鞋靠", [0, 3], [0, 1]), [0, 2]);

  assert.equal(han("甲，乙𠀀丙"), "甲乙丙");
  assert.deepEqual(rawMapOf(["甲，乙", "丙"]), [0, 2, 3]);
  assert.equal(scanSentence("甲，乙。丙丁！", rawMapOf(["甲，乙。丙丁！"]), 2, 2), "丙丁！");
});
