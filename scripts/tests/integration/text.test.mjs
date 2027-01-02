// 文本写入集成测试：在临时目录建最小书，走完写入、重建、拒绝与回滚
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeText } from "../../../src/engine/write/edit.ts";
import { deleteEvent, restoreText } from "../../../src/engine/write/restore.ts";
import { WriteError } from "../../../src/engine/common/error.ts";
import { buildBook } from "../../../src/engine/build/assemble.ts";
import { readCsvFields, rowsAsRecords, writeCsv } from "../../../src/engine/io/csv.ts";
import { chapterHash, readJsonFile } from "../../../src/engine/io/json.ts";
import { idsFor } from "../../../src/engine/ledger/event-ids.ts";
import { parseMainText } from "../../../src/engine/text/parse.ts";
import { beginJournal, journalDir } from "../../../src/engine/write/journal.ts";
import { withTempDirAsync } from "../helpers.mjs";

const CHAPTER_FIELDS = ["chapter_id", "volume_id", "chapter_no", "title", "content_hash"];
const EVENT_FIELDS = [
  "event_id", "chapter_id", "paragraph_id", "category", "subcategory", "tags", "action",
  "before_text", "after_text", "description", "reason", "anchor_text", "start_offset",
  "end_offset", "occurrence", "reference_text", "reference_source", "reference_note",
  "reference_status", "rule_source", "risk_level", "visibility", "target_platform", "change_origin",
];
const DECISION_FIELDS = [
  "decision_id", "event_id", "status", "action_override", "final_text", "reviewer",
  "decided_at", "note", "priority", "execution_status", "applied_at",
];

const MAIN_TEXT = [
  "第一章 开端",
  "　　他有点累，坐在门前。",
  "",
  "第二章 继续",
  "　　她看着远方，没有说话。",
  "　　有点累，有点困。",
  "",
].join("\n");

function readRows(path) {
  return rowsAsRecords(readCsvFields(path));
}

function createBook(dir) {
  const bookDir = join(dir, "book");
  const outDir = join(dir, "out");
  mkdirSync(join(bookDir, "ledger"), { recursive: true });
  mkdirSync(join(bookDir, "review"), { recursive: true });
  const book = {
    slug: "test-book",
    title: "测试书",
    author: "测试作者",
    visibility: "private",
    volume_mode: "auto",
    sources: {
      main_text: "main.txt",
      chapters_csv: "ledger/chapters.csv",
      events_csv: "ledger/events.csv",
      review_csv: "review/review_decisions.csv",
    },
  };
  const parsed = parseMainText(book, MAIN_TEXT);
  const chapters = [
    { chapter_id: "ch_aaaaaaaa", volume_id: "vol01", chapter_no: "1", title: parsed.chapters[0].title, content_hash: chapterHash(parsed.chapters[0]) },
    { chapter_id: "ch_bbbbbbbb", volume_id: "vol01", chapter_no: "2", title: parsed.chapters[1].title, content_hash: chapterHash(parsed.chapters[1]) },
  ];
  const existing = {
    event_id: "", chapter_id: "ch_aaaaaaaa", paragraph_id: "ch_aaaaaaaa-p001",
    category: "word_correction", subcategory: "wrong_character", tags: "", action: "replace",
    before_text: "门口", after_text: "门前", description: "门口→门前。", reason: "本地自判",
    anchor_text: "门前", start_offset: "9", end_offset: "11", occurrence: "",
    reference_text: "", reference_source: "", reference_note: "", reference_status: "editorial",
    rule_source: "editorial", risk_level: "", visibility: "", target_platform: "", change_origin: "",
  };
  const [eid, did] = idsFor([existing])[0];
  existing.event_id = eid;
  const decision = {
    decision_id: did, event_id: eid, status: "approved", action_override: "", final_text: "",
    reviewer: "", decided_at: "", note: "按本地保留", priority: "normal", execution_status: "applied", applied_at: "",
  };
  writeFileSync(join(bookDir, "book.json"), `${JSON.stringify(book, null, 2)}\n`);
  writeFileSync(join(bookDir, "main.txt"), MAIN_TEXT);
  writeCsv(join(bookDir, "ledger/chapters.csv"), CHAPTER_FIELDS, chapters);
  writeCsv(join(bookDir, "ledger/events.csv"), EVENT_FIELDS, [existing]);
  writeCsv(join(bookDir, "review/review_decisions.csv"), DECISION_FIELDS, [decision]);
  return { bookDir, outDir, book, existing, chapters };
}

async function setup(dir) {
  const fixture = createBook(dir);
  await buildBook(fixture.bookDir, { outDir: fixture.outDir });
  return fixture;
}

function editFor(overrides = {}) {
  return {
    chapter_id: "ch_bbbbbbbb",
    paragraph_id: "ch_bbbbbbbb-p001",
    paragraph_text: "　　她看着远方，没有说话。",
    start: 5,
    end: 7,
    before: "远方",
    after: "远处",
    category: "word_correction",
    subcategory: "wrong_character",
    description: "",
    reason: "",
    ...overrides,
  };
}

function snapshotFiles(fixture) {
  const paths = [
    join(fixture.bookDir, "main.txt"),
    join(fixture.bookDir, "ledger/chapters.csv"),
    join(fixture.bookDir, "ledger/events.csv"),
    join(fixture.bookDir, "review/review_decisions.csv"),
    join(fixture.outDir, "data/test-book/index.json"),
  ];
  return paths.map((path) => readFileSync(path));
}

test("文本写入：段内替换写回正文与三表并重建", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const result = await writeText(fixture.bookDir, editFor(), {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(result.applied, 1);
    assert.match(result.eventId, /^ev_[0-9a-f]{8}$/);

    const text = readFileSync(join(fixture.bookDir, "main.txt"), "utf8");
    assert.equal(text, MAIN_TEXT.replace("她看着远方，没有说话。", "她看着远处，没有说话。"));

    const chapters = readRows(join(fixture.bookDir, "ledger/chapters.csv"));
    assert.equal(chapters[0].content_hash, fixture.chapters[0].content_hash);
    assert.notEqual(chapters[1].content_hash, fixture.chapters[1].content_hash);
    const parsed = parseMainText(fixture.book, text);
    assert.equal(chapters[1].content_hash, chapterHash(parsed.chapters[1]));

    const events = readRows(join(fixture.bookDir, "ledger/events.csv"));
    assert.equal(events.length, 2);
    assert.equal(events[0].event_id, fixture.existing.event_id);
    const created = events[1];
    assert.equal(created.event_id, result.eventId);
    assert.equal(created.chapter_id, "ch_bbbbbbbb");
    assert.equal(created.paragraph_id, "ch_bbbbbbbb-p001");
    assert.equal(created.before_text, "远方");
    assert.equal(created.after_text, "远处");
    assert.equal(created.reference_text, "远方");
    assert.equal(created.tags, "阅读页改写");
    assert.equal(created.action, "replace");
    assert.equal(created.anchor_text, "处");
    assert.equal(created.start_offset, "6");
    assert.equal(created.end_offset, "7");
    assert.equal(created.occurrence, "1");
    assert.equal(created.description, "「方」→「处」。");
    assert.equal(created.reason, "本地自判");
    assert.equal(created.reference_status, "editorial");
    assert.equal(created.rule_source, "editorial");
    assert.equal(created.reference_source, "");

    const decisions = readRows(join(fixture.bookDir, "review/review_decisions.csv"));
    assert.equal(decisions.length, 2);
    assert.equal(decisions[0].decision_id, fixture.existing.event_id.replace("ev_", "dec_"));
    assert.equal(decisions[1].decision_id, result.decisionId);
    assert.equal(decisions[1].event_id, result.eventId);
    assert.equal(decisions[1].status, "approved");
    assert.equal(decisions[1].execution_status, "applied");
    assert.equal(decisions[1].note, "阅读页改写");
    assert.match(decisions[1].decided_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);

    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    assert.equal(index.data_version, result.dataVersion);
    assert.equal(index.stats.events, 2);
    assert.equal(index.stats.located, 2);
    assert.equal(index.stats.unresolved, 0);
    assert.equal(index.stats.needs_review, 0);
    assert.equal(index.stats.conflicts, 0);
    const volume = readJsonFile(join(fixture.outDir, "data/test-book", index.volumes[0].chapters[1].file));
    const event = volume.events.find((item) => item.eid === result.eventId);
    assert.ok(event);
    assert.equal(event.change.before, "远方");
    assert.equal(event.change.after, "远处");
    assert.equal(event.reference_text, "远方");
    assert.deepEqual(event.problem.tags, ["阅读页改写"]);
    assert.equal(event.problem.basis, "editorial");
    assert.equal(event.location.status, "located");
    assert.deepEqual(event.location.span, [6, 7]);
    assert.equal(event.location.anchor, "处");
    assert.equal(event.review.status, "approved");
    assert.equal(event.execution.status, "applied");
  });
});

test("文本写入：整段编辑时 reference/after 存整段，高亮仍是最小核", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const paragraph = "　　她看着远方，没有说话。";
    const rewritten = "　　她眺望远处，沉默不语。";
    const result = await writeText(fixture.bookDir, editFor({
      start: 0,
      end: Array.from(paragraph).length,
      before: paragraph,
      after: rewritten,
    }), { outDir: fixture.outDir, updateCatalog: false });

    const events = readRows(join(fixture.bookDir, "ledger/events.csv"));
    const created = events[1];
    assert.equal(created.before_text, paragraph);
    assert.equal(created.after_text, rewritten);
    assert.equal(created.reference_text, paragraph);
    assert.equal(created.anchor_text, "眺望远处，沉默不语");
    assert.equal(created.start_offset, "3");
    assert.equal(created.end_offset, "12");
    assert.equal(created.description, "「看着远方，没有说话」→「眺望远处，沉默不语」。");
    assert.equal(readFileSync(join(fixture.bookDir, "main.txt"), "utf8").split("\n")[4], rewritten);

    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    const volume = readJsonFile(join(fixture.outDir, "data/test-book", index.volumes[0].chapters[1].file));
    const event = volume.events.find((item) => item.eid === result.eventId);
    assert.equal(event.location.status, "located");
    assert.deepEqual(event.location.span, [3, 12]);
    assert.equal(event.location.anchor, "眺望远处，沉默不语");
  });
});

test("文本写入：纯删字写删除窗口，既有事件按 anchor 重定位", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const result = await writeText(fixture.bookDir, editFor({
      chapter_id: "ch_aaaaaaaa",
      paragraph_id: "ch_aaaaaaaa-p001",
      paragraph_text: "　　他有点累，坐在门前。",
      start: 3,
      end: 5,
      before: "有点",
      after: "",
    }), { outDir: fixture.outDir, updateCatalog: false });

    const text = readFileSync(join(fixture.bookDir, "main.txt"), "utf8");
    assert.equal(text.split("\n")[1], "　　他累，坐在门前。");
    const events = readRows(join(fixture.bookDir, "ledger/events.csv"));
    const created = events[1];
    assert.equal(created.before_text, "有点");
    assert.equal(created.after_text, "");
    assert.equal(created.reference_text, "有点");
    assert.equal(created.anchor_text, "累，坐在门前。");
    assert.equal(created.start_offset, "3");
    assert.equal(created.end_offset, "10");
    assert.equal(created.description, "删去「有点」。");

    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    assert.equal(index.stats.unresolved, 0);
    assert.equal(index.stats.needs_review, 0);
    const volume = readJsonFile(join(fixture.outDir, "data/test-book", index.volumes[0].chapters[0].file));
    const existing = volume.events.find((item) => item.eid === fixture.existing.event_id);
    assert.equal(existing.location.status, "located");
    assert.equal(existing.location.relocated, true);
    assert.deepEqual(existing.location.span, [7, 9]);
    const event = volume.events.find((item) => item.eid === result.eventId);
    assert.equal(event.location.status, "located");
    assert.equal(event.location.deletion.at, 3);
    assert.equal(event.location.deletion.text, "有点");
  });
});

test("文本写入：干跑不写文件，拒绝场景保持原样", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const before = snapshotFiles(fixture);
    const dry = await writeText(fixture.bookDir, editFor(), {
      write: false,
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(dry.applied, 0);
    assert.match(dry.eventId, /^ev_/);
    assert.deepEqual(snapshotFiles(fixture), before);

    const cases = [
      [editFor({ paragraph_text: "别的段落" }), "stale"],
      [editFor({ before: "远" }), "stale"],
      [editFor({ category: "nope" }), "invalid"],
      [editFor({ category: "word_correction", subcategory: "ellipsis" }), "invalid"],
      [editFor({ after: "远\n方" }), "invalid"],
      [editFor({ start: 0, end: Array.from("　　她看着远方，没有说话。").length, before: "　　她看着远方，没有说话。", after: "　　" }), "invalid"],
      [editFor({ start: 0, end: Array.from("　　她看着远方，没有说话。").length, before: "　　她看着远方，没有说话。", after: "第二章 继续" }), "invalid"],
      [editFor({ start: 12, end: 13, before: "。", after: "" }), "invalid"],
      [editFor({
        chapter_id: "ch_aaaaaaaa",
        paragraph_id: "ch_aaaaaaaa-p001",
        paragraph_text: "　　他有点累，坐在门前。",
        start: 9,
        end: 11,
        before: "门前",
        after: "门后",
      }), "conflict"],
      [editFor({
        chapter_id: "ch_bbbbbbbb",
        paragraph_id: "ch_bbbbbbbb-p002",
        paragraph_text: "　　有点累，有点困。",
        start: 2,
        end: 4,
        before: "有点",
        after: "",
      }), "conflict"],
    ];
    for (const [edit, code] of cases) {
      await assert.rejects(
        () => writeText(fixture.bookDir, edit, { outDir: fixture.outDir, updateCatalog: false }),
        (error) => error instanceof WriteError && error.code === code,
      );
      assert.deepEqual(snapshotFiles(fixture), before, `拒绝后文件应保持原样：${JSON.stringify(edit.after)}`);
    }
  });
});

test("文本写入：重建后 unresolved 增加则整体回滚", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const before = snapshotFiles(fixture);
    // 在段首补入与既有 anchor 相同的「门前」：旧事件 span 不再命中，且 occurrence 为空无法消歧
    const edit = editFor({
      chapter_id: "ch_aaaaaaaa",
      paragraph_id: "ch_aaaaaaaa-p001",
      paragraph_text: "　　他有点累，坐在门前。",
      start: 0,
      end: 1,
      before: "　",
      after: "门前　",
    });
    await assert.rejects(
      () => writeText(fixture.bookDir, edit, { outDir: fixture.outDir, updateCatalog: false }),
      (error) => error instanceof WriteError && error.code === "conflict",
    );
    assert.deepEqual(snapshotFiles(fixture), before);
  });
});

test("文本写入：既有行 ID 与现规则不一致时仍可追加，既有 ID 不变", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = createBook(dir);
    // 模拟历史上 before/after 口径变过、表里 ID 还没 regen 的现状
    const staleId = "ev_00000000";
    const eventsPath = join(fixture.bookDir, "ledger/events.csv");
    const events = readRows(eventsPath);
    events[0].event_id = staleId;
    writeCsv(eventsPath, EVENT_FIELDS, events);
    const decisionsPath = join(fixture.bookDir, "review/review_decisions.csv");
    const decisions = readRows(decisionsPath);
    decisions[0].event_id = staleId;
    writeCsv(decisionsPath, DECISION_FIELDS, decisions);
    await buildBook(fixture.bookDir, { outDir: fixture.outDir });

    const result = await writeText(fixture.bookDir, editFor(), {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(result.applied, 1);
    const after = readRows(eventsPath);
    assert.equal(after[0].event_id, staleId);
    assert.equal(after[1].event_id, result.eventId);
    assert.notEqual(result.eventId, staleId);
  });
});

test("文本写入：改后正文可重新构建且新事件被定位", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const result = await writeText(fixture.bookDir, editFor(), {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    const second = await buildBook(fixture.bookDir, { outDir: fixture.outDir });
    assert.equal(second.stats.events, 2);
    assert.equal(second.stats.located, 2);
    assert.equal(second.data_version, result.dataVersion);
    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    assert.equal(index.stats.unresolved, 0);
    const volume = readJsonFile(join(fixture.outDir, "data/test-book", index.volumes[0].chapters[1].file));
    assert.ok(volume.events.some((item) => item.eid === result.eventId));
  });
});

test("文本写入：撤销后正文还原、追加的两行被删除", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const applied = await writeText(fixture.bookDir, editFor(), {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    const reverted = await restoreText(fixture.bookDir, { eventId: applied.eventId }, {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(reverted.applied, 1);
    assert.equal(readFileSync(join(fixture.bookDir, "main.txt"), "utf8"), MAIN_TEXT);
    const events = readRows(join(fixture.bookDir, "ledger/events.csv"));
    assert.equal(events.length, 1);
    assert.equal(events[0].event_id, fixture.existing.event_id);
    const decisions = readRows(join(fixture.bookDir, "review/review_decisions.csv"));
    assert.equal(decisions.length, 1);
    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    assert.equal(index.stats.events, 1);
    assert.equal(index.stats.unresolved, 0);
    // 再撤销一次：事件已不存在，直接拒绝
    await assert.rejects(
      () => restoreText(fixture.bookDir, { eventId: applied.eventId }, { outDir: fixture.outDir, updateCatalog: false }),
      (error) => error instanceof WriteError && error.code === "invalid",
    );
  });
});

test("删除记录：未落地的记录只删两行，正文与其他事件不受影响", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const eventsPath = join(fixture.bookDir, "ledger/events.csv");
    const decisionsPath = join(fixture.bookDir, "review/review_decisions.csv");
    const mainPath = join(fixture.bookDir, "main.txt");
    // 再追加一条改写事件，让表里有两行，删除才有「其余事件」可核对
    const added = await writeText(fixture.bookDir, editFor(), {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    // 把 fixture 那条记录改成「未落地」：正文没被它改过，删除时不该动正文
    const seeded = readRows(decisionsPath);
    seeded.find((row) => row.event_id === fixture.existing.event_id).execution_status = "not_applied";
    writeCsv(decisionsPath, DECISION_FIELDS, seeded);
    await buildBook(fixture.bookDir, { outDir: fixture.outDir });
    const before = readRows(eventsPath);
    assert.equal(before.length, 2);
    const textBefore = readFileSync(mainPath, "utf8");
    const target = fixture.existing.event_id;

    const result = await deleteEvent(fixture.bookDir, { eventId: target }, {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(result.applied, 1);
    assert.equal(result.restoredText, false);
    assert.equal(result.eventId, target);

    const events = readRows(eventsPath);
    assert.equal(events.some((row) => row.event_id === target), false);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_id, added.eventId);
    const decisions = readRows(decisionsPath);
    assert.equal(decisions.some((row) => row.event_id === target), false);
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].event_id, added.eventId);
    // 只删记录，正文原样
    assert.equal(readFileSync(mainPath, "utf8"), textBefore);

    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    assert.equal(index.stats.events, 1);

    // 已删掉的记录再删一次：直接拒绝
    await assert.rejects(
      () => deleteEvent(fixture.bookDir, { eventId: target }, { outDir: fixture.outDir, updateCatalog: false }),
      (error) => error instanceof WriteError && error.code === "invalid",
    );
  });
});

test("删除记录：改写写入的那条走撤销，正文回到原文", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const applied = await writeText(fixture.bookDir, editFor(), {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    const result = await deleteEvent(fixture.bookDir, { eventId: applied.eventId }, {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(result.applied, 1);
    assert.equal(result.restoredText, true);
    assert.equal(readFileSync(join(fixture.bookDir, "main.txt"), "utf8"), MAIN_TEXT);
    const events = readRows(join(fixture.bookDir, "ledger/events.csv"));
    assert.equal(events.length, 1);
    const decisions = readRows(join(fixture.bookDir, "review/review_decisions.csv"));
    assert.equal(decisions.length, 1);
  });
});

test("删除记录：已落地的记录会把正文里那次改动一起改回去", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const mainPath = join(fixture.bookDir, "main.txt");
    // fixture 里那条记录是 applied：正文已经是 after（门前）
    assert.match(readFileSync(mainPath, "utf8"), /坐在门前/);

    const result = await deleteEvent(fixture.bookDir, { eventId: fixture.existing.event_id }, {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(result.applied, 1);
    assert.equal(result.restoredText, true);
    assert.match(readFileSync(mainPath, "utf8"), /坐在门口/);
    assert.equal(readRows(join(fixture.bookDir, "ledger/events.csv")).length, 0);
    assert.equal(readRows(join(fixture.bookDir, "review/review_decisions.csv")).length, 0);
    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    assert.equal(index.stats.events, 0);
  });
});

test("删除记录：连改两次后删后一条回到上一次的状态，再删一条回到原文", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const mainPath = join(fixture.bookDir, "main.txt");
    const first = await writeText(fixture.bookDir, editFor(), {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    const afterFirst = readFileSync(mainPath, "utf8");
    assert.match(afterFirst, /看着远处/);

    const second = await writeText(fixture.bookDir, editFor({
      paragraph_text: "　　她看着远处，没有说话。",
      start: 10,
      end: 12,
      before: "说话",
      after: "出声",
    }), { outDir: fixture.outDir, updateCatalog: false });
    assert.match(readFileSync(mainPath, "utf8"), /没有出声/);

    const droppedSecond = await deleteEvent(fixture.bookDir, { eventId: second.eventId }, {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(droppedSecond.applied, 1);
    assert.equal(droppedSecond.restoredText, true);
    // 回到「改过一次」的状态，不留第二次改动的痕迹
    assert.equal(readFileSync(mainPath, "utf8"), afterFirst);
    const events = readRows(join(fixture.bookDir, "ledger/events.csv"));
    assert.equal(events.length, 2);
    assert.equal(events.some((row) => row.event_id === second.eventId), false);
    assert.equal(events.some((row) => row.event_id === first.eventId), true);

    const droppedFirst = await deleteEvent(fixture.bookDir, { eventId: first.eventId }, {
      outDir: fixture.outDir,
      updateCatalog: false,
    });
    assert.equal(droppedFirst.restoredText, true);
    // 再删一条，正文回到最初的原文
    assert.equal(readFileSync(mainPath, "utf8"), MAIN_TEXT);
    assert.equal(readRows(join(fixture.bookDir, "ledger/events.csv")).length, 1);
    assert.equal(readRows(join(fixture.bookDir, "review/review_decisions.csv")).length, 1);
  });
});

test("文本写入：事务日志与审计流水随提交落幕", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const auditFile = process.env.PROOF_AUDIT_FILE;
    assert.equal(typeof auditFile, "string");
    const before = existsSync(auditFile) ? readFileSync(auditFile, "utf8").trim().split("\n").length : 0;

    await writeText(fixture.bookDir, editFor(), { outDir: fixture.outDir, updateCatalog: false });

    assert.equal(existsSync(journalDir(fixture.bookDir)), false);
    const lines = readFileSync(auditFile, "utf8").trim().split("\n").slice(before).map((line) => JSON.parse(line));
    assert.deepEqual(lines.map((line) => line.event), ["begin", "commit"]);
    assert.equal(lines[0].id, lines[1].id);
    assert.equal(lines[0].slug, "test-book");
    assert.equal(lines[0].op, "text");
    assert.deepEqual(lines[0].files.map((file) => file.path), [
      "ledger/chapters.csv", "ledger/events.csv", "main.txt", "review/review_decisions.csv",
    ]);
    assert.match(lines[0].target.event_id, /^ev_[0-9a-f]{8}$/);
    assert.equal(typeof lines[0].target.paragraph_id, "string");
  });
});

test("文本写入：上次强杀留下的未完成事务在写入前自动回滚", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const mainPath = join(fixture.bookDir, "main.txt");
    // 模拟崩溃现场：日志登记了两份原字节，正文已经被改了一半
    beginJournal(fixture.bookDir, [mainPath, join(fixture.bookDir, "ledger/chapters.csv")], {
      book: "测试书",
      slug: "test-book",
      op: "text",
    });
    writeFileSync(mainPath, MAIN_TEXT.replace("她看着远方", "她看着半截"));

    const result = await writeText(fixture.bookDir, editFor(), { outDir: fixture.outDir, updateCatalog: false });
    assert.equal(result.applied, 1);
    // 半截正文先被写回原文，再在原文基础上改动；没有恢复的话这里会按半截段判断 stale
    assert.equal(
      readFileSync(mainPath, "utf8"),
      MAIN_TEXT.replace("她看着远方，没有说话。", "她看着远处，没有说话。"),
    );
    assert.equal(existsSync(journalDir(fixture.bookDir)), false);
  });
});
