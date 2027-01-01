// trim 集成测试：临时书验证默认只报告、--apply 白名单写回与阅读页记录保护
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCsvFields, rowsAsRecords, writeCsv } from "../../../src/engine/io/csv.ts";
import { chapterHash } from "../../../src/engine/io/json.ts";
import { parseMainText } from "../../../src/engine/text/parse.ts";
import { main as trimMain } from "../../../src/engine/cli/trim.ts";
import { withTempDirAsync } from "../helpers.mjs";

const CHAPTER_FIELDS = ["chapter_id", "volume_id", "chapter_no", "title", "content_hash"];
const EVENT_FIELDS = [
  "event_id", "chapter_id", "paragraph_id", "category", "subcategory", "tags", "action",
  "before_text", "after_text", "description", "reason", "anchor_text", "start_offset",
  "end_offset", "occurrence", "reference_text", "reference_source", "reference_note",
  "reference_status", "rule_source", "risk_level", "visibility", "target_platform", "change_origin",
];
const MAIN_TEXT = ["第一章 开端", "　　脱掉鞋靠", "　　脱掉鞋靠", ""].join("\n");

function createBook(dir) {
  const bookDir = join(dir, "book");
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
  const chapter = {
    chapter_id: "ch_aaaaaaaa",
    volume_id: "vol01",
    chapter_no: "1",
    title: parsed.chapters[0].title,
    content_hash: chapterHash(parsed.chapters[0]),
  };
  const base = {
    chapter_id: "ch_aaaaaaaa",
    paragraph_id: "ch_aaaaaaaa-p001",
    category: "word_correction",
    subcategory: "wrong_character",
    tags: "",
    action: "replace",
    before_text: "拖掉鞋",
    after_text: "脱掉鞋",
    description: "原说明",
    reason: "原依据",
    anchor_text: "脱",
    start_offset: "2",
    end_offset: "3",
    occurrence: "1",
    reference_text: "原始证据",
    reference_source: "",
    reference_note: "",
    reference_status: "editorial",
    rule_source: "editorial",
    risk_level: "",
    visibility: "",
    target_platform: "",
    change_origin: "",
  };
  const events = [
    { ...base, event_id: "ev_normal" },
    { ...base, event_id: "ev_reader", paragraph_id: "ch_aaaaaaaa-p002", tags: "阅读页改写" },
  ];
  writeFileSync(join(bookDir, "book.json"), `${JSON.stringify(book, null, 2)}\n`);
  writeFileSync(join(bookDir, "main.txt"), MAIN_TEXT);
  writeCsv(join(bookDir, "ledger/chapters.csv"), CHAPTER_FIELDS, [chapter]);
  writeCsv(join(bookDir, "ledger/events.csv"), EVENT_FIELDS, events);
  writeCsv(join(bookDir, "review/review_decisions.csv"), [
    "decision_id", "event_id", "status", "action_override", "final_text", "reviewer",
    "decided_at", "note", "priority", "execution_status", "applied_at",
  ], []);
  return { bookDir };
}

function runTrim(root, extra = []) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    return { status: trimMain(["test-book", ...extra], root), stdout: lines.join("\n") };
  } finally {
    console.log = original;
  }
}

function readEvents(bookDir) {
  return rowsAsRecords(readCsvFields(join(bookDir, "ledger/events.csv")));
}

test("trim：默认只报告不写回，阅读页改写记录受保护", async () => {
  await withTempDirAsync(async (dir) => {
    const { bookDir } = createBook(dir);
    const before = readFileSync(join(bookDir, "ledger/events.csv"));
    const result = runTrim(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /原区间 \[2,3\)/);
    assert.match(result.stdout, /候选（待人工判断） \[2,4\)/);
    assert.match(result.stdout, /只报告，未写回/);
    assert.match(result.stdout, /阅读页改写记录受保护/);
    assert.deepEqual(readFileSync(join(bookDir, "ledger/events.csv")), before);
  });
});

test("trim --apply：只写定位白名单字段，保护原始证据并提示 regen", async () => {
  await withTempDirAsync(async (dir) => {
    const { bookDir } = createBook(dir);
    const result = runTrim(dir, ["--apply"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /已写回：仅更新 anchor_text \/ start_offset \/ end_offset \/ occurrence/);
    assert.match(result.stdout, /event regen/);
    const rows = readEvents(bookDir);
    const normal = rows.find((row) => row.event_id === "ev_normal");
    assert.equal(normal.anchor_text, "脱掉");
    assert.equal(normal.start_offset, "2");
    assert.equal(normal.end_offset, "4");
    assert.equal(normal.occurrence, "1");
    assert.equal(normal.before_text, "拖掉鞋");
    assert.equal(normal.after_text, "脱掉鞋");
    assert.equal(normal.reference_text, "原始证据");
    assert.equal(normal.description, "原说明");
    const reader = rows.find((row) => row.event_id === "ev_reader");
    assert.equal(reader.anchor_text, "脱");
    assert.equal(reader.start_offset, "2");
    assert.equal(reader.end_offset, "3");
  });
});
