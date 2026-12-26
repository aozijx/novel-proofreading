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
import { compareCodePoints, codePointLength, codePointSlice, splitLines } from "../src/engine/shared/unicode.ts";
import { isOpener, trimPunct, trimSpace } from "../src/engine/shared/textunits.ts";
import {
  chapterRowModel,
  decisionRowModel,
  eventRowModel,
  formatRowIssue,
  loadCsvRows,
} from "../src/engine/schemas/rows.ts";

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
