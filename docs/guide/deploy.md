# 构建与部署

## 环境与依赖

构建、校验与全部交互命令只需要 Node.js 24+ 与 npm。运行期依赖：Sharp（封面转码）、Ajv（Schema 校验）、`@node-rs/jieba`（收敛核对分词）。

```bash
npm install
```

## 职责与构建顺序

- **Vite 管前端**：把 `web/` 单入口与按需加载的两个视图构建到 `dist/`，资源用相对路径。
- **引擎管数据**：三张表 + 正文 + `book.json` → `<out>/data/`（默认 `dist/data/`），只写数据、不清空输出根。
- **npm 只管执行顺序**：`npm run build` 依次执行 `typecheck`、`build:web`、`build:data`；`npm run verify` 在其后补上测试与数据校验，全流程只做一次类型检查、一次构建、一次测试。

命令总表见 [cli.md](cli.md)。

开发时先跑一次 `npm run build:data` 生成数据。

前端结构与页面口径见 [../reference/frontend.md](../reference/frontend.md)。

## 静态托管与缓存

完整构建后把 `dist/` 当站点根即可：

```bash
npm run build
npm run preview
```

- 数据分片带 `?v=<data_version>`，可以长缓存；`data/books.json` 必须 `no-store`，前端靠每 60 秒轮询它（以及切回标签页、窗口聚焦时）发现新构建。
- 示例（nginx）：

```nginx
location = /data/books.json {
    add_header Cache-Control "no-store";
}
location /data/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}
location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}
location / {
    add_header Cache-Control "no-cache";
}
```

## 压缩（gzip / Brotli）

构建侧不做预压缩，**部署侧开 gzip，最好再开 Brotli**。nginx 最少这几行：

```nginx
gzip on;
gzip_vary on;
gzip_types application/json text/css application/javascript text/plain image/svg+xml;
```

装了 ngx_brotli 的 nginx 再加这几行（Brotli 对 JSON 分片比 gzip 再小约 15%）：

```nginx
brotli on;
brotli_comp_level 6;
brotli_vary on;
brotli_types application/json text/css application/javascript text/plain image/svg+xml;
```

`gzip_types` 一定要带 `application/json`——nginx 默认只压 `text/html`，本项目的流量几乎全是 JSON 分片。

## 持续集成与发布

推送到 `master` 后，GitHub Actions（`.github/workflows/pages.yml`）执行：

1. `actions/checkout` → `actions/setup-node` → `npm ci`
2. `npm run verify`（构建 → 测试 → 三表 / 正文编码 / 产物校验）
3. `actions/configure-pages` → 上传 `dist/` 为 Pages artifact → `actions/deploy-pages`

本地发布前执行 `npm run verify`、`npm run preview`。
