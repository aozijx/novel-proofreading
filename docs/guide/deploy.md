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
| GitHub Pages | 纯静态、patch 模式 | 无 API；阅读页改写保存为浏览器内的待导出补丁，回到仓库后用 `npm run engine -- import-patch <文件> --write` 导入 |
| 自托管（`npm run serve`） | 静态 + API、server 模式 | 同一份 `dist` 直接写回正文与三张表并重建；只服务持有仓库副本的场景，不参与 CI |
| 本地开发（`npm run dev`） | Vite 中间件 + API、server 模式 | 与 `serve` 共用 `handleWriteApi` |

### 纯静态托管（GitHub Pages）

- 只发布 `npm run build` 生成的 `dist/`，不启动任何服务端；没有 `/api/write`，前端探测不到能力后进入 patch 模式。
- 阅读页改写只保存在访问者浏览器的 IndexedDB，不写服务器；需要改数据时下载补丁文件，回到仓库执行 `npm run engine -- import-patch <文件> --write`。
- 缓存、压缩按上文「静态托管与缓存」「压缩」配置；不需要任何 `WRITE_*` 环境变量（`SITE_BASE` 除外，它决定站点挂载点，构建与静态托管同样使用）。
- 其他静态托管若使用自有域名/子路径，缺省 `SITE_BASE=./` 已按相对路径工作，不用改构建配置；只有需要固定前缀（例如同一域名下多站点）时才设 `SITE_BASE=/novel/` 重新构建。不要给接口路径配假接口，否则会干扰能力探测。

### 自托管写服务 `npm run serve`

先 `npm run build`，再启动（Node 24+；读取根目录 `.env`，配置样例见 [`.env.example`](../../.env.example)）：

站点挂载点只声明一处：`SITE_BASE` 同时决定构建的 `base`、服务端的静态前缀和接口基址（根站点 `/api/write`，`SITE_BASE=/novel/` 则为 `/novel/api/write`）。子路径部署时构建与服务必须用同一个值，否则前端探测不到接口、退回 patch 模式。

```bash
npm run build
npm run serve
```

`.env` 含凭据，权限设为 `600` 且不入库（`.gitignore` 已忽略 `/.env` 与 `/.env.local`）；也可以不建文件，直接通过进程环境变量传入同名变量。

```dotenv
WRITE_ROOT=.            # 同时含书目录与 dist/data 的仓库根
WRITE_DIST_DIR=dist     # 必须落在 WRITE_ROOT 内
WRITE_HOST=127.0.0.1    # 默认只绑定 loopback
WRITE_PORT=4174
WRITE_AUTH_MODE=none    # none / token / basic
WRITE_TOKEN=            # token 模式
WRITE_BASIC_USER=       # basic 模式
WRITE_BASIC_PASSWORD=
WRITE_PATCH_HTTP=off    # 补丁 HTTP 导入默认关
SITE_BASE=./            # 站点挂载点，构建与服务共用一个值
```

- `none` 只能绑定 loopback，绑定非 loopback 地址会拒绝启动，且非 loopback `Host` 的请求会回 403；`token` 与 `basic` 必须提供凭据。
- 启动时打印实际监听地址、鉴权模式与静态目录。
- 静态缓存口径与 nginx 一节一致：`/data/books.json` 为 `no-store`，`/data/*`、`/assets/*` 长缓存，`index.html` 与 SPA fallback 为 `no-cache`；无 Range、无目录列表。
- 同一仓库只允许一个写进程（dev 与 serve 同时指向同一根会互相覆盖）；写队列只在进程内串行。
- 同一份 `dist` 用 `vite preview` 打开是 patch 模式，用 `serve` 打开是 server 模式。

#### 鉴权与最小权限

| `WRITE_AUTH_MODE` | 必填 | 适用场景 | 客户端行为 |
|---|---|---|---|
| `none`（默认） | 无 | 只在本机 `127.0.0.1` / `localhost` 使用 | 无鉴权头 |
| `token` | `WRITE_TOKEN` | 反向代理后的自托管写服务 | 首次写入时弹窗输入令牌，存 `localStorage` 的 `proofread:write-token`；请求带 `Authorization: Bearer <WRITE_TOKEN>` |
| `basic` | `WRITE_BASIC_USER`、`WRITE_BASIC_PASSWORD` | 浏览器直接登录 | 401 返回 `WWW-Authenticate: Basic`，按浏览器提示登录 |

- `none` 绑定非 loopback 地址会直接拒绝启动，且只接受 loopback `Host` 直连；检测到 `X-Forwarded-For` / `X-Forwarded-Host` / `Forwarded` / `X-Real-IP` 等代理头也回 403。把 `serve` 暴露到公网前必须改用 `token` 或 `basic`，并在反向代理上启用 TLS。反向代理层鉴权不能替代 `serve` 鉴权。
- 当前 `visibility`（`private` / `public`）只是产物元数据，**不是访问控制**；静态站会暴露 `dist/data/` 下所有已构建书籍。`serve` 不提供 `manifest.json`、`needs_review.csv`、dotfile 与符号链接，但 Pages/自有 nginx 仍需自行限制私密数据。
- 令牌/密码只放 `.env` 或进程环境，不写进前端、不提交；泄露后更换并重启 `serve`，已保存旧令牌的浏览器会收到 401 并重新提示。
- `WRITE_PATCH_HTTP` 默认 `off`：补丁导入走仓库内 CLI；确需 HTTP 导入时设 `on`，`POST /api/write/import-patches` 仍需同源、`X-Proofread-Write: 1` 与鉴权。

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
    # 子路径部署时前缀与 SITE_BASE 一致，例如 SITE_BASE=/novel/ 时改为 location /novel/api/write/
    location /api/write/ {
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
- 只运行一个写进程：不要在 systemd 之外再开 `npm run dev` / 另一个 `serve` 指向同一 `WRITE_ROOT`。
- `serve` 不参与 CI，CI 只做 `npm run verify` 与 Pages 发布；生产发布流程仍是：更新代码/数据 → `npm run verify`（含构建）→ 重启 `serve`。

#### 配置注意事项

- **路径与符号链接**：`book.json` 的 `sources.*` 与 `cover` 必须是书目录内的相对路径，不能含 `..`、不能是绝对路径、路径上不能有符号链接；否则 `loadBook` / 构建直接报错。`WRITE_ROOT` 同时包含书目录与 `dist/data`，`WRITE_DIST_DIR` 必须落在 `WRITE_ROOT` 内且不能通过软链逃出。`dist/` 内不要放符号链接。
- **`visibility` 不是访问控制**：当前 `private` / `public` 只是产物元数据，静态站会暴露 `dist/data/` 下所有已构建书籍。仓库两本书目前都是 `private`；若需要真正私密，必须做部署隔离（单独构建公开书目、私有内容放独立受保护的部署/分支），或在反向代理上做访问控制。不要把含私有书的 `dist/` 直接发布到公开 Pages。
- **静态托管的内部文件**：`serve` 与 `npm run dev` 会拒绝 dotfile、符号链接、未知扩展名、`.map`、`manifest.json`、`needs_review.csv`；但 Pages 与直接托管 `dist/` 的 nginx 不会自动继承这些限制。Pages 无法配置自定义拒绝规则，发布前确认 `dist/` 不含不能公开的内容；nginx 至少加下面的规则：

```nginx
autoindex off;
disable_symlinks on;              # 若运行环境不支持或无权限，改为确保 dist 内没有任何软链
location ~* /(?:manifest\.json|needs_review\.csv)$ { return 404; }
location ~ /\. { return 404; }
location ~* \.map$ { return 404; }
```

- **`serve` 的网络边界**：`none` 只接受 loopback 绑定、loopback `Host` 直连，并拒绝带 `X-Forwarded-*` / `Forwarded` / `X-Real-IP` 的请求；反向代理对外提供服务时必须用 `token` 或 `basic`，`Host` 保留原始域名，`Origin` 原样透传。代理层鉴权不能替代 `serve` 鉴权；`none` 一旦被代理改写透传就失去“只允许本机”的语义。
- **凭据与 TLS**：`token` / `basic` 本身不提供加密，非 loopback 监听或公网访问必须放在 TLS 反向代理后；`serve` 启动时会对非 loopback 明文监听打印警告。`.env` 设 `600` 权限且不入库；令牌存于浏览器 `localStorage`，换令牌后旧浏览器会重新提示。认证失败按来源限速（每分钟 20 次，超限 429）。
- **补丁 HTTP 导入**：`WRITE_PATCH_HTTP` 默认 `off`；开启后 `POST /api/write/import-patches` 与 `text` / `restore-text` / `delete-event` 一样需要鉴权、同源和 `X-Proofread-Write: 1`，单批最多 50 条，补丁版本只接受 2，写队列深度 8（超限 429）。
- **接口响应格式**：`/api/write/*` 与自托管入口的 JSON 响应统一为 JSend 封套：成功 `{ status: "success", data }`，前置条件失败 `{ status: "fail", data: { message, reason? } }`，服务端异常 `{ status: "error", message, code }`（详见 [../internals/engine.md](../internals/engine.md) 的「写接口」）。自写脚本读取错误文案时，`fail` 取 `data.message`，`error` 取 `message`。
- **词表位置**：`contracts/category_map.json` 由引擎按代码模块位置定位，与 `WRITE_ROOT` 无关；`serve` 的写入校验与 `GET /api/write/vocabulary` 下发读同一份文件。调整分类词表要修改代码检出里的 `contracts/category_map.json` 并重建（会改变 `build_version`），不要把副本放到 `WRITE_ROOT` 下期望生效。
- **静态缓存与压缩**：直接托管 `dist/` 时仍要保留 `/data/books.json` 的 `no-store` 与 `/data/`、`/assets/` 的长缓存；压缩在部署侧开启（见上文）。

#### 上线前检查

```bash
curl -s http://127.0.0.1:4174/api/write/capabilities
# 期望：{"status":"success","data":{"mode":"server","api_version":2,"write_text":true,"restore_text":true,"delete_event":true,"import_patches":false,"vocabulary":true}}

curl -sI http://127.0.0.1:4174/data/books.json | grep -i cache-control   # no-store
curl -sI http://127.0.0.1:4174/ | grep -i cache-control                  # no-cache
```

- 确认启动日志打印了实际监听地址、鉴权模式与静态目录。
- 确认 `WRITE_ROOT` 同时包含书目录与 `dist/data`，且 `WRITE_DIST_DIR` 在其内。
- 确认浏览器能完成一次改写并看到 `proofread:data-changed` 重载；再确认静态站（同一 `dist`）打开时顶栏出现「待导出」。
