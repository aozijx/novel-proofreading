// 引擎基础层测试：JSON/CSV/配置/路径/Unicode/行模型，与 Python 行为及真实产物对照
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { captureSnapshot, compareSnapshots } from "../src/engine/cli/baseline.ts";
import { chapterHash, canonicalHash, canonicalJson, readJson, stringifyJson, writeJson } from "../src/engine/io/json.ts";
import { checkHeaders, parseCsv, readCsvFields, recordsToTable, writeCsv } from "../src/engine/io/csv.ts";
import { sha256Hex } from "../src/engine/io/hash.ts";
import { DEFAULTS, getConfigFrom, loadConfig, mergeConfig } from "../src/engine/shared/config.ts";
import { OUT, ROOT, WEB, dataDirFor, discoverBooks, displayPath, outputDir, resolveBook } from "../src/engine/shared/paths.ts";
import { compareCodePoints, codePointLength, codePointSlice, splitLines } from "../src/engine/text/unicode.ts";
import { isOpener, trimPunct, trimSpace } from "../src/engine/text/textunits.ts";
import {
  chapterRowModel,
  decisionRowModel,
  eventRowModel,
  formatRowIssue,
  loadCsvRows,
} from "../src/engine/ledger/rows.ts";
import { SequenceMatcher } from "../src/engine/proofread/match.ts";
import { lineGaps, parseMainText, splitSegments } from "../src/engine/text/parse.ts";
import { placeEvents } from "../src/engine/proofread/locate.ts";
import { markConflicts } from "../src/engine/proofread/conflicts.ts";
import { makeEvent } from "../src/engine/proofread/events.ts";
import { buildFingerprint } from "../src/engine/build/meta.ts";
import { main as assembleMain } from "../src/engine/build/assemble.ts";
import { labelsOf, loadCategoryMap, loadVocabulary } from "../src/engine/ledger/vocabulary.ts";
import { validateBookConfig, validateEventObject } from "../src/engine/validate/schemas.ts";
import { checkBook as checkTablesBook, checkRegistry } from "../src/engine/ledger/tables.ts";
import { validateBook } from "../src/engine/validate/products.ts";
import { idsFor, parseSpan } from "../src/engine/ops/event.ts";
import { sentenceAt } from "../src/engine/ops/review.ts";
import { coreDiff, snapToWord, tokens } from "../src/engine/ops/trim.ts";
import { han, rawMapOf, scanSentence } from "../src/engine/ops/scan.ts";
import { base85Encode } from "../src/engine/build/singlePage.ts";

const DATA_ROOT = join(OUT, "data");
const HAS_DIST = existsSync(join(DATA_ROOT, "books.json"));
const BASELINE_PATH = join(ROOT, "baseline", "artifacts.json");

function withTempDir(run) {
  const dir = mkdtempSync(join(tmpdir(), "engine-test-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function withTempDirAsync(run) {
  const dir = mkdtempSync(join(tmpdir(), "engine-test-"));
  try {
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("JSON：紧凑写盘、规范化排序与哈希与 Python 一致", () => {
  assert.equal(stringifyJson({ a: 1, b: "中文" }), '{"a":1,"b":"中文"}');
  assert.equal(
    canonicalJson({ b: 1, a: { d: "中文", c: [3, 2, 1] } }),
    '{"a":{"c":[3,2,1],"d":"中文"},"b":1}',
  );
  // 以下两个哈希由 Python engine.lib.io.canonical_hash / chapter_hash 算出
  assert.equal(canonicalHash({ b: 1, a: { d: "中文", c: [3, 2, 1] } }), "7d46f11fa2aa2d056ced4e32b19ec1677acc2fbb6183c644cb19c7c55405956b");
  assert.equal(
    chapterHash({ paragraphs: [{ text: "第一段" }, { text: "第二段" }] }),
    "3e99e7e843e51d0675fa6ddeb661061824b42b4d27e15cdb30e2cee453bc7e37",
  );
  withTempDir((dir) => {
    const target = join(dir, "nested", "sample.json");
    writeJson(target, { b: "值", a: [1, 2] });
    assert.equal(readFileSync(target, "utf8"), '{"b":"值","a":[1,2]}\n');
    assert.deepEqual(readJson(target), { b: "值", a: [1, 2] });
  });
});

test("JSON：真实产物可被 TS 序列化器逐字节重写", { skip: !HAS_DIST && "缺少 dist/data" }, () => {
  let checked = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (full.endsWith(".json")) {
        const raw = readFileSync(full, "utf8");
        assert.equal(`${stringifyJson(JSON.parse(raw))}\n`, raw, `JSON 重序列化不一致：${full}`);
        checked += 1;
      }
    }
  };
  walk(DATA_ROOT);
  assert.ok(checked > 1200, `期望检查到 1200+ 个 JSON，实际 ${checked}`);
});

test("CSV：解析边界与 Python csv 模块一致", () => {
  const parseRows = (text) => recordsToTable(parseCsv(text));

  const blank = parseRows("a,b\n\nc,d\n");
  assert.deepEqual(blank.rows.map((row) => row.values), [{ a: "c", b: "d" }]);

  const quotedEmpty = parseRows('a,b\n"",x\n');
  assert.deepEqual(quotedEmpty.rows[0].values, { a: "", b: "x" });

  const midquote = parseRows('a,b\nx"y,z\n');
  assert.deepEqual(midquote.rows[0].values, { a: 'x"y', b: "z" });

  const crlf = parseRows("a,b\r\n1,2\r\n");
  assert.deepEqual(crlf.rows[0].values, { a: "1", b: "2" });

  const extra = parseRows("a,b\n1,2,3\n");
  assert.deepEqual(extra.rows[0].values, { a: "1", b: "2" });
  assert.deepEqual(extra.rows[0].extra, ["3"]);

  const missing = parseRows("a,b\n1\n");
  assert.deepEqual(missing.rows[0].values, { a: "1", b: null });

  const multiline = parseRows('a,b\n"x\ny",z\n');
  assert.deepEqual(multiline.rows[0].values, { a: "x\ny", b: "z" });

  const escaped = parseRows('a,b\n"x""y",z\n');
  assert.deepEqual(escaped.rows[0].values, { a: 'x"y', b: "z" });

  const onlyQuoted = parseRows('""');
  assert.deepEqual(onlyQuoted.fields, [""]);
  assert.equal(onlyQuoted.rows.length, 0);

  const comma = parseRows("a,b\n,\n");
  assert.deepEqual(comma.rows[0].values, { a: "", b: "" });
});

test("CSV：真实台账读写逐字节一致且行数正确", () => {
  const tables = [
    ["夜明珠/ledger/chapters.csv", 160],
    ["夜明珠/ledger/events.csv", 530],
    ["夜明珠/review/review_decisions.csv", 530],
    ["穷鬼的上下两千年/ledger/chapters.csv", 480],
    ["穷鬼的上下两千年/ledger/events.csv", 691],
    ["穷鬼的上下两千年/review/review_decisions.csv", 691],
  ];
  withTempDir((dir) => {
    for (const [relativePath, expectedRows] of tables) {
      const fullPath = join(ROOT, relativePath);
      const table = readCsvFields(fullPath);
      assert.equal(table.rows.length, expectedRows, `${relativePath} 行数`);
      assert.equal(table.rows.some((row) => row.extra.length > 0), false, `${relativePath} 不应有额外单元格`);
      assert.equal(
        table.rows.some((row) => Object.values(row.values).some((value) => value === null)),
        false,
        `${relativePath} 不应缺列值`,
      );
      const target = join(dir, relativePath.replaceAll("/", "_"));
      writeCsv(target, table.fields, table.rows.map((row) => row.values));
      assert.deepEqual(readFileSync(target), readFileSync(fullPath), `${relativePath} 写回不一致`);
    }
  });

  const chaptersPath = join(ROOT, "夜明珠/ledger/chapters.csv");
  assert.deepEqual(readCsvFields(chaptersPath).fields, [
    "chapter_id", "volume_id", "chapter_no", "title", "content_hash",
  ]);
  assert.equal(readCsvFields(chaptersPath).rows[0].values.chapter_id, "ch_be87d227");
  assert.doesNotThrow(() => checkHeaders(chaptersPath, chapterRowModel.fields));
  assert.throws(
    () => checkHeaders(chaptersPath, [...chapterRowModel.fields, "missing_col"]),
    /chapters\.csv 缺列：\['missing_col'\]/,
  );
});

test("配置：默认值、深合并、点号取值与错误提示", () => {
  assert.equal(DEFAULTS.paths.out, "dist");
  assert.equal(loadConfig(null), DEFAULTS);
  withTempDir((dir) => {
    const configPath = join(dir, "proof-config.json");
    writeFileSync(configPath, JSON.stringify({
      paths: { out: "custom" },
      display: { limit: 3 },
      reference: { source_hints: { 扫描: "zhuhai" } },
    }), "utf8");
    const config = loadConfig(configPath);
    assert.equal(config.paths.out, "custom");
    assert.equal(config.paths.web, "web");
    assert.equal(config.display.limit, 3);
    assert.equal(config.display.context, 10);
    assert.equal(config.scan.min_ratio, 0.85);
    assert.deepEqual(config.reference.source_hints, { 扫描: "zhuhai" });
    assert.equal(getConfigFrom(config, "scan.min_ratio"), 0.85);
    assert.equal(getConfigFrom(config, "paths.missing", "fallback"), "fallback");
    assert.equal(getConfigFrom(config, "toString", "fallback"), "fallback");

    const merged = mergeConfig({ a: { x: 1, y: 2 } }, { a: { y: 3 } });
    assert.deepEqual(merged, { a: { x: 1, y: 3 } });
    assert.throws(() => loadConfig(join(dir, "missing.json")), /配置文件不存在/);

    const badPath = join(dir, "array.json");
    writeFileSync(badPath, "[1,2]", "utf8");
    assert.throws(() => loadConfig(badPath), /配置文件必须是 JSON 对象/);
  });
});

test("路径：仓库根、输出目录约束与书目解析", () => {
  assert.equal(displayPath(join(ROOT, "dist", "data")), "dist/data");
  assert.equal(displayPath(ROOT), ".");
  assert.equal(outputDir(), OUT);
  assert.equal(outputDir("dist-test"), resolve(ROOT, "dist-test"));
  assert.throws(() => outputDir(ROOT), /输出目录不能是仓库根或它的父目录/);
  assert.throws(() => outputDir(".."), /输出目录不能是仓库根或它的父目录/);
  assert.throws(() => outputDir(WEB), /输出目录不能是站点源目录 web 的子目录或父目录/);
  assert.throws(() => outputDir("web/assets"), /输出目录不能是站点源目录 web 的子目录或父目录/);

  assert.deepEqual(
    discoverBooks().map((path) => displayPath(path)),
    ["夜明珠", "穷鬼的上下两千年"],
  );
  assert.equal(resolveBook("ye-ming-zhu"), join(ROOT, "夜明珠"));
  assert.equal(resolveBook("夜明珠"), join(ROOT, "夜明珠"));
  assert.throws(() => resolveBook("not-a-book"), /找不到唯一书籍/);
  assert.equal(dataDirFor(join(ROOT, "夜明珠")), join(OUT, "data", "ye-ming-zhu"));
});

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

test("行模型：真实三表解析无问题，异常行给出定位信息", () => {
  const chapters = loadCsvRows(join(ROOT, "夜明珠/ledger/chapters.csv"), chapterRowModel, "chapters");
  assert.equal(chapters.rows.length, 160);
  assert.deepEqual(chapters.issues, []);
  assert.equal(typeof chapters.rows[0].chapter_no, "number");

  const events = loadCsvRows(join(ROOT, "夜明珠/ledger/events.csv"), eventRowModel, "events");
  assert.equal(events.rows.length, 530);
  assert.deepEqual(events.issues, []);
  assert.ok(events.rows.some((row) => row.start_offset === null));
  assert.ok(events.rows.some((row) => typeof row.start_offset === "number"));

  const decisions = loadCsvRows(join(ROOT, "穷鬼的上下两千年/review/review_decisions.csv"), decisionRowModel, "decisions");
  assert.equal(decisions.rows.length, 691);
  assert.deepEqual(decisions.issues, []);

  withTempDir((dir) => {
    const path = join(dir, "chapters.csv");
    writeFileSync(
      path,
      "\uFEFFchapter_id,volume_id,chapter_no,title,content_hash\nch_1,vol01,abc,标题,hash,extra\n",
      "utf8",
    );
    const parsed = loadCsvRows(path, chapterRowModel, "chapters");
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].chapter_no, null);
    assert.equal(parsed.issues.length, 2);
    assert.equal(formatRowIssue(parsed.issues[0]), "chapters 第 2 行：存在多余的单元格");
    assert.equal(formatRowIssue(parsed.issues[1]), "chapters 第 2 行 chapter_no：必须是整数，实际为 'abc'");

    const missingPath = join(dir, "missing.csv");
    writeFileSync(missingPath, "chapter_id,volume_id\nch_1,vol01\n", "utf8");
    const missing = loadCsvRows(missingPath, chapterRowModel, "chapters");
    assert.equal(missing.rows.length, 0);
    assert.equal(missing.issues.length, 3);
    assert.equal(missing.issues[0].message, "缺少列");
    assert.equal(missing.issues[0].field, "chapter_no");
  });
});

test("产物基线：当前 dist/data 与 baseline/artifacts.json 一致", { skip: !HAS_DIST && "缺少 dist/data" }, () => {
  assert.ok(existsSync(BASELINE_PATH), "缺少 baseline/artifacts.json");
  const baseline = readJson(BASELINE_PATH);
  const current = captureSnapshot(OUT);
  assert.deepEqual(compareSnapshots(baseline, current), []);
  assert.equal(current.schema_version, 1);
  assert.equal(current.books["ye-ming-zhu"].counts.events, 530);
  assert.equal(current.books["qiong-gui"].counts.events, 691);
  assert.equal(current.books["ye-ming-zhu"].digests.locations.length, 64);
  assert.equal(current.books["qiong-gui"].digests.texts.length, 64);

  const tampered = structuredClone(current);
  tampered.books["ye-ming-zhu"].digests.locations = "0".repeat(64);
  const diffs = compareSnapshots(current, tampered);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].path, "books.ye-ming-zhu.digests.locations");
});

test("哈希：sha256 与已知向量一致", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256Hex("中文"), sha256Hex(Buffer.from("中文", "utf8")));
});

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

  withTempDir((dir) => {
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
    void dir;
  });
});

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

test("正文解析与定位：增补平面字符按码点计偏移与长度", () => {
  const book = {
    slug: "t", title: "测试", author: "某", visibility: "private", volume_mode: "auto",
    sources: { main_text: "t.txt", chapters_csv: "c.csv", events_csv: "e.csv", review_csv: "r.csv" },
  };
  const { volumes, chapters } = parseMainText(book, "第一章：开始\n　　他说：𠀀好。\n第二段😀继续。\n");
  assert.equal(volumes.length, 1);
  assert.equal(volumes[0].id, "vol01");
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].id, "ch001");
  assert.equal(chapters[0].character_count, 15);
  assert.deepEqual(
    chapters[0].paragraphs.map((paragraph) => [paragraph.pid, paragraph.text, codePointLength(paragraph.text)]),
    [
      ["ch001-p001", "　　他说：𠀀好。", 8],
      ["ch001-p002", "第二段😀继续。", 7],
    ],
  );
  assert.deepEqual(lineGaps(chapters[0]), []);
  assert.deepEqual(splitSegments(" 甲 ⏎ 乙 ⏎⏎ "), ["甲", "乙"]);

  // 构造一条锚点比改动更宽的事件：收窄后 span 必须按码点落位
  const labels = labelsOf(loadCategoryMap());
  const decision = { status: "approved", priority: "normal", execution_status: "applied" };
  const makeRow = (overrides) => ({
    event_id: "ev1", chapter_id: "ch001", paragraph_id: "ch001-p001",
    category: "word_correction", subcategory: "wrong_character", tags: "",
    action: "replace", before_text: "这句话𠀀有点长", after_text: "这句话𠀀短",
    description: "", reason: "", anchor_text: "𠀀前这句话𠀀有点长",
    start_offset: "2", end_offset: "11", occurrence: "",
    reference_text: "", reference_source: "", reference_note: "",
    reference_status: "none", rule_source: "", risk_level: "", visibility: "",
    target_platform: "", change_origin: "",
    ...overrides,
  });
  const chapter = {
    id: "ch001", title: "第一章", volume_id: "vol01", source_line: 1, events: [], character_count: 0,
    paragraphs: [{ pid: "ch001-p001", text: "　　𠀀前这句话𠀀有点长。", source_line: 2 }],
  };
  const chapterById = new Map([["ch001", chapter]]);
  const issues = [];
  const addIssue = (event, field, reason) => issues.push({ eid: event.eid, field, reason });

  const event = makeEvent(makeRow({}), decision, labels);
  const unassigned = placeEvents([event], chapterById, addIssue);
  assert.deepEqual(unassigned, []);
  assert.equal(event.location.status, "located");
  assert.deepEqual(event.location.span, [4, 11]);
  assert.equal(event.location.occurrence, 1);
  assert.deepEqual(issues, []);

  // 纯删字：删除点与 occurrence 也按码点
  const deletionEvent = makeEvent(
    makeRow({
      event_id: "ev2", before_text: "𠀀", after_text: "", anchor_text: "𠀀",
      start_offset: "1", end_offset: "2",
    }),
    decision,
    labels,
  );
  const deletionChapter = {
    id: "ch001", title: "第一章", volume_id: "vol01", source_line: 1, events: [], character_count: 0,
    paragraphs: [{ pid: "ch001-p001", text: "前𠀀后", source_line: 2 }],
  };
  placeEvents([deletionEvent], new Map([["ch001", deletionChapter]]), addIssue);
  assert.equal(deletionEvent.location.status, "located");
  assert.deepEqual(deletionEvent.location.deletion, { at: 1, text: "𠀀" });
  assert.deepEqual(deletionEvent.location.span, [1, 2]);

  // 跨章事件转 revised；同段重叠事件生成冲突分组
  const revised = makeEvent(
    makeRow({ event_id: "ev3", chapter_id: "ch999", change_origin: "author_revision" }),
    decision,
    labels,
  );
  const overlapA = makeEvent(makeRow({ event_id: "evA" }), decision, labels);
  const overlapB = makeEvent(
    makeRow({ event_id: "evB", anchor_text: "这句话𠀀有点长", start_offset: "4", end_offset: "11" }),
    decision,
    labels,
  );
  const conflictChapter = {
    id: "ch001", title: "第一章", volume_id: "vol01", source_line: 1, events: [], character_count: 0,
    paragraphs: [{ pid: "ch001-p001", text: "　　𠀀前这句话𠀀有点长。", source_line: 2 }],
  };
  const remaining = placeEvents([revised, overlapA, overlapB], new Map([["ch001", conflictChapter]]), addIssue);
  assert.deepEqual(remaining.map((item) => item.eid), ["ev3"]);
  assert.equal(revised.location.status, "revised");
  markConflicts([overlapA, overlapB], addIssue);
  assert.equal(overlapA.conflict.id, overlapB.conflict.id);
  assert.equal(overlapA.conflict.id, `conflict-${canonicalHash(["evA", "evB"]).slice(0, 10)}`);
  assert.deepEqual(overlapA.conflict.related_event_ids, ["evB"]);
  assert.deepEqual(overlapB.conflict.related_event_ids, ["evA"]);
});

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

  assert.equal(base85Encode(Buffer.from([0, 0, 0, 0])).length, 5);
  assert.equal(base85Encode(Buffer.from([1, 2, 3])).length, 5);
});

test("校验层：三表与统一产物校验在真实仓库通过", { skip: !HAS_DIST && "缺少 dist/data" }, () => {
  assert.deepEqual(checkRegistry(), []);
  assert.deepEqual(checkTablesBook(join(ROOT, "夜明珠")), []);
  assert.deepEqual(checkTablesBook(join(ROOT, "穷鬼的上下两千年")), []);
  for (const slug of ["ye-ming-zhu", "qiong-gui"]) {
    const bookDir = discoverBooks().find((dir) => readJson(join(dir, "book.json")).slug === slug);
    assert.ok(bookDir, slug);
    const result = validateBook(bookDir);
    assert.deepEqual(result.errors, [], slug);
    assert.equal(result.expected.events, slug === "ye-ming-zhu" ? 530 : 691);
    assert.ok(result.metrics.index_bytes > 0 && result.metrics.index_gzip_bytes > 0, slug);
    assert.ok(Array.isArray(result.warnings), slug);
  }
  const manifest = readJson(join(DATA_ROOT, "qiong-gui/manifest.json"));
  assert.equal(manifest.build_version, buildFingerprint());
});

test("TS 引擎：单书构建产物与回归基线逐项一致（无封面，不依赖外部工具）", async () => {
  assert.ok(existsSync(BASELINE_PATH), "缺少 baseline/artifacts.json");
  const baseline = readJson(BASELINE_PATH);
  await withTempDirAsync(async (dir) => {
    assert.equal(await assembleMain(["夜明珠", "--out", dir]), 0);
    const snapshot = captureSnapshot(dir);
    assert.deepEqual(snapshot.books["ye-ming-zhu"], baseline.books["ye-ming-zhu"]);
  });
});
