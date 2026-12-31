// 契约与边界测试：真实产物 + 运行时解析 + 设置模型 + 请求闸门 + 按需加载
// 零额外依赖：用 Vite 的 SSR 模块加载直接跑 web/ 下的 TypeScript 模块
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { changeCore } from "../../contracts/edit.ts";
import { EDIT_API_SEGMENT, editApiBasePath, normalizeSiteBase, siteBasePath } from "../../contracts/api.ts";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const webRoot = join(root, "web");
const dataRoot = join(root, "dist", "data");
const NEED_DIST = { skip: !existsSync(join(dataRoot, "books.json")) && "缺少 dist/data：请先执行 npm run build 或 npm run build:data" };

const server = await createServer({
  configFile: false,
  root: webRoot,
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
after(() => server.close());

const validate = await server.ssrLoadModule("/core/validate.ts");
const config = await server.ssrLoadModule("/shared/reader-config.ts");
const settingsModel = await server.ssrLoadModule("/views/reader/settings-model.ts");
const { createRequestGate } = await server.ssrLoadModule("/core/request-gate.ts");
const { createDataClient } = await server.ssrLoadModule("/core/data-client.ts");
const { groupEventsByCategory, isLocated } = await server.ssrLoadModule("/core/event-model.ts");
const { errorCopy } = await server.ssrLoadModule("/shared/errors.ts");
const { locateChapter } = await server.ssrLoadModule("/core/book-model.ts");
const { loadWorkspaceRoute } = await server.ssrLoadModule("/app/loader.ts");
const { parseRoute, bookHash, chapterHash, unassignedHash } = await server.ssrLoadModule("/app/router.ts");
const editModel = await server.ssrLoadModule("/core/edit/edit-model.ts");
const { parseCategoryVocabulary } = await server.ssrLoadModule("/core/validate/vocabulary.ts");
const { detectCapabilities, normalizeCapabilities } = await server.ssrLoadModule("/core/edit/capabilities.ts");
const { mergePatch, patchKey } = await server.ssrLoadModule("/core/edit/patch-store.ts");
const { offlineCategoryVocabulary, createParagraphPatch, patchFileJson } = await server.ssrLoadModule("/core/edit/patch-backend.ts");
const { deriveDisplayHunks } = await server.ssrLoadModule("/shared/change-hunks.ts");

function rawEvent(overrides = {}) {
  return {
    eid: "ev_test",
    source: { row: 2, chapter: "第一章" },
    location: { volume_id: "v1", status: "located", chapter_id: "ch1", pid: "p1", span: [0, 2], anchor: null },
    problem: {
      category: { primary: "字词纠错", secondary: "错别字" },
      description: "说明",
      basis: "no_source",
      rule_source: null,
      reference: null,
    },
    change: { action: "replace", before: "甲", after: "乙" },
    review: { status: "approved", priority: "normal" },
    execution: { status: "applied" },
    compliance: null,
    conflict: null,
    reference_source_id: null,
    reference_text: null,
    ...overrides,
  };
}

function rawChapterData(overrides = {}) {
  return {
    chapter: {
      id: "ch1",
      title: "第一章",
      volume_id: "v1",
      source_line: 1,
      paragraph_count: 1,
      line_gaps: [],
    },
    events: [rawEvent()],
    ...overrides,
  };
}

function rawStats(overrides = {}) {
  return {
    events: 1,
    chapters: 1,
    volumes: 1,
    located: 1,
    unresolved: 0,
    chapter_only: 0,
    revised: 0,
    unassigned: 0,
    conflicts: 0,
    needs_review: 0,
    sensitive: 0,
    by_review_status: { approved: 1 },
    by_execution_status: { applied: 1 },
    ...overrides,
  };
}

function rawIndex(overrides = {}) {
  return {
    schema_version: "3.2.0",
    content_version: "c1",
    data_version: "v1",
    book: { slug: "b", title: "书", author: "人", visibility: "public", cover_text: "书" },
    reference_sources: {},
    volumes: [],
    stats: rawStats(),
    unassigned_events: [],
    ...overrides,
  };
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    clear: () => data.clear(),
  };
}

function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(run)
    .finally(() => {
      globalThis.fetch = original;
    });
}

test("真实产物：书目、索引、卷章与正文分片全部通过运行时校验", NEED_DIST, () => {
  assert.ok(existsSync(dataRoot), "缺少 dist/data：请先执行 npm run build 或 npm run build:data");
  const catalog = validate.parseCatalog(JSON.parse(readFileSync(join(dataRoot, "books.json"), "utf8")));
  assert.ok(catalog.books.length >= 2, "至少应有两本书");

  const eventSchema = JSON.parse(readFileSync(join(root, "src", "engine", "validate", "schemas", "event.schema.json"), "utf8"));
  const requiredEventKeys = eventSchema.required;
  const requiredLocationKeys = eventSchema.$defs.location.required;
  const kinds = new Map();

  const inspectEvent = (event) => {
    for (const key of requiredEventKeys) assert.ok(key in event, `事件缺少 schema 必需字段 ${key}`);
    for (const key of requiredLocationKeys) assert.ok(key in event.location, `定位缺少 schema 必需字段 ${key}`);
    const location = event.location;
    kinds.set(location.kind, (kinds.get(location.kind) || 0) + 1);
    if (location.kind === "single") {
      assert.equal(location.parts.length, 0);
      assert.equal(location.deletion, null);
    } else if (location.kind === "multi") {
      assert.ok(location.parts.length >= 2, "跨段定位至少两段");
      assert.equal(location.deletion, null);
      assert.ok(isLocated(event));
    } else if (location.kind === "deletion") {
      assert.equal(location.parts.length, 0);
      assert.ok(location.deletion.at >= 0);
    } else if (location.kind === "chapter_only") {
      assert.equal(location.pid, null);
      assert.equal(location.span, null);
      assert.ok(location.chapter_id);
      assert.equal(isLocated(event), false);
    }
  };

  for (const book of catalog.books) {
    const bookDir = join(dataRoot, book.slug);
    const index = validate.parseIndex(JSON.parse(readFileSync(join(bookDir, "index.json"), "utf8")));
    let total = index.unassigned_events.length;
    for (const event of index.unassigned_events) inspectEvent(event);
    for (const volume of index.volumes) {
      for (const ref of volume.chapters) {
        const chapterData = validate.parseChapterData(JSON.parse(readFileSync(join(bookDir, ref.file), "utf8")));
        assert.equal(chapterData.chapter.id, ref.id);
        assert.equal(chapterData.events.length, ref.event_count, `${ref.id} 事件数与索引不一致`);
        total += chapterData.events.length;
        for (const event of chapterData.events) inspectEvent(event);
        if (ref.text_file) {
          const text = validate.parseTextPayload(JSON.parse(readFileSync(join(bookDir, ref.text_file), "utf8")));
          assert.equal(text.chapter_id, ref.id);
        }
      }
    }
    assert.equal(total, index.stats.events, `${book.slug} 事件总数与统计不一致`);
  }

  for (const kind of ["single", "multi", "deletion", "chapter_only", "unassigned"]) {
    assert.ok((kinds.get(kind) || 0) > 0, `真实产物应覆盖定位形态 ${kind}`);
  }
});

test("定位边界：单段、跨段、删除点、章级、未定位、未分章、改稿后各自成形", () => {
  const base = { chapter_id: "ch1", pid: "p1", span: [0, 2], anchor: null, volume_id: "v1" };
  const single = validate.parseEvent(rawEvent({ location: { ...base, status: "located" } }), "e").location;
  assert.equal(single.kind, "single");
  assert.equal(single.relocated, false);
  assert.deepEqual(single.parts, []);

  const multi = validate.parseEvent(rawEvent({
    location: { ...base, status: "located", parts: [{ pid: "p1", span: [0, 2] }, { pid: "p2", span: [0, 3] }] },
  }), "e").location;
  assert.equal(multi.kind, "multi");
  assert.equal(multi.parts.length, 2);

  const deletion = validate.parseEvent(rawEvent({
    location: { ...base, status: "located", deletion: { at: 1, text: "删" } },
  }), "e").location;
  assert.equal(deletion.kind, "deletion");
  assert.equal(deletion.deletion.at, 1);

  const chapterOnly = validate.parseEvent(rawEvent({
    location: { volume_id: "v1", status: "chapter_only", chapter_id: "ch1", pid: null, span: null, anchor: null },
  }), "e").location;
  assert.equal(chapterOnly.kind, "chapter_only");
  assert.equal(chapterOnly.chapter_id, "ch1");

  const unassigned = validate.parseEvent(rawEvent({
    location: { volume_id: "", status: "unassigned", chapter_id: null, pid: null, span: null, anchor: null },
  }), "e").location;
  assert.equal(unassigned.kind, "unassigned");

  const revised = validate.parseEvent(rawEvent({
    location: { volume_id: "v1", status: "revised", chapter_id: null, pid: null, span: null, anchor: null },
  }), "e").location;
  assert.equal(revised.kind, "revised");

  const contradictory = validate.parseEvent(rawEvent({
    location: { volume_id: "v1", status: "located", chapter_id: "ch1", pid: null, span: [0, 2], anchor: null },
  }), "e").location;
  assert.equal(contradictory.kind, "unresolved");
  assert.equal(contradictory.status, "unresolved");
});

test("缺省字段与错误类型解析", () => {
  const normalized = validate.parseEvent(rawEvent({
    location: { volume_id: "v1", status: "located", chapter_id: "ch1", pid: "p1", span: [0, 2], anchor: null },
    change: { action: "replace", before: "甲", after: "乙" },
    problem: {
      category: { primary: "字词纠错", secondary: "错别字" },
      description: "说明",
      basis: "no_source",
      rule_source: null,
      reference: null,
    },
  }), "e");
  assert.equal(normalized.source.chapter, "第一章");
  assert.deepEqual(normalized.problem.tags, []);
  assert.equal(normalized.change.origin, "proofread");
  assert.equal(normalized.location.relocated, false);
  assert.equal(normalized.location.occurrence, null);
  assert.deepEqual(normalized.location.parts, []);
  assert.equal(normalized.location.deletion, null);

  assert.throws(() => validate.parseEvent(rawEvent({ eid: 1 }), "e"), /e\.eid/);
  assert.throws(() => validate.parseEvent(rawEvent({ problem: { ...rawEvent().problem, tags: "x" } }), "e"), /e\.problem\.tags/);
  assert.throws(() => validate.parseEvent(rawEvent({ location: { ...rawEvent().location, status: "unknown" } }), "e"), /e\.location\.status/);
  assert.throws(() => validate.parseEvent(rawEvent({ location: { ...rawEvent().location, volume_id: undefined } }), "e"), /e\.location\.volume_id/);
  assert.throws(() => validate.parseEvent(rawEvent({ compliance: undefined }), "e"), /e\.compliance/);
  assert.throws(() => validate.parseEvent(rawEvent({
    location: { ...rawEvent().location, parts: [{ pid: "p1", span: [0, 1] }] },
  }), "e"), /parts.*至少需要 2 段/);

  const chapterInfo = { id: "ch1", title: "第一章", volume_id: "v1", source_line: 1, paragraph_count: 0, line_gaps: [] };
  const bareChapter = validate.parseChapterData({ chapter: chapterInfo, events: [] }, "ch");
  assert.deepEqual(bareChapter.events, []);
  assert.equal(bareChapter.text, null);
  assert.throws(() => validate.parseChapterData({ chapter: chapterInfo }, "ch"), /ch\.events/);
  assert.throws(() => validate.parseVolume({
    id: "v1",
    title: "卷一",
    chapter_count: 1,
    event_count: 0,
    chapters: [{ id: "ch1", title: "第一章", file: "volumes/ch1.json", event_count: 0 }],
  }, "v"), /text_file/);

  assert.throws(() => validate.parseTextPayload({ chapter_id: "ch1" }), /texts 分片\.paragraphs/);
  assert.throws(() => validate.parseCatalog({ books: {} }), /books\.json\.books/);
  assert.throws(() => validate.parseCatalog({ books: [{ slug: "b", title: "书", author: "人", visibility: "public", data_path: "data/b/index.json", data_version: "v1" }] }), /cover_text/);
  assert.throws(() => validate.parseIndex(rawIndex({ schema_version: undefined })), /index\.json\.schema_version/);
  assert.equal(validate.parseIndex(rawIndex()).schema_version, "3.2.0");
  assert.throws(() => validate.parseIndex(rawIndex({ schema_version: "3.0.0" })), /低于最低支持版本/);
  assert.throws(() => validate.parseIndex(rawIndex({ schema_version: "3.3.0" })), /高于最高支持版本/);
  assert.throws(() => validate.parseIndex(rawIndex({ schema_version: "4.0.0" })), /高于最高支持版本/);
  assert.throws(() => validate.parseIndex(rawIndex({ schema_version: "v1" })), /主\.次\.补丁/);
  assert.throws(() => validate.parseIndex(rawIndex({ stats: {} })), /index\.json\.stats\.events/);
  assert.throws(() => validate.parseIndex(rawIndex({ reference_sources: { qidian: { source_id: "qidian", label: "起点" } } })), /reference_sources\.qidian\.official/);
  assert.throws(() => validate.parseIndex(rawIndex({ book: undefined })), /index\.json\.book/);
});

test("分类分组：保持相对顺序、不改动传入数组、单分类只有一组", () => {
  const events = [
    validate.parseEvent(rawEvent({ eid: "a" }), "e"),
    validate.parseEvent(rawEvent({
      eid: "b",
      problem: { ...rawEvent().problem, category: { primary: "语法病句", secondary: "语序" } },
    }), "e"),
    validate.parseEvent(rawEvent({ eid: "c" }), "e"),
  ];
  const snapshot = events.map((event) => event.eid);
  const groups = groupEventsByCategory(events);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].events.map((event) => event.eid), ["a", "c"]);
  assert.deepEqual(groups[1].events.map((event) => event.eid), ["b"]);
  assert.deepEqual(events.map((event) => event.eid), snapshot);
  assert.equal(groupEventsByCategory([events[0]]).length, 1);
});

test("阅读设置：默认值、范围收敛、非法值与持久化", () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { value: memoryStorage(), configurable: true, writable: true });
    assert.deepEqual(settingsModel.readSettings(), config.DEFAULT_SETTINGS);

    Object.defineProperty(globalThis, "localStorage", {
      value: memoryStorage({
        [config.SETTINGS_KEY]: JSON.stringify({
          fontSize: 99,
          fontWeight: 450,
          lineHeight: 99,
          letterSpacing: -9,
          paragraphGap: 99,
          readingWidth: 1,
          gutter: 99,
          fontFamily: "comic",
          textAlign: "center",
          color: "red",
          backgroundColor: "#f4ecd8",
          preset: "night",
        }),
      }),
      configurable: true,
      writable: true,
    });
    const clamped = settingsModel.readSettings();
    assert.equal(clamped.fontSize, 28);
    assert.equal(clamped.gutter, 6);
    assert.equal(clamped.fontWeight, 400);
    assert.equal(clamped.lineHeight, 2.4);
    assert.equal(clamped.letterSpacing, -0.02);
    assert.equal(clamped.paragraphGap, 2.4);
    assert.equal(clamped.readingWidth, 28);
    assert.equal(clamped.fontFamily, "serif");
    assert.equal(clamped.textAlign, "justify");
    assert.equal(clamped.color, "");
    assert.equal(clamped.backgroundColor, "#f4ecd8");
    assert.equal(clamped.preset, "night");

    const settings = { ...config.DEFAULT_SETTINGS };
    settingsModel.applySetting(settings, "fontWeight", "600");
    assert.equal(settings.fontWeight, 600);
    settingsModel.applySetting(settings, "color", "#12ab34");
    assert.equal(settings.color, "#12ab34");
    settingsModel.applySetting(settings, "color", "not-a-color");
    assert.equal(settings.color, "");
    settingsModel.applySetting(settings, "fontFamily", "kai");
    assert.equal(settings.fontFamily, "kai");
    settingsModel.applySetting(settings, "fontFamily", "comic");
    assert.equal(settings.fontFamily, "kai");
    settingsModel.applySetting(settings, "gutter", "3.5");
    assert.equal(settings.gutter, 3.5);
    settingsModel.clampSettings(settings);
    settingsModel.persistSettings(settings);
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem(config.SETTINGS_KEY)), settings);
  } finally {
    if (originalDescriptor) Object.defineProperty(globalThis, "localStorage", originalDescriptor);
    else delete globalThis.localStorage;
  }
});

test("阅读配置结构检查：缺失或类型错误会直接报出字段路径", () => {
  const valid = {
    settingsKey: "k",
    focusKey: "f",
    defaults: {
      fontSize: 18,
      fontFamily: "serif",
      fontWeight: 400,
      lineHeight: 2,
      letterSpacing: 0.01,
      paragraphGap: 1,
      readingWidth: 40,
      gutter: 2,
      textAlign: "justify",
      color: "",
      backgroundColor: "",
      preset: "theme",
    },
    ranges: {
      fontSize: { min: 15, max: 28, step: 1 },
      lineHeight: { min: 1.6, max: 2.4, step: 0.05 },
      letterSpacing: { min: -0.02, max: 0.08, step: 0.005 },
      paragraphGap: { min: 0.8, max: 2.4, step: 0.1 },
      readingWidth: { min: 28, max: 56, step: 2 },
      gutter: { min: 0.5, max: 6, step: 0.25 },
    },
    fontWeights: [
      { value: 400, label: "常规" },
      { value: 500, label: "中等" },
      { value: 600, label: "加粗" },
    ],
    fonts: {
      serif: { label: "宋体", stack: "var(--font-serif)" },
      kai: { label: "楷体", stack: "var(--font-kai)" },
      fangsong: { label: "仿宋", stack: "var(--font-fangsong)" },
      sans: { label: "黑体", stack: "var(--font-hei)" },
      yahei: { label: "雅黑", stack: "var(--font-sans)" },
      youyuan: { label: "幼圆", stack: "var(--font-youyuan)" },
      dengxian: { label: "等线", stack: "var(--font-dengxian)" },
      system: { label: "系统", stack: "var(--font-system)" },
    },
    presets: {
      theme: { label: "主题", color: "", backgroundColor: "" },
      paper: { label: "纸白", color: "#000", backgroundColor: "#fff" },
      sepia: { label: "羊皮", color: "#000", backgroundColor: "#fff" },
      green: { label: "护眼", color: "#000", backgroundColor: "#fff" },
      night: { label: "夜间", color: "#fff", backgroundColor: "#000" },
    },
    controls: [
      { key: "fontSize", label: "字号", kind: "range" },
      { key: "fontFamily", label: "字体", kind: "select" },
      { key: "fontWeight", label: "字重", kind: "select" },
      { key: "lineHeight", label: "行高", kind: "range" },
      { key: "letterSpacing", label: "字间距", kind: "range" },
      { key: "paragraphGap", label: "段间距", kind: "range" },
      { key: "readingWidth", label: "每行字数", kind: "range" },
      { key: "gutter", label: "页边距", kind: "range" },
      {
        key: "textAlign",
        label: "对齐方式",
        kind: "select",
        options: [
          { value: "justify", label: "两端对齐" },
          { value: "left", label: "左对齐" },
        ],
      },
    ],
  };

  const parsed = config.parseReaderConfig(valid);
  assert.equal(parsed.settingsKey, "k");
  assert.equal(parsed.ranges.fontSize.step, 1);
  assert.deepEqual(parsed.controls.map((control) => control.key), [
    "fontSize", "fontFamily", "fontWeight", "lineHeight", "letterSpacing", "paragraphGap", "readingWidth", "gutter", "textAlign",
  ]);
  const fontControl = parsed.controls.find((control) => control.key === "fontFamily");
  assert.deepEqual(fontControl.options[0], { value: "serif", label: "宋体" });
  const weightControl = parsed.controls.find((control) => control.key === "fontWeight");
  assert.deepEqual(weightControl.options, [
    { value: "400", label: "常规" },
    { value: "500", label: "中等" },
    { value: "600", label: "加粗" },
  ]);

  assert.throws(() => config.parseReaderConfig({ ...valid, settingsKey: 1 }), /settingsKey 应为字符串/);
  assert.throws(() => config.parseReaderConfig({ ...valid, fontWeights: [] }), /fontWeights 应为非空数组/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    fontWeights: [{ value: 400, label: "常规" }, { value: 400, label: "重复" }],
  }), /fontWeights 的字重不能重复/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    ranges: { ...valid.ranges, fontSize: { min: 30, max: 20, step: 1 } },
  }), /ranges\.fontSize\.min 不能大于 max/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    ranges: { ...valid.ranges, fontSize: { min: 15, max: 28, step: 0 } },
  }), /ranges\.fontSize\.step 应为正数/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    defaults: { ...valid.defaults, fontFamily: "comic" },
  }), /defaults\.fontFamily/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    controls: [...valid.controls, { key: "fontSize", label: "字号", kind: "range" }],
  }), /controls\[9\]\.key 重复：fontSize/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    controls: [{ key: "texture", label: "纹理", kind: "range" }],
  }), /controls\[0\]\.key 应为/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    controls: [{ key: "fontWeight", label: "字重", kind: "range" }],
  }), /controls\[0\]\.key 没有对应范围：fontWeight/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    controls: [{ key: "fontSize", label: "字号", kind: "select" }],
  }), /controls\[0\]\.key 不能作为下拉控件：fontSize/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    controls: [{
      key: "textAlign",
      label: "对齐方式",
      kind: "select",
      options: [{ value: "center", label: "居中" }],
    }],
  }), /controls\[0\]\.options 的取值/);
});

test("请求闸门：快速切章时旧请求晚到不能覆盖新页面，并中止旧信号", async () => {
  const gate = createRequestGate();
  let committed = "";
  const commit = (token, value) => {
    if (gate.isCurrent(token)) committed = value;
  };
  const first = gate.begin();
  const firstSignal = gate.signal(first);
  assert.ok(firstSignal instanceof AbortSignal);
  assert.equal(firstSignal.aborted, false);
  const second = gate.begin();
  assert.equal(firstSignal.aborted, true, "新请求开始时应中止上一轮信号");
  assert.equal(gate.signal(first), null);
  const secondSignal = gate.signal(second);
  assert.ok(secondSignal instanceof AbortSignal);
  assert.equal(secondSignal.aborted, false);
  assert.equal(gate.isCurrent(first), false);
  assert.equal(gate.isCurrent(second), true);
  await Promise.resolve();
  commit(first, "chapter-A");
  assert.equal(committed, "");
  commit(second, "chapter-B");
  assert.equal(committed, "chapter-B");
});

test("路由解析：新路由与链接生成", () => {
  const read = parseRoute("#/read/book/b/chapter/ch1");
  assert.equal(read.kind, "chapter");
  assert.equal(read.mode, "read");
  assert.equal(read.slug, "b");
  assert.equal(read.chapterId, "ch1");
  const reviewEvent = parseRoute("#/review/book/b/chapter/ch1/event/ev1");
  assert.equal(reviewEvent.mode, "review");
  assert.equal(reviewEvent.eventId, "ev1");
  const bookRead = parseRoute("#/read/book/b");
  assert.equal(bookRead.kind, "book");
  assert.equal(bookRead.chapterId, null);
  const unassigned = parseRoute("#/review/book/b/unassigned/event/ev3");
  assert.equal(unassigned.kind, "unassigned");
  assert.equal(unassigned.unassigned, true);
  assert.equal(unassigned.eventId, "ev3");
  // 阅读与审阅平级：首页与旧格式都回落到根路由
  for (const old of [
    "#/book/b/chapter/ch1/read",
    "#/book/b/read",
    "#/review/book/b/chapter/ch1/unassigned/event/ev4",
    "#/book/b",
    "#/read/book",
  ]) {
    assert.equal(parseRoute(old).kind, "root", old);
  }
  const root = parseRoute("#/");
  assert.equal(root.kind, "root");
  assert.equal(root.slug, null);
  const decoded = parseRoute("#/read/book/%E4%B9%A6/chapter/c%201");
  assert.equal(decoded.slug, "书");
  assert.equal(decoded.chapterId, "c 1");
  assert.equal(bookHash("书", "read"), "#/read/book/%E4%B9%A6");
  assert.equal(chapterHash("b", "c 1", "review", "ev/1"), "#/review/book/b/chapter/c%201/event/ev%2F1");
  assert.equal(unassignedHash("b"), "#/review/book/b/unassigned");
  assert.equal(unassignedHash("b", "ev1"), "#/review/book/b/unassigned/event/ev1");
});

test("审阅页加载：章节定位与正文按需请求", async () => {
  const book = {
    slug: "b",
    title: "书",
    author: "人",
    visibility: "public",
    data_path: "data/b/index.json",
    data_version: "v1",
    cover_text: "书",
  };
  const volumes = [
    {
      id: "v1",
      title: "卷一",
      chapter_count: 1,
      event_count: 0,
      chapters: [{ id: "ch0", title: "空章", file: "volumes/ch0.json", text_file: "texts/ch0.json", event_count: 0 }],
    },
    {
      id: "v2",
      title: "卷二",
      chapter_count: 1,
      event_count: 1,
      chapters: [
        { id: "ch1", title: "有事件", file: "volumes/ch1.json", text_file: "texts/ch1.json", event_count: 1 },
      ],
    },
  ];
  assert.equal(locateChapter(volumes, "ch1", true)?.volume.id, "v2");
  assert.equal(locateChapter(volumes, "missing", true), null);
  assert.equal(locateChapter(volumes, null, true)?.chapter.id, "ch1");
  assert.equal(locateChapter(volumes, null, false)?.chapter.id, "ch0");

  const index = rawIndex({ volumes });
  const textPayload = { chapter_id: "ch1", paragraphs: [{ pid: "p1", text: "正文" }] };

  const run = async (event, { text = "ok" } = {}) => {
    const requested = [];
    const payload = await loadWorkspaceRoute({
      existingBooks: [book],
      route: { kind: "chapter", slug: "b", chapterId: "ch1", unassigned: false, eventId: null, mode: "review" },
      request: async (path) => {
        requested.push(path);
        if (path.startsWith("data/b/index.json")) return index;
        if (path.startsWith("data/b/volumes/ch1.json")) {
          return rawChapterData({ events: [event] });
        }
        if (path.startsWith("data/b/texts/ch1.json")) {
          if (text === "abort") throw Object.assign(new Error("请求已取消"), { name: "AbortError" });
          if (text === "fail") throw new Error("无法读取 data/b/texts/ch1.json：HTTP 404");
          return textPayload;
        }
        throw new Error(`unexpected ${path}`);
      },
      freshRequest: async () => {
        throw new Error("已有书目时不应重新取 books.json");
      },
    });
    return { payload, requested };
  };

  const located = await run(rawEvent());
  assert.ok(located.requested.some((path) => path.includes("texts/ch1.json")));
  assert.equal(located.payload.chapterData?.text?.paragraphs.length, 1);
  assert.equal(located.payload.textError, null);

  const chapterOnly = await run(rawEvent({
    location: { volume_id: "v1", status: "chapter_only", chapter_id: "ch1", pid: null, span: null, anchor: null },
  }));
  assert.equal(chapterOnly.requested.some((path) => path.includes("texts/ch1.json")), false);
  assert.equal(chapterOnly.payload.chapterData?.text, null);
  assert.equal(chapterOnly.payload.textError, null);

  const textFailed = await run(rawEvent(), { text: "fail" });
  assert.equal(textFailed.payload.chapterData?.text, null);
  assert.equal(textFailed.payload.textError, "无法读取 data/b/texts/ch1.json：HTTP 404");
  assert.equal(textFailed.payload.events.length, 1, "正文加载失败不影响事件列表");

  await assert.rejects(
    () => run(rawEvent(), { text: "abort" }),
    (error) => error.name === "AbortError",
    "取消请求应继续向上抛，而不是当成正文加载失败",
  );
});

test("阅读页加载：合并事件分片与正文分片", async () => {
  const book = {
    slug: "b",
    title: "书",
    author: "人",
    visibility: "public",
    data_path: "data/b/index.json",
    data_version: "v1",
    cover_text: "书",
  };
  const payload = await loadWorkspaceRoute({
    existingBooks: [book],
    route: { kind: "chapter", slug: "b", chapterId: "ch1", unassigned: false, eventId: "ev_test", mode: "read" },
    request: async (path) => {
      if (path.startsWith("data/b/index.json")) {
        return rawIndex({
          volumes: [{
            id: "v1",
            title: "卷",
            chapter_count: 1,
            event_count: 1,
            chapters: [{ id: "ch1", title: "章", file: "volumes/ch1.json", text_file: "texts/ch1.json", event_count: 1 }],
          }],
        });
      }
      if (path.startsWith("data/b/volumes/ch1.json")) return rawChapterData();
      if (path.startsWith("data/b/texts/ch1.json")) {
        return { chapter_id: "ch1", paragraphs: [{ pid: "p1", text: "正文" }] };
      }
      throw new Error(`unexpected ${path}`);
    },
    freshRequest: async () => {
      throw new Error("已有书目时不应重新取 books.json");
    },
  });
  assert.equal(payload.book.slug, "b");
  assert.equal(payload.event?.eid, "ev_test");
  assert.equal(payload.chapterData.text?.paragraphs.length, 1);
  assert.equal(payload.chapterData.events.length, 1);
});

test("审阅页加载：路由事件已失效时回退首条事件，并按其定位请求正文", async () => {
  const book = {
    slug: "b", title: "书", author: "人", visibility: "public",
    data_path: "data/b/index.json", data_version: "v1", cover_text: "书",
  };
  const requested = [];
  const payload = await loadWorkspaceRoute({
    existingBooks: [book],
    route: { kind: "chapter", slug: "b", chapterId: "ch1", unassigned: false, eventId: "ev_deleted", mode: "review" },
    request: async (path) => {
      requested.push(path);
      if (path.startsWith("data/b/index.json")) {
        return rawIndex({
          volumes: [{
            id: "v1", title: "卷", chapter_count: 1, event_count: 1,
            chapters: [{ id: "ch1", title: "章", file: "volumes/ch1.json", text_file: "texts/ch1.json", event_count: 1 }],
          }],
        });
      }
      if (path.startsWith("data/b/volumes/ch1.json")) return rawChapterData();
      if (path.startsWith("data/b/texts/ch1.json")) {
        return { chapter_id: "ch1", paragraphs: [{ pid: "p1", text: "正文" }] };
      }
      throw new Error(`unexpected ${path}`);
    },
    freshRequest: async () => { throw new Error("已有书目时不应重新取 books.json"); },
  });
  assert.equal(payload.event?.eid, "ev_test");
  assert.ok(requested.some((path) => path.includes("texts/ch1.json")));
  assert.equal(payload.chapterData.text?.paragraphs.length, 1);
  assert.equal(payload.textError, null);
});

test("跨视图请求复用：同一章节在阅读与审阅间切换不重复取分片", async () => {
  const book = {
    slug: "b",
    title: "书",
    author: "人",
    visibility: "public",
    data_path: "data/b/index.json",
    data_version: "v1",
    cover_text: "书",
  };
  const calls = [];
  await withFetch(async (path) => {
    calls.push(path);
    if (path.startsWith("data/b/index.json")) {
      return {
        ok: true,
        json: async () => rawIndex({
          volumes: [{
            id: "v1",
            title: "卷",
            chapter_count: 1,
            event_count: 1,
            chapters: [{ id: "ch1", title: "章", file: "volumes/ch1.json", text_file: "texts/ch1.json", event_count: 1 }],
          }],
        }),
      };
    }
    if (path.startsWith("data/b/volumes/ch1.json")) return { ok: true, json: async () => rawChapterData() };
    if (path.startsWith("data/b/texts/ch1.json")) {
      return { ok: true, json: async () => ({ chapter_id: "ch1", paragraphs: [{ pid: "p1", text: "正文" }] }) };
    }
    throw new Error(`unexpected ${path}`);
  }, async () => {
    const client = createDataClient(new Map());
    const request = (path) => client.get(path);
    const base = { existingBooks: [book], request, freshRequest: async () => { throw new Error("不应重新取书目"); } };
    await loadWorkspaceRoute({
      ...base,
      route: { kind: "chapter", slug: "b", chapterId: "ch1", unassigned: false, eventId: null, mode: "read" },
    });
    await loadWorkspaceRoute({
      ...base,
      route: { kind: "chapter", slug: "b", chapterId: "ch1", unassigned: false, eventId: "ev_test", mode: "review" },
    });
    assert.equal(calls.filter((path) => path.includes("index.json")).length, 1);
    assert.equal(calls.filter((path) => path.includes("volumes/ch1.json")).length, 1);
    assert.equal(calls.filter((path) => path.includes("texts/ch1.json")).length, 1);
  });
});

test("分片缓存：超出容量淘汰最久未用条目", async () => {
  const calls = [];
  await withFetch(async (path) => {
    calls.push(path);
    return { ok: true, json: async () => ({ path }) };
  }, async () => {
    const cache = new Map();
    const client = createDataClient(cache, 2);
    await client.get("/a");
    await client.get("/b");
    await client.get("/a");
    await client.get("/c");
    assert.equal(cache.size, 2);
    assert.equal(cache.has("/a"), true);
    assert.equal(cache.has("/b"), false);
    assert.equal(cache.has("/c"), true);
    await client.get("/a");
    assert.equal(calls.filter((path) => path === "/a").length, 1, "命中缓存的条目不应重复请求");
  });
});

test("过期请求中止：AbortSignal 取消后不污染缓存，新请求重新发出", async () => {
  const calls = [];
  const abortError = () => Object.assign(new Error("aborted"), { name: "AbortError" });
  await withFetch((path, options) => {
    calls.push(path);
    return new Promise((resolve, reject) => {
      const signal = options?.signal;
      if (signal?.aborted) {
        reject(abortError());
        return;
      }
      signal?.addEventListener("abort", () => reject(abortError()), { once: true });
      if (path === "/fast") resolve({ ok: true, json: async () => ({ path }) });
      // "/slow" 保持挂起，只能靠 signal 中止
    });
  }, async () => {
    const cache = new Map();
    const client = createDataClient(cache, 4);

    const controller = new AbortController();
    const slow = client.get("/slow", { signal: controller.signal });
    assert.equal(cache.has("/slow"), true);
    controller.abort();
    await assert.rejects(slow, (error) => error.name === "AbortError");
    assert.equal(cache.has("/slow"), false, "中止的请求应立即移出缓存");

    // 新路由用新 signal 重新请求，不复用旧的中止 Promise
    const nextController = new AbortController();
    const slowAgain = client.get("/slow", { signal: nextController.signal });
    assert.equal(cache.has("/slow"), true);
    assert.equal(calls.filter((path) => path === "/slow").length, 2);
    nextController.abort();
    await assert.rejects(slowAgain, (error) => error.name === "AbortError");
    assert.equal(cache.has("/slow"), false);

    // 已中止的 signal 直接拒绝，不再发请求
    const countBefore = calls.length;
    await assert.rejects(client.get("/fast", { signal: nextController.signal }), (error) => error.name === "AbortError");
    assert.equal(calls.length, countBefore);
    assert.equal(cache.has("/fast"), false);

    // 无 signal 的普通请求仍可正常命中缓存
    const okController = new AbortController();
    assert.deepEqual(await client.get("/fast", { signal: okController.signal }), { path: "/fast" });
    assert.deepEqual(await client.get("/fast"), { path: "/fast" });
    assert.equal(calls.filter((path) => path === "/fast").length, 1);
  });
});

test("错误文案：英文原始报错换成一句人话，中文领域提示原样留给用户", () => {
  const network = errorCopy(new TypeError("Failed to fetch"));
  assert.equal(network.message, "没能连上服务器，检查网络后再试。");
  assert.equal(network.detail, "Failed to fetch", "原始信息留作技术细节");
  const serverError = errorCopy(new Error("HTTP 500"));
  assert.equal(serverError.message, "服务器这次没给出内容，稍后重试。");
  const domain = errorCopy(new Error("没有这一章"));
  assert.deepEqual(domain, { message: "没有这一章", detail: "" }, "中文领域提示不应被替换");
  const unknown = errorCopy(new Error("Boom"));
  assert.match(unknown.message, /再试一次|刷新页面/);
  assert.equal(unknown.detail, "Boom");
  assert.equal(errorCopy(null).detail, "");
});

test("页面元信息：单入口带 favicon、theme-color 与共享外框资源", () => {
  const html = readFileSync(join(webRoot, "index.html"), "utf8");
  assert.match(html, /rel="icon"/, "index.html 缺少 favicon");
  assert.match(html, /name="theme-color"/, "index.html 缺少 theme-color");
  assert.match(html, /shared\/theme-bootstrap\.js/, "index.html 缺少主题预置脚本");
  assert.match(html, /shared\/reader-bootstrap\.js/, "index.html 缺少阅读设置预置脚本");
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ["styles/tokens.css", "styles/base.css"], "只保留 tokens、base 两个关键样式 link");
  assert.match(html, /<script type="module" src="app\.ts"><\/script>/, "index.html 应只加载应用入口");
  assert.equal(existsSync(join(webRoot, "reader", "index.html")), false, "阅读页不应再有独立入口");
  const appSource = readFileSync(join(webRoot, "app.ts"), "utf8");
  assert.match(appSource, /styles\/components\/shared\.css/, "壳层应加载跨视图共享件样式");
  assert.match(appSource, /styles\/shell\/header\.css/, "壳层应加载页头样式");
  const readerView = readFileSync(join(webRoot, "views", "reader.ts"), "utf8");
  const reviewView = readFileSync(join(webRoot, "views", "review.ts"), "utf8");
  assert.match(readerView, /styles\/reader\/layout\.css/, "阅读视图应动态加载自身样式");
  assert.match(reviewView, /styles\/review\/list\.css/, "审阅视图应动态加载自身样式");
});

test("外壳纯框架：只留页面容器与页头插槽，书目与视图由工作区模板生成", () => {
  const html = readFileSync(join(webRoot, "index.html"), "utf8");
  assert.match(html, /<main id="page-root"[^>]*><\/main>/, "外壳应只有一个空的页面容器");
  assert.match(html, /<a id="skip-link"[^>]*href="#page-root"/, "跳过链接应指向页面容器");
  for (const fragment of ["toc-panel", "volume-tree", "book-list", "book-stats", "view-root", "workspace-backdrop"]) {
    assert.equal(html.includes(fragment), false, `外壳不应内嵌 ${fragment}，它属于书目工作区`);
  }
  const workspaceTemplate = readFileSync(join(webRoot, "app", "workspace", "index.html"), "utf8");
  for (const id of ["workspace-template", "book-heading-template", "book-actions-template"]) {
    assert.match(workspaceTemplate, new RegExp(`<template id="${id}">`), `工作区模板缺少 ${id}`);
  }
  assert.match(workspaceTemplate, /id="toc-panel"/, "侧栏应在工作区模板里");
  assert.match(workspaceTemplate, /id="view-root"/, "视图容器应在工作区模板里");
  const viewHost = readFileSync(join(webRoot, "app", "view-host.ts"), "utf8");
  assert.match(viewHost, /mountWorkspace\(shellDom\(\)\.pageRoot\)/, "阅读与审阅都应先挂工作区再建视图");
  const headerTemplate = readFileSync(join(webRoot, "components", "app-header", "index.html"), "utf8");
  assert.match(headerTemplate, /id="header-book-slot"[^>]*hidden/, "页头书目插槽默认隐藏，由工作区填充");
  assert.match(headerTemplate, /id="header-actions-slot"/, "页头动作插槽由工作区填充");
});

test("排版面板：设置控件渲染进带内边距的 body 容器，不覆盖面板表头", () => {
  const html = readFileSync(join(webRoot, "views", "reader", "index.html"), "utf8");
  assert.match(
    html,
    /<div id="reader-settings"[^>]*>[\s\S]*?<header class="reader-issues-header">[\s\S]*?<div id="reader-settings-body" class="reader-settings-body"><\/div>/,
    "排版面板应保留表头与独立的控件容器",
  );
  const readerView = readFileSync(join(webRoot, "views", "reader.ts"), "utf8");
  assert.match(readerView, /createSettingsView\(dom\.settingsBody/, "设置控件必须渲染进 #reader-settings-body");
  const domSource = readFileSync(join(webRoot, "views", "reader", "dom.ts"), "utf8");
  assert.match(domSource, /settingsBody: "#reader-settings-body"/, "阅读视图 DOM 引用应包含控件容器");
  const css = readFileSync(join(webRoot, "styles", "reader", "settings.css"), "utf8");
  assert.match(css, /\.reader-settings-body\s*\{[^}]*padding:/, "控件容器应保留内边距");
});

test("样式分层：关键样式内联、壳层随入口、视图与对话框按需加载", () => {
  const html = readFileSync(join(webRoot, "index.html"), "utf8");
  const config = readFileSync(join(root, "vite.config.js"), "utf8");
  for (const name of ["tokens", "base"]) {
    assert.match(html, new RegExp(`styles/${name}\\.css`), `index.html 应静态加载关键样式 ${name}.css`);
  }
  assert.equal(config.includes("inlineCriticalCss"), false, "关键样式不再内联进 HTML");

  const layer = (dir) => readdirSync(join(webRoot, "styles", dir))
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(join(webRoot, "styles", dir, name), "utf8"))
    .join("\n");
  const components = layer("components");
  const shell = layer("shell");
  const reader = layer("reader");
  const review = layer("review");

  for (const selector of [".change-block", ".diff-delete", ".diff-insert", ".status-badge", ".edit-dialog", ".patch-dialog"]) {
    assert.ok(components.includes(selector), `components 层应包含 ${selector}`);
    assert.equal(shell.includes(selector), false, `shell 层不应再定义 ${selector}`);
    assert.equal(reader.includes(selector), false, `reader 层不应再定义 ${selector}`);
    assert.equal(review.includes(selector), false, `review 层不应再定义 ${selector}`);
  }
  assert.equal(shell.includes("no-results"), false, "no-results 样式已删除");

  // 单文件过大回归：每一层拆分文件都不超过 300 行
  for (const dir of ["components", "shell", "reader", "review"]) {
    for (const name of readdirSync(join(webRoot, "styles", dir)).filter((item) => item.endsWith(".css"))) {
      const lines = readFileSync(join(webRoot, "styles", dir, name), "utf8").split("\n").length;
      assert.ok(lines <= 300, `${dir}/${name} 超过 300 行（${lines}），应继续按段落拆分`);
    }
  }

  // 对话框样式按需：入口不引入，只有打开补丁对话框时才拉取
  // 阅读工具条在阅读视图里，不在共享页头
  const headerTemplate = readFileSync(join(webRoot, "components", "app-header", "index.html"), "utf8");
  assert.equal(headerTemplate.includes("header-tools"), false, "页头不应再承载阅读工具");
  const readerTemplate = readFileSync(join(webRoot, "views", "reader", "index.html"), "utf8");
  assert.match(readerTemplate, /id="reader-tools"[^>]*role="toolbar"/, "阅读视图要自带工具条容器");
  const readerViewSource = readFileSync(join(webRoot, "views", "reader.ts"), "utf8");
  assert.match(readerViewSource, /renderReaderTools\(dom\)/, "阅读视图创建时要渲染工具条");
  const panelsSource = readFileSync(join(webRoot, "views", "reader", "panels.ts"), "utf8");
  assert.match(panelsSource, /#reader-tools \[data-action/, "面板同步要查新容器");
  assert.equal(panelsSource.includes("#header-tools"), false, "面板不应再查页头容器");

  const appSource = readFileSync(join(webRoot, "app.ts"), "utf8");
  assert.equal(appSource.includes("styles/components/dialog.css"), false, "首屏不应引入补丁对话框样式");
  const patches = readFileSync(join(webRoot, "app", "workspace", "patches.ts"), "utf8");
  assert.match(patches, /await import\("\.\.\/\.\.\/styles\/components\/dialog\.css"\)/, "补丁对话框样式应随打开动作加载");
  assert.equal(patches.includes("styles/review.css"), false, "补丁列表不应运行时加载审阅样式");
  assert.equal(html.includes('id="patch-dialog"'), false, "shell 不再内嵌补丁对话框");
  const patchTemplate = readFileSync(join(webRoot, "components", "patch-dialog", "index.html"), "utf8");
  assert.match(patchTemplate, /<template id="patch-dialog-template">/, "补丁对话框应作为组件模板提供");
});

test("编辑能力：前端不依赖构建期注入标记，改为探测后端 capabilities", () => {
  const html = readFileSync(join(webRoot, "index.html"), "utf8");
  assert.equal(html.includes("__PROOFREAD_EDIT__"), false, "index.html 不应再出现编辑注入标记");
  const client = readFileSync(join(webRoot, "core", "edit.ts"), "utf8");
  assert.equal(client.includes("__PROOFREAD_EDIT__"), false, "core/edit 不应再读取注入标记");
  const vite = readFileSync(join(root, "vite.config.js"), "utf8");
  assert.equal(vite.includes("__PROOFREAD_EDIT__"), false, "vite 插件不应再注入编辑标记");
  assert.match(client, /capabilities/, "core/edit 应探测 capabilities");
});

test("阅读页改写：最小核、重叠判断、请求校验与分类词表解析", () => {
  assert.deepEqual(changeCore("有点", "优点"), { prefixLength: 0, beforeCore: "有", afterCore: "优" });
  assert.deepEqual(changeCore("有点", "有点儿"), { prefixLength: 2, beforeCore: "", afterCore: "儿" });
  const events = validate.parseChapterData(rawChapterData()).events;
  assert.equal(editModel.overlapsExistingEvents(events, "p1", 1, 3), true);
  assert.equal(editModel.overlapsExistingEvents(events, "p1", 2, 3), false);
  assert.equal(editModel.overlapsExistingEvents(events, "p1", 1, 1), true);
  assert.equal(editModel.overlapsExistingEvents(events, "p1", 0, 0), false);
  assert.equal(editModel.overlapsExistingEvents(events, "p2", 0, 2), false);

  const range = {
    chapterId: "ch1",
    chapterTitle: "第一章",
    paragraphId: "p1",
    paragraphText: "有点累",
    start: 2,
    end: 3,
    before: "累",
    scope: "range",
  };
  const input = { after: "乏", category: "style", subcategory: "", description: "", reason: "" };
  assert.equal(editModel.validateEditInput(range, input, events).ok, true);
  assert.match(editModel.validateEditInput(range, { ...input, after: "累" }, events).message, /没有变化/);
  assert.match(editModel.validateEditInput(range, { ...input, after: "很\n累" }, events).message, /不能包含换行/);
  assert.match(editModel.validateEditInput(range, { ...input, after: "" }, events).message, /删除段尾文字/);
  assert.match(editModel.validateEditInput(range, { ...input, category: "" }, events).message, /请选择分类/);
  assert.match(
    editModel.validateEditInput({ ...range, start: 0, end: 2, before: "有点" }, { ...input, after: "优点" }, events).message,
    /重叠/,
  );
  assert.match(
    editModel.validateEditInput({ ...range, start: 0, end: 3, before: "有点累" }, { ...input, after: "" }, events).message,
    /不能删掉整段/,
  );
  assert.deepEqual(editModel.buildReaderEdit(range, input), {
    chapter_id: "ch1",
    paragraph_id: "p1",
    paragraph_text: "有点累",
    start: 2,
    end: 3,
    before: "累",
    after: "乏",
    category: "style",
    subcategory: "",
    description: "",
    reason: "",
  });

  const vocabulary = parseCategoryVocabulary({
    version: 3,
    primaries: [{ code: "a", label: "甲" }],
    secondaries: [{ code: "b", label: "乙", parent: "a" }],
  });
  assert.equal(vocabulary.version, 3);
  assert.equal(vocabulary.secondaries[0].parent, "a");
  assert.throws(() => parseCategoryVocabulary({ version: 3, primaries: "x" }), /分类词表格式错误/);
});

test("能力探测：JSON/HTML/404/超时分别得到 server/patch/patch/patch，apply=false 与未知 mode 按只读", async () => {
  const json = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
  const html = new Response("<!doctype html><title>静态站</title>", {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
  const serverBody = { mode: "server", api_version: 1, apply: true, revert: true, patches: false, vocabulary: true };
  const success = (data) => ({ status: "success", data });

  const detect = (response) => detectCapabilities({
    fetchImpl: async () => response,
    baseUrl: "http://example.test/",
  });
  assert.equal((await detect(json(success(serverBody)))).mode, "server");
  assert.equal((await detect(html)).mode, "patch");
  assert.equal((await detect(json({ status: "fail", data: { message: "not found" } }, 404))).mode, "patch");

  const timeoutFetch = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
  const timedOut = await detectCapabilities({ fetchImpl: timeoutFetch, baseUrl: "http://example.test/", timeoutMs: 20 });
  assert.equal(timedOut.mode, "patch");

  assert.equal(normalizeCapabilities(success({ ...serverBody, apply: false })).mode, "off");
  assert.equal(normalizeCapabilities(success({ ...serverBody, mode: "weird" })).mode, "off");
  assert.equal(normalizeCapabilities(success({ ...serverBody, api_version: 99 })).mode, "off");
  assert.equal(normalizeCapabilities(success({ mode: "patch", api_version: 1, apply: true })).mode, "off", "patch 模式只由探测失败分支给出");
  assert.equal(normalizeCapabilities(serverBody).mode, "off", "裸能力对象不再被接受");
});

test("部署挂载点：一处声明决定 vite base 与接口基址，页面位置不参与", async () => {
  const { detectCapabilities, API_BASE, editApiHref } = await server.ssrLoadModule("/core/edit/capabilities.ts")
    .then(async (mod) => ({ ...mod, ...(await server.ssrLoadModule("/core/edit/api-base.ts")) }));

  // 测试构建的 base 为 "./"，接口基址落在站点根
  assert.equal(API_BASE, `/${EDIT_API_SEGMENT}`);

  const seen = [];
  await detectCapabilities({
    fetchImpl: async (url) => {
      seen.push(String(url));
      return new Response("", { status: 404 });
    },
  });
  assert.deepEqual(seen, [`/${EDIT_API_SEGMENT}/capabilities`], "接口地址只由基址决定");

  // 页面挂在子路径 / 无尾斜杠 / 带 hash，都不再让接口跑到上一级目录
  for (const page of ["http://example.test/novel", "http://example.test/novel/index.html#/book/b/x"]) {
    assert.equal(editApiHref("capabilities", page), "http://example.test/api/edit/capabilities");
  }

  // 挂载点规范化：尾斜杠、根、相对值；拒绝协议地址与 ..
  assert.equal(normalizeSiteBase(undefined), "./");
  assert.equal(normalizeSiteBase("/"), "/");
  assert.equal(normalizeSiteBase("/novel"), "/novel/");
  assert.equal(normalizeSiteBase("/novel/"), "/novel/");
  assert.equal(siteBasePath("./"), "");
  assert.equal(siteBasePath("/novel/"), "/novel");
  assert.equal(editApiBasePath(undefined), "/api/edit");
  assert.equal(editApiBasePath("/novel/"), "/novel/api/edit");
  assert.throws(() => normalizeSiteBase("novel/"), /必须以 \/ 开头/);
  assert.throws(() => normalizeSiteBase("/api/../etc"), /不能包含 \.\./);
  assert.throws(() => normalizeSiteBase("https://cdn.example.test/novel/"), /只能是站内路径/);
});

test("patch 模式：同段多次编辑合并为一条整段补丁，离线词表不依赖网络", () => {
  const input = {
    book: "b",
    chapterId: "ch1",
    paragraphId: "ch1-p001",
    paragraphText: "有点累",
    dataVersion: "v1",
    category: "word_correction",
    subcategory: "wrong_character",
    description: "",
    reason: "",
  };
  const first = createParagraphPatch({ ...input, afterText: "优点累" });
  const second = createParagraphPatch({ ...input, afterText: "优点乏" });
  const merged = mergePatch(first, second);
  assert.equal(merged.base.paragraph_text, "有点累");
  assert.equal(merged.edit.before, "有点累");
  assert.equal(merged.edit.after, "优点乏");
  assert.equal(merged.edit.start, 0);
  assert.equal(merged.edit.end, Array.from("有点累").length);
  assert.equal(merged.id, first.id);
  assert.equal(patchKey(merged), patchKey(first));
  assert.match(patchFileJson([merged]), /"patches"/);

  // 原段已变时不做合并，直接采用新补丁
  const rebased = createParagraphPatch({ ...input, paragraphText: "新段", afterText: "新段改" });
  assert.equal(mergePatch(first, rebased).base.paragraph_text, "新段");

  const vocabulary = offlineCategoryVocabulary();
  assert.equal(vocabulary.primaries.length, 9);
  assert.ok(vocabulary.secondaries.some((item) => item.code === "wrong_character"));
});

test("门面：server 模式 apply 失败后保持 server，不自动切到 patch", async () => {
  const client = await server.ssrLoadModule("/core/edit.ts");
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  try {
    globalThis.window = {
      location: { href: "http://example.test/" },
      localStorage: { getItem: () => null, setItem: () => {} },
      prompt: () => null,
    };
    globalThis.fetch = async (url) => {
      if (String(url).includes("capabilities")) {
        return new Response(JSON.stringify({
          status: "success",
          data: { mode: "server", api_version: 1, apply: true, revert: true, patches: false, vocabulary: true },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error("network down");
    };
    client.resetEditCapabilities();
    const capabilities = await client.getEditCapabilities();
    assert.equal(capabilities.mode, "server");
    await assert.rejects(() => client.applyReaderEdit("b", {
      chapter_id: "c", paragraph_id: "p", paragraph_text: "甲", start: 0, end: 1,
      before: "甲", after: "乙", category: "word_correction", subcategory: "",
      description: "", reason: "",
    }), /network down/);
    assert.equal(client.currentEditCapabilities().mode, "server", "apply 失败不得自动降级 patch");
  } finally {
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test("patch 模式保存：只派发 patch-added，不触发 data-changed", () => {
  const source = readFileSync(join(webRoot, "components", "edit-dialog", "index.ts"), "utf8");
  const saveStart = source.indexOf("async function submit");
  const start = source.indexOf('if (mode === "patch")', saveStart);
  const end = source.indexOf("} else {", start);
  assert.ok(start >= 0 && end > start, "应存在 patch 分支");
  const branch = source.slice(start, end);
  assert.match(branch, /proofread:patch-added/);
  assert.equal(branch.includes("proofread:data-changed"), false, "patch 保存不应触发数据重载");
});

test("多片段展示：整段、缩进、跨标点、多处修改与生僻字按码点派生", () => {
  const single = (span) => ({ status: "located", kind: "single", span });
  const derive = (before, after, span, paragraphText) => deriveDisplayHunks({
    before, after, action: "replace", location: single(span), paragraphText,
  });

  // 整段选区：保留中间相等的「点」，只染色两处替换
  const whole = derive("有点累", "优点乏", [0, 3], "优点乏");
  assert.equal(whole.status, "derived");
  assert.deepEqual(whole.spans, [[0, 1], [2, 3]]);

  // 全角缩进：缩进是相等前缀，不染色
  const indent = derive("　　她看着远方", "　　她看着远处", [6, 7], "　　她看着远处");
  assert.equal(indent.status, "derived");
  assert.deepEqual(indent.spans, [[6, 7]]);

  // 跨标点
  const punct = derive("甲，乙", "甲；乙", [1, 2], "甲；乙");
  assert.equal(punct.status, "derived");
  assert.deepEqual(punct.spans, [[1, 2]]);

  // 多处修改：只染色改后侧插入/替换片段，中间相等部分不染色
  const multi = derive("甲乙丙丁", "甲X丙Y", [1, 4], "甲X丙Y");
  assert.equal(multi.status, "derived");
  assert.deepEqual(multi.spans, [[1, 2], [3, 4]]);

  // 重复字与生僻字
  const repeated = derive("天天天", "天天地", [2, 3], "天天地");
  assert.deepEqual(repeated.spans, [[2, 3]]);
  const rare = derive("甲𠀀乙", "甲𠀀丙", [2, 3], "甲𠀀丙");
  assert.deepEqual(rare.spans, [[2, 3]]);
});

test("多片段展示：条件不符、文本不一致、纯删与长文本回退原 span", () => {
  const single = (span) => ({ status: "located", kind: "single", span });
  const derive = (before, after, span, paragraphText) => deriveDisplayHunks({
    before, after, action: "replace", location: single(span), paragraphText,
  });

  assert.equal(derive("甲", "乙", [0, 1], "乙").status, "derived");
  assert.equal(derive("甲", "乙", [0, 1], "丙").status, "fallback");
  assert.equal(derive("甲", "", [0, 1], "甲").status, "fallback");
  const longBefore = "甲".repeat(500);
  const longAfter = "乙".repeat(500);
  const long = derive(longBefore, longAfter, [0, 500], longAfter);
  assert.equal(long.status, "fallback");
  assert.equal(long.reason, "diff-limit");
  assert.equal(deriveDisplayHunks({
    before: "甲", after: "乙", action: "retain",
    location: single([0, 1]), paragraphText: "乙",
  }).status, "fallback");
  assert.equal(deriveDisplayHunks({
    before: "甲", after: "乙", action: "replace",
    location: { status: "located", kind: "multi", span: [0, 1] }, paragraphText: "乙",
  }).status, "fallback");
});

test("界面文案：技术细节只在开发环境出现，动作词与人话统一", () => {
  const files = [];
  for (const dir of ["app", "views", "components", "core", "shared"]) {
    for (const name of readdirSync(join(webRoot, dir), { recursive: true })) {
      if (/\.(ts|html)$/.test(name)) files.push(join(dir, name));
    }
  }

  // 命令、状态码、数据文件名只在 devNote / devSuffix 包裹里出现；注释与来源标注除外
  for (const relative of files) {
    const lines = readFileSync(join(webRoot, relative), "utf8").split("\n");
    lines.forEach((line, index) => {
      const where = `${relative}:${index + 1}`;
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      // 多行写法：devNote( 在上一行的分支上，因此回看几行
      const window = lines.slice(Math.max(0, index - 3), index + 1).join("\n");
      const devWrapped = window.includes("devNote(") || window.includes("devSuffix(");
      if (/npm run/.test(line)) {
        assert.ok(devWrapped, `${where} 的 npm 命令必须包在 devNote/devSuffix 里`);
      }
      if (/\bHTTP\b/.test(line) && !line.trim().startsWith("//")) {
        assert.ok(devWrapped || relative === join("core", "edit", "http-backend.ts"), `${where} 的状态码必须包在 devSuffix 里`);
      }
      if (/\.csv/.test(line)) {
        assert.ok(devWrapped || relative === join("views", "review", "render.ts"), `${where} 的数据文件名只允许出现在来源标注或开发环境提示里`);
      }
    });
  }

  // 技术细节节点存在且默认隐藏，线上靠 devNote 留空兜底
  const template = readFileSync(join(webRoot, "components", "edit-dialog", "index.html"), "utf8");
  assert.match(template, /id="edit-dev-hint" class="edit-detail" hidden/, "改写对话框要留一行开发环境细节");
  assert.match(template, /id="revert-dev-hint" class="edit-detail" hidden/, "撤销对话框要留一行开发环境细节");
  assert.equal(template.includes("npm run"), false, "改写对话框模板不应硬写命令");
  const patchTemplate = readFileSync(join(webRoot, "components", "patch-dialog", "index.html"), "utf8");
  assert.match(patchTemplate, /id="patch-dev-hint" class="edit-detail" hidden/, "补丁对话框要留一行开发环境细节");
  assert.equal(patchTemplate.includes("npm run"), false, "补丁对话框模板不应硬写命令");

  // 作者行不挂数据指纹：它挪到侧栏统计末尾，且只在开发环境出现
  const header = readFileSync(join(webRoot, "app", "workspace", "header.ts"), "utf8");
  assert.equal(header.includes("DEV_DETAIL"), false, "页头作者行不应再拼数据版本");
  assert.match(header, /d\.bookAuthor\.textContent = book\.author;/, "页头作者行只显示作者");
  const sidebar = readFileSync(join(webRoot, "app", "workspace", "sidebar.ts"), "utf8");
  assert.match(sidebar, /if \(DEV_DETAIL\)/, "数据版本只在开发环境出现");
  assert.match(sidebar, /stat-item stat-dev/, "数据版本应排在书目统计末尾");
  // 开发提示排在按钮之后，不再挤在对话框顶部
  const editTemplate = readFileSync(join(webRoot, "components", "edit-dialog", "index.html"), "utf8");
  const submitAt = editTemplate.indexOf('id="edit-submit"');
  const hintAt = editTemplate.indexOf('id="edit-dev-hint"');
  assert.ok(submitAt > 0 && hintAt > submitAt, "改写对话框的开发提示应排在保存按钮之后");
  // 错误文案分层：原始信息只进开发环境的技术细节
  const errors = readFileSync(join(webRoot, "shared", "errors.ts"), "utf8");
  assert.match(errors, /export function errorCopy/, "错误应统一换成一句人话");
  assert.match(errors, /DEV_DETAIL && copy\.detail/, "原始信息只在开发环境补出来");
  const dom = readFileSync(join(webRoot, "shared", "dom.ts"), "utf8");
  assert.match(dom, /retryLabel = COPY\.retry/, "重试入口应统一取词表");
  const editDialog = readFileSync(join(webRoot, "components", "edit-dialog", "index.ts"), "utf8");
  assert.match(editDialog, /COPY\.revertSubmit/, "撤销按钮文案应统一取词表");

  // 行动区两个视图共用一套按钮：编辑/撤销/定位/换视图都在同一个组件里
  const actions = readFileSync(join(webRoot, "components", "event-actions.ts"), "utf8");
  for (const action of ["edit-event", "locate-event", "revert-edit", "request-sensitive", "hide-sensitive"]) {
    assert.ok(actions.includes(`"${action}"`), `行动区应包含 ${action}`);
  }
  const inspector = readFileSync(join(webRoot, "views", "reader", "inspector.ts"), "utf8");
  assert.match(inspector, /renderEventActions\(event, "read"\)/, "阅读视图行动区应复用共享组件");
  const reviewDetail = readFileSync(join(webRoot, "views", "review", "detail.ts"), "utf8");
  assert.match(reviewDetail, /renderEventActions\(event, "review"\)/, "审阅视图行动区应复用共享组件");

  // 播报文案不带句末句号，与按钮口吻一致
  for (const relative of files.filter((item) => item.endsWith(".ts"))) {
    const source = readFileSync(join(webRoot, relative), "utf8");
    const withPeriod = [...source.matchAll(/announce\((?:`|")([^`"]*)。/g)];
    assert.equal(withPeriod.length, 0, `${relative} 的播报仍带句末句号`);
  }
});
