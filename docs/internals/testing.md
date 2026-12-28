# 测试体系

## 入口与命令

```bash
npm test        # 契约测试 + 引擎测试（不依赖基线快照）
npm run check   # typecheck → test → node src/engine/cli/main.ts check all
```

- `npm test` 实际执行 `node scripts/test-contracts.mjs && node scripts/test-engine.mjs`。
- 产物回归基线 `baseline/artifacts.json` 不纳入 `npm test`，作为手动验收入口单独运行（见下文「基线」）。
- 契约测试与集成测试读取真实 `dist/data/`：运行前先执行 `npm run build:data`；`npm run build:web` 会清空 `dist/`，之后需重新生成数据再测试。`check all` 同样需要最新产物。

## 契约测试 `scripts/test-contracts.mjs`

使用 Node 内置 `node:test`（零额外依赖），通过 Vite SSR 直接加载 `web/` 的 TypeScript 模块，对照真实产物、JSON Schema、TS 类型与运行时解析：

- 对照 `dist/data` 真实产物与 `src/engine/validate/schemas/event.schema.json` 的必需字段、定位形态覆盖、分类分组；
- 阅读设置恢复与范围收敛、配置结构检查、请求闸门（旧请求晚到不得覆盖新状态）、审阅正文按需请求与失败/取消区分、阅读分片合并与 LRU 缓存淘汰；
- 共享契约护栏：`web/types/{catalog,chapter,event}.ts` 必须转发仓库根 `shared/contracts/*.ts`，并遍历 `web/` 断言前端不引用 `src/engine`。

## 引擎测试 `scripts/test-engine.mjs`

测试入口按业务拆分在 `scripts/tests/`，公共路径与夹具由 `scripts/tests/helpers.mjs` 提供（`ROOT`、`DATA_ROOT`、`HAS_DIST`、`FIXTURES_DIR` 等）。

### `unit/`：纯逻辑与固定样本

不依赖 `dist/data`，可在任何环境单独运行：

| 用例 | 覆盖 |
|---|---|
| `json.test.mjs` / `hash.test.mjs` | 紧凑 JSON、规范化 JSON 哈希、sha256 与既有口径逐字节对照 |
| `csv.test.mjs` | CSV 解析与写回、BOM/引号/逗号/换行/空值固定样本（`fixtures/csv-writeback.json`） |
| `config.test.mjs` | 配置默认值、深合并、字段校验与配置正则（含内联标志报错） |
| `meta.test.mjs` | 构建指纹范围：含 `shared/contracts/catalog.ts`，排除 `web/types/catalog.ts` 与 CLI/ops/校验工具 |
| `cli.test.mjs` | 命令行参数、用法错误与退出码（0 成功 / 1 失败 / 2 用法错误） |
| `fetch-qidian.test.mjs` | 起点抓取纯函数（目录解析、章节文件名与格式） |
| `paths.test.mjs` | 仓库路径与书目解析（目录名/slug） |
| `unicode.test.mjs` | Unicode 码点长度/切片/比较、分行与空白裁剪、标点集合 |
| `rows.test.mjs` | 三表行模型、字段读取与问题定位 |
| `schemas.test.mjs` | Schema、词表与共享契约枚举对齐；契约目录与转发路径检查 |
| `locating.test.mjs` | 定位固定样本 `fixtures/locating.json` |
| `ops.test.mjs` | 交互命令（`locate` / `review` / `scan` / `trim` / `event`） |

### `integration/`：真实数据与构建

读取真实仓库台账/完整产物，或执行单书构建：

| 用例 | 覆盖 |
|---|---|
| `ledger.test.mjs` | 真实台账 CSV 逐字节写回与三表行模型 |
| `artifacts.test.mjs` | 真实产物 JSON 重序列化、产物快照与差异定位 |
| `build.test.mjs` | 单书构建产物可重复且自洽、校验层在真实仓库通过 |

### 固定样本 `scripts/tests/fixtures/`

- `locating.json`：定位口径固定样本（单段、跨段、纯删字、降级等）。
- `csv-writeback.json`：CSV 写回固定样本（BOM、引号、逗号、换行、空值）。

## 新增测试放哪里

- 纯逻辑或固定样本：放 `scripts/tests/unit/`，不读取 `dist/data`。
- 需要真实台账、完整产物或执行构建：放 `scripts/tests/integration/`。
- 前端模块、运行时校验与前后端契约：放 `scripts/test-contracts.mjs`。
- 新增字段或契约时，按 [../README.md](../README.md) 的「维护约定」同步 Schema、共享契约与两端校验，测试会检查三处是否对齐。

## 基线

`baseline/artifacts.json` 记录当前 TS 引擎产物的结构化快照，用于保证重构与改动前后一致；命令、比较范围与更新时机见 [engine.md](engine.md) 的「回归基线」。日常测试不依赖基线，只有手动 `node src/engine/cli/baseline.ts verify` 才对照快照。
