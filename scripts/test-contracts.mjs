// 契约与边界测试：真实产物 + 运行时解析 + 设置模型 + 请求闸门 + 按需加载
// 零额外依赖：用 Vite 的 SSR 模块加载直接跑 web/ 下的 TypeScript 模块
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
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
const { locateChapter } = await server.ssrLoadModule("/core/book-model.ts");
const { loadWorkspaceRoute } = await server.ssrLoadModule("/app/loader.ts");
const { parseRoute, bookHash, chapterHash, unassignedHash } = await server.ssrLoadModule("/app/router.ts");
const editModel = await server.ssrLoadModule("/core/edit-model.ts");
const { parseCategoryVocabulary } = await server.ssrLoadModule("/core/validate/vocabulary.ts");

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
    schema_version: "3.1.0",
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
  assert.equal(validate.parseIndex(rawIndex()).schema_version, "3.1.0");
  assert.throws(() => validate.parseIndex(rawIndex({ schema_version: "3.0.0" })), /低于最低支持版本/);
  assert.throws(() => validate.parseIndex(rawIndex({ schema_version: "3.2.0" })), /高于最高支持版本/);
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
      textAlign: "justify",
      color: "",
      backgroundColor: "",
      preset: "theme",
    },
    ranges: {
      fontSize: { min: 15, max: 28 },
      lineHeight: { min: 1.6, max: 2.4 },
      letterSpacing: { min: -0.02, max: 0.08 },
      paragraphGap: { min: 0.8, max: 2.4 },
      readingWidth: { min: 28, max: 56 },
    },
    fontWeights: [400, 500, 600],
    fonts: {
      serif: "a", kai: "a", fangsong: "a", sans: "a", yahei: "a", youyuan: "a", dengxian: "a", system: "a",
    },
    presets: {
      theme: { label: "主题", color: "", backgroundColor: "" },
      paper: { label: "纸白", color: "#000", backgroundColor: "#fff" },
      sepia: { label: "羊皮", color: "#000", backgroundColor: "#fff" },
      green: { label: "护眼", color: "#000", backgroundColor: "#fff" },
      night: { label: "夜间", color: "#fff", backgroundColor: "#000" },
    },
  };
  assert.equal(config.parseReaderConfig(valid).settingsKey, "k");
  assert.throws(() => config.parseReaderConfig({ ...valid, settingsKey: 1 }), /settingsKey 应为字符串/);
  assert.throws(() => config.parseReaderConfig({ ...valid, fontWeights: [] }), /fontWeights 应为非空数字数组/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    ranges: { ...valid.ranges, fontSize: { min: 30, max: 20 } },
  }), /ranges\.fontSize\.min 不能大于 max/);
  assert.throws(() => config.parseReaderConfig({
    ...valid,
    defaults: { ...valid.defaults, fontFamily: "comic" },
  }), /defaults\.fontFamily/);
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

test("路由解析：新路由、旧链接映射与链接生成", () => {
  const read = parseRoute("#/book/b/chapter/ch1/read");
  assert.equal(read.kind, "chapter");
  assert.equal(read.mode, "read");
  assert.equal(read.chapterId, "ch1");
  assert.equal(read.eventId, null);

  const reviewEvent = parseRoute("#/book/b/chapter/ch1/review/event/ev1");
  assert.equal(reviewEvent.mode, "review");
  assert.equal(reviewEvent.eventId, "ev1");

  const legacyChapter = parseRoute("#/book/b/chapter/ch1/event/ev2");
  assert.equal(legacyChapter.kind, "chapter");
  assert.equal(legacyChapter.mode, "review");
  assert.equal(legacyChapter.eventId, "ev2");

  const bookRead = parseRoute("#/book/b/read");
  assert.equal(bookRead.kind, "book");
  assert.equal(bookRead.mode, "read");

  const legacyBook = parseRoute("#/book/b");
  assert.equal(legacyBook.kind, "book");
  assert.equal(legacyBook.mode, "review");

  const unassigned = parseRoute("#/book/b/unassigned/review/event/ev3");
  assert.equal(unassigned.kind, "unassigned");
  assert.equal(unassigned.mode, "review");
  assert.equal(unassigned.eventId, "ev3");

  const legacyUnassigned = parseRoute("#/book/b/unassigned/event/ev4");
  assert.equal(legacyUnassigned.kind, "unassigned");
  assert.equal(legacyUnassigned.eventId, "ev4");

  const root = parseRoute("#/");
  assert.equal(root.kind, "root");
  assert.equal(root.mode, "review");

  const decoded = parseRoute("#/book/%E4%B9%A6/chapter/c%201/read");
  assert.equal(decoded.slug, "书");
  assert.equal(decoded.chapterId, "c 1");

  assert.equal(bookHash("书", "read"), "#/book/%E4%B9%A6/read");
  assert.equal(chapterHash("b", "c 1", "review", "ev/1"), "#/book/b/chapter/c%201/review/event/ev%2F1");
  assert.equal(unassignedHash("b"), "#/book/b/unassigned/review");
  assert.equal(unassignedHash("b", "ev1"), "#/book/b/unassigned/review/event/ev1");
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

test("页面元信息：单入口带 favicon、theme-color 与共享外框资源", () => {
  const html = readFileSync(join(webRoot, "index.html"), "utf8");
  assert.match(html, /rel="icon"/, "index.html 缺少 favicon");
  assert.match(html, /name="theme-color"/, "index.html 缺少 theme-color");
  assert.match(html, /shared\/theme-bootstrap\.js/, "index.html 缺少主题预置脚本");
  assert.match(html, /shared\/reader-bootstrap\.js/, "index.html 缺少阅读设置预置脚本");
  assert.match(html, /styles\/workspace\.css/, "index.html 缺少共享工作区样式");
  assert.match(html, /<script type="module" src="app\.ts"><\/script>/, "index.html 应只加载应用入口");
  assert.equal(existsSync(join(webRoot, "reader", "index.html")), false, "阅读页不应再有独立入口");
  const readerView = readFileSync(join(webRoot, "views", "reader", "index.ts"), "utf8");
  const reviewView = readFileSync(join(webRoot, "views", "review", "index.ts"), "utf8");
  assert.match(readerView, /styles\/reader\.css/, "阅读视图应动态加载自身样式");
  assert.match(reviewView, /styles\/review\.css/, "审阅视图应动态加载自身样式");
});

test("阅读页改写：最小核、重叠判断、请求校验与分类词表解析", () => {
  assert.deepEqual(editModel.changeCore("有点", "优点"), { prefixLength: 0, beforeCore: "有", afterCore: "优" });
  assert.deepEqual(editModel.changeCore("有点", "有点儿"), { prefixLength: 2, beforeCore: "", afterCore: "儿" });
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
