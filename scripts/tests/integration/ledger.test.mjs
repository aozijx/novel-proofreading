// 真实台账：CSV 逐字节写回、表头检查与三表行模型（读取仓库里的真实 CSV）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkHeaders, readCsvFields, writeCsv } from "../../../src/engine/io/csv.ts";
import {
  chapterRowModel,
  decisionRowModel,
  eventRowModel,
  parseTableRows,
} from "../../../src/engine/ledger/rows.ts";
import { ROOT, withTempDir } from "../helpers.mjs";

test("CSV：真实台账读写逐字节一致且行数正确", () => {
  const tables = [
    ["夜明珠/ledger/chapters.csv", 160],
    ["夜明珠/ledger/events.csv", 694],
    ["夜明珠/review/review_decisions.csv", 694],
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

test("行模型：真实三表解析无问题", () => {
  const chapters = parseTableRows(readCsvFields(join(ROOT, "夜明珠/ledger/chapters.csv")), chapterRowModel, "chapters");
  assert.equal(chapters.rows.length, 160);
  assert.deepEqual(chapters.issues, []);
  assert.equal(typeof chapters.rows[0].chapter_no, "number");

  const events = parseTableRows(readCsvFields(join(ROOT, "夜明珠/ledger/events.csv")), eventRowModel, "events");
  assert.equal(events.rows.length, 694);
  assert.deepEqual(events.issues, []);
  assert.ok(events.rows.some((row) => row.start_offset === null));
  assert.ok(events.rows.some((row) => typeof row.start_offset === "number"));

  const decisions = parseTableRows(readCsvFields(join(ROOT, "穷鬼的上下两千年/review/review_decisions.csv")), decisionRowModel, "decisions");
  assert.equal(decisions.rows.length, 691);
  assert.deepEqual(decisions.issues, []);
});
