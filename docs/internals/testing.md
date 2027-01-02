# 测试体系

## 入口与命令

```bash
npm test        # 契约测试 + 引擎测试（不依赖基线快照）
npm run verify  # build（含 typecheck）→ test → check all，全流程各一次
npm run check   # typecheck → test → check all（单独校验用）
```

- `npm test` 实际执行 `node --test "scripts/tests/**/*.test.mjs"`，自动收集 `scripts/tests/` 下所有 `*.test.mjs`，各测试文件并行运行；新增测试文件无需再改脚本。
- `npm test` 不自举构建：不依赖 `dist/data` 的用例始终运行；需要真实产物的用例在缺少 `dist/data` 时跳过并给出提示，先执行 `npm run build:data` 即可让它们参与。CI 与本地发布用 `npm run verify`，保证在构建之后跑完整测试。
- `npm run verify` 复用 `npm run build`，随后只执行一次测试与一次 `check all`，避免 `build` 与 `check` 各自类型检查、各自测试的重复。
- 产物回归基线 `baseline/artifacts.json` 不纳入 `npm test`，作为手动验收入口单独运行（见下文「基线」）。
- 契约测试与集成测试读取真实 `dist/data/`；缺产物时对应用例跳过，不会自动构建。

## 契约测试 `scripts/tests/contracts.test.mjs`

使用 Node 内置 `node:test`，通过 Vite SSR 直接加载 `web/` 的 TypeScript 模块，对照真实产物、JSON Schema、共享契约与运行时解析：

- 对照真实产物与事件 Schema 的必需字段、定位形态覆盖、分类分组；
- 阅读设置恢复与范围收敛、配置结构检查、请求闸门（旧请求晚到不得覆盖新状态）、路由解析、审阅正文按需请求与失败/取消区分、阅读分片合并、跨视图请求复用与 LRU 缓存淘汰；
- 文本改动的纯模块：最小改动核、选区与既有事件区间重叠判断、提交前预校验、`TextChange` 组装与分类词表响应解析；
- 写能力探测：JSON/HTML/404/超时分别得到 server / patch / patch / patch，`write_text=false` 与未知 mode 按只读；server 模式写入失败不自动降级；patch 模式同段合并为一条整段文本补丁、离线词表不依赖网络；补丁模式也能删（`delete_event` 能力、删除记录补丁的键与文本改动补丁互不覆盖、导出文件带 `kind` 与版本 2）；
- 定位说明与多片段展示：定位文案只说第几段 / 跨几段 / 删掉一处，`deriveDisplayHunks` 的染色区间与回退条件。

只测运行时行为：不扫描源码文本、不比对实现细节字面量——改名、挪函数或换写法都不该让测试变红。前端与引擎的类型环境隔离（前端不得引用 `src/engine`、契约不得依赖 Node）由 `tsc -b` 的两个复合工程保证。

## 测试分层 `scripts/tests/`

测试入口按业务拆分在 `scripts/tests/`，公共路径与夹具由 `scripts/tests/helpers.mjs` 提供（`ROOT`、`DATA_ROOT`、`HAS_DIST`、`FIXTURES_DIR` 等）。

### `unit/`：纯逻辑与固定样本

不依赖 `dist/data`，可在任何环境单独运行：

| 用例 | 覆盖 |
|---|---|
| `json.test.mjs` / `hash.test.mjs` | 紧凑 JSON、规范化 JSON 哈希、sha256 固定样本 |
| `csv.test.mjs` | CSV 解析与写回、BOM/引号/逗号/换行/空值固定样本（`fixtures/csv-writeback.json`） |
| `config.test.mjs` | 配置默认值、深合并、字段校验与配置正则（含内联标志报错） |
| `meta.test.mjs` | 构建指纹范围：含 `contracts/catalog.ts` 与 `contracts/category_map.json`，排除 `web/types/catalog.ts` 与 CLI/ops/校验工具；输入清单精确快照 |
| `cli.test.mjs` | 命令行参数、用法错误与退出码（0 成功 / 1 失败 / 2 用法错误） |
| `fetch-qidian.test.mjs` | 起点抓取纯函数（目录解析、章节文件名与格式） |
| `paths.test.mjs` | 仓库路径与书目解析（目录名/slug） |
| `unicode.test.mjs` | Unicode 码点长度/切片/比较、分行与空白裁剪、标点集合 |
| `rows.test.mjs` | 三表行模型、字段读取与问题定位 |
| `storage.test.mjs` | 存储层：后端注册与未知后端报错、CSV 后端列书取书与配置校验、读取器表快照与源摘要、写会话替换/回滚/提交、缺列读入与写回保持 `null` |
| `journal.test.mjs` | 写事务保障：事务日志备份与写回、open / committed 残留的恢复分支、备份损坏拒绝回滚、书级写锁重入与跨进程冲突与残留清理、审计 `begin` / `commit` 与值脱敏 |
| `row-index.test.mjs` | 行索引：主键取行与行号、重复主键取首条、分组取行保序、缺列与未知键落空 |
| `schemas.test.mjs` | Schema、词表与共享契约枚举对齐 |
| `locating.test.mjs` | 序列比对固定样本与定位固定样本 `fixtures/locating.json` |
| `ops.test.mjs` | 交互命令（`locate` / `review` / `scan` / `trim` / `event`）；分词 `tokens` / `covers` / `grow` 与拼接不变；trim 只读候选、白名单写回、重复锚点与重叠跳过 |
| `text.test.mjs` | 文本改动：最小改动核按码点计算、改动请求形状校验 |

### `integration/`：真实数据与构建

读取真实仓库台账/完整产物，或执行单书构建：

| 用例 | 覆盖 |
|---|---|
| `ledger.test.mjs` | 真实台账 CSV 逐字节写回与三表行模型 |
| `artifacts.test.mjs` | 真实产物 JSON 重序列化与产物校验 |
| `build.test.mjs` | 单书构建产物可重复且自洽；`--chapter` / `--changed` 增量构建产物与全量一致 |
| `incremental.test.mjs` | 增量与全量构建：写回只重写改动章节、未改章节分片不动、产物与全量逐字节一致、状态缺失回落全量、章节不存在报错、全量构建清掉多余产物 |
| `server.test.mjs` | 自托管写服务：dev / serve capabilities 一致、JSend 封套（`success` / `fail`）、API 未知子路径 JSON 404、静态缓存头与 SPA fallback、路径越界 400、符号链接与 `book.json` sources/cover 越界拒绝、静态内部文件与 dotfile 404、`none` 非 loopback Host / 非法 loopback Host 403、请求体过大 413、token / basic 鉴权 |
| `patch.test.mjs` | 补丁导入：整段导入成功、重复导入与旧 `content_version` 409、结构非法 400、正文不符 409、干跑不改文件 |
| `export.test.mjs` | `export` 命令按需导出待复核清单：列固定、`-o` 落盘、不给 `-o` 不写文件 |
| `trim.test.mjs` | 临时书验证 trim 默认只报告不写回、阅读页改写记录受保护、`--apply` 只写定位白名单字段并保护原始证据 |
| `text.test.mjs` | 文本写入：临时目录建最小书后整段/段内改动、纯删窗口、干跑、拒绝场景与回滚（断言只改目标行、行尾与 BOM 保持、`content_hash` 更新、两张表追加且既有 ID 不漂移、既有行 ID 与现规则不一致时仍可追加、`unresolved` 增加时整体回滚）；撤销后正文还原、追加的两行被删除、重复撤销被拒 |

### 固定样本 `scripts/tests/fixtures/`

- `locating.json`：定位口径固定样本（单段、跨段、纯删字、降级等）。
- `csv-writeback.json`：CSV 写回固定样本（BOM、引号、逗号、换行、空值）。

## 新增测试放哪里

- 纯逻辑或固定样本：放 `scripts/tests/unit/`，不读取 `dist/data`。
- 需要真实台账、完整产物或执行构建：放 `scripts/tests/integration/`。
- 前端模块、运行时校验与前后端契约：放 `scripts/tests/contracts.test.mjs`。
- 新增字段或契约时，按 [../README.md](../README.md) 的「维护约定」同步 Schema、共享契约与两端校验，测试会检查三处是否对齐。

## 基线

`baseline/artifacts.json` 记录当前引擎产物的结构化**内容**快照（版本与时间戳字段不进摘要），用于保证重构与改动前后一致；命令、比较范围与更新时机见 [engine.md](engine.md) 的「回归基线」。日常测试不依赖基线，只有手动 `node src/engine/cli/baseline.ts verify` 才对照快照。
