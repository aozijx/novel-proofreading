// 交互命令：事件 ID、句级取句、收敛分词与扫描映射
import test from "node:test";
import assert from "node:assert/strict";
import { parseSpan } from "../../../src/engine/ops/event.ts";
import { idsFor } from "../../../src/engine/ledger/event-ids.ts";
import { sentenceAt } from "../../../src/engine/text/textunits.ts";
import {
  applyTrimCandidate,
  coreDiff,
  isProtectedTrimRow,
  planEventTrim,
} from "../../../src/engine/proofread/trim.ts";
import { covers, grow, tokens } from "../../../src/engine/text/segment.ts";
import { han, rawMapOf, scanSentence } from "../../../src/engine/proofread/scan.ts";

test("交互命令：事件 ID、句级取句、收敛分词与扫描映射", () => {
  assert.deepEqual(
    idsFor([{
      chapter_id: "ch012", paragraph_id: "ch012-p003", start_offset: "10", end_offset: "12",
      before_text: "良久", after_text: "好久", subcategory: "",
    }])[0],
    ["ev_4a981e21", "dec_4a981e21"],
  );
  // 数字 0 不能按空串处理；身份字段统一转字符串
  assert.deepEqual(
    idsFor([{
      chapter_id: "ch012", paragraph_id: "ch012-p003", start_offset: 0, end_offset: 1,
      before_text: "甲", after_text: "乙", subcategory: "",
    }])[0],
    idsFor([{
      chapter_id: "ch012", paragraph_id: "ch012-p003", start_offset: "0", end_offset: "1",
      before_text: "甲", after_text: "乙", subcategory: "",
    }])[0],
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
  assert.deepEqual(grow("脱掉鞋靠", [0, 3], [0, 1]), [0, 2]);
  assert.equal(covers("脱掉鞋靠", [0, 2])?.word, "脱掉");
  assert.equal(covers("脱掉鞋靠", [0, 3]), null, "候选必须落在单个 token 内");
  assert.equal(covers("中华人民共和国", [0, 2]), null, "长度超过 6 的候选不扩展");
  // 空白、标点、英文、生僻字切分后拼接等于原文
  const mixed = "　脱掉，鞋靠。abc𠀀  ";
  assert.equal(tokens(mixed).map((item) => item.word).join(""), mixed);

  assert.equal(han("甲，乙𠀀丙"), "甲乙丙");
  assert.deepEqual(rawMapOf(["甲，乙", "丙"]), [0, 2, 3]);
  assert.equal(scanSentence("甲，乙。丙丁！", rawMapOf(["甲，乙。丙丁！"]), 2, 2), "丙丁！");
});

test("trim：只报告候选，写回只动定位白名单，阅读页记录受保护", () => {
  const row = {
    event_id: "ev_test",
    chapter_id: "ch1",
    paragraph_id: "ch1-p001",
    action: "replace",
    before_text: "拖掉鞋",
    after_text: "脱掉鞋",
    start_offset: "0",
    end_offset: "1",
    anchor_text: "脱",
    occurrence: "1",
    tags: "",
    reference_text: "原始证据",
    description: "原说明",
  };
  const plan = planEventTrim(row, "脱掉鞋靠", []);
  assert.equal(plan.status, "candidate");
  assert.deepEqual(plan.candidate, {
    start: 0,
    end: 2,
    word: "脱掉",
    occurrence: 1,
    originalStart: 0,
    originalEnd: 1,
  });
  assert.equal(plan.sentence, "脱掉鞋靠");
  // 只读计划不改行
  assert.equal(row.start_offset, "0");
  assert.equal(row.anchor_text, "脱");

  applyTrimCandidate(row, plan.candidate);
  assert.equal(row.anchor_text, "脱掉");
  assert.equal(row.start_offset, "0");
  assert.equal(row.end_offset, "2");
  assert.equal(row.occurrence, "1");
  assert.equal(row.before_text, "拖掉鞋");
  assert.equal(row.after_text, "脱掉鞋");
  assert.equal(row.reference_text, "原始证据");
  assert.equal(row.description, "原说明");

  assert.equal(isProtectedTrimRow({ ...row, tags: "阅读页改写;待核对" }), true);
  assert.equal(isProtectedTrimRow({ ...row, tags: "阅读页改写；待核对" }), false);
  assert.equal(isProtectedTrimRow(row), false);

  const duplicate = planEventTrim({ ...row, anchor_text: "脱", end_offset: "1", occurrence: "1" }, "脱掉鞋脱掉鞋", []);
  assert.equal(duplicate.status, "skip");
  assert.match(duplicate.reason, /重复/);
  const overlap = planEventTrim({ ...row, anchor_text: "脱", end_offset: "1", occurrence: "1" }, "脱掉鞋靠", [[1, 2]]);
  assert.equal(overlap.status, "skip");
  assert.match(overlap.reason, /重叠/);
});
