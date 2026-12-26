// 数据契约：book/event schema 校验真实配置与事件对象，拒绝退役字段与非法字段
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readJson } from "../../../src/engine/io/json.ts";
import { labelsOf, loadCategoryMap, loadVocabulary } from "../../../src/engine/ledger/vocabulary.ts";
import { checkRegistry } from "../../../src/engine/ledger/tables.ts";
import { makeEvent } from "../../../src/engine/proofread/events.ts";
import { validateBookConfig, validateEventObject } from "../../../src/engine/validate/schemas.ts";
import { ROOT } from "../helpers.mjs";

test("数据契约：book/event schema 校验真实数据并拒绝非法字段", () => {
  const book = readJson(join(ROOT, "夜明珠/book.json"));
  assert.deepEqual(validateBookConfig(book), []);
  assert.deepEqual(validateBookConfig(readJson(join(ROOT, "穷鬼的上下两千年/book.json"))), []);

  const badBook = structuredClone(book);
  delete badBook.slug;
  badBook.visibility = "hidden";
  badBook.cover = "a.gif";
  const issues = validateBookConfig(badBook);
  const messages = issues.map((issue) => `${issue.path.join(".")}|${issue.message}`);
  assert.ok(messages.includes("|must have required property 'slug'"), messages.join("\n"));
  assert.ok(messages.includes("visibility|must be equal to one of the allowed values"), messages.join("\n"));
  assert.ok(messages.some((item) => item.startsWith("cover|") && item.includes("must match pattern")), messages.join("\n"));

  const vocabulary = loadVocabulary();
  assert.equal(vocabulary.primaries.size, 9);
  assert.ok(vocabulary.secondaries.has("wrong_character"));
  assert.deepEqual(checkRegistry(), []);

  const sample = makeEvent(
    {
      event_id: "ev1", chapter_id: "ch_00000001", paragraph_id: "ch_00000001-p001",
      category: "word_correction", subcategory: "wrong_character", tags: " 甲;乙；甲、",
      action: "replace", before_text: "错字", after_text: "正字", description: "说明", reason: "",
      anchor_text: "错字", start_offset: "0", end_offset: "2", occurrence: "",
      reference_text: "", reference_source: "local_manuscript", reference_note: "",
      reference_status: "matched", rule_source: "规则", risk_level: "high", visibility: "",
      target_platform: "", change_origin: "",
    },
    { status: "approved", priority: "", execution_status: "applied" },
    labelsOf(loadCategoryMap()),
  );
  sample.source = { row: 2, chapter: "第一章" };
  sample.location.volume_id = "vol01";
  assert.deepEqual(validateEventObject(sample), []);
  assert.deepEqual(sample.problem.tags, ["甲", "乙"]);
  assert.equal(sample.problem.basis, "matched_source");
  assert.equal(sample.change.origin, undefined);
  assert.equal(sample.compliance.visibility, "internal");

  const badEvent = structuredClone(sample);
  badEvent.oops = 1;
  badEvent.location.status = "bad";
  badEvent.location.span = [1];
  const eventIssues = validateEventObject(badEvent).map((issue) => `${issue.path.join(".")}|${issue.message}`);
  assert.ok(
    eventIssues.some((item) => item === "|must NOT have additional properties"),
    eventIssues.join("\n"),
  );
  assert.ok(
    eventIssues.some((item) => item.startsWith("location.status|") && item.includes("must be equal to one of the allowed values")),
    eventIssues.join("\n"),
  );
  assert.ok(
    eventIssues.some((item) => item.startsWith("location.span|") && item.includes("must NOT have fewer than 2 items")),
    eventIssues.join("\n"),
  );

  const missingRequired = structuredClone(sample);
  delete missingRequired.compliance;
  delete missingRequired.source.chapter;
  delete missingRequired.location.volume_id;
  const missingMessages = validateEventObject(missingRequired).map((issue) => `${issue.path.join(".")}|${issue.message}`);
  assert.ok(missingMessages.some((item) => item.includes("must have required property 'compliance'")), missingMessages.join("\n"));
  assert.ok(missingMessages.some((item) => item.startsWith("source|") && item.includes("must have required property 'chapter'")), missingMessages.join("\n"));
  assert.ok(missingMessages.some((item) => item.startsWith("location|") && item.includes("must have required property 'volume_id'")), missingMessages.join("\n"));

  const retired = structuredClone(sample);
  retired.reference_label = "旧字段";
  retired.location.offset_unit = "unicode_codepoint";
  const retiredIssues = validateEventObject(retired).map((issue) => `${issue.path.join(".")}|${issue.message}`);
  assert.equal(retiredIssues.filter((item) => item.endsWith("|must NOT have additional properties")).length, 2, retiredIssues.join("\n"));
});
