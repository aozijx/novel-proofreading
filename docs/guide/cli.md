# 命令行：统一引擎入口

构建、校验与面向人的交互命令全部从 `src/engine/cli/main.ts`（Node.js 24+ 直接运行 TS）进入。`scripts/` 下的外部工具（抓取起点、转码、合并与 CRLF 导出，均为 Node 脚本）另见 [scripts.md](scripts.md)。

```bash
node src/engine/cli/main.ts <命令> [...参数]        # 全部命令：build / check / locate / review / scan / trim / event / export / import-patch
node src/engine/cli/main.ts <命令> --help           # 单个命令的帮助
npm run engine -- locate <书名> <事件ID>            # 等价的 npm 入口（engine 后面接子命令）
```

## 通用约定

**参数分五类，各命令一致：**

| 类别 | 形式 | 例 |
|---|---|---|
| 书目 | 位置参数 `book`，留空＝全部（仅 `build` / `event regen` 允许留空） | `build <书名>`、`build` |
| 输出文件 | `-o, --out` | `review <书名> -o report.csv` |
| 写盘 | `--apply`（不给就只打印） | `scan … --apply` |
| 条数上限 | `--limit N` | `trim <书名> --limit 20` |
| 外部输入路径 | `--path` | `scan <书名> --path <OCR目录>`、`check hygiene --path <目录>` |

- 书目既认目录名（`<书名>`）也认 slug（`<slug>`），由存储层解析（`src/engine/storage/`，CSV 后端即扫书目录找 `book.json`）。
- **存储后端**由 `config.json` 的 `storage.backend` 决定（默认 `csv`），环境变量 `PROOF_STORAGE_BACKEND` 优先覆盖；未知后端名直接报错。书籍记录与三张台账都经存储层读写，正文与产物仍是文件。
- **写操作持锁**：改写正文、三张台账或执行构建时取书级写锁（`<书目录>/.lock`），别的进程正在改同一本书时报「这本书正在被另一个进程写入（pid …）」，等它结束再重试。只读命令不加锁。
- **退出码统一**：`0` 通过，`1` 有失败项，`2` 用法错误；用法错误（缺参数、未知选项、类型不对、`--json` 非法等）统一打印到 stderr，其余错误打印错误信息并返回 `1`。
- **默认值不在命令中硬编码**，统一集中于 `src/engine/common/config.ts`（阈值、显示条数、产物路径、来源识别别名）。临时修改时提供一份配置即可，无需修改代码：

```bash
PROOF_CONFIG=/tmp/proof.json npm run engine -- scan <书名> --path <OCR目录>
PROOF_CONFIG=/tmp/proof.json node src/engine/cli/main.ts build
# /tmp/proof.json: {"scan": {"min_ratio": 0.8}, "display": {"limit": 30}}
```

覆盖按层深合并，只写要改的几项；键名同 `DEFAULTS`。配置在启动时整体校验：未知键、类型不符或超出范围（如 `scan.min_ratio` 不在 `0`–`1`、`display.context` 不是非负整数）会一次性列出出错键路径并拒绝运行。

## npm 命令

| 命令 | 实际执行 | 用途 |
|---|---|---|
| `npm run typecheck` | `tsc -b` | 引擎与前端两个 TS 复合工程分别做类型检查（先引擎后前端） |
| `npm test` | `node --test "scripts/tests/**/*.test.mjs"`（各文件并行，自动收集 `scripts/tests/` 下所有 `*.test.mjs`） | 契约测试、引擎回归与真实数据测试（不含基线快照对照）；缺 `dist/data` 时真实产物用例跳过 |
| `npm run check` | `typecheck` → `test` → `check all` | 提交前统一检查 |
| `npm run build` | `typecheck` → `build:web` → `build:data` | 完整构建 |
| `npm run verify` | `build` → `test` → `check all` | 本地与 CI 的一键全量流程（类型检查、构建、测试各一次） |
| `npm run build:web` | `vite build` | 只构建前端 |
| `npm run build:data` | `node src/engine/cli/main.ts build` | 只构建数据 |
| `npm run serve` | `node --env-file-if-exists=.env src/server/main.ts` | 自托管写服务：静态 + `/api/write`（先构建；配置见 `.env.example`） |
| `npm run engine -- <命令>` | `node src/engine/cli/main.ts <命令>` | 引擎子命令入口 |
| `npm run dev` / `preview` | `vite` / `vite preview` | 开发与预览 |

产物回归基线不占日常 npm 脚本，直接运行 `node src/engine/cli/baseline.ts capture|verify`（用法见 [../internals/engine.md](../internals/engine.md) 的「回归基线」）。

`npm run serve` 读取仓库根 `.env`（样例见 `.env.example`），配置项、鉴权与反向代理见 [deploy.md](deploy.md) 的「自托管写服务」。`npm run engine -- import-patch <文件>` 默认干跑，确认后再加 `--write`。

## 命令总表

| 命令 | 干什么 | 读 | 写 |
|---|---|---|---|
| `build [书]` | 构建书籍数据 | 正文 + 三表 + `book.json` | 默认 `dist/data/` |
| `check pre` | 构建前检查＝三表 + 正文编码 | `ledger/`、`review/`、正文 `.txt` | 无 |
| `check post` | 构建后检查＝产物校验 | `dist/data/`、`book.json` | 无 |
| `check all` | 构建前 + 构建后检查（`pre` → `post`） | 上述全部 | 无 |
| `check tables` | 只查三表 | `ledger/`、`review/` | 无 |
| `check products [书]` | 统一产物校验：manifest/索引/分片/事件/定位/统计 | `dist/data/`、`book.json` | 无 |
| `check hygiene` | 只查正文 `.txt` 的 BOM 与 UTF-8 编码 | 正文文本 | 无 |
| `locate 书 事件` | 按章/段/区间取正文 | `ledger/`、正文 | 无 |
| `review 书` | 句级复核 | 三表 + 正文 + `reference/qidian/` | `-o` 时写 CSV |
| `scan 书 --path 路径` | 与 OCR 对照 | `events.csv` + OCR 文本 | `--apply` 时写 `events.csv` |
| `trim 书` | 收敛核对 | `events.csv` + 正文 | `--apply` 时写 `events.csv` |
| `event id/add/regen` | 铸 ID / 加事件 / 重铸 | 三表 | `--apply` 时写表 |
| `export 书` | 导出待复核问题清单（列 `eid/章节/问题/说明`） | 正文 + 三表 + `book.json` | `-o` 时写 CSV |
| `import-patch <补丁文件> [--write]` | 导入补丁：先核对 `content_version`，再按 `kind` 走 `writeText` / `deleteEvent` / `updateEvent`；补丁版本只接受 2；默认干跑 | 补丁 JSON、台账、正文 | `--write` 时正文与三张表，并重建 |

## `build`

```bash
npm run build:data                                       # 全量数据构建（内部调用 node src/engine/cli/main.ts build）
node src/engine/cli/main.ts build <书名>                 # 只构建一本，目录名或 slug 都行，保留其他书
node src/engine/cli/main.ts build --only-with-events
node src/engine/cli/main.ts build --out public          # 数据输出到 public/data/（前端仍由 Vite 输出到 dist/）
node src/engine/cli/main.ts build <书名> --changed       # 增量：只重写摘要变化的章节（没有状态时自动全量）
node src/engine/cli/main.ts build <书名> --chapter ch_a,ch_b   # 增量：额外强制重写指定章节
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 空＝全部 | 书目目录名（`<书名>`）或 slug（`<slug>`） |
| `-o, --out <目录>` | `config.paths.out`（`dist`） | 数据输出根目录，只写 `<out>/data/` 与 `<out>/.build-state/` |
| `--only-with-events` | 关 | 没有事件的章节不写正文段落：校对台不展示这些章节（对长书可省下数 MB） |
| `--changed` | 关 | 与上次构建状态比对章节摘要，只重写变化的章节分片与 `index.json` / `manifest.json`；首次、代码或构建开关变化、章节结构变化、换封面时自动回落全量 |
| `--chapter <章ID>[,<章ID>...]` | 无 | 只重写指定章节的分片与全书级小文件；需指定一本书，不能与 `--changed` 同用，章节 ID 不存在会报错 |

数据构建流程：全量构建先清理 `<out>/data/` 下已失效的书籍目录 → 内存里生成全书产物 → 与 `<out>/data/<slug>/` 逐文件比对，只原子替换有变化的文件、删掉多余旧产物 → 有改动时全量校验（失败按备份还原）→ 写构建状态 → 重写 `<out>/data/books.json`。因此内容没变时全量构建不写盘；只构建一本时，其余在册书目的旧产物与目录保持不变。增量构建只把受影响章节交给同一套差异落盘并做差量校验；细节见 [../internals/pipeline.md](../internals/pipeline.md) 的「⑤ 落盘」。

封面转码由构建进程内的 Sharp 完成（不依赖外部命令），输出 `data/<slug>/cover.webp`，高度不超过 168px。

用 `--out` 换数据目录后，检查也要带同一个 `--out`：`check all --out public`、`check products --out public`。

## `check`

```bash
node src/engine/cli/main.ts check pre        # 构建前：tables + hygiene
node src/engine/cli/main.ts check post       # 构建后：products
node src/engine/cli/main.ts check all        # 依次执行 pre 与 post
node src/engine/cli/main.ts check tables     # 单独执行某一项
node src/engine/cli/main.ts check products <书名>
node src/engine/cli/main.ts check hygiene --path <目录>
```

| 参数 | 命令 | 默认 | 说明 |
|---|---|---|---|
| `book` | `products` | 空＝全部 | 只查一本 |
| `-o, --out <目录>` | `products`、`post`、`all` | `config.paths.out`（`dist`） | 校验哪个输出根下的产物 |
| `--path <目录>` | `hygiene` | 仓库根 | 只查某个目录下的 `.txt` |
| `--quiet` | `hygiene` | 关 | 只打印问题，不打印统计 |

`pre` 只跑三表与正文编码，`post` 只跑产物校验，`all` 是两者之和，不会重复扫描；子检查按顺序执行，任一失败整体返回 1，并打印失败环节名。`check products` 是产物校验的唯一入口：一次读取每本书的产物，校验 Schema、版本与源摘要、封面、事件唯一性与引用、定位区间/跨段/删字点/occurrence、统计计数与分布与失效分片；`index.json` 不再按固定字节数判失败，而是输出 `[统计]`（原始/gzip 大小、章均字节）并在超过告警线时打印 `[告警]`。`hygiene` 只扫 `.txt` 并跳过 `config.hygiene.skip_dirs` 里的生成目录（`node_modules`、`dist` 等）。

## `locate`

```bash
npm run engine -- locate <书名> <事件ID>
node src/engine/cli/main.ts locate <书名> <事件ID> --context 16
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `event_id` | 必填 | 如 `ev_xxxxxxxx` |
| `--context N` | `config.display.context`（10） | 区间左右各多显示几个字 |

只读取标注章：段落位于其他章节时直接报错退出（退出码 1），不会进行全书检索。定位口径见 [../internals/locating.md](../internals/locating.md)。

## `review`

```bash
npm run engine -- review <书名> -o dist/review-sentences.csv            # 对照各事件的参照结论
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `-o, --out PATH` | 空＝只打印 | 另存一份复核表 |

判定分三档：`与来源一致`、`来源同误（本条是有意订正）`、`来源无对照`。`来源无对照` 表示来源未覆盖该句（起点仅收免费章，部分书没有起点来源），**不代表没有问题，而是必须人工查看的条目**。口径见 [../internals/locating.md](../internals/locating.md)。

## `scan`

```bash
npm run engine -- scan <书名> --path <OCR目录或文件> [-o out.csv] [--min-ratio 0.85] [--apply]
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `--path PATH` | 必填 | OCR 目录或单个 `.txt`（项目外素材） |
| `-o, --out PATH` | 空 | 另存逐条判定明细 |
| `--min-ratio F` | `config.scan.min_ratio`（0.85） | 判定「可比」的最低对齐率 |
| `--source-id ID` | 按路径识别 | 写入 `reference_source`；识别顺序＝`book.json` 的 `reference_sources` 键 → `config.reference.source_hints` |
| `--apply` | 关 | 写回 `events.csv`；不加只打印 |
| `--min-ratio-fill F` | `config.scan.min_ratio_fill`（0.95） | 回填所需的最低对齐率（比判定更严） |
| `--only-missing` | 关 | 只补还没有参照的事件，已有结论不动 |

## `trim`

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `--apply` | 关 | 按报告建议写回；不加只报告 |
| `--limit N` | `config.display.limit`（8） | 报告里最多打印几条 |

默认只出报告：每条给出事件、原区间、候选词范围与所在句子，由人工判断是否采纳，不写回。阅读页改写记录（`tags` 含「阅读页改写」）受保护跳过，报告里汇总跳过原因；候选词在本段重复出现、候选区间与既有事件重叠或正文无法核对时也跳过并说明。

`--apply` 只写白名单字段：`anchor_text`、`start_offset`、`end_offset`、`occurrence`；不修改 `before_text`、`after_text`、`reference_text`、`description` 或正文。`start_offset` / `end_offset` 参与事件 ID，写回后按现有流程运行 `npm run engine -- event regen <书名>` 同步 ID（先干跑确认）。报告里剩下的多是「的／地／得」单字条目——这类按口径就只标一个字，人工判定保持原样，不算待办。

分词使用随 npm 安装的 jieba（`@node-rs/jieba`）默认词典（`@node-rs/jieba/dict`），按需加载；切分启用 HMM，但只把词典里能拼出的词当作词，未登录词不参与对齐。分词只用于人工报告候选，不参与保存、构建或浏览器端依赖。

## `event`

```bash
npm run engine -- event id <书名> --chapter <chapter_id> --pid <chapter_id>-p003 --span 10:12 --before 良久 --after 好久
npm run engine -- event add <书名> --json '{...}' --apply
npm run engine -- event regen <书名>            # 干跑，只报 ID 变化数
npm run engine -- event regen <书名> --apply    # 两边相等才落盘
```

| 子命令 | 参数 | 说明 |
|---|---|---|
| `id` | `book`、`--chapter`、`--pid`、`--span 开始:结束`（半开区间，如 `12:14`，只认冒号）、`--before`、`--after`、`--subcategory` | 按内容铸 ID，只打印 |
| `add` | `book`、`--json`（必填，事件各列）、`--status`（默认 `approved`）、`--apply` | 追加一条事件 + 对应决策 |
| `regen` | `book`（留空＝全部）、`--apply` | 整表重铸 ID；默认干跑 |

`event` 是事件 ID 的唯一铸造入口，规则见 [../reference/data-model.md](../reference/data-model.md) 的「ID 铸造规则」。`regen` 默认干跑，只打印「ID 变化 N 条 / 去重后 M 个」，确认两者相等后再加 `--apply`；它同时改写 `events.csv` 与 `review_decisions.csv`，操作幂等。

## `export`

```bash
node src/engine/cli/main.ts export <书名>                       # 只打印条数
node src/engine/cli/main.ts export <书名> -o review/issues.csv  # 写入 CSV（父目录不存在会自动创建）
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 目录名或 slug |
| `-o, --out <文件>` | 不给 | 写了才输出 CSV，列固定为 `eid`、`章节`、`问题`、`说明`；不给只打印条数 |

待复核清单不再是构建产物，需要时按需导出；清单在内存里由 `composeBook` 现算，行数与产物里的 `stats.needs_review` 对齐，两者不一致时先重建。四类问题（`anchor` / `paragraph_id` / `conflict` / `status`）的口径见 [../reference/artifacts.md](../reference/artifacts.md) 的「待复核清单」。

## `import-patch`

```bash
npm run engine -- import-patch patches.json            # 干跑：校验结构、正文与版本
npm run engine -- import-patch patches.json --write    # 落盘并重建
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `<补丁文件>` | 必填 | 前端「待导出」下载的补丁 JSON |
| `--write` | 关 | 不给只校验与打印，不动任何文件 |
| `-o, --out <目录>` | `config.paths.out`（`dist`） | 校验 `content_version` 与重建用哪个输出根 |

补丁版本只接受 2（旧版本直接报错，不降级）；按 `kind` 分派：`text` 走 `writeText`、`delete-event` 走 `deleteEvent`、`update-event` 走 `updateEvent`。同一批补丁按批次起始的 `content_version` 校验，前一条落盘不影响后一条。版本不符、正文已变化或结构非法都只报错并跳过该条，不覆盖文件。

## 典型流程

```bash
# 改一条事件（描述、依据、决策）之后
node src/engine/cli/main.ts check pre                 # 表自洽吗
npm run build:data                                    # 只重建数据（前端不动）；或 npm run build 全量
node src/engine/cli/main.ts build <书名>               # 只重建一本的数据
npm run check                                         # 类型检查 + 测试 + 三表/编码/产物检查

# 修改语法或定位相关逻辑后
npm run engine -- trim <书名> --limit 20              # 检查是否存在被词切断的区间
npm run engine -- locate <书名> <事件ID> --context 16
```

改分类、改正文、核对表入账、重铸 ID 的完整顺序见 [workflow.md](workflow.md)。

## 与 `scripts/` 的分界

**碰仓库外的世界 → `scripts/`，只碰仓库内的台账与产物 → `src/engine/`。** 抓起点（`scripts/fetch_qidian.mjs`）以及 GBK 转码、逐章 txt 合并、给阅读器导出 CRLF 副本（三个 Node 脚本）都在 `scripts/`；构建、校验、基线、定位、复核、对照、收敛、事件操作、待复核导出与补丁导入全部在 `src/engine/`。目录与命名约定见 [conventions.md](conventions.md)，引擎结构与边界见 [../internals/engine.md](../internals/engine.md) 与 [../../src/engine/README.md](../../src/engine/README.md)。
