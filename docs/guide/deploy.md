# 构建与部署

## 环境与依赖

构建、校验与全部交互命令只需要 Node.js 24+ 与 npm。运行期依赖：Sharp（封面转码）、Ajv（Schema 校验）、`@node-rs/jieba`（收敛核对分词）。

```bash
npm install
```

`@node-rs/jieba` 是按平台分发的预编译 N-API 模块，安装不需要 node-gyp 或 C++ 工具链；默认词典由 `@node-rs/jieba/dict` 随包提供。只有 `trim` 命令首次调用时加载词典，构建与其他命令不会加载。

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
- 静态站完整示例（nginx，站点根指向 `dist/`）：

```nginx
server {
    listen 80;
    server_name _;
    root /srv/novel-proofreading/dist;
    index index.html;

    location = /data/books.json {
        add_header Cache-Control "no-store";
        try_files $uri =404;
    }
    location /data/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }
    location / {
        add_header Cache-Control "no-cache";
        try_files $uri $uri/ /index.html;
    }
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

## 三种部署形态

| 形态 | 写能力 | 说明 |
|---|---|---|
| GitHub Pages | 纯静态、patch 模式 | 无 API；阅读页改写保存为浏览器内的待导出补丁，回到仓库后用 `npm run engine -- patch <文件> --apply` 导入 |
| 自托管（`npm run serve`） | 静态 + API、server 模式 | 同一份 `dist` 直接写回正文与三张表并重建；只服务持有仓库副本的场景，不参与 CI |
| 本地开发（`npm run dev`） | Vite 中间件 + API、server 模式 | 与 `serve` 共用 `handleEditApi` |

### 纯静态托管（GitHub Pages）

- 只发布 `npm run build` 生成的 `dist/`，不启动任何服务端；没有 `/api/edit`，前端探测不到能力后进入 patch 模式。
- 阅读页改写只保存在访问者浏览器的 IndexedDB，不写服务器；需要改数据时下载补丁文件，回到仓库执行 `npm run engine -- patch <文件> --apply`。
- 缓存、压缩按上文「静态托管与缓存」「压缩」配置；不需要任何 `EDIT_*` 环境变量。
- 其他静态托管若使用自有域名/子路径，前端全部用相对路径，不需要改构建配置；不要给 `/api/edit` 配假接口，否则会干扰能力探测。

### 自托管写服务 `npm run serve`

先 `npm run build`，再启动（Node 24+；读取根目录 `.env`，配置样例见 [`.env.example`](../../.env.example)）：

```bash
npm run build
npm run serve
```

`.env` 含凭据，权限设为 `600` 且不入库（`.gitignore` 已忽略 `/.env` 与 `/.env.local`）；也可以不建文件，直接通过进程环境变量传入同名变量。

```dotenv
EDIT_ROOT=.            # 同时含书目录与 dist/data 的仓库根
EDIT_DIST_DIR=dist     # 必须落在 EDIT_ROOT 内
EDIT_HOST=127.0.0.1    # 默认只绑定 loopback
EDIT_PORT=4174
EDIT_AUTH_MODE=none    # none / token / basic
EDIT_TOKEN=            # token 模式
EDIT_BASIC_USER=       # basic 模式
EDIT_BASIC_PASSWORD=
EDIT_PATCH_HTTP=off    # 补丁 HTTP 导入默认关
```

- `none` 只能绑定 loopback，绑定非 loopback 地址会拒绝启动，且非 loopback `Host` 的请求会回 403；`token` 与 `basic` 必须提供凭据。
- 启动时打印实际监听地址、鉴权模式与静态目录。
- 静态缓存口径与 nginx 一节一致：`/data/books.json` 为 `no-store`，`/data/*`、`/assets/*` 长缓存，`index.html` 与 SPA fallback 为 `no-cache`；无 Range、无目录列表。
- 同一仓库只允许一个写进程（dev 与 serve 同时指向同一根会互相覆盖）；写队列只在进程内串行。
- 同一份 `dist` 用 `vite preview` 打开是 patch 模式，用 `serve` 打开是 server 模式。

#### 鉴权与最小权限

| `EDIT_AUTH_MODE` | 必填 | 适用场景 | 客户端行为 |
|---|---|---|---|
| `none`（默认） | 无 | 只在本机 `127.0.0.1` / `localhost` 使用 | 无鉴权头 |
| `token` | `EDIT_TOKEN` | 反向代理后的自托管写服务 | 首次写入时弹窗输入令牌，存 `localStorage` 的 `proofread:edit-token`；请求带 `Authorization: Bearer <EDIT_TOKEN>` |
| `basic` | `EDIT_BASIC_USER`、`EDIT_BASIC_PASSWORD` | 浏览器直接登录 | 401 返回 `WWW-Authenticate: Basic`，按浏览器提示登录 |

- `none` 绑定非 loopback 地址会直接拒绝启动，且只接受 loopback `Host` 直连（非 loopback Host 回 403）；把 `serve` 暴露到公网前必须改用 `token` 或 `basic`，并在反向代理上启用 TLS。反向代理层鉴权不能替代 `serve` 鉴权。
- 令牌/密码只放 `.env` 或进程环境，不写进前端、不提交；泄露后更换并重启 `serve`，已保存旧令牌的浏览器会收到 401 并重新提示。
- `EDIT_PATCH_HTTP` 默认 `off`：补丁导入走仓库内 CLI；确需 HTTP 导入时设 `on`，`POST /api/edit/patches` 仍需同源、`X-Proofread-Edit: 1` 与鉴权。

#### 反向代理示例（nginx）

推荐让 `serve` 只监听 `127.0.0.1`，由 nginx 终止 TLS 并转发：

```nginx
server {
    listen 443 ssl;
    server_name proofread.example.com;
    root /srv/novel-proofreading/dist;

    # 静态资源由 nginx 直接提供，缓存规则同上
    location = /data/books.json {
        add_header Cache-Control "no-store";
        try_files $uri =404;
    }
    location /data/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }
    location /api/edit/ {
        proxy_pass http://127.0.0.1:4174;
        proxy_set_header Host $http_host;
        proxy_set_header Origin $http_origin;
        proxy_http_version 1.1;
        proxy_buffering off;
        client_max_body_size 2m;
    }
    location / {
        add_header Cache-Control "no-cache";
        try_files $uri $uri/ /index.html;
    }
}
```

- 同源校验依赖 `Origin` 与 `Host` 一致：代理必须保留原始 `Host` 并透传 `Origin`；若改写这两个头，写请求会回 403。
- 也可以把整站都反代给 `serve`（`location / { proxy_pass http://127.0.0.1:4174; proxy_set_header Host $host; }`），由 `serve` 自己输出缓存头；此时不要在 nginx 再覆盖 `Cache-Control`。
- `serve` 不处理 Range，也不列目录；大文件/断点续传需求由 nginx 静态层满足。

#### 以 systemd 常驻（Linux）

```ini
[Unit]
Description=novel-proofreading write service
After=network.target

[Service]
Type=simple
WorkingDirectory=/srv/novel-proofreading
ExecStart=/usr/bin/npm run serve
Restart=on-failure
User=proofread
Group=proofread

[Install]
WantedBy=multi-user.target
```

- 运行用户必须对仓库根、`<书名>/ledger`、`<书名>/review`、正文文件与 `dist/` 有读写权限（写入会改正文、三张表并重建 `dist/data`）。
- 改服务端代码或 `.env` 后重启；`dist/` 静态文件按请求实时读取，重新 `npm run build` 后无需重启即可生效；通过 API 写入会自动重建 `dist/data`。
- 只运行一个写进程：不要在 systemd 之外再开 `npm run dev` / 另一个 `serve` 指向同一 `EDIT_ROOT`。
- `serve` 不参与 CI，CI 只做 `npm run verify` 与 Pages 发布；生产发布流程仍是：更新代码/数据 → `npm run verify`（含构建）→ 重启 `serve`。

#### 上线前检查

```bash
curl -s http://127.0.0.1:4174/api/edit/capabilities
# 期望：{"mode":"server","api_version":1,"apply":true,"revert":true,"patches":false,"vocabulary":true}

curl -sI http://127.0.0.1:4174/data/books.json | grep -i cache-control   # no-store
curl -sI http://127.0.0.1:4174/ | grep -i cache-control                  # no-cache
```

- 确认启动日志打印了实际监听地址、鉴权模式与静态目录。
- 确认 `EDIT_ROOT` 同时包含书目录与 `dist/data`，且 `EDIT_DIST_DIR` 在其内。
- 确认浏览器能完成一次改写并看到 `proofread:data-changed` 重载；再确认静态站（同一 `dist`）打开时顶栏出现「待导出」。
