// 定位：SequenceMatcher 对照与固定样本（单段、跨段、删除点、改稿、冲突）
import test from "node:test";
import assert from "node:assert/strict";
import { canonicalHash } from "../../../src/engine/io/json.ts";
import { labelsOf, loadCategoryMap } from "../../../src/engine/ledger/vocabulary.ts";
import { makeEvent } from "../../../src/engine/proofread/events.ts";
import { placeEvents } from "../../../src/engine/proofread/locate.ts";
import { markConflicts } from "../../../src/engine/proofread/conflicts.ts";
import { SequenceMatcher } from "../../../src/engine/proofread/match.ts";
import { readFixtureJson } from "../helpers.mjs";

const labels = labelsOf(loadCategoryMap());
const decision = { status: "approved", priority: "normal", execution_status: "applied" };

function buildChapter(paragraphs) {
  return {
    id: "ch001",
    title: "第一章",
    volume_id: "vol01",
    source_line: 1,
    events: [],
    character_count: 0,
    paragraphs: paragraphs.map((text, index) => ({
      pid: `ch001-p${String(index + 1).padStart(3, "0")}`,
      text,
      source_line: index + 2,
    })),
  };
}

function kindOf(location) {
  if (location.status !== "located") return location.status === "not_applicable" ? "unresolved" : location.status;
  if (location.parts && location.parts.length >= 2) return "multi";
  if (location.deletion) return "deletion";
  return "single";
}

test("定位：SequenceMatcher 与 Python difflib（autojunk=False）结果一致", () => {
  const cases = [
    {
      a: "这句话有点长", b: "这句话短",
      blocks: [[0, 0, 3]],
      ops: [["equal", 0, 3, 0, 3], ["replace", 3, 6, 3, 4]],
    },
    {
      a: "半晌，他走了", b: "他走了半晌",
      blocks: [[3, 0, 3]],
      ops: [["delete", 0, 3, 0, 0], ["equal", 3, 6, 0, 3], ["insert", 6, 6, 3, 5]],
    },
    {
      a: "abcdef", b: "abXdef",
      blocks: [[0, 0, 2], [3, 3, 3]],
      ops: [["equal", 0, 2, 0, 2], ["replace", 2, 3, 2, 3], ["equal", 3, 6, 3, 6]],
    },
    {
      a: "𠀀有点长", b: "𠀀短",
      blocks: [[0, 0, 1]],
      ops: [["equal", 0, 1, 0, 1], ["replace", 1, 4, 1, 2]],
    },
  ];
  for (const item of cases) {
    const matcher = new SequenceMatcher(Array.from(item.a), Array.from(item.b));
    assert.deepEqual(
      matcher.getMatchingBlocks().filter((block) => block.size > 0).map((block) => [block.a, block.b, block.size]),
      item.blocks,
      item.a,
    );
    assert.deepEqual(
      matcher.getOpcodes().map((opcode) => [opcode.tag, opcode.i1, opcode.i2, opcode.j1, opcode.j2]),
      item.ops,
      item.a,
    );
  }
});

test("定位固定样本：单段、跨段、删除点、改稿与冲突", () => {
  const fixture = readFixtureJson("locating.json");
  for (const sample of fixture.cases) {
    const chapter = buildChapter(sample.paragraphs);
    const chapterById = new Map([["ch001", chapter]]);
    const issues = [];
    const addIssue = (event, field, reason) => issues.push({ eid: event.eid, field, reason });
    const events = sample.rows.map((row) => makeEvent({ ...fixture.rowDefaults, ...row }, decision, labels));
    const remaining = placeEvents(events, chapterById, addIssue);
    const expected = sample.expected;

    assert.deepEqual(remaining.map((event) => event.eid), expected.remaining, `${sample.name}：未归章事件`);
    if (expected.issues) assert.deepEqual(issues, expected.issues, `${sample.name}：定位问题`);

    for (const item of expected.located) {
      const event = events.find((candidate) => candidate.eid === item.event_id);
      assert.ok(event, `${sample.name}：缺少事件 ${item.event_id}`);
      assert.equal(event.location.status, item.status, `${sample.name}：${item.event_id} 状态`);
      assert.equal(kindOf(event.location), item.kind, `${sample.name}：${item.event_id} 形态`);
      if ("span" in item) assert.deepEqual(event.location.span, item.span, `${sample.name}：${item.event_id} span`);
      if ("occurrence" in item) {
        assert.equal(event.location.occurrence ?? null, item.occurrence, `${sample.name}：${item.event_id} occurrence`);
      }
      if ("relocated" in item) {
        assert.equal(event.location.relocated ?? false, item.relocated, `${sample.name}：${item.event_id} relocated`);
      }
      if ("parts" in item) assert.deepEqual(event.location.parts, item.parts, `${sample.name}：${item.event_id} parts`);
      if ("anchor" in item) assert.equal(event.location.anchor, item.anchor, `${sample.name}：${item.event_id} anchor`);
      if ("deletion" in item) assert.deepEqual(event.location.deletion, item.deletion, `${sample.name}：${item.event_id} deletion`);
    }

    for (const eid of expected.revised ?? []) {
      const event = events.find((candidate) => candidate.eid === eid);
      assert.ok(event, `${sample.name}：缺少事件 ${eid}`);
      assert.equal(event.location.status, "revised", `${sample.name}：${eid} 应为改稿后`);
    }

    if (expected.conflict) {
      const before = issues.length;
      const conflictEvents = expected.conflict.events.map((eid) => events.find((candidate) => candidate.eid === eid));
      markConflicts(conflictEvents, addIssue);
      const conflictId = `conflict-${canonicalHash(expected.conflict.events).slice(0, 10)}`;
      for (const event of conflictEvents) {
        assert.equal(event.conflict?.id, conflictId, `${sample.name}：冲突 ID`);
        assert.deepEqual(event.conflict?.related_event_ids, expected.conflict.related[event.eid], `${sample.name}：${event.eid} 关联事件`);
      }
      const conflictIssues = issues.slice(before);
      assert.equal(conflictIssues.length, expected.conflictIssues, `${sample.name}：冲突问题条数`);
      assert.ok(conflictIssues.every((issue) => issue.field === "conflict"), `${sample.name}：冲突问题字段`);
    }
  }
});
