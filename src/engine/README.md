# src/engine/：TS 引擎与共享数据

引擎代码与共享数据都在本目录（TypeScript，Node.js 24+ 直接运行）：构建、校验、基线、单页导出与全部交互命令都由 `node src/engine/cli/main.ts` 提供。前端 `web/` 与引擎共用同一套数据契约与数据文件：

```
src/engine/
├── README.md                       # 本文件：目录约定与边界
├── cli/                            # 统一入口 main.ts、build/products 命令入口、产物回归基线 baseline.ts
├── ops/                            # 交互命令：locate / review / scan / trim / event 与参数解析
├── books/                          # 封面（Sharp 转码）、参照来源字典
├── text/                           # Unicode 码点/分行/空白、标点集合、正文解析
├── ledger/                         # 三表模型与校验；category_map.json 校对类型词表
├── proofread/                      # 事件铸造、定位、匹配、冲突
├── build/                          # 输入、分片、清单、指纹、单页导出、构建编排
├── validate/                       # Ajv Schema 校验、产物校验、正文编码检查
│   └── schemas/                    # JSON Schema（book / event）
├── io/                             # JSON、CSV、哈希、文件系统
└── shared/                         # 共享契约、常量、配置、路径、展示文本、配置正则
```

`ledger/category_map.json`（primary 9 类 / secondary 85 类，二级归属唯一）与 `validate/schemas/*.json` 是引擎与前端契约测试共同读取的数据源，随源码一起计入 `build_version`。前端不直接读取这两个文件：类型通过 `shared/contracts/` 共享，Schema 由 `scripts/test-contracts.mjs` 对照真实产物校验。

命令、参数、退出码与典型流程集中在 [docs/guide/cli.md](../../docs/guide/cli.md)；引擎结构与实现口径见 [docs/internals/ts-migration.md](../../docs/internals/ts-migration.md)。产物回归基线在 `baseline/artifacts.json`。

与 `scripts/` 的分界只有一条：**涉及仓库外部世界的操作归 `scripts/`，仅涉及仓库内台账与产物的操作归 `src/engine/`。** 抓取起点（`scripts/fetch_qidian.mjs`）、转码、合并与 CRLF 导出（`scripts/gbk_to_utf8.mjs`、`scripts/merge_source.mjs`、`scripts/export_crlf.mjs`）均为 Node 脚本，归 `scripts/`，用法见 [docs/guide/scripts.md](../../docs/guide/scripts.md)；构建、校验、单页导出、定位、复核、扫描对照、收敛核对与事件操作全部在 `src/engine/`。

与前端构建的分界同样清晰：**引擎只把书籍数据写入 `<out>/data/`，不复制 `web/`、不清空输出根；`web/` 由根目录的 Vite 构建到 `dist/`；npm scripts 负责编排前端与数据的先后顺序。** 全量数据构建会清理已失效的书籍数据目录，单书构建保留其他书籍；`books.json` 每次构建后按当前已有数据的书目重写。

## 命名与参数约定

**文件名与目录名一律使用英文**，仅书名与三张表的内容保留中文：书目录为 `夜明珠/`（书名），其下为 `book.json`、`ledger/`、`review/`、`reference/`、`README.md`。新增文件照此执行，不使用 `抓起点.py`、`_目录.csv` 一类命名。

**参数分为五类，各命令保持一致：**

| 类别 | 形式 | 示例 |
|---|---|---|
| 书目 | 位置参数 `book`，留空表示全部（`build` 与 `event regen` 允许留空） | `build 夜明珠`、`event regen` |
| 输出文件 | `-o, --out` | `review 夜明珠 -o report.csv` |
| 写入 | `--apply`（未指定时仅打印） | `scan … --apply` |
| 条数上限 | `--limit N` | `trim 夜明珠 --limit 20` |
| 外部输入路径 | `--path` | `scan 夜明珠 --path <ocr目录>`、`check hygiene --path <目录>` |

书目既接受目录名（`夜明珠`），也接受 slug（`ye-ming-zhu`），由 `src/engine/shared/paths.ts` 的 `resolveBook()` 解析，各命令不自行拼接路径。

**默认值不写死在命令中**，统一集中于 `src/engine/shared/config.ts`（阈值、显示条数、产物路径、来源识别别名）。临时覆盖时提供一份配置即可：

```bash
PROOF_CONFIG=/tmp/proof.json npm run engine -- scan 夜明珠 --path <ocr目录>
# /tmp/proof.json: {"scan": {"min_ratio": 0.8}, "display": {"limit": 30}}
```

覆盖按层深合并，只需写出需要修改的项；键名与 `DEFAULTS` 相同。

## 数据文件

- `ledger/category_map.json`：校对类型词表，`check tables` 与构建校验据此检查 `category` / `subcategory` 归属。
- `validate/schemas/book.schema.json`、`validate/schemas/event.schema.json`：JSON Schema（Draft 2020-12），由 Ajv 在构建、产物校验与契约测试中加载。修改 schema 会改变 `build_version`，需要重建产物。`build_version` 只覆盖数据构建入口可达的模块与全部 JSON，修改 CLI、交互命令、单页导出或校验工具不改变该值。

## 依赖与运行

构建、校验、单页导出与全部交互命令只需要 Node.js 24+（`>=24`）与 npm：`npm install` 安装 TypeScript、Vite，以及运行期依赖 Sharp（封面转码）、Ajv（Schema 校验）、`@node-rs/jieba`（收敛核对分词）。外部脚本 `fetch_qidian.mjs`、`merge_source.mjs`、`gbk_to_utf8.mjs`、`export_crlf.mjs` 同样只需 Node 24+，按需单独运行。

## 代码文档约定

- 模块注释只说明职责与口径，**不写用法、命令示例，也不引用文档路径**；用法统一查阅 [docs/guide/cli.md](../../docs/guide/cli.md) 与 [docs/guide/scripts.md](../../docs/guide/scripts.md)。
- 数据口径见 [docs/reference/](../../docs/reference/data-model.md)；构建逻辑见 [docs/internals/](../../docs/internals/pipeline.md)。
