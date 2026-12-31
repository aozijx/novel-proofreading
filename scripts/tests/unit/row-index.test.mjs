// 行索引：按主键取行与行号、按分组列取行；重复主键取首条，空列与未知键落空
import test from "node:test";
import assert from "node:assert/strict";
import { indexRows } from "../../../src/engine/ledger/row-index.ts";

test("行索引：主键取行与行号，重复主键取首次出现，未知主键落空", () => {
  const rows = [
    { event_id: "ev_1", chapter_id: "ch_a" },
    { event_id: "ev_2", chapter_id: "ch_a" },
    { event_id: "ev_1", chapter_id: "ch_b" },
  ];
  const index = indexRows(rows, { id: "event_id", group: "chapter_id" });

  assert.equal(index.rows, rows);
  assert.equal(index.indexOf("ev_2"), 1);
  assert.equal(index.find("ev_2"), rows[1]);
  assert.equal(index.indexOf("ev_1"), 0);
  assert.equal(index.find("ev_1"), rows[0]);
  assert.equal(index.indexOf("ev_missing"), -1);
  assert.equal(index.find("ev_missing"), undefined);
});

test("行索引：分组取行保持表内顺序，空值与未知分组落空", () => {
  const rows = [
    { event_id: "ev_1", chapter_id: "ch_a" },
    { event_id: "ev_2", chapter_id: "ch_b" },
    { event_id: "ev_3", chapter_id: "ch_a" },
    { event_id: "ev_4", chapter_id: null },
  ];
  const index = indexRows(rows, { id: "event_id", group: "chapter_id" });

  assert.deepEqual(index.group("ch_a"), [rows[0], rows[2]]);
  assert.deepEqual(index.group("ch_b"), [rows[1]]);
  assert.deepEqual(index.group(""), [rows[3]]);
  assert.deepEqual(index.group("ch_missing"), []);
});

test("行索引：缺主键列或未配置分组列时按空串建索引", () => {
  const rows = [{ event_id: "ev_1" }, { event_id: "ev_2" }];
  const index = indexRows(rows, { id: "event_id" });

  assert.equal(index.find("ev_1"), rows[0]);
  assert.equal(index.indexOf("ev_2"), 1);
  assert.deepEqual(index.group("ev_1"), []);

  const missingColumn = indexRows([{ other: "x" }], { id: "event_id" });
  assert.equal(missingColumn.indexOf(""), 0);
  assert.equal(missingColumn.find("ev_1"), undefined);
});
