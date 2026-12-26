// 配置默认值、合并、取值与书目配置正则
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS, getConfigFrom, loadConfig, mergeConfig } from "../../../src/engine/shared/config.ts";
import { compileConfigMatch, compileConfigPattern } from "../../../src/engine/shared/regex.ts";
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

test("配置正则：行首内联标志翻译、match 语义与错误提示", () => {
  assert.equal(compileConfigPattern("^第[一二三四五六七八九十]+部(?:$|[　 ])").test("第一部　风起"), true);

  const caseInsensitive = compileConfigPattern("(?i)abc");
  assert.equal(caseInsensitive.test("ABC"), true);
  assert.equal(compileConfigPattern("(?i)abc", "i").test("AbC"), true, "重复标志应去重");

  const match = compileConfigMatch("(?i)abc");
  assert.equal(match.test("ABCdef"), true, "行首内联标志在 match 语义下仍生效");
  assert.equal(match.test("xabc"), false, "match 只匹配字符串开头");
  assert.equal(compileConfigMatch("(?m)^第二部$").test("第二部"), true);
  assert.equal(compileConfigMatch("^第[一二]+部").test("第一部　风起"), true);
  assert.equal(compileConfigMatch("^第[一二]+部(?:$|[　 ])").test("第一部曲"), false);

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
