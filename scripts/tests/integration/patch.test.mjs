// 补丁导入集成测试：整段补丁成功导入、重复导入 409、内容版本旧 409、结构非法 400、旧补丁版本拒绝、干跑不改文件
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { importPatchEntry, parseTextPatch } from "../../../src/engine/write/patch.ts";
import { WriteError } from "../../../src/engine/write/errors.ts";
import { buildBook } from "../../../src/engine/build/assemble.ts";
import { readCsvFields, rowsAsRecords, writeCsv } from "../../../src/engine/io/csv.ts";
import { chapterHash, readJsonFile } from "../../../src/engine/io/json.ts";
import { idsFor } from "../../../src/engine/ledger/event-ids.ts";
import { parseMainText } from "../../../src/engine/text/parse.ts";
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

const ORIGINAL = "　　她看着远方，没有说话。";
const AFTER = "　　她看着远处，没有说话。";
const ORIGINAL2 = "　　有点累，有点困。";
const AFTER2 = "　　有点累，有点困啊。";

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
  return { bookDir, outDir, existing };
}

async function setup(dir) {
  const fixture = createBook(dir);
  await buildBook(fixture.bookDir, { outDir: fixture.outDir });
  return fixture;
}

function makePatch(contentVersion, overrides = {}) {
  return {
    version: 2,
    kind: "text",
    id: "test-book:ch_bbbbbbbb:ch_bbbbbbbb-p001",
    base: {
      book: "test-book",
      chapter_id: "ch_bbbbbbbb",
      paragraph_id: "ch_bbbbbbbb-p001",
      paragraph_text: ORIGINAL,
      content_version: contentVersion,
    },
    change: {
      chapter_id: "ch_bbbbbbbb",
      paragraph_id: "ch_bbbbbbbb-p001",
      paragraph_text: ORIGINAL,
      start: 0,
      end: Array.from(ORIGINAL).length,
      before: ORIGINAL,
      after: AFTER,
      category: "word_correction",
      subcategory: "wrong_character",
      description: "",
      reason: "",
    },
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeSecondPatch(contentVersion) {
  return {
    version: 2,
    kind: "text",
    id: "test-book:ch_bbbbbbbb:ch_bbbbbbbb-p002",
    base: {
      book: "test-book",
      chapter_id: "ch_bbbbbbbb",
      paragraph_id: "ch_bbbbbbbb-p002",
      paragraph_text: ORIGINAL2,
      content_version: contentVersion,
    },
    change: {
      chapter_id: "ch_bbbbbbbb",
      paragraph_id: "ch_bbbbbbbb-p002",
      paragraph_text: ORIGINAL2,
      start: 0,
      end: Array.from(ORIGINAL2).length,
      before: ORIGINAL2,
      after: AFTER2,
      category: "word_correction",
      subcategory: "wrong_character",
      description: "",
      reason: "",
    },
    created_at: "2026-01-01T00:00:01.000Z",
  };
}

function snapshotFiles(fixture) {
  return [
    join(fixture.bookDir, "main.txt"),
    join(fixture.bookDir, "ledger/chapters.csv"),
    join(fixture.bookDir, "ledger/events.csv"),
    join(fixture.bookDir, "review/review_decisions.csv"),
    join(fixture.outDir, "data/test-book/index.json"),
  ].map((path) => readFileSync(path));
}

test("补丁导入：整段补丁成功后事件与决策各加一行并重建", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const indexPath = join(fixture.outDir, "data/test-book/index.json");
    const index = readJsonFile(indexPath);
    const patch = makePatch(index.content_version);
    assert.deepEqual(parseTextPatch(patch).id, patch.id);

    const result = await importPatchEntry(fixture.bookDir, patch, { outDir: fixture.outDir });
    assert.equal(result.applied, 1);
    assert.equal(readFileSync(join(fixture.bookDir, "main.txt"), "utf8").includes("远处"), true);
    assert.equal(rowsAsRecords(readCsvFields(join(fixture.bookDir, "ledger/events.csv"))).length, 2);
    assert.equal(rowsAsRecords(readCsvFields(join(fixture.bookDir, "review/review_decisions.csv"))).length, 2);
    const next = readJsonFile(indexPath);
    assert.notEqual(next.content_version, index.content_version);
    assert.notEqual(next.data_version, index.data_version);

    // 重复导入：段落已变且版本已变，409 且文件未变
    const before = snapshotFiles(fixture);
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, patch, { outDir: fixture.outDir }),
      (error) => error instanceof WriteError && error.code === "stale",
    );
    assert.deepEqual(snapshotFiles(fixture), before);
  });
});

test("补丁导入：content_version 不匹配 409，结构非法 400，干跑不改文件", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const indexPath = join(fixture.outDir, "data/test-book/index.json");
    const index = readJsonFile(indexPath);

    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, makePatch("old-version"), { outDir: fixture.outDir }),
      (error) => error instanceof WriteError && error.code === "stale",
    );
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, makePatch(index.content_version, {
        change: { ...makePatch(index.content_version).change, start: 1 },
      }), { outDir: fixture.outDir }),
      (error) => error instanceof WriteError && error.code === "invalid",
    );
    // 旧版补丁（version 1，旧 kind）不再兼容：直接按格式错误拒绝
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, makePatch(index.content_version, { version: 1 }), { outDir: fixture.outDir }),
      (error) => error instanceof WriteError && error.code === "invalid" && /仅支持 2/.test(error.message),
    );
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, makePatch(index.content_version, { kind: "edit" }), { outDir: fixture.outDir }),
      (error) => error instanceof WriteError && error.code === "invalid",
    );

    const before = snapshotFiles(fixture);
    const dry = await importPatchEntry(fixture.bookDir, makePatch(index.content_version), { write: false, outDir: fixture.outDir });
    assert.equal(dry.applied, 0);
    assert.deepEqual(snapshotFiles(fixture), before);
  });
});

test("补丁导入：正文与 base 不符 409，且不改文件", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    const patch = makePatch(index.content_version);
    patch.base.paragraph_text = "　　旧段";
    patch.change.paragraph_text = "　　旧段";
    patch.change.before = "　　旧段";
    patch.change.end = Array.from("　　旧段").length;
    const before = snapshotFiles(fixture);
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, patch, { outDir: fixture.outDir }),
      (error) => error instanceof WriteError && error.code === "stale",
    );
    assert.deepEqual(snapshotFiles(fixture), before);
  });
});

test("批量导入：同一构建的多条补丁按批次起始 content_version 连续落盘", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const index = readJsonFile(join(fixture.outDir, "data/test-book/index.json"));
    const first = await importPatchEntry(fixture.bookDir, makePatch(index.content_version), { outDir: fixture.outDir });
    assert.equal(first.applied, 1);

    // 第一条落盘后 content_version 已变，单条导入会按当前构建拒绝
    const second = makeSecondPatch(index.content_version);
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, second, { outDir: fixture.outDir }),
      (error) => error instanceof WriteError && error.code === "stale",
    );
    // 批量导入带上批次起始版本，第二条仍可应用
    const result = await importPatchEntry(fixture.bookDir, second, {
      outDir: fixture.outDir,
      baseContentVersion: index.content_version,
    });
    assert.equal(result.applied, 1);
    assert.equal(rowsAsRecords(readCsvFields(join(fixture.bookDir, "ledger/events.csv"))).length, 3);
  });
});

function makeDeleteEventPatch(contentVersion, eventId, overrides = {}) {
  return {
    version: 2,
    kind: "delete-event",
    id: `test-book:delete-event:${eventId}`,
    book: "test-book",
    content_version: contentVersion,
    event_id: eventId,
    chapter_id: "ch_aaaaaaaa",
    paragraph_id: "ch_aaaaaaaa-p001",
    before: "门口",
    after: "门前",
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

test("删除记录补丁：导入后删掉记录，已落地的正文改回原文", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const version = readJsonFile(join(fixture.outDir, "data/test-book/index.json")).content_version;
    const patch = makeDeleteEventPatch(version, fixture.existing.event_id);
    const mainPath = join(fixture.bookDir, "main.txt");
    assert.match(readFileSync(mainPath, "utf8"), /坐在门前/);

    // 干跑：只校验，不动文件
    const dry = await importPatchEntry(fixture.bookDir, patch, { write: false, outDir: fixture.outDir, updateCatalog: false });
    assert.equal(dry.restorePlanned, true);
    assert.match(readFileSync(mainPath, "utf8"), /坐在门前/);

    const result = await importPatchEntry(fixture.bookDir, patch, { write: true, outDir: fixture.outDir, updateCatalog: false });
    assert.equal(result.restoredText, true);
    assert.match(readFileSync(mainPath, "utf8"), /坐在门口/);
    assert.equal(rowsAsRecords(readCsvFields(join(fixture.bookDir, "ledger/events.csv"))).length, 0);
    assert.equal(rowsAsRecords(readCsvFields(join(fixture.bookDir, "review/review_decisions.csv"))).length, 0);
  });
});

test("删除记录补丁：基于旧构建或被删记录已不存在时拒绝", async () => {
  await withTempDirAsync(async (dir) => {
    const fixture = await setup(dir);
    const version = readJsonFile(join(fixture.outDir, "data/test-book/index.json")).content_version;
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, makeDeleteEventPatch("old-version", fixture.existing.event_id), {
        write: true, outDir: fixture.outDir, updateCatalog: false,
      }),
      (error) => error instanceof WriteError && error.code === "stale",
    );
    await assert.rejects(
      () => importPatchEntry(fixture.bookDir, makeDeleteEventPatch(version, "ev_deadbeef"), {
        write: true, outDir: fixture.outDir, updateCatalog: false,
      }),
      (error) => error instanceof WriteError && error.code === "invalid",
    );
  });
});
