// 增量构建集成测试：只重写改动章节、与全量结果逐字节一致、状态缺失时回落全量
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { writeText } from "../../../src/engine/write/operations.ts";
import { buildBook } from "../../../src/engine/build/assemble.ts";
import { stateFileFor } from "../../../src/engine/build/incremental.ts";
import { readCsvFields, rowsAsRecords, writeCsv } from "../../../src/engine/io/csv.ts";
import { chapterHash } from "../../../src/engine/io/json.ts";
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
  return { bookDir, outDir };
}

// 递归读出目录下每个文件的字节，用来做逐字节比较；manifest 的生成时间按秒取当前时间，比对时去掉
function readTree(root) {
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      const relativePath = relative(root, path);
      if (relativePath === "manifest.json") {
        const manifest = JSON.parse(readFileSync(path, "utf8"));
        delete manifest.generated_at;
        files[relativePath] = JSON.stringify(manifest);
        continue;
      }
      files[relativePath] = readFileSync(path);
    }
  };
  walk(root);
  return files;
}

const editFor = {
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
};

test("增量构建：写回只重写改动章节的分片，产物与全量逐字节一致", async () => {
  await withTempDirAsync(async (dir) => {
    const { bookDir, outDir } = createBook(dir);
    await buildBook(bookDir, { outDir });
    const statePath = stateFileFor(outDir, "test-book");
    assert.ok(existsSync(statePath), "全量构建后应写入构建状态");

    const untouched = [
      join(outDir, "data/test-book/volumes/vol01/ch_aaaaaaaa.json"),
      join(outDir, "data/test-book/texts/vol01/ch_aaaaaaaa.json"),
    ];
    const before = untouched.map((path) => statSync(path));

    await writeText(bookDir, editFor, { outDir, updateCatalog: false });

    untouched.forEach((path, index) => {
      const after = statSync(path);
      assert.equal(after.ino, before[index].ino, `未改章节分片不应重写：${path}`);
      assert.equal(after.mtimeMs, before[index].mtimeMs);
    });
    const changed = join(outDir, "data/test-book/texts/vol01/ch_bbbbbbbb.json");
    assert.match(readFileSync(changed, "utf8"), /远处/);

    // 同一份书稿全量重建到另一个目录，产物应逐字节相同（不含构建状态）
    const freshOut = join(dir, "fresh");
    await buildBook(bookDir, { outDir: freshOut });
    assert.deepEqual(
      readTree(join(outDir, "data/test-book")),
      readTree(join(freshOut, "data/test-book")),
    );
  });
});

test("增量构建：状态缺失或指定章节不存在时回落全量与报错", async () => {
  await withTempDirAsync(async (dir) => {
    const { bookDir, outDir } = createBook(dir);
    await buildBook(bookDir, { outDir });
    const statePath = stateFileFor(outDir, "test-book");

    // 模拟旧产物：删掉构建状态后再按章节增量，应自动走全量并重建状态
    rmSync(statePath);
    const mainPath = join(bookDir, "main.txt");
    writeFileSync(mainPath, MAIN_TEXT.replace("有点困", "有些困"));
    const parsed = parseMainText(readJsonFileSafe(join(bookDir, "book.json")), readFileSync(mainPath, "utf8"));
    assert.ok(parsed.chapters.length === 2);
    const chapterRows = rowsAsRecords(readCsvFields(join(bookDir, "ledger/chapters.csv")));
    chapterRows[1].content_hash = chapterHash(parsed.chapters[1]);
    const table = readCsvFields(join(bookDir, "ledger/chapters.csv"));
    writeCsv(join(bookDir, "ledger/chapters.csv"), table.fields, chapterRows);

    await buildBook(bookDir, { outDir, changedChapters: ["ch_bbbbbbbb"] });
    assert.ok(existsSync(statePath), "回落全量后应重新写入构建状态");
    assert.match(readFileSync(join(outDir, "data/test-book/texts/vol01/ch_bbbbbbbb.json"), "utf8"), /有些困/);

    // 章节 ID 不存在：直接报错，不静默全量
    await assert.rejects(
      () => buildBook(bookDir, { outDir, changedChapters: ["ch_not_exist"] }),
      /找不到章节：ch_not_exist/,
    );
  });
});

test("全量构建：只重写变化章节并清掉多余产物，未改章节分片不动", async () => {
  await withTempDirAsync(async (dir) => {
    const { bookDir, outDir } = createBook(dir);
    await buildBook(bookDir, { outDir });
    const untouched = [
      join(outDir, "data/test-book/volumes/vol01/ch_aaaaaaaa.json"),
      join(outDir, "data/test-book/texts/vol01/ch_aaaaaaaa.json"),
    ];
    const before = untouched.map((path) => statSync(path));
    const stale = join(outDir, "data/test-book/volumes/vol01/ch_stale.json");
    const extra = join(outDir, "data/test-book/volumes/old/ch_stale.json");
    mkdirSync(join(outDir, "data/test-book/volumes/old"), { recursive: true });
    writeFileSync(stale, "{}\n");
    writeFileSync(extra, "{}\n");

    const mainPath = join(bookDir, "main.txt");
    writeFileSync(mainPath, MAIN_TEXT.replace("有点困", "有些困"));
    const parsed = parseMainText(readJsonFileSafe(join(bookDir, "book.json")), readFileSync(mainPath, "utf8"));
    const chapterRows = rowsAsRecords(readCsvFields(join(bookDir, "ledger/chapters.csv")));
    chapterRows[1].content_hash = chapterHash(parsed.chapters[1]);
    const table = readCsvFields(join(bookDir, "ledger/chapters.csv"));
    writeCsv(join(bookDir, "ledger/chapters.csv"), table.fields, chapterRows);

    await buildBook(bookDir, { outDir });
    untouched.forEach((path, index) => {
      const after = statSync(path);
      assert.equal(after.ino, before[index].ino, `未改章节分片不应重写：${path}`);
      assert.equal(after.mtimeMs, before[index].mtimeMs);
    });
    assert.match(readFileSync(join(outDir, "data/test-book/texts/vol01/ch_bbbbbbbb.json"), "utf8"), /有些困/);
    assert.equal(existsSync(stale), false, "失效章节分片应被清掉");
    assert.equal(existsSync(extra), false, "失效目录下的分片应被清掉");
    assert.equal(existsSync(join(outDir, "data/test-book/volumes/old")), false, "清空后的目录应被删掉");

    const freshOut = join(dir, "fresh");
    await buildBook(bookDir, { outDir: freshOut });
    assert.deepEqual(readTree(join(outDir, "data/test-book")), readTree(join(freshOut, "data/test-book")));
  });
});

function readJsonFileSafe(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
