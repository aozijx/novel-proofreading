// 配置默认值、合并、取值与书目配置正则
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS, getConfigFrom, loadConfig, mergeConfig } from "../../../src/engine/common/config.ts";
import { compileConfigMatch, compileConfigPattern } from "../../../src/engine/common/regex.ts";
import { ROOT, withTempDir } from "../helpers.mjs";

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

test("配置：字段类型、范围与未知键校验", () => {
  withTempDir((dir) => {
    const write = (name, value) => {
      const path = join(dir, name);
      writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value), "utf8");
      return path;
    };
    assert.throws(() => loadConfig(write("bad.json", "{oops")), /配置文件不是合法 JSON/);
    assert.throws(() => loadConfig(write("top.json", { extra: 1 })), /extra：未知配置项/);
    assert.throws(() => loadConfig(write("unknown.json", { scan: { min_ratios: 0.9 } })), /scan\.min_ratios：未知配置项/);
    assert.throws(() => loadConfig(write("section.json", { scan: 5 })), /scan：应为对象/);

    const invalid = write("invalid.json", {
      paths: { web: "", out: 1 },
      scan: { min_ratio: 1.5, min_ratio_fill: "0.9" },
      display: { context: -1, limit: 1.5 },
      hygiene: { skip_dirs: ["ok", 2] },
      reference: { source_hints: { ok: "x", bad: "" } },
    });
    assert.throws(
      () => loadConfig(invalid),
      (error) => {
        assert.match(error.message, /配置无效/);
        assert.match(error.message, /paths\.web：应为非空字符串/);
        assert.match(error.message, /paths\.out：应为非空字符串/);
        assert.match(error.message, /scan\.min_ratio：应为 0 到 1 之间的数字/);
        assert.match(error.message, /scan\.min_ratio_fill：应为 0 到 1 之间的数字/);
        assert.match(error.message, /display\.context：应为非负整数/);
        assert.match(error.message, /display\.limit：应为非负整数/);
        assert.match(error.message, /hygiene\.skip_dirs：应为非空字符串数组/);
        assert.match(error.message, /reference\.source_hints\.bad：应为非空字符串/);
        return true;
      },
    );

    const boundary = loadConfig(write("boundary.json", {
      scan: { min_ratio: 0, min_ratio_fill: 1 },
      display: { context: 0, limit: 0 },
      hygiene: { skip_dirs: [] },
      reference: { source_hints: {} },
    }));
    assert.equal(boundary.scan.min_ratio, 0);
    assert.equal(boundary.scan.min_ratio_fill, 1);
    assert.equal(boundary.display.context, 0);
    assert.equal(boundary.display.limit, 0);
    assert.deepEqual(boundary.hygiene.skip_dirs, []);
    assert.deepEqual(boundary.reference.source_hints, {});
    assert.equal(DEFAULTS.paths.out, "dist");
  });
});

test("配置：storage 节与环境变量覆盖", () => {
  assert.equal(DEFAULTS.storage.backend, "csv");
  withTempDir((dir) => {
    const path = join(dir, "storage.json");
    writeFileSync(path, JSON.stringify({ storage: { backend: "jsonl" } }), "utf8");
    assert.equal(loadConfig(path).storage.backend, "jsonl");

    const bad = join(dir, "bad-storage.json");
    writeFileSync(bad, JSON.stringify({ storage: { backend: "" } }), "utf8");
    assert.throws(() => loadConfig(bad), /storage\.backend：应为非空字符串/);
    writeFileSync(bad, JSON.stringify({ storage: { extra: 1 } }), "utf8");
    assert.throws(() => loadConfig(bad), /storage\.extra：未知配置项/);

    const previous = process.env.PROOF_STORAGE_BACKEND;
    process.env.PROOF_STORAGE_BACKEND = "db";
    try {
      assert.equal(loadConfig(path).storage.backend, "db");
      assert.equal(loadConfig(null).storage.backend, "db");
      process.env.PROOF_STORAGE_BACKEND = "";
      assert.throws(() => loadConfig(null), /storage\.backend：应为非空字符串/);
    } finally {
      if (previous === undefined) delete process.env.PROOF_STORAGE_BACKEND;
      else process.env.PROOF_STORAGE_BACKEND = previous;
    }
  });
});

test("配置正则：JS 语法、match 语义与错误提示", () => {
  assert.equal(compileConfigPattern("^第[一二三四五六七八九十]+部(?:$|[　 ])").test("第一部　风起"), true);
  assert.equal(compileConfigPattern("[Aa]bc").test("Abc"), true);

  const match = compileConfigMatch("abc");
  assert.equal(match.test("abcdef"), true);
  assert.equal(match.test("xabc"), false, "match 只匹配字符串开头");
  assert.equal(compileConfigMatch("^第[一二]+部").test("第一部　风起"), true);
  assert.equal(compileConfigMatch("^第[一二]+部(?:$|[　 ])").test("第一部曲"), false);

  assert.throws(() => compileConfigPattern("(?i)abc"), /不支持内联标志/);
  assert.throws(() => compileConfigMatch("(?m)^第二部$"), /不支持内联标志/);
  assert.throws(() => compileConfigPattern("(?x)abc"), /不支持内联标志/);
  assert.throws(() => compileConfigPattern("("), /配置正则无法编译/);
  assert.throws(() => compileConfigMatch("(?P<name>abc)"), /配置正则无法编译/);
});

test("配置正则：两本书的 book.json 模式均可编译并命中真实标题", () => {
  const yeming = JSON.parse(readFileSync(join(ROOT, "夜明珠/book.json"), "utf8"));
  assert.ok(yeming.volume_pattern);
  const volumeRe = compileConfigMatch(yeming.volume_pattern);
  assert.equal(volumeRe.test("第一部"), true);
  assert.equal(volumeRe.test("第一部　风起"), true);
  assert.equal(volumeRe.test("第一部曲"), false);

  const qiong = JSON.parse(readFileSync(join(ROOT, "穷鬼的上下两千年/book.json"), "utf8"));
  assert.ok(qiong.extra_chapter_pattern);
  const extraRe = compileConfigPattern(qiong.extra_chapter_pattern);
  assert.equal(extraRe.test("实体书要开售啦"), true);
  assert.equal(extraRe.test("实体书要开售啦！"), true);
  assert.equal(extraRe.test("番外：实体书要开售啦"), false);
});
