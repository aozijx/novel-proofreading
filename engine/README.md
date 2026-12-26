# engine/：引擎共享数据

引擎代码已全部迁到 `src/engine/`（TypeScript，Node.js 24+ 直接运行）：构建、校验、基线、单页导出与全部交互命令都由 `node src/engine/cli/main.ts` 提供。本目录只保留 TS 引擎与前端共同读取的数据文件：

```
engine/
├── README.md               # 本文件：共享数据说明与工程约定
├── category_map.json       # 校对类型词表（primary 9 类 / secondary 85 类，二级归属唯一），引擎与前端共用
└── schemas/                # JSON Schema（book / event），引擎构建校验与前端契约测试共用
```

命令、参数、退出码与典型流程集中在 [docs/guide/cli.md](../docs/guide/cli.md)；引擎结构与实现口径见 [docs/internals/ts-migration.md](../docs/internals/ts-migration.md)。产物回归基线在 `baseline/artifacts.json`。

与 `scripts/` 的分界只有一条：**涉及仓库外部世界的操作归 `scripts/`，仅涉及仓库内台账与产物的操作归 `src/engine/`。** 抓取起点、GBK 转码、逐章 txt 合并、为阅读器导出 CRLF 副本均属 `scripts/`（仍为 Python 外部工具，用法见 [docs/guide/scripts.md](../docs/guide/scripts.md)）；构建、校验、单页导出、定位、复核、扫描对照、收敛核对与事件操作全部在 `src/engine/`。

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
PROOF_CONFIG=/tmp/proof.json npm run scan -- 夜明珠 --path <ocr目录>
# /tmp/proof.json: {"scan": {"min_ratio": 0.8}, "display": {"limit": 30}}
```

覆盖按层深合并，只需写出需要修改的项；键名与 `DEFAULTS` 相同。

## 数据文件

- `category_map.json`：校对类型词表，`check tables` 与构建校验据此检查 `category` / `subcategory` 归属；前端读取同一份显示名。
- `schemas/book.schema.json`、`schemas/event.schema.json`：JSON Schema（Draft 2020-12），由 Ajv 在构建、产物校验与契约测试中加载。修改 schema 会改变 `build_version`，需要重建产物。

## 依赖与运行

构建、校验、单页导出与全部交互命令只需要 Node.js 24+（`>=24`）与 npm：`npm install` 安装 TypeScript、Vite，以及运行期依赖 Sharp（封面转码）、Ajv（Schema 校验）、`@node-rs/jieba`（收敛核对分词）。`scripts/` 下的外部脚本仍使用 Python 3.12+，按需单独运行。

## 代码文档约定

- 模块注释只说明职责与口径，**不写用法、命令示例，也不引用文档路径**；用法统一查阅 [docs/guide/cli.md](../docs/guide/cli.md) 与 [docs/guide/scripts.md](../docs/guide/scripts.md)。
- 数据口径见 [docs/reference/](../docs/reference/data-model.md)；构建逻辑见 [docs/internals/](../docs/internals/pipeline.md)。
