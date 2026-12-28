// 数据契约：book/event schema 校验真实配置与事件对象，拒绝退役字段与非法字段
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as contracts from "../../../shared/contracts/event.ts";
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

test("数据契约：共享枚举常量与事件 Schema 同步", () => {
  const schema = readJson(join(ROOT, "src/engine/validate/schemas/event.schema.json"));
  const defs = schema.$defs;
  const pairs = [
    ["LOCATION_STATUSES", defs.location.properties.status.enum],
    ["PROBLEM_BASES", defs.problem.properties.basis.enum],
    ["EVENT_ACTIONS", defs.change.properties.action.enum],
    ["CHANGE_ORIGINS", defs.change.properties.origin.enum],
    ["REVIEW_STATUSES", defs.review.properties.status.enum],
    ["REVIEW_PRIORITIES", defs.review.properties.priority.enum],
    ["EXECUTION_STATUSES", defs.execution.properties.status.enum],
    ["RISK_LEVELS", defs.compliance.properties.risk_level.enum],
    ["COMPLIANCE_ACTIONS", defs.compliance.properties.action.enum],
    ["COMPLIANCE_VISIBILITIES", defs.compliance.properties.visibility.enum],
    ["APPROVAL_STATUSES", defs.compliance.properties.approval_status.enum],
    ["CONFLICT_STATUSES", defs.conflict.properties.status.enum],
  ];
  for (const [name, values] of pairs) {
    assert.deepEqual([...contracts[name]], values, `${name} 与 event.schema.json 不一致`);
  }
});

test("数据契约：偏移单位在 Schema 中固定为 Unicode 码点", () => {
  const schema = readJson(join(ROOT, "src/engine/validate/schemas/event.schema.json"));
  const location = schema.$defs.location.properties;
  assert.match(location.span.description, /Unicode 码点/);
  assert.match(location.parts.items.properties.span.description, /Unicode 码点/);
  assert.match(location.deletion.properties.at.description, /Unicode 码点/);
  assert.equal(location.offset_unit, undefined);
});

test("共享契约：无 Node 依赖，前端类型仅转发契约", () => {
  const contractDir = join(ROOT, "shared/contracts");
  const files = readdirSync(contractDir).filter((name) => name.endsWith(".ts"));
  assert.ok(files.length >= 5, files.join(","));
  for (const name of files) {
    const source = readFileSync(join(contractDir, name), "utf8");
    assert.ok(!/from\s+["']node:/.test(source), `${name} 不应导入 Node 内置模块`);
    assert.ok(!/from\s+["']\.\.\//.test(source), `${name} 不应依赖 contracts 之外的引擎模块`);
  }
  for (const name of ["catalog", "chapter", "event"]) {
    const source = readFileSync(join(ROOT, "web/types", `${name}.ts`), "utf8");
    assert.ok(
      source.includes(`export * from "../../shared/contracts/${name}.ts";`),
      `web/types/${name}.ts 应仅转发共享契约`,
    );
  }
  // 前端与引擎只通过仓库根 shared/contracts/ 耦合，不直接引用引擎源码
  for (const name of readdirSync(join(ROOT, "web"), { recursive: true })) {
    if (typeof name !== "string" || !/\.(ts|js|html)$/.test(name)) continue;
    const source = readFileSync(join(ROOT, "web", name), "utf8");
    assert.ok(!source.includes("src/engine"), `web/${name} 不应引用 src/engine`);
  }
});
