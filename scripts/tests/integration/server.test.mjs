// 自托管写服务集成测试：能力探测、静态缓存、API 404、路径越界与鉴权 fail-closed
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { loadServerConfig } from "../../../src/server/config.ts";
import { capabilitiesFor } from "../../../src/server/capabilities.ts";
import { createServerFor } from "../../../src/server/main.ts";
import { resolveBook } from "../../../src/engine/common/paths.ts";
import { loadBook } from "../../../src/engine/ledger/inputs.ts";
import { ROOT } from "../helpers.mjs";
import { withTempDirAsync } from "../helpers.mjs";

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
}

async function close(server) {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

async function withServer(config, run) {
  const server = createServerFor(config);
  const base = await listen(server);
  try {
    return await run(base);
  } finally {
    await close(server);
  }
}

function postJson(base, path, body, headers = {}) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Proofread-Write": "1", ...headers },
    body: JSON.stringify(body),
  });
}

test("能力探测：dev 与 serve 两个入口的 capabilities 字段一致", async () => {
  const devConfig = loadServerConfig({ WRITE_ROOT: ROOT }, ROOT);
  const serveConfig = loadServerConfig({ WRITE_ROOT: ROOT, WRITE_HOST: "127.0.0.1" }, ROOT);
  assert.deepEqual(capabilitiesFor(devConfig.patchHttp), capabilitiesFor(serveConfig.patchHttp));
  await withServer(serveConfig, async (base) => {
    const response = await fetch(`${base}/api/write/capabilities`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.equal(body.status, "success");
    assert.deepEqual(body.data, {
      mode: "server",
      api_version: 2,
      write_text: true,
      restore_text: true,
      delete_event: true,
      import_patches: false,
      vocabulary: true,
    });
    assert.deepEqual(body.data, capabilitiesFor(devConfig.patchHttp));
  });
});

test("JSend 封套：成功带 data，前置条件失败带 data.message，静态入口 405 同样是 fail", async () => {
  const config = loadServerConfig({ WRITE_ROOT: ROOT }, ROOT);
  await withServer(config, async (base) => {
    const vocabulary = await fetch(`${base}/api/write/vocabulary`);
    assert.equal(vocabulary.status, 200);
    const vocabularyBody = await vocabulary.json();
    assert.equal(vocabularyBody.status, "success");
    assert.equal(typeof vocabularyBody.data.version, "number");
    assert.ok(Array.isArray(vocabularyBody.data.primaries));
    assert.ok(Array.isArray(vocabularyBody.data.secondaries));

    const wrongMethod = await postJson(base, "/api/write/capabilities", {});
    assert.equal(wrongMethod.status, 405);
    const wrongMethodBody = await wrongMethod.json();
    assert.equal(wrongMethodBody.status, "fail");
    assert.equal(typeof wrongMethodBody.data.message, "string");

    const staticPost = await fetch(`${base}/data/books.json`, { method: "POST" });
    assert.equal(staticPost.status, 405);
    const staticBody = await staticPost.json();
    assert.equal(staticBody.status, "fail");
  });
});

test("API 未知子路径回 JSON 404，不落到 SPA fallback", async () => {
  const config = loadServerConfig({ WRITE_ROOT: ROOT }, ROOT);
  await withServer(config, async (base) => {
    for (const path of ["/api/write/nope", "/api/write/", "/api/write/text/extra"]) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, 404, path);
      assert.match(response.headers.get("content-type"), /application\/json/, path);
      const body = await response.json();
      assert.equal(body.status, "fail", path);
      assert.equal(typeof body.data.message, "string", path);
    }
  });
});

test("自带静态服务：缓存头、MIME、SPA fallback 与无目录列表", async () => {
  await withTempDirAsync(async (dir) => {
    mkdirSync(join(dir, "dist", "data"), { recursive: true });
    mkdirSync(join(dir, "dist", "assets"), { recursive: true });
    writeFileSync(join(dir, "dist", "index.html"), "<!doctype html><title>站</title>");
    writeFileSync(join(dir, "dist", "data", "books.json"), "{}");
    writeFileSync(join(dir, "dist", "data", "x.json"), "{}");
    writeFileSync(join(dir, "dist", "assets", "app.js"), "console.log(1)");
    writeFileSync(join(dir, "dist", "robots.txt"), "User-agent: *");
    mkdirSync(join(dir, "dist", "data", "test-book"), { recursive: true });
    writeFileSync(join(dir, "dist", "data", "test-book", "manifest.json"), "{}");
    writeFileSync(join(dir, "dist", "data", "test-book", "needs_review.csv"), "");
    const config = loadServerConfig({ WRITE_ROOT: dir, WRITE_DIST_DIR: "dist" }, dir);
    await withServer(config, async (base) => {
      const books = await fetch(`${base}/data/books.json`);
      assert.equal(books.headers.get("cache-control"), "no-store");
      assert.match(books.headers.get("content-type"), /application\/json/);

      const data = await fetch(`${base}/data/x.json?v=1`);
      assert.equal(data.headers.get("cache-control"), "public, max-age=31536000, immutable");

      const asset = await fetch(`${base}/assets/app.js`);
      assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
      assert.match(asset.headers.get("content-type"), /javascript/);

      const index = await fetch(`${base}/`);
      assert.equal(index.headers.get("cache-control"), "no-cache");
      assert.match(index.headers.get("content-type"), /text\/html/);

      const spa = await fetch(`${base}/book/some-route`);
      assert.equal(spa.status, 200);
      assert.equal(spa.headers.get("cache-control"), "no-cache");
      assert.match(spa.headers.get("content-type"), /text\/html/);

      const missing = await fetch(`${base}/missing.json`);
      assert.equal(missing.status, 404);

      const dirList = await fetch(`${base}/assets/`);
      assert.equal(dirList.status, 404);

      const range = await fetch(`${base}/assets/app.js`, { headers: { Range: "bytes=0-1" } });
      assert.equal(range.status, 200);
      assert.equal(range.headers.get("accept-ranges"), "none");

      const manifest = await fetch(`${base}/data/test-book/manifest.json`);
      assert.equal(manifest.status, 404);
      const needsReview = await fetch(`${base}/data/test-book/needs_review.csv`);
      assert.equal(needsReview.status, 404);
      const dotfile = await fetch(`${base}/.env`);
      assert.equal(dotfile.status, 404);
    });
  });
});

test("子路径部署：SITE_BASE 一处决定静态前缀与接口基址", async () => {
  await withTempDirAsync(async (dir) => {
    mkdirSync(join(dir, "dist", "assets"), { recursive: true });
    writeFileSync(join(dir, "dist", "index.html"), "<!doctype html><title>站</title>");
    writeFileSync(join(dir, "dist", "assets", "app.js"), "console.log(1)");

    const config = loadServerConfig({ WRITE_ROOT: dir, WRITE_DIST_DIR: "dist", SITE_BASE: "/novel/" }, dir);
    assert.equal(config.siteBase, "/novel");
    assert.equal(config.apiBase, "/novel/api/write");

    await withServer(config, async (base) => {
      // 接口：挂载点下的基址可用，旧根路径不再命中 JSON
      const capabilities = await fetch(`${base}/novel/api/write/capabilities`);
      assert.equal(capabilities.status, 200);
      assert.match(capabilities.headers.get("content-type"), /application\/json/);
      const stale = await fetch(`${base}/api/write/capabilities`);
      assert.doesNotMatch(stale.headers.get("content-type") ?? "", /application\/json/);

      // 静态：前缀内可访问，前缀外 404
      assert.match((await fetch(`${base}/novel/`)).headers.get("content-type"), /text\/html/);
      assert.equal((await fetch(`${base}/novel/assets/app.js`)).status, 200);
      assert.equal((await fetch(`${base}/assets/app.js`)).status, 404);
      assert.equal((await fetch(`${base}/`)).status, 404);
      // SPA fallback 也只在挂载点内生效
      assert.equal((await fetch(`${base}/novel/book/some-route`)).status, 200);
    });
  });

  // 缺尾斜杠按目录补齐；非法挂载点在启动配置阶段就失败
  assert.equal(loadServerConfig({ WRITE_ROOT: ROOT, SITE_BASE: "/novel" }, ROOT).siteBase, "/novel");
  assert.throws(() => loadServerConfig({ WRITE_ROOT: ROOT, SITE_BASE: "/api/../etc" }, ROOT), /不能包含/);
  assert.throws(() => loadServerConfig({ WRITE_ROOT: ROOT, SITE_BASE: "novel/" }, ROOT), /SITE_BASE/);
});

test("符号链接：静态服务与书目解析都拒绝逃逸", async (t) => {
  await withTempDirAsync(async (dir) => {
    mkdirSync(join(dir, "dist"), { recursive: true });
    mkdirSync(join(dir, "outside"), { recursive: true });
    writeFileSync(join(dir, "outside", "secret.txt"), "secret");
    writeFileSync(join(dir, "dist", "index.html"), "<!doctype html>");
    try {
      symlinkSync(join(dir, "outside"), join(dir, "dist", "leak"), process.platform === "win32" ? "junction" : "dir");
      symlinkSync(join(dir, "outside"), join(dir, "link"), process.platform === "win32" ? "junction" : "dir");
    } catch {
      t.skip("当前环境无法创建符号链接");
      return;
    }
    const config = loadServerConfig({ WRITE_ROOT: dir, WRITE_DIST_DIR: "dist" }, dir);
    await withServer(config, async (base) => {
      const response = await fetch(`${base}/leak/secret.txt`);
      assert.equal(response.status, 403);
    });
    assert.throws(() => resolveBook("link", dir), /符号链接|越界/);
  });
});

test("book.json：sources 与 cover 路径不得越出书目录", async () => {
  await withTempDirAsync(async (dir) => {
    const bookDir = join(dir, "book");
    mkdirSync(bookDir, { recursive: true });
    const base = {
      slug: "test-book",
      title: "测试书",
      author: "测试作者",
      visibility: "private",
      volume_mode: "auto",
      sources: {
        main_text: "main.txt",
        chapters_csv: "ledger/chapters.csv",
        events_csv: "../events.csv",
        review_csv: "review/review_decisions.csv",
      },
    };
    writeFileSync(join(bookDir, "book.json"), JSON.stringify(base));
    assert.throws(() => loadBook(bookDir), /sources\.events_csv 路径无效/);
    writeFileSync(join(bookDir, "book.json"), JSON.stringify({
      ...base,
      sources: { ...base.sources, events_csv: "ledger/events.csv" },
      cover: "../cover.png",
    }));
    assert.throws(() => loadBook(bookDir), /cover 路径无效/);
  });
});

test("路径越界：book 带 ../ 指到根目录外回 400", async () => {
  const config = loadServerConfig({ WRITE_ROOT: ROOT }, ROOT);
  await withServer(config, async (base) => {
    const response = await postJson(base, "/api/write/text", {
      book: "../outside",
      change: {
        chapter_id: "c", paragraph_id: "p", paragraph_text: "甲", start: 0, end: 1,
        before: "甲", after: "乙", category: "word_correction", subcategory: "",
        description: "", reason: "",
      },
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.status, "fail");
    assert.match(body.data.message, /越界/);
  });
});

test("配置：WRITE_DIST_DIR 必须落在 WRITE_ROOT 内", () => {
  assert.throws(
    () => loadServerConfig({ WRITE_ROOT: ROOT, WRITE_DIST_DIR: "../outside" }, ROOT),
    /必须落在 WRITE_ROOT 内/,
  );
  assert.throws(
    () => loadServerConfig({ WRITE_ROOT: ROOT, WRITE_DIST_DIR: "." }, ROOT),
    /必须落在 WRITE_ROOT 内/,
  );
});

test("鉴权：none 不能绑定非 loopback；token 与 basic 要求凭据", async () => {
  assert.throws(
    () => loadServerConfig({ WRITE_ROOT: ROOT, WRITE_HOST: "0.0.0.0", WRITE_AUTH_MODE: "none" }, ROOT),
    /只能绑定 loopback/,
  );
  assert.throws(
    () => loadServerConfig({ WRITE_ROOT: ROOT, WRITE_AUTH_MODE: "token" }, ROOT),
    /需要 WRITE_TOKEN/,
  );
  assert.throws(
    () => loadServerConfig({ WRITE_ROOT: ROOT, WRITE_AUTH_MODE: "session" }, ROOT),
    /只支持 none \/ token \/ basic/,
  );

  const tokenConfig = loadServerConfig({ WRITE_ROOT: ROOT, WRITE_AUTH_MODE: "token", WRITE_TOKEN: "s3cret" }, ROOT);
  await withServer(tokenConfig, async (base) => {
    const anonymousDrop = await postJson(base, "/api/write/delete-event", { book: "夜明珠", eventId: "x" });
    assert.equal(anonymousDrop.status, 401);
    const anonymous = await postJson(base, "/api/write/restore-text", { book: "夜明珠", eventId: "x" });
    assert.equal(anonymous.status, 401);
    const anonymousBody = await anonymous.json();
    assert.equal(anonymousBody.status, "fail");
    const authorized = await postJson(base, "/api/write/restore-text", { book: "夜明珠", eventId: "x" }, {
      Authorization: "Bearer s3cret",
    });
    assert.notEqual(authorized.status, 401);
  });

  const basicConfig = loadServerConfig(
    { WRITE_ROOT: ROOT, WRITE_AUTH_MODE: "basic", WRITE_BASIC_USER: "u", WRITE_BASIC_PASSWORD: "p" },
    ROOT,
  );
  await withServer(basicConfig, async (base) => {
    const anonymousDrop = await postJson(base, "/api/write/delete-event", { book: "夜明珠", eventId: "x" });
    assert.equal(anonymousDrop.status, 401);
    const anonymous = await postJson(base, "/api/write/restore-text", { book: "夜明珠", eventId: "x" });
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.headers.get("www-authenticate"), /Basic/);
    const authorized = await postJson(base, "/api/write/restore-text", { book: "夜明珠", eventId: "x" }, {
      Authorization: `Basic ${Buffer.from("u:p").toString("base64")}`,
    });
    assert.notEqual(authorized.status, 401);
  });
});

test("none 模式：非 loopback Host 拒绝，请求体过大回 413 而非重置连接", async () => {
  const config = loadServerConfig({ WRITE_ROOT: ROOT }, ROOT);
  await withServer(config, async (base) => {
    const url = new URL(base);
    const hostStatus = await new Promise((resolve, reject) => {
      const req = httpRequest({
        host: "127.0.0.1",
        port: Number(url.port),
        path: "/api/write/capabilities",
        headers: { Host: "evil.example:4174" },
      }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(hostStatus, 403);
    const invalidLoopback = await new Promise((resolve, reject) => {
      const req = httpRequest({
        host: "127.0.0.1",
        port: Number(url.port),
        path: "/api/write/capabilities",
        headers: { Host: "127.999.999.999:4174" },
      }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(invalidLoopback, 403);

    const big = "x".repeat(1024 * 1024 + 16);
    const response = await postJson(base, "/api/write/text", { book: "x", change: big });
    assert.equal(response.status, 413);
    const body = await response.json();
    assert.equal(body.status, "fail");
    assert.equal(typeof body.data.message, "string");
  });
});
