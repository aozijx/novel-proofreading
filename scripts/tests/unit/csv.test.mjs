// CSV 解析边界与固定样本逐字节写回
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCsv, readCsvFields, recordsToTable, writeCsv } from "../../../src/engine/io/csv.ts";
import { readFixtureJson, withTempDir } from "../helpers.mjs";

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

test("CSV：固定样本（BOM、引号、逗号、换行、空值）读写逐字节一致", () => {
  const sample = readFixtureJson("csv-writeback.json");
  withTempDir((dir) => {
    const source = join(dir, "sample.csv");
    writeFileSync(source, sample.raw, "utf8");

    const table = readCsvFields(source);
    assert.deepEqual(table.fields, sample.fields);
    assert.deepEqual(table.rows.map((row) => row.values), sample.rows);
    assert.equal(table.rows.some((row) => row.extra.length > 0), false, "样本不应有额外单元格");

    const target = join(dir, "rewritten.csv");
    writeCsv(target, table.fields, table.rows.map((row) => row.values));
    assert.equal(readFileSync(target, "utf8"), sample.raw, "写回应与原样本逐字节一致");
  });
});
