// export 命令集成测试：按需导出待复核清单，列固定为 eid/章节/问题/说明
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { main as exportMain } from "../../../src/engine/cli/export.ts";
import { csvText } from "../../../src/engine/io/csv.ts";
import { withTempDir } from "../helpers.mjs";

test("export：导出待复核清单到指定文件", () => {
  withTempDir((dir) => {
    const out = join(dir, "issues.csv");
    const logs = [];
    const original = console.log;
    console.log = (...args) => logs.push(args.join(" "));
    try {
      assert.equal(exportMain(["夜明珠", "-o", out]), 0);
    } finally {
      console.log = original;
    }
    const text = readFileSync(out, "utf8");
    assert.equal(text, csvText(["eid", "章节", "问题", "说明"], []));
    assert.ok(logs.some((line) => line.startsWith("[待复核] 夜明珠：")));
    assert.ok(logs.some((line) => line.startsWith("[导出] ")));
  });
});
