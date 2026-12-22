# engine/：工程层

这里只放**动仓库内数据（三表、正文、产物）**的代码。所有命令都从 `engine/cli.py` 进，脚本本身不带业务分支，参数集中在这一份文档里。

与 `scripts/` 的分界只有一条：**碰仓库外的世界 → `scripts/`，只碰仓库内的台账与产物 → `engine/`。** 抓起点、GBK 转码、逐章 txt 合并、给阅读器导出 CRLF 副本都在 `scripts/`（它们依赖网络、外部文件或交付副本）；构建、校验、定位、对照、单页导出都在 `engine/`。

## 命名与参数约定

**文件名、目录名一律英文**，只有书名本身和三张表的账号内容用中文：书目录叫 `夜明珠/`（书名），里面是 `book.json`、`ledger/`、`review/`、`reference/`、`README.md`。新增文件照此办理，别再造 `抓起点.py`、`_目录.csv` 这种名字。

**参数分四类，各命令一致，不再一事一样：**

| 类别 | 形式 | 例 |
|---|---|---|
| 书目 | 位置参数 `book`，留空＝全部（仅 build / products / event regen 允许留空） | `build 夜明珠`、`build` |
| 输出文件 | `-o, --out` | `review 夜明珠 -o report.csv` |
| 写盘 | `--apply`（不给就只打印） | `scan … --apply` |
| 条数上限 | `--limit N` | `trim 夜明珠 --limit 20` |
| 外部输入路径 | `--path` | `scan 夜明珠 --path <ocr目录>`、`check hygiene --path <目录>` |

书目既认目录名（`夜明珠`）也认 slug（`ye-ming-zhu`），由 `lib/paths.resolve_book()` 解析，各命令不再自己拼路径。

**默认值不在命令里写死**，全在 `engine/config.py`：阈值、显示条数、产物路径、来源识别别名。临时改一份配置即可，不动代码：

```bash
PROOF_CONFIG=/tmp/proof.json python3 engine/cli.py scan 夜明珠 --path <ocr目录>
# /tmp/proof.json: {"scan": {"min_ratio": 0.8}, "display": {"limit": 30}}
```

覆盖是按层深合并的，只写要改的那几项；键名同 `config.DEFAULTS`。

## 目录

```
engine/
├── cli.py                  # 唯一入口：分派到下面各层，不放业务逻辑
├── config.py               # 集中默认值：阈值、显示条数、产物路径、来源别名
├── README.md               # 本文件
├── category_map.json       # 校对类型词表（primary 9 类 / secondary 85 类，二级归属唯一）
├── schemas/                # book.schema.json、event.schema.json
├── lib/                    # 共享库：无命令行，只被 build / check / ops 调用
│   ├── const.py            #   字段清单、状态→依据映射、章卷正则、PARA_BREAK
│   ├── paths.py            #   仓库根、产物目录、书目录枚举与 slug/目录名解析
│   ├── buildmeta.py        #   构建指纹与 build_version（只由构建代码/schema 内容算）
│   ├── reference.py        #   参照来源：标签、正版标记、按路径猜 source id
│   ├── cover.py            #   封面查找与首字占位
│   ├── io.py               #   CSV 读写、JSON 紧凑写盘、内容摘要、封面转 webp、目录清空/复制/同步
│   ├── text.py             #   正文解析：分卷、分章、分段、章内行号偏移
│   ├── locate.py           #   事件定位：章 → 段 → 区间，区间收窄、纯删字标记
│   ├── compare.py          #   对照：省略号处理、窗口对齐、双栏差异、冲突标记
│   ├── events.py           #   事件铸造：词表展开、决策合并、合规标注
│   └── manifest.py         #   源摘要与 data_version
├── build/
│   ├── inputs.py           #   构建输入：book.json、正文、三表读取与章节对齐
│   ├── payload.py          #   产物排版：统计、章分片、对照、索引、清单、封面
│   ├── assemble.py         #   构建编排：清空输出 → 复制静态站点 → 输入 → 定位 → 对照 → 排盘 → 校验 → 同步
│   └── single_page.py      # 单页导出：web/ → 一个自包含 HTML（数据 gzip + base85 内嵌）
├── check/
│   ├── tables.py           # 三表自身：表头、ID、引用、重复、状态机
│   ├── products.py         # 产物：manifest/index/章节分片/事件 Schema/定位一致性 + 前端
│   ├── frontend.py         # 前端护栏：CSS 变量、裸色值、px 字号、模块 import、必要文件
│   ├── invariants.py       # 产物不变量：计数自洽、span 不越界、对照可重算
│   └── hygiene.py          # 仓库卫生：CRLF、BOM、非 UTF-8
└── ops/                    # 面向人的操作，默认只读，显式 --apply 才写
    ├── locate.py           # 取正文：章/段/区间+上下文
    ├── review.py           # 句级复核：整句与参照本并排
    ├── scan.py             # 扫描对照：对 OCR 文本回填 reference_status
    ├── trim.py             # 收敛核对：列出被词切断的改动区间
    └── event.py            # 铸事件 ID / 加事件 / 整表重铸
```

依赖：Python 3.12、`jsonschema`（构建与校验必需）、`jieba`（只有 `trim` 用）、`Pillow`（可选，没装就不缩封面，直接复制）。

## 命令总表

| 命令 | 干什么 | 读 | 写 |
|---|---|---|---|
| `build [书]` | 构建完整站点 | 正文 + 三表 + `book.json` + `web/` | 默认 `dist/`（静态文件 + `data/`），每次先清空 |
| `check pre` | 构建前检查＝三表 + 编码换行 | `ledger/`、`review/`、全仓库文本 | 无 |
| `check all` | 构建后检查＝三表 + 编码换行 + 产物 + 前端 + 不变量 | 上述 + `dist/data/` | 无 |
| `check tables` | 只查三表 | `ledger/`、`review/` | 无 |
| `check products [书]` | 只查产物与前端 | `dist/data/`、`book.json` | 无 |
| `check invariants` | 只查产物不变量 | `dist/data/` | 无 |
| `check hygiene` | 只查编码与换行 | 全仓库文本 | `--fix-eol` 时改换行 |
| `page` | 导出单页 HTML | `web/`、`dist/data/` | `dist/reviewer.html` |
| `locate 书 事件` | 按章/段/区间取正文 | `ledger/`、正文 | 无 |
| `review 书` | 句级复核 | 三表 + 正文 | `-o` 时写 CSV |
| `scan 书 --path 路径` | 与 OCR 对照 | `events.csv` + OCR 文本 | `--apply` 时写 `events.csv` |
| `trim 书` | 收敛核对 | `events.csv` | `--apply` 时写 `events.csv` |
| `event id/add/regen` | 铸 ID / 加事件 / 重铸 | 三表 | `--apply` 时写三表 |

退出码统一：`0` 通过，`1` 有失败项，`2` 用法错误。

## 参数

### `build`

```bash
python3 engine/cli.py build                # 构建全部（扫 */book.json）
python3 engine/cli.py build 夜明珠          # 只构建一本，目录名或 slug 都行
python3 engine/cli.py build --only-with-events
python3 engine/cli.py build --out public   # 输出完整站点到 public/，可直接发布 Pages
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 空＝全部 | 书目目录名（`夜明珠`）或 slug（`ye-ming-zhu`） |
| `-o, --out <目录>` | `config.paths.out`（`dist`） | 输出根目录（相对仓库根）。构建开始时整个清空，再把 `web/` 静态文件和 `data/` 放进去 |
| `--only-with-events` | 关 | 没有事件的章节不写正文段落：校对台本来不展示这些章，穷鬼一本省约 3.8 MB |

构建先清空输出根 → 把 `web/` 的静态源码复制过去 → 每本书在书目录里建临时目录写全量 → 自校验 → 同步到 `<out>/data/<slug>/`，最后生成 `<out>/data/books.json`。输出根只放构建产物，所以不需要清单：每次清空即纯净；中途失败会留下半成品，重跑即可。只构建一本时，其余在册书目的旧产物会原样保留。

用 `--out` 换输出目录后，检查也要带同一个 `--out`：`check all --out public`、`check products --out public`、`check invariants --out public`（`invariants --build` 会把 `--out` 传给构建）。

### `check`

```bash
python3 engine/cli.py check pre        # 构建前：tables + hygiene
python3 engine/cli.py check all        # 构建后：tables + hygiene + products + invariants
python3 engine/cli.py check tables     # 单跑某一层
python3 engine/cli.py check products 夜明珠
python3 engine/cli.py check invariants --build
python3 engine/cli.py check hygiene --path 夜明珠 --fix-eol
```

| 参数 | 命令 | 默认 | 说明 |
|---|---|---|---|
| `book` | `products` | 空＝全部 | 只查一本 |
| `-o, --out <目录>` | `products` / `invariants` | `config.paths.out`（`dist`） | 校验哪个输出根下的产物 |
| `--build` | `invariants` | 关 | 先重建再查 |
| `--path <目录>` | `hygiene` | 仓库根 | 只查某个目录 |
| `--fix-eol` | `hygiene` | 关 | 把 CRLF 直接改成 LF，改完仍要 `git diff` 复核 |
| `--quiet` | `hygiene` | 关 | 只打印问题，不打印统计 |

`pre` 与 `all` 里的子检查是顺序执行的，任一失败整体返回 1，并打印失败环节名。`hygiene` 跳过的目录在 `config.hygiene.skip_dirs`。

### `page`

| 参数 | 默认 | 说明 |
|---|---|---|
| `-o, --out` | `config.paths.page`（`dist/reviewer.html`） | 输出路径（相对仓库根） |

数据用 gzip + base85 内嵌，`file://` 直接打开就能用，不需要静态服务。

### `locate`

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `event_id` | 必填 | 如 `ev_b1e83b1d` |
| `--context N` | `config.display.context`（10） | 区间左右各多显示几个字 |

### `review`

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `-o, --out PATH` | 空＝只打印 | 另存一份复核表 |

### `scan`

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `--path PATH` | 必填 | OCR 目录或单个 `.txt`（项目外素材） |
| `-o, --out PATH` | 空 | 另存逐条判定明细 |
| `--min-ratio F` | `config.scan.min_ratio`（0.85） | 判定「可比」的最低对齐率 |
| `--source-id ID` | 按路径识别 | 写进 `reference_source`；识别顺序＝`book.json` 的 `reference_sources` 键 → `config.reference.source_hints` |
| `--apply` | 关 | 写回 `events.csv`；不加只打印 |
| `--min-ratio-fill F` | `config.scan.min_ratio_fill`（0.95） | 回填所需的最低对齐率（比判定更严） |
| `--only-missing` | 关 | 只补还没有参照的事件，已有结论不动 |

### `trim`

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `--apply` | 关 | 按报告建议写回；不加只报告 |
| `--limit N` | `config.display.limit`（8） | 报告里最多打印几条 |

### `event`

```bash
python3 engine/cli.py event id 夜明珠 --chapter ch012 --pid ch012-p003 --span 10:12 --before 良久 --after 好久
python3 engine/cli.py event add 夜明珠 --json '{...}' --apply
python3 engine/cli.py event regen 夜明珠            # 干跑，只报 ID 变化数
python3 engine/cli.py event regen 夜明珠 --apply    # 两边相等才落盘
```

| 子命令 | 参数 | 说明 |
|---|---|---|
| `id` | `book`、`--chapter`、`--pid`、`--span 开始:结束`（半开区间，如 `12:14`，只认冒号）、`--before`、`--after`、`--subcategory` | 按内容铸 ID，只打印 |
| `add` | `book`、`--json`（必填，事件各列）、`--status`（默认 `approved`）、`--apply` | 追加一条事件 + 对应决策 |
| `regen` | `book`（留空＝全部）、`--apply` | 整表重铸 ID；默认干跑 |

## 典型流程

```bash
# 改一条事件之后
python3 engine/cli.py check pre                 # 表自洽吗
python3 engine/cli.py build 夜明珠               # 重建分片
python3 engine/cli.py check all                 # 产物、前端、不变量一遍过
python3 engine/cli.py page                      # 需要单文件时再导

# 跑一遍语法/定位相关的改动后
python3 engine/cli.py trim 夜明珠 --limit 20     # 看有没有被词切断的区间
python3 engine/cli.py locate 夜明珠 ev_b1e83b1d --context 16
```

改动落在哪些文件上，看 `docs/pipeline.md`（管线与阶段）、`docs/data-model.md`（三表的列与状态机）。
