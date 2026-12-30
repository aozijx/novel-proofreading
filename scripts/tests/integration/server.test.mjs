// 自托管写服务集成测试：能力探测、静态缓存、API 404、路径越界与鉴权 fail-closed
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { loadServerConfig } from "../../../src/server/config.ts";
import { capabilitiesFor } from "../../../src/server/edit-api.ts";
import { createServerFor } from "../../../src/server/main.ts";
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
    headers: { "Content-Type": "application/json", "X-Proofread-Edit": "1", ...headers },
    body: JSON.stringify(body),
  });
}

test("能力探测：dev 与 serve 两个入口的 capabilities 字段一致", async () => {
  const devConfig = loadServerConfig({ EDIT_ROOT: ROOT }, ROOT);
  const serveConfig = loadServerConfig({ EDIT_ROOT: ROOT, EDIT_HOST: "127.0.0.1" }, ROOT);
  assert.deepEqual(capabilitiesFor(devConfig), capabilitiesFor(serveConfig));
  await withServer(serveConfig, async (base) => {
    const response = await fetch(`${base}/api/edit/capabilities`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.deepEqual(body, {
      mode: "server",
      api_version: 1,
      apply: true,
      revert: true,
      patches: false,
      vocabulary: true,
    });
    assert.deepEqual(body, capabilitiesFor(devConfig));
  });
});

test("API 未知子路径回 JSON 404，不落到 SPA fallback", async () => {
  const config = loadServerConfig({ EDIT_ROOT: ROOT }, ROOT);
  await withServer(config, async (base) => {
    for (const path of ["/api/edit/nope", "/api/edit/", "/api/edit/apply/extra"]) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, 404, path);
      assert.match(response.headers.get("content-type"), /application\/json/, path);
      const body = await response.json();
      assert.equal(body.ok, false, path);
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
    const config = loadServerConfig({ EDIT_ROOT: dir, EDIT_DIST_DIR: "dist" }, dir);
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
    });
  });
});

test("路径越界：book 带 ../ 指到根目录外回 400", async () => {
  const config = loadServerConfig({ EDIT_ROOT: ROOT }, ROOT);
  await withServer(config, async (base) => {
    const response = await postJson(base, "/api/edit/apply", {
      book: "../outside",
      edit: {
        chapter_id: "c", paragraph_id: "p", paragraph_text: "甲", start: 0, end: 1,
        before: "甲", after: "乙", category: "word_correction", subcategory: "",
        description: "", reason: "",
      },
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.error, /越界/);
  });
});

test("配置：EDIT_DIST_DIR 必须落在 EDIT_ROOT 内", () => {
  assert.throws(
    () => loadServerConfig({ EDIT_ROOT: ROOT, EDIT_DIST_DIR: "../outside" }, ROOT),
    /必须落在 EDIT_ROOT 内/,
  );
  assert.throws(
    () => loadServerConfig({ EDIT_ROOT: ROOT, EDIT_DIST_DIR: "." }, ROOT),
    /必须落在 EDIT_ROOT 内/,
  );
});

test("鉴权：none 不能绑定非 loopback；token 与 basic 要求凭据", async () => {
  assert.throws(
    () => loadServerConfig({ EDIT_ROOT: ROOT, EDIT_HOST: "0.0.0.0", EDIT_AUTH_MODE: "none" }, ROOT),
    /只能绑定 loopback/,
  );
  assert.throws(
    () => loadServerConfig({ EDIT_ROOT: ROOT, EDIT_AUTH_MODE: "token" }, ROOT),
    /需要 EDIT_TOKEN/,
  );
  assert.throws(
    () => loadServerConfig({ EDIT_ROOT: ROOT, EDIT_AUTH_MODE: "session" }, ROOT),
    /只支持 none \/ token \/ basic/,
  );

  const tokenConfig = loadServerConfig({ EDIT_ROOT: ROOT, EDIT_AUTH_MODE: "token", EDIT_TOKEN: "s3cret" }, ROOT);
  await withServer(tokenConfig, async (base) => {
    const anonymous = await postJson(base, "/api/edit/revert", { book: "夜明珠", eventId: "x" });
    assert.equal(anonymous.status, 401);
    const authorized = await postJson(base, "/api/edit/revert", { book: "夜明珠", eventId: "x" }, {
      Authorization: "Bearer s3cret",
    });
    assert.notEqual(authorized.status, 401);
  });

  const basicConfig = loadServerConfig(
    { EDIT_ROOT: ROOT, EDIT_AUTH_MODE: "basic", EDIT_BASIC_USER: "u", EDIT_BASIC_PASSWORD: "p" },
    ROOT,
  );
  await withServer(basicConfig, async (base) => {
    const anonymous = await postJson(base, "/api/edit/revert", { book: "夜明珠", eventId: "x" });
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.headers.get("www-authenticate"), /Basic/);
    const authorized = await postJson(base, "/api/edit/revert", { book: "夜明珠", eventId: "x" }, {
      Authorization: `Basic ${Buffer.from("u:p").toString("base64")}`,
    });
    assert.notEqual(authorized.status, 401);
  });
});

test("none 模式：非 loopback Host 拒绝，请求体过大回 413 而非重置连接", async () => {
  const config = loadServerConfig({ EDIT_ROOT: ROOT }, ROOT);
  await withServer(config, async (base) => {
    const url = new URL(base);
    const hostStatus = await new Promise((resolve, reject) => {
      const req = httpRequest({
        host: "127.0.0.1",
        port: Number(url.port),
        path: "/api/edit/capabilities",
        headers: { Host: "evil.example:4174" },
      }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(hostStatus, 403);

    const big = "x".repeat(1024 * 1024 + 16);
    const response = await postJson(base, "/api/edit/apply", { book: "x", edit: big });
    assert.equal(response.status, 413);
    const body = await response.json();
    assert.equal(body.ok, false);
  });
});
