// 命令行：参数错误统一为 UsageError，入口按 0 通过 / 1 失败 / 2 用法错误设置退出码
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { UsageError } from "../../../src/engine/ops/args.ts";
import * as build from "../../../src/engine/cli/build.ts";
import * as products from "../../../src/engine/cli/products.ts";
import * as hygiene from "../../../src/engine/cli/hygiene.ts";
import * as tables from "../../../src/engine/cli/tables.ts";
import * as scan from "../../../src/engine/cli/scan.ts";
import * as event from "../../../src/engine/ops/event.ts";
import * as baseline from "../../../src/engine/cli/baseline.ts";
import * as importPatch from "../../../src/engine/cli/import-patch.ts";
import * as exportCommand from "../../../src/engine/cli/export.ts";
import { ROOT } from "../helpers.mjs";

test("命令行：参数解析错误统一为 UsageError", async () => {
  assert.throws(() => hygiene.main(["--bad"]), UsageError);
  assert.throws(() => hygiene.main(["extra"]), UsageError);
  assert.throws(() => tables.main(["--out", "x"]), UsageError);
  assert.throws(() => scan.main(["夜明珠"]), UsageError);
  assert.throws(() => event.main(["id"]), UsageError);
  assert.throws(() => event.main(["id", "夜明珠", "--span", "12-14"]), UsageError);
  assert.throws(() => event.main(["add", "夜明珠", "--json", "{bad"]), UsageError);
  assert.throws(() => event.main(["add", "夜明珠", "--json", "[]"]), UsageError);
  assert.throws(() => event.main(["add", "夜明珠", "--json", "{}", "--status", "bad"]), UsageError);
  assert.throws(() => baseline.main(["verify", "--bad"]), UsageError);
  assert.throws(() => baseline.main(["capture", "--out"]), UsageError);
  await assert.rejects(() => build.main(["--bad"]), UsageError);
  await assert.rejects(() => build.main(["--chapter", "ch_x"]), UsageError);
  await assert.rejects(() => build.main(["夜明珠", "--changed", "--chapter", "ch_x"]), UsageError);
  await assert.rejects(() => build.main(["夜明珠", "--chapter", " , "]), UsageError);
  await assert.rejects(() => products.main(["--bad"]), UsageError);
  await assert.rejects(() => products.main(["a", "b"]), UsageError);
  await assert.rejects(() => importPatch.main(["--bad"]), UsageError);
  assert.throws(() => exportCommand.main(["--bad"]), UsageError);
  assert.throws(() => exportCommand.main([]), UsageError);
  assert.throws(() => exportCommand.main(["a", "b"]), UsageError);
});

test("命令行：入口退出码与 stderr 约定", () => {
  const run = (script, args) => spawnSync(process.execPath, [join(ROOT, script), ...args], { encoding: "utf8" });
  const badBuild = run("src/engine/cli/main.ts", ["build", "--bad"]);
  assert.equal(badBuild.status, 2);
  assert.match(badBuild.stderr, /未知参数：--bad/);

  const help = run("src/engine/cli/main.ts", ["build", "--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /用法：/);

  const badBaseline = run("src/engine/cli/baseline.ts", ["verify", "--bad"]);
  assert.equal(badBaseline.status, 2);
  assert.match(badBaseline.stderr, /未知参数：--bad/);
});
