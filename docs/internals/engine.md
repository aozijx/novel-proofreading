# 引擎：结构、契约与约定

引擎代码在 `src/engine/`，由 Node.js 24+ 直接运行 TypeScript；共享契约放在仓库根 `contracts/`，校对类型词表放在 `contracts/category_map.json`，JSON Schema 归入 `src/engine/validate/schemas/`，两者都随源码计入 `build_version`。产物对照以 `baseline/artifacts.json` 为准。

相关文档：命令见 [../guide/cli.md](../guide/cli.md)，脚本见 [../guide/scripts.md](../guide/scripts.md)，构建流程见 [pipeline.md](pipeline.md)，定位见 [locating.md](locating.md)，扩展见 [extending.md](extending.md)，测试见 [testing.md](testing.md)，文档规则见 [../README.md](../README.md)。

## 边界

- **与 `scripts/` 的分界**：涉及仓库外部世界的操作归 `scripts/`，仅涉及仓库内台账与产物的操作归 `src/engine/`。
- **与前端构建的分界**：引擎只把书籍数据写入 `<out>/data/`（以及构建状态 `<out>/.build-state/`），不复制 `web/`、不清空输出根。全量数据构建会清理已失效的书籍数据目录，单书构建保留其他书籍；`books.json` 每次构建后按当前已有数据的书目重写。
- **与前端源码的分界**：`src/engine/` 不参与前端打包，前端不直接依赖 `src/engine/` 下的任何模块，两边只共享仓库根 `contracts/`（契约 `contracts/*.ts` 与词表 `contracts/category_map.json`）。`tsc -b` 的引擎/前端两个复合工程会把前端对引擎源码的引用直接报错。

## 目录结构

```
src/engine/
├── README.md            # 目录约定与边界
├── cli/
│   ├── main.ts          # 统一入口：build / check / locate / review / scan / trim / event / export / import-patch
│   ├── build.ts         # build 命令入口：参数解析与逐书构建
│   ├── products.ts      # check products 命令入口：逐书输出产物校验结果
│   ├── tables.ts        # check tables 命令入口：词表与三表自身校验结果
│   ├── hygiene.ts       # check hygiene 命令入口：正文文本编码检查
│   ├── export.ts        # export 命令入口：按需导出待复核问题清单（-o 时写 CSV）
│   ├── import-patch.ts  # import-patch 命令入口：导入补丁文件（默认干跑，--write 落盘）
│   ├── scan.ts          # scan 命令入口：读取 OCR 文本、输出与回填扫描对照结果
│   ├── trim.ts          # trim 命令入口：输出词边界候选，--apply 仅写定位白名单
│   └── baseline.ts      # 产物回归基线：capture / verify
├── ops/
│   ├── args.ts          # 命令行参数解析（长/短选项、位置参数、--help、UsageError）
│   ├── locate.ts        # locate：按事件 ID 输出章/段/区间/上下文
│   ├── review.ts        # review：导出人工复核表 CSV
│   └── event.ts         # event：事件 id / add / regen
├── write/
│   ├── input.ts         # 文本改动与事件 ID 请求解析
│   ├── errors.ts        # WriteError 错误码
│   ├── text.ts          # 文本清理与最小改动核辅助
│   ├── journal.ts       # 事务日志：改前原字节落盘、commit 清理、崩溃后写回
│   ├── transaction.ts   # 写回事务：事务日志与审计前置、产物快照、分步恢复、增量/全量重建
│   ├── context.ts       # 写操作共用上下文：书级锁、未完成事务恢复、索引与台账装载
│   ├── edit.ts          # 正文写入与既有记录更新
│   ├── restore.ts       # 正文还原与记录删除
│   └── patch.ts         # 补丁解析与 importPatchEntry 导入
├── audit/
│   └── log.ts           # 审计流水：写前 begin（文件摘要与定位）、写后 commit / rollback
├── books/
│   ├── cover.ts         # 封面查找、首字占位、webp 转码（Sharp）
│   └── reference.ts     # 参照来源字典与标签
├── text/
│   ├── segment.ts       # jieba 懒加载、tokens 与 covers/grow 候选查询（码点坐标）
│   ├── unicode.ts       # 码点长度/切片/比较、Unicode 分行与空白裁剪
│   ├── textunits.ts     # 标点与空白集合、收窄用的 trim/opener 判断
│   └── parse.ts         # 正文分卷分章分段、行号偏移、解析结果类型
├── ledger/
│   ├── rows.ts          # 三表行模型、字段读取、索引键列与问题定位
│   ├── row-index.ts     # 表行内存索引：按主键与分组列取行（整表读入后建 Map，不跨请求缓存）
│   ├── inputs.ts        # 经存储层读书籍记录与三表、读正文，并把章节与 chapters 表对齐
│   ├── event-ids.ts     # 事件与决策 ID 的确定性生成规则
│   ├── vocabulary.ts    # 读 contracts/category_map.json 的词表与 labels
│   └── tables.ts        # 三表自身校验（表头、ID、引用、状态机）
├── proofread/
│   ├── events.ts        # 事件铸造：词表展开、决策合并、合规标注
│   ├── match.ts         # 编辑距离匹配器与相似度 ratio
│   ├── locate.ts        # 章 → 段 → 区间定位、收窄、纯删字、跨段
│   ├── conflicts.ts     # 同段区间重叠冲突分组
│   ├── scan.ts          # 扫描对照算法：OCR 文本映射、5-gram 定位与改前/改后判定
│   └── trim.ts          # 词边界收紧候选与定位白名单（jieba 词边界）
├── build/
│   ├── model.ts         # 构建内存模型与提交结果类型
│   ├── payload.ts       # 统计、章节分片、索引、清单与封面载荷（纯计算）
│   ├── manifest.ts      # 源摘要与 content_version / data_version
│   ├── meta.ts          # build_version（构建入口可达模块与 JSON 指纹）
│   ├── commit.ts        # 差异落盘：逐文件比对、原子替换、旧字节备份还原与多余产物清理
│   ├── incremental.ts   # 增量构建：章节分片摘要、构建状态、差量校验
│   ├── catalog.ts       # 书目索引写出与失效书籍目录清理
│   └── assemble.ts      # 构建编排：装配模型 → 决定全量或增量 → 落盘与校验
├── validate/
│   ├── schemas/         # JSON Schema（book / event / patch）
│   ├── json-schema.ts   # JSON Schema Draft 2020-12 校验（Ajv 薄封装）
│   ├── schemas.ts       # book.json / 事件对象 / 补丁的运行时校验入口
│   ├── products.ts      # 统一产物校验：manifest/索引/分片/事件/定位/统计与体积告警
│   └── hygiene.ts       # 正文 .txt 编码检查（BOM、UTF-8）
├── storage/
│   ├── types.ts         # 存储层契约：书籍记录、三张台账、读取器、写会话
│   ├── store.ts         # 后端注册表：按 config.storage.backend 取实现（默认 csv）
│   └── csv.ts           # CSV 后端：书目录定位与 book.json 读取、台账读写、写会话
├── io/
│   ├── json.ts          # 紧凑 JSON、规范化 JSON、哈希
│   ├── csv.ts           # 带 BOM CSV 读写与表头检查
│   ├── hash.ts          # sha256
│   └── fs.ts            # 文本读取、路径工具、目录同步
└── common/
    ├── constants/       # 版本号、字段清单、正则、状态映射、封面常量
    ├── lock.ts          # 书级写锁：锁文件、进程内重入、残留锁清理
    ├── config.ts        # 配置默认值、深合并与字段校验
    ├── paths.ts         # 仓库路径与书目解析
    ├── display.ts       # 报错/展示用文本格式（quoteText/displayText/listText/dictText）
    └── regex.ts         # 书目配置正则（JS 语法；不支持内联标志）
```

## 自托管服务 `src/server/`

```
src/server/
├── config.ts      # WRITE_ROOT / WRITE_DIST_DIR / WRITE_HOST / WRITE_PORT / 鉴权 / WRITE_PATCH_HTTP / SITE_BASE
├── write-api.ts   # handleWriteApi：六条路由的编排、书籍解析与错误映射
├── jsend.ts       # JSend 封套与 JSON 写出（sendJson / sendSuccess / sendFail / sendError）
├── request.ts     # 请求体读取、POST / 同源 / JSON / 写请求头校验
├── address.ts     # 回环地址判定（服务绑定地址与 Host 头共用 IPv4 规则）
├── auth.ts        # token / basic 鉴权、时序安全比对与来源失败限流
├── queue.ts       # 进程内串行写队列与排队深度限制
├── capabilities.ts# 能力探测响应
├── vocabulary.ts  # 分类词表响应（经 contracts/write.ts 的 categoryVocabularyFromMap 适配）
├── static.ts      # 静态服务：缓存头、MIME、SPA fallback、无 Range、无目录列表
└── main.ts        # npm run serve 入口：API → 静态 → SPA fallback
```

`src/engine/` 只管数据构建与写回业务；HTTP 入口、鉴权与静态托管归 `src/server/`，不参与前端打包，也不进入 `build_version` 指纹。

## 存储层

- **职责**：书籍记录（`book.json` 校验后的配置对象）与三张台账（`chapters` / `events` / `decisions`）的读写统一经 `src/engine/storage/`。正文 `.txt`、封面、产物 JSON、`export` 导出的 CSV 都不进存储层，仍按文件处理。
- **接口按数据动作定义**，不按 SQL 语义：`listBooks`（列书）/ `resolveBook`（按目录名或 slug 定位）/ `getBook`（取校验后的配置）/ `reader`（只读：整表快照 + 台账源摘要）/ `session`（写会话：整表替换 → `commit` 或 `rollback`）。后端取最小数据动作，不需要支持任意查询。
- **后端选择**：`config.json` 的 `storage.backend`（默认 `csv`），环境变量 `PROOF_STORAGE_BACKEND` 覆盖；未知后端名直接报错并列出可用项。实例在命令执行或写请求处理时按当前配置创建，不含跨请求状态。
- **CSV 后端**：列书＝扫书目录找 `book.json`；取书＝读 JSON + `assertBookConfig` + `volume_mode` 与 `sources` / `cover` 的 `resolveInside` 校验；台账路径取自 `book.sources` 的 `chapters_csv` / `events_csv` / `review_csv`；源摘要按文件字节算 `sha256`，与旧路径逐字节一致，因此 `content_version` 不变；写会话首次替换前备份原字节，`rollback` 写回，`commit` 后会话定型。
- **缺列语义**：一行单元格少于表头时，缺的字段读进来是 `null`；整表替换允许值为 `null`，写回时行尾连续的 `null` 不落单元格，因此「缺列」在读写两侧保持同一个值，不会被悄悄补成空串。中间列的空值仍写成空单元格（CSV 没有别的方式表达）。
- **写会话持锁**：`session()` 建立时取书级写锁，`commit` / `rollback` 自动释放；只写台账的 CLI（`scan` / `trim` / `event --apply`）也走这条路径，因此与网页写入互斥。

## 写事务：锁、事务日志与审计流水

- **书级写锁**（`common/lock.ts`）：`<书目录>/.lock` 用 `wx` 打开，文件内记 `pid` / `host` / `at`。同进程按书目录重入计数（删除记录转撤销这类嵌套不重复建文件）；发现持有者进程已退出、锁文件损坏或半截，按残留清理后重试；进程退出时删掉自己建的锁。写上下文（`loadWriteContext`）和构建（`buildBook`）都先取锁，因此 CLI 与自托管服务、以及两次修饰同书的构建不会交错。
- **事务日志**（`write/journal.ts`）：`writeAndRebuild` 在任何文件改动之前，把正文与三张台账的原字节复制到 `<书目录>/.journal/`，最后原子写 `manifest.json`（`state: "open"`）作为「事务已登记」的切换点；备份没写完就崩溃时没有 manifest，恢复直接丢弃日志目录，不会误回滚。
  - `commit`：先把 manifest 改成 `committed`，再删日志目录——崩在这两步之间时恢复只清目录、不回滚。
  - `rollback`：按 manifest 逐个校验备份的 `sha256` 再写回原字节，备份被改坏时直接报错，不冒充原数据。
  - **恢复时机**：`loadWriteContext` 先取锁再恢复（别进程正持锁写盘时它的 open 日志不算残留），`buildBook` 在构建前也恢复一次；两者都打印「已回滚 <书名> 上次未完成的写入」并补一条 `rollback` 审计；备份按原字节写回，BOM、行尾与编码不重新生成。
- **审计流水**（`audit/log.ts`）：默认追加到仓库根 `.audit/audit.log`（JSONL，测试用 `PROOF_AUDIT_FILE` 换位置），不进普通日志轮转。写事务开始前先落一条 `begin`（事务 id、书名与 slug、操作名、每个文件的相对路径 / 字节数 / `sha256`、定位用的 `event_id` / `chapter_id` / `paragraph_id`），成功补 `commit`，失败补 `rollback` 并记原因；崩溃恢复也会补一条 `rollback`（`reason: "crash-recovery"`）。只记路径与摘要，正文内容与凭据不进流水；值里的控制字符换成空格、超长截断。
  - 为什么先写：`begin` 落不下去就不动文件，事后既能按 id 对上「谁在什么时候改了哪些文件」，也能和 open 的事务日志互相印证。
- **写事务顺序**：事务日志 → `begin` 审计 → 正文改写 → 会话替换台账 → 同一会话内重建并校验 → 冲突检查 → 产物快照 → 提交构建 → 更新书目 → 会话 `commit` → 事务日志 `commit` → `commit` 审计。
- **失败恢复**：产物快照 → 会话 `rollback` → 事务日志写回，每一步各自 `try`，失败只记原因不打断后续步骤，最后把「恢复未完成」的项连同原始错误一起抛出，不让恢复失败掩盖原因。
- **为什么不做 SQL 中间件**：不同数据库的方言、类型与事务语义差异无法用一层薄适配抹平，而本项目对台账的访问只有「整表读、按主键取行、整表替换」三件事，抽象成接口即可换后端；接数据库时由后端实现内部决定表结构与语句。

## 共享数据文件

- `contracts/category_map.json`：校对类型词表（primary 9 类 / secondary 85 类），引擎、服务端与 patch 模式共读；`check tables` 与构建校验据此检查归属，`contracts/write.ts` 的 `categoryVocabularyFromMap()` 统一转成前端的 `CategoryVocabulary`。
- 词表路径口径：`src/engine/ledger/vocabulary.ts` 的 `CATEGORY_MAP_PATH` 按代码模块位置定位到**代码检出根目录**的 `contracts/category_map.json`，与 `WRITE_ROOT` 无关；因此服务端写入校验、构建校验与 `GET /api/write/vocabulary` 下发始终是同一份、自洽的。换部署目录时改词表要改代码检出里的文件（并重建，会改变 `build_version`），不要寄望于 `WRITE_ROOT` 下的副本。
- `validate/schemas/book.schema.json`、`validate/schemas/event.schema.json`：JSON Schema，由 Ajv 加载；修改 Schema 会改变 `build_version`。

## 共享数据契约与运行时校验

- 仓库根 `contracts/` 是唯一类型来源：`event.ts`、`chapter.ts`、`catalog.ts`、`book.ts`、`json.ts`；写接口的 `write.ts`（`TextChange` / `WriteResult` / `CategoryVocabulary` / `CategoryMapData` / `categoryVocabularyFromMap` / `WriteCapabilities` / `TextPatch` / `DeleteEventPatch` / `changeCore` 等）与 `api.ts`（JSend 封套类型）由服务端与前端直接 import，不从 `index.ts` 再导出。前端 `web/types/` 只做转发；契约目录不导入 Node 内置模块。
- 事件枚举在 `contracts/event.ts` 导出为 `as const` 常量数组，类型由数组派生；前端校验与事件 Schema 复用这些数组，契约测试逐项比对。
- 契约同时定义两套形态：
  - **归一化形态**（`ProofEvent`、`EventLocation` 判别联合、`ChapterData` 等）：前端在载入边界校验后消费，缺省字段已补齐（`tags`、`origin`、`relocated`、`parts`、`deletion` 等）。
  - **产物原始形态**（`WireProofEvent`、`WireEventLocation`、`BookIndex`、`BookManifest` 等）：引擎落盘与产物校验使用，保留缺省语义（空字段可省略），序列化键序与缺省字段固定。
- **读取边界保留运行时校验**：
  - 引擎读 `book.json` 用 `validate/schemas.ts` 的 `assertBookConfig`（schema 单一维护在 `validate/schemas/book.schema.json`）；
  - 产物校验用 `validate/products.ts` 与 `validate/json-schema.ts`（Ajv 按 `validate/schemas/event.schema.json` 校验每个事件对象）；`json-schema.ts` 只负责编译缓存、路径解析与统一报错格式，Schema 加载与格式化集中在 `schemas.ts`；
  - 前端用 `web/core/validate/`（入口 `validate.ts`）校验并归一化 `books.json`、`index.json`、章节分片与正文分片，失败抛出带 JSON 路径的错误。

## 入口与命令

- 统一入口 `src/engine/cli/main.ts`：`build` / `check` / `locate` / `review` / `scan` / `trim` / `event` / `export` / `import-patch`；`check` 的子项为 `pre` / `post` / `all` / `tables` / `products` / `hygiene`。命令与参数只写在 [../guide/cli.md](../guide/cli.md)。
- 产物回归基线直接运行 `node src/engine/cli/baseline.ts capture|verify`。
- 外部脚本见 [../guide/scripts.md](../guide/scripts.md)。

## 依赖

- 运行期依赖与安装见 [../guide/deploy.md](../guide/deploy.md) 的「环境与依赖」。
- `@node-rs/jieba` 是预编译 N-API 模块，默认词典来自 `@node-rs/jieba/dict`；只有 `text/segment.ts` 在 `trim` 首次调用时通过 `createRequire` 按需加载（`Jieba.withDict(dict)`），构建、前端与其他命令不加载。
- `validate/schemas/book.schema.json` 的 `cover.pattern` 使用字符类写法（`\.[Pp][Nn][Gg]$|...`），因为 Ajv 使用 JS 正则，不支持内联标志。

## 写接口

`src/server/` 是唯一写接口实现：`write-api.ts`（六条路由编排、书籍解析与错误映射）、`jsend.ts`（JSend 响应）、`request.ts`（请求体读取与入口校验）、`auth.ts`（鉴权与失败限流）、`queue.ts`（进程内写队列）、`capabilities.ts`、`vocabulary.ts`、`static.ts`（自托管静态服务）、`config.ts`（环境变量）、`main.ts`（`npm run serve` 入口）。`vite.config.js` 的 `writeApi()` 插件在 `npm run dev` 时调用同一个 `handleWriteApi`；`npm run serve` 调用 `handleWriteApi` 后再接静态服务。前端不再依赖构建期注入，通过 `GET /api/write/capabilities` 探测 `mode`（`server` / `patch` / `off`）。

- 路由：`GET /api/write/capabilities`（`data` 固定七项：`mode`、`api_version`、`write_text`、`restore_text`、`delete_event`、`import_patches`、`vocabulary`，响应头 `Cache-Control: no-store` 与 `application/json`）、`GET /api/write/vocabulary`（`data` 由 `src/server/vocabulary.ts` 调 `ledger/vocabulary.ts` 的 `loadCategoryMap()`，再经 `contracts/write.ts` 的 `categoryVocabularyFromMap()` 生成 `CategoryVocabulary`）、`POST /api/write/text`（`{ book, change }`，写入一处段落文本改动）、`POST /api/write/restore-text`（`{ book, eventId }`，只还原 `tags` 含「阅读页改写」的行，把正文改回并删掉对应两行）、`POST /api/write/update-event`（`{ book, update }`，原地替换一条已定位记录并同步正文，`event_id` 不变；只改分类/说明/依据时不动正文）、`POST /api/write/delete-event`（`{ book, eventId }`，删除任意一条记录，已落到正文的先改回）、`POST /api/write/import-patches`（补丁导入，`WRITE_PATCH_HTTP=on` 时开放，默认关）。`/api/write` 下未知子路径一律回 JSON `404`，不会落到 SPA fallback。
- 响应封套：JSON 响应统一遵循 [JSend](https://github.com/omniti-labs/jsend)（`src/server/jsend.ts` 提供 `sendJson` / `sendSuccess` / `sendFail` / `sendError`，`write-api.ts` 与 `main.ts` 共用）。成功为 `{ status: "success", data }`，`GET` 的 `capabilities` / `vocabulary` 也同样放进 `data`；请求数据或前置条件不满足（400 / 401 / 403 / 404 / 405 / 409 / 413 / 415 / 429）为 `{ status: "fail", data: { message, reason? } }`，`data.message` 是可直接展示给用户的中文说明，`data.reason` 是机器可读原因（如 `stale`）；服务端异常（500）为 `{ status: "error", message, code }`，`message` 是说明、`code` 与 HTTP 状态码一致，必要时附带 `data.reason`。响应体状态与实际 HTTP 状态码保持一致，不另造数字业务码。
- 前端解析：`web/core/write/http-backend.ts` 与 `web/core/write/capabilities.ts` 只接受 JSend 封套，错误文案在 `fail` 时取 `data.message`、在 `error` 时取 `message`；共享类型定义在 `contracts/api.ts`（不从 `contracts/index.ts` 再导出，不进入引擎构建指纹）。
- 校验：仅 GET/POST；写请求要求 `application/json`、自定义头 `X-Proofread-Write: 1`、有 `Origin` 时与 `Host` 同源；请求体上限 1 MB；`book` 经 `src/engine/common/paths.ts` 的 `resolveBook(book, root)` 解析并做包含校验，带 `../` 指向根目录外回 `400`。
- 鉴权：`WRITE_AUTH_MODE=none`（默认，只能绑定 loopback，且只接受 loopback `Host` 直连，检测到 `X-Forwarded-*` / `Forwarded` 代理头直接拒绝）、`token`（`Authorization: Bearer <WRITE_TOKEN>`）、`basic`（`WRITE_BASIC_USER` / `WRITE_BASIC_PASSWORD`，401 带 `WWW-Authenticate`）；`none` 绑定非 loopback 地址、`token`/`basic` 缺凭据时启动直接失败。启动时打印实际监听地址与鉴权模式；非 loopback 明文 HTTP 会打印 TLS 代理警告。请求体超过 1 MB 时读完并回 413 JSON，不重置连接；认证失败按来源限速（20 次/分钟）。写队列深度 8，批补丁最多 50 条。
- 路径安全：`book.json` 的 `sources.*` / `cover` 与书目解析都走 `resolveInside`，拒绝绝对路径、`..` 与符号链接；静态服务拒绝 dotfile、符号链接、未知扩展名与 `manifest.json`，并输出 `nosniff` / `frame-ancestors 'none'`。
- 静态服务：`/data/books.json` 为 `no-store`，`/data/*` 与 `/assets/*` 为长缓存（`?v=` 失效），`index.html` 与 SPA fallback 为 `no-cache`；无 Range、无目录列表；顺序为 API → 静态 → SPA fallback。
- 补丁导入：`src/engine/write/patch.ts` 的 `importPatchEntry` 先核对补丁的 `content_version`，再按 `kind` 交给 `writeText`（文本补丁的 `base.content_version` 与 `paragraph_text` 精确比对）/ `deleteEvent` / `updateEvent`；补丁文件与条目版本为 2，`kind` 为 `text`、`delete-event` 或 `update-event`，旧版本直接按格式错误拒绝。`npm run engine -- import-patch <文件> [--write]` 与 `POST /api/write/import-patches` 都是薄壳，默认干跑。
- 写入：`write/edit.ts` 的 `writeText` 做形状与词表校验、最小改动核定位、与既有事件区间重叠检查，然后经 `write/transaction.ts` 的 `writeAndRebuild` 改写正文目标行、`chapters.csv` 的 `content_hash`、追加两张表，再用 `prepareBuild` 组装全书模型并核对 `unresolved` / `needs_review` / `conflicts` 不增加（核对在落盘前，不靠写完再回滚），随后按增量清单（受影响章节分片 + `index.json` / `manifest.json` + `books.json` + 构建状态）做文件级快照并 `commitBuild`，最后 `writeBooksIndex`；增量不可用时回落全量（整目录快照 `dist/data/<slug>`、`books.json` 与状态文件），失败或校验不通过即整体回滚。ID 只拦「新增行让既有行 `dup_index` 前移」这一种漂移；表里既有行 ID 与现规则不一致（历史口径变更、尚未 `event regen`）不阻止改写，保持原样交给 `regen`。增量判定与状态格式见 [pipeline.md](pipeline.md) 的「⑤ 落盘」。
- 还原文本：`write/restore.ts` 的 `restoreText` 按 `start_offset` 减去 `changeCore` 的公共前缀反推当时的改动范围，校验当前段落仍是改动后的样子后把正文改回、删除该事件行与对应决策行、重算该章 `content_hash` 并重建；删除行前先核对其余行的 ID 不会因 `dup_index` 前移而变化，事务与回滚口径同写入。
- 删除记录：`write/restore.ts` 的 `deleteEvent` 删除一条事件行与其决策行；若改动已落到正文（`applied` / `verified` 或 `tags` 含「阅读页改写」），先把正文改回 before 再删，其余情况只删两行后重建。
- 并发：模块级 Promise 队列串行化同一进程内的写入；CLI 与 dev 服务器同时写同一本书不在保护范围内，不要并行操作。
- 错误码：`WriteError.code` 为 `invalid`（400）、`stale` / `conflict` / `state`（409）时按 JSend `fail` 返回，`data.message` 是可直接展示给用户的中文说明，`data.reason` 保留原错误码；`build` 与未知异常按 JSend `error` 返回 500（`code: 500`，`build` 在 `data.reason` 标出，构建细节只写服务端日志）。

## 回归基线

`baseline/artifacts.json` 记录当前引擎产物的结构化快照，用于保证后续重构与改动前后一致：

- 书级：`content_version`、`stats`、`counts`（事件/章节/正文分片/未分章事件）、文件数、整树摘要 `tree_sha256`
- 分类摘要：`events`（章内事件 + 未分章事件）、`locations`（按 `eid` 排序的定位对象，含 `pid`/`span`/`parts`/`deletion`/`status`）、`texts`（章节正文段落）、`chapters`（章元数据）、`index`、`manifest`
- 整体摘要 `overall` 与 `books_json`
- 快照只比**内容**：`generated_at`、`build_version`、`data_version` 与 `books.json` 每项的 `data_version` 一律不进摘要（`manifest.json`、`index.json` 按去掉这些字段后的规范化哈希参与整树摘要）；因此只改构建代码并重建，基线保持 0 差异，版本字段本身由 `check products` 负责校验
- 其余文件按字节哈希：数据（正文、三表、book.json）任何变化都会体现为差异，需要重录基线

命令：

```bash
node src/engine/cli/baseline.ts capture  # 从当前 dist/data 生成基线（默认 baseline/artifacts.json）
node src/engine/cli/baseline.ts verify   # 当前产物与基线逐项对照，不一致时列出差异路径
```

`capture` 会先比对每本书 `manifest.json` 的 `build_version` 与当前构建指纹，产物不是由当前代码构建时直接拒绝写入（并提示先 `npm run build:data`）——否则基线会把过期产物固化下来，之后每次重建都会报一批与本轮改动无关的差异。`capture`/`verify` 支持 `--out <目录>` 与 `-f/--file <路径>`。基线只在**有意的数据或产物变更**后重新 `capture` 并随改动一起提交；日常改表、改正文后重建导致基线不一致是预期行为，先确认差异属于本次改动再更新基线。基线不纳入 `npm test`。

## 运行与代码约定

- `src/engine/` 内相对导入写 `.ts` 后缀；`web/` 仍写 `.js` 后缀由 Vite 解析。引擎与前端各自在独立的 TS 复合工程里检查：`tsconfig.engine.json` 带 `node` 类型，只收 `src/engine/`、`src/server/` 与 `contracts/`；`tsconfig.web.json` 带 `DOM` 与 `vite/client` 类型，收 `web/` 与 `contracts/`；两者共享 `tsconfig.base.json`，根 `tsconfig.json` 仅引用两者，`npm run typecheck` 即 `tsc -b`。
- 只用可擦除的 TS 语法：不用 `enum`、`namespace`、构造函数参数属性；类型导入用 `import type`（`verbatimModuleSyntax`）。
- 命令行参数统一由 `ops/args.ts` 解析：用法错误退出 `2`，业务失败退出 `1`，成功退出 `0`。
- 配置（`src/engine/common/config.ts`）在加载时整体校验，未知键、类型或范围不符都报错；错误信息带键路径并一次性列出。
- 状态规则、配置与枚举用 `as const` / `satisfies` 约束（如 `config.ts` 的 `DEFAULTS satisfies ProofConfig`、`web/shared/labels.ts` 的状态标签表按契约联合穷尽）；适合不可变排序的代码统一用 ES2023 `toSorted()`。
- 判别联合继续按 `kind` 穷尽处理：前端 `web/shared/never.ts` 的 `assertNever()` 用于 `location.kind` 的 switch 默认分支，新增形态时由编译器指出漏处理的分支。
- 前端只接受现行分片与阅读设置：`ChapterRef.text_file` 必填，卷分片不含 `paragraphs`，阅读视图并行读取 `volumes/` 与 `texts/`；阅读设置缺失或非法字段按默认值容错，缺 `preset` 的旧存储按空串处理，由页面按颜色反推配色。产物必填字段在 `web/core/validate/` 与事件 Schema 中对齐（事件含 `compliance`/`conflict`/`source.chapter`/`location.volume_id`，索引含 `schema_version`/`book`/`reference_sources`/`unassigned_events` 与完整 `stats`）。`parseIndex` 只接受 `schema_version` 落在 `MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION` 与 `MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION` 之间（当前均为 `3.2.0`）：低于最低版本提示用当前引擎重建，高于最高版本提示更新前端或重新构建；协议变更时同步调整这两个常量。已退役字段（`source.origin`/`raw_type`、`reference_label`/`reference_official`、`compliance_note`、`location.offset_unit`、`book_slug`）不输出也不读取。偏移单位固定为 Unicode 码点（`span`、`parts[].span`、`deletion.at`），由 `schema_version` 管理，见 [../reference/artifacts.md](../reference/artifacts.md)。
- 配置正则 `src/engine/common/regex.ts` 统一按 JS RegExp 语法编译：`compileConfigMatch` 包裹 `^(?:…)` 实现行首匹配；行首内联标志（`(?i)`、`(?m)`、`(?s)` 等）与无法编译的模式给出明确报错。
- 测试入口与分层见 [testing.md](testing.md)。
- 模块注释只说明职责与口径，不写用法，也不引用文档路径；文档维护规则见 [../README.md](../README.md)。

## 构建写盘

全量与增量共用 `build/commit.ts` 的差异落盘：`applyOutputUpdates` 把内存里生成的产物文本/封面字节与目标文件逐字节比较，内容相同跳过，不同则记下旧字节后原子替换；`deleteStaleOutputs` 删掉不在产出清单里的旧文件与空目录。全量构建（`build/assemble.ts` 的 `commitFull`）据此只重写变化章节的分片，全部未变时不写盘也不重复校验；只要有改动就调 `validateBook` 全量校验，失败时按备份还原。不再有书目录临时目录与整目录同步。

增量构建（`build/incremental.ts`）先按每章两份分片内容的摘要找出受影响章节，只把受影响章节分片与 `index.json` / `manifest.json` 交给同一套差异落盘，封面不参与；写完后用 `validateBookDelta` 只重读受影响章节并核对全书级内容，失败按备份还原，最后更新 `<out>/.build-state/<slug>.json`。全量构建成功后也会写同一份状态，供下一次增量使用；`build/meta.ts` 的 `buildFingerprint` 在进程内缓存结果，避免校验与构建重复遍历源码。内存里仍按全书装配与统计，增量只收窄落盘、校验与快照。

## Unicode 与序列化口径

正文偏移与序列化固定如下口径：

- **索引单位**：偏移统一按 Unicode 码点计（JS 的 `length`/`slice` 按 UTF-16 码元，增补平面字符如 `𠀀` 在 JS 里占 2 个码元）。正文偏移、`span`、`occurrence`、跨段匹配统一使用 `text/unicode.ts` 的 `codePointLength` / `codePointSlice` / `codePointArray` 等函数，不要直接对字符串用 `.length` / `.slice`。
- **排序**：目录名、键排序使用 `compareCodePoints`（按码点比较），避免 UTF-16 代理对顺序差异。
- **分行**：`splitLines` 覆盖 `\r\n`、`\v`、`\f`、`\x1c`–`\x1e`、`\x85`、`\u2028`、`\u2029`，不要用 `split("\n")` 代替。
- **JSON**：紧凑输出、不转义非 ASCII、无空格分隔、末尾 LF；`canonicalJson` 递归按码点排序键。
- **CSV**：UTF-8 带 BOM、LF、最小引号策略；解析覆盖引号内换行、双引号转义、空行跳过、缺列/多列。
- **build_version**：从数据构建入口 `build/assemble.ts` 沿相对导入遍历到的模块（含仓库根 `contracts/` 的共享契约），加上 `src/engine/**/*.json`（Schema 等）与 `contracts/category_map.json`，按仓库相对路径排序后逐文件计入内容哈希取前 8 位；修改 CLI 入口、交互命令或校验工具不会改变 `build_version`。
