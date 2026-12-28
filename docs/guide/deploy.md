# 构建与部署

## 环境与依赖

构建、校验与全部交互命令只需要 Node.js 24+（`engines.node >= 24`）与 npm。`npm install` 安装 devDependencies（TypeScript、Vite、`@types/node`）以及运行期依赖：Sharp（封面转码）、Ajv（Schema 校验）、`@node-rs/jieba`（收敛核对分词）。`scripts/` 下的外部工具（`fetch_qidian.mjs`、`gbk_to_utf8.mjs`、`merge_source.mjs`、`export_crlf.mjs`）同样只需 Node 24+，按需单独运行，不参与构建与检查。

```bash
npm install
```

## 职责与构建顺序

- **Vite 管前端**：以 `web/` 为根，把审阅页 `web/index.html` 与阅读页 `web/reader/index.html` 两个入口构建到 `dist/`，资源路径用相对路径（`base: "./"`），可部署在任意子路径下（如 GitHub Pages 的 `/<仓库名>/`）。`web/` 模块间保留 `.js` 后缀的 import，由 Vite 解析到同名 `.ts` 文件；`web/shared/theme-bootstrap.js` 与 `reader-bootstrap.js` 由 Vite 插件按原文内联进 HTML，保持纯 JS；阅读设置脚本前置同一份 `web/shared/reader-config.json`。
- **TS 引擎管数据**：三张表 + 正文 + `book.json` → `<out>/data/`（默认 `dist/data/`），只写数据、不复制 `web/`、不清空输出根。
- **npm 只管执行顺序**：`npm run build` 依次执行 `typecheck`、`build:web`、`build:data`。数据构建只写 `<out>/data/`，不清空前端产物；Vite 构建会先清空 `dist/`，所以完整构建必须先前端、后数据。

npm 命令总表、参数与退出码见 [cli.md](cli.md)；最常用的是 `npm run build`、`npm run build:data`、`npm run build:web`、`npm run dev`、`npm run preview`、`npm run check`。产物回归基线不占 npm 脚本，直接运行 `node src/engine/cli/baseline.ts capture|verify`（见 [../internals/engine.md](../internals/engine.md) 的「回归基线」）。

数据构建支持单书与自定义输出根，检查命令带同一个 `--out`：

```bash
node src/engine/cli/main.ts check pre            # 构建前：三表自身 + 正文编码
node src/engine/cli/main.ts build 夜明珠          # 只重建一本；其他书籍数据目录保留
node src/engine/cli/main.ts build --out public   # 可选：换个数据输出根（前端仍需 Vite 输出到 dist/）
node src/engine/cli/main.ts check all --out public
```

开发时先跑一次 `npm run build:data` 生成数据；之后重跑 `npm run build:data`，刷新页面或等版本轮询即可看到新数据。

前端在载入 JSON 的边界用 `web/core/validate/`（入口 `validate.ts`）校验并归一化数据，字段契约来自仓库根 `shared/contracts/`（`web/types/` 只做转发）。前端结构、页面口径与缓存路由见 [../reference/frontend.md](../reference/frontend.md)。

## 静态托管与缓存

完整构建后把 `dist/` 当站点根就能打开审阅台（nginx、对象存储、任意静态托管都行）：

```bash
npm run build
npm run preview
```

- 资源路径用相对路径，可部署在任意子路径下（如 GitHub Pages 的 `/<仓库名>/`）。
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

`location =` 精确匹配优先于前缀匹配，因此 `books.json` 不会被 `/data/` 的长缓存规则覆盖。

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

`gzip_types` 一定要带 `application/json`——nginx 默认只压 `text/html`，本项目的流量几乎全是 JSON 分片，漏了这一项等于没压（`index.json` 66 KB → 17 KB，单章 18 KB → 5.9 KB）。

压缩实测（2026-12-26，两本书 640 章，本地模拟部署端预压缩 gzip-9 / br-11）：全站 1,332 个文件原始 9.24 MB → gzip 3.73 MB → Brotli 3.16 MB；审阅页深链接首屏（含 CSS/JS 与选中事件的正文上下文）未压缩 170 KB → gzip 65 KB → Brotli 54 KB；阅读页夜明珠第一章 178 KB → 65 KB → 54 KB，穷鬼第一章 237 KB → 83 KB → 69 KB；单章事件分片均值 1.65 KB → gzip 0.64 KB → Brotli 0.49 KB。

## 持续集成与发布

推送到 `master` 后，GitHub Actions（`.github/workflows/pages.yml`）自动执行：

1. `actions/checkout` → `actions/setup-node`（Node 26，启用 npm 缓存）→ `npm ci`
2. `npm run build` → `npm run check`
3. `actions/configure-pages` → 上传 `dist/` 为 Pages artifact → `actions/deploy-pages`

工作流权限为 `contents: read`、`pages: write`、`id-token: write`，并发组 `${{ github.workflow }}-pages` 且不取消进行中的部署；也支持手动 `workflow_dispatch`。本地发布前按同样顺序自查：

```bash
npm run build      # tsc 类型检查 → Vite 构建前端 → TS 引擎生成数据到 dist/data/
npm run check      # 类型检查 + 测试 + 三表 + 正文编码 + 产物校验
npm run preview    # 本地预览完整产物
```
