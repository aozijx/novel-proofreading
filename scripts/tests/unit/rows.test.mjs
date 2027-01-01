// 行模型：异常行与缺列给出定位信息（纯逻辑，不读真实台账）
import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chapterRowModel, formatRowIssue, parseTableRows } from "../../../src/engine/ledger/rows.ts";
import { readCsvFields } from "../../../src/engine/io/csv.ts";
import { withTempDir } from "../helpers.mjs";

test("行模型：异常行与缺列给出定位信息", () => {
  withTempDir((dir) => {
    const path = join(dir, "chapters.csv");
    writeFileSync(
      path,
      "\uFEFFchapter_id,volume_id,chapter_no,title,content_hash\nch_1,vol01,abc,标题,hash,extra\n",
      "utf8",
    );
    const parsed = parseTableRows(readCsvFields(path), chapterRowModel, "chapters");
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].chapter_no, null);
    assert.equal(parsed.issues.length, 2);
    assert.equal(formatRowIssue(parsed.issues[0]), "chapters 第 2 行：存在多余的单元格");
    assert.equal(formatRowIssue(parsed.issues[1]), "chapters 第 2 行 chapter_no：必须是整数，实际为 'abc'");

    const missingPath = join(dir, "missing.csv");
    writeFileSync(missingPath, "chapter_id,volume_id\nch_1,vol01\n", "utf8");
    const missing = parseTableRows(readCsvFields(missingPath), chapterRowModel, "chapters");
    assert.equal(missing.rows.length, 0);
    assert.equal(missing.issues.length, 3);
    assert.equal(missing.issues[0].message, "缺少列");
    assert.equal(missing.issues[0].field, "chapter_no");
  });
});
