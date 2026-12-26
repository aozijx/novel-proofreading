# engine/：工程层（Python 交互命令）

构建与校验主流程已迁到 `src/engine/`（TypeScript，Node.js 24+ 直接运行）：`npm run build:data`、`npm run check` 与基线命令都调用 TS 引擎。本目录保留 Python 侧的**单页导出**与**面向人的交互命令**，以及仍被 TS 引擎与前端共同读取的数据文件（`category_map.json`、`schemas/*.json`）。

命令、参数、退出码与典型流程集中在 [docs/guide/cli.md](../docs/guide/cli.md)；TS 引擎结构与迁移记录见 [docs/internals/ts-migration.md](../docs/internals/ts-migration.md)。产物回归基线在 `baseline/artifacts.json`。

与 `scripts/` 的分界只有一条：**涉及仓库外部世界的操作归 `scripts/`，仅涉及仓库内台账与产物的操作归 `engine/` 或 `src/engine/`。** 抓取起点、GBK 转码、逐章 txt 合并、为阅读器导出 CRLF 副本均属 `scripts/`（用法见 [docs/guide/scripts.md](../docs/guide/scripts.md)）；定位、复核、对照、单页导出在本目录，构建与校验在 `src/engine/`。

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

书目既接受目录名（`夜明珠`），也接受 slug（`ye-ming-zhu`），由 `lib/paths.resolve_book()` / `shared/paths.ts` 的 `resolveBook()` 解析，各命令不自行拼接路径。

**默认值不写死在命令中**，Python 侧统一集中于 `engine/config.py`，TS 侧集中于 `src/engine/shared/config.ts`（阈值、显示条数、产物路径、来源识别别名）。临时覆盖时提供一份配置即可：

```bash
PROOF_CONFIG=/tmp/proof.json python3 engine/cli.py scan 夜明珠 --path <ocr目录>
# /tmp/proof.json: {"scan": {"min_ratio": 0.8}, "display": {"limit": 30}}
```

覆盖按层深合并，只需写出需要修改的项；键名与 `DEFAULTS` 相同。

## 目录

```
engine/
├── cli.py                  # Python 入口：单页导出与交互命令分派，不放业务逻辑
├── config.py               # Python 侧默认值：阈值、显示条数、产物路径、来源别名
├── README.md               # 本文件：工程层结构与约定
├── category_map.json       # 校对类型词表（primary 9 类 / secondary 85 类，二级归属唯一），TS 引擎与前端共用
├── schemas/                # JSON Schema（book / event），TS 引擎构建校验与前端契约测试共用
├── build/
│   ├── inputs.py           # 构建输入读取：被 ops 的 locate / review / scan / trim 复用
│   └── single_page.py      # 单页导出：web/ → 一个自包含 HTML（Vite 打包脚本 + 数据 gzip/base85 内嵌）
├── lib/                    # Python 共享库：无命令行
│   ├── const.py            #   字段清单、状态映射、章卷正则、PARA_BREAK
│   ├── paths.py            #   仓库根、产物目录、书目录枚举与 slug/目录名解析
│   ├── reference.py        #   参照来源：标签、正版标记、按路径识别 source id
│   ├── io.py               #   CSV 读写、JSON 紧凑写盘、内容摘要
│   └── text.py             #   正文解析：分卷、分章、分段、章内行号偏移
└── ops/                    # 面向人的操作，默认只读，显式 --apply 才写
    ├── locate.py           # 取正文：章/段/区间+上下文
    ├── review.py           # 句级复核：整句与参照本并排
    ├── scan.py             # 扫描对照：对 OCR 文本回填 reference_status
    ├── trim.py             # 收敛核对：列出被词切断的改动区间
    └── event.py            # 铸事件 ID / 加事件 / 整表重铸
```

依赖：Python 3.12+（`Pillow` 用于 TS 构建时的封面转码脚本 `scripts/cover_webp.py`，可选，未安装时构建退回直接复制；`jieba` 仅 `trim` 使用）。TS 引擎与前端构建需要 Node.js 24+（`>=24`）与 npm（`npm install` 安装 TypeScript 与 Vite）；单页导出也会调用 `scripts/bundle_single_page.mjs` 经 Vite 打包脚本。环境要求与命令见根 [README.md](../README.md) 与 [docs/guide/cli.md](../docs/guide/cli.md)。

## 代码文档约定

- 模块 docstring 只说明职责与口径，**不写用法、命令示例，也不引用文档路径**；用法统一查阅 [docs/guide/cli.md](../docs/guide/cli.md) 与 [docs/guide/scripts.md](../docs/guide/scripts.md)。
- 数据口径见 [docs/reference/](../docs/reference/data-model.md)；构建逻辑见 [docs/internals/](../docs/internals/pipeline.md)。
