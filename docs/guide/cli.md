# 命令行：统一 Node 引擎入口

构建、校验、单页导出与面向人的交互命令全部从 `src/engine/cli/main.ts`（Node.js 24+ 直接运行 TS）进入。`scripts/` 下的外部工具（抓取起点、转码、合并与 CRLF 导出，均为 Node 脚本）另见 [scripts.md](scripts.md)。

整站流程由根目录 npm scripts 编排：`npm run build`（类型检查 + Vite 前端 + 数据构建）、`npm run typecheck`（只做类型检查）、`npm test`（契约与引擎测试）、`npm run check`（依次执行类型检查、测试与 `check all`）、`npm run build:data`（只生成数据）、`npm run preview`（预览完整产物）、`npm run dev`（开发服务器）。引擎各子命令统一经 `npm run engine -- <命令>` 调用。

```bash
node src/engine/cli/main.ts <命令> [...参数]        # 全部命令：build / check / page / locate / review / scan / trim / event
node src/engine/cli/main.ts <命令> --help           # 单个命令的帮助
npm run engine -- locate 夜明珠 ev_b1e83b1d        # 等价的 npm 入口（engine 后面接子命令）
```

## 通用约定

**参数分五类，各命令一致：**

| 类别 | 形式 | 例 |
|---|---|---|
| 书目 | 位置参数 `book`，留空＝全部（仅 `build` / `event regen` 允许留空） | `build 夜明珠`、`build` |
| 输出文件 | `-o, --out` | `review 夜明珠 -o report.csv` |
| 写盘 | `--apply`（不给就只打印） | `scan … --apply` |
| 条数上限 | `--limit N` | `trim 夜明珠 --limit 20` |
| 外部输入路径 | `--path` | `scan 夜明珠 --path <ocr目录>`、`check hygiene --path <目录>` |

- 书目既认目录名（`夜明珠`）也认 slug（`ye-ming-zhu`），由 `src/engine/shared/paths.ts` 的 `resolveBook()` 解析。
- **退出码统一**：`0` 通过，`1` 有失败项，`2` 用法错误；用法错误（缺参数、未知选项、类型不对、`--json` 非法等）统一打印到 stderr，其余错误打印错误信息并返回 `1`。
- **默认值不在命令中硬编码**，统一集中于 `src/engine/shared/config.ts`（阈值、显示条数、产物路径、来源识别别名）。临时修改时提供一份配置即可，无需修改代码：

```bash
PROOF_CONFIG=/tmp/proof.json npm run engine -- scan 夜明珠 --path <ocr目录>
PROOF_CONFIG=/tmp/proof.json node src/engine/cli/main.ts build
# /tmp/proof.json: {"scan": {"min_ratio": 0.8}, "display": {"limit": 30}}
```

覆盖按层深合并，只写要改的几项；键名同 `DEFAULTS`。配置在启动时整体校验：未知键、类型不符或超出范围（如 `scan.min_ratio` 不在 `0`–`1`、`display.context` 不是非负整数）会一次性列出出错键路径并拒绝运行。

## npm 命令

| 命令 | 实际执行 | 用途 |
|---|---|---|
| `npm run typecheck` | `tsc --noEmit` | 前端与引擎 TypeScript 类型检查 |
| `npm test` | `test-contracts.mjs` + `test-engine.mjs`（用例在 `scripts/tests/{unit,integration}/`） | 契约测试、引擎回归与真实数据测试（不含基线快照对照） |
| `npm run check` | `typecheck` → `test` → `check all` | 提交前统一检查 |
| `npm run build` | `typecheck` → `build:web` → `build:data` | 完整构建（前端 + 数据） |
| `npm run build:web` | `vite build` | 只构建前端到 `dist/`（会先清空 `dist/`） |
| `npm run build:data` | `node src/engine/cli/main.ts build` | 只构建数据到 `dist/data/` |
| `npm run engine -- <命令>` | `node src/engine/cli/main.ts <命令>` | 引擎子命令入口：`check all`、`page`、`locate`、`review`、`scan`、`trim`、`event` 等 |
| `npm run dev` / `preview` | `vite` / `vite preview` | 开发服务器与产物预览 |

产物回归基线不占日常 npm 脚本，直接运行 `node src/engine/cli/baseline.ts capture|verify`（用法见 [../internals/ts-migration.md](../internals/ts-migration.md) 的「回归基线」）。

## 命令总表

| 命令 | 干什么 | 读 | 写 |
|---|---|---|---|
| `build [书]` | 构建书籍数据（前端由 Vite 另建） | 正文 + 三表 + `book.json` | 默认 `dist/data/`（只写数据，不清前端） |
| `check pre` | 构建前检查＝三表 + 正文编码 | `ledger/`、`review/`、正文 `.txt` | 无 |
| `check post` | 构建后检查＝产物校验 | `dist/data/`、`book.json` | 无 |
| `check all` | 构建前 + 构建后检查（`pre` → `post`） | 上述全部 | 无 |
| `check tables` | 只查三表 | `ledger/`、`review/` | 无 |
| `check products [书]` | 统一产物校验：manifest/索引/分片/事件/定位/统计 | `dist/data/`、`book.json` | 无 |
| `check hygiene` | 只查正文 `.txt` 的 BOM 与 UTF-8 编码 | 正文文本 | 无 |
| `page` | 导出单页 HTML（Vite 打包审阅页脚本） | `web/`、`dist/data/` | `dist/reviewer.html` |
| `locate 书 事件` | 按章/段/区间取正文 | `ledger/`、正文 | 无 |
| `review 书` | 句级复核 | 三表 + 正文 + `reference/qidian/` | `-o` 时写 CSV |
| `scan 书 --path 路径` | 与 OCR 对照 | `events.csv` + OCR 文本 | `--apply` 时写 `events.csv` |
| `trim 书` | 收敛核对 | `events.csv` + 正文 | `--apply` 时写 `events.csv` |
| `event id/add/regen` | 铸 ID / 加事件 / 重铸 | 三表 | `--apply` 时写表 |

## `build`

```bash
npm run build:data                                       # 全量数据构建（内部调用 node src/engine/cli/main.ts build）
node src/engine/cli/main.ts build 夜明珠                 # 只构建一本，目录名或 slug 都行，保留其他书
node src/engine/cli/main.ts build --only-with-events
node src/engine/cli/main.ts build --out public          # 数据输出到 public/data/（前端仍由 Vite 输出到 dist/）
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 空＝全部 | 书目目录名（`夜明珠`）或 slug（`ye-ming-zhu`） |
| `-o, --out <目录>` | `config.paths.out`（`dist`） | 数据输出根目录（相对仓库根）。只写 `<out>/data/`，不清空前端产物 |
| `--only-with-events` | 关 | 没有事件的章节不写正文段落：校对台不展示这些章节，穷鬼一书可节省约 3.8 MB |

引擎只管数据：前端源码 `web/` 由 Vite 构建到 `dist/`（`npm run build:web`，会先清空 `dist/`）；`npm run build` 依次执行 TypeScript 类型检查、前端与数据构建。数据构建流程：全量构建先清理 `<out>/data/` 下已失效的书籍目录 → 在书目录内建临时目录写入全量数据 → 自校验 → 同步到 `<out>/data/<slug>/` → 重写 `<out>/data/books.json`。中途失败只清理临时目录，目标书籍旧数据不变。只构建一本时，其余在册书目的旧产物与目录保持不变。

封面转码由构建进程内的 Sharp 完成（不依赖外部命令），输出 `data/<slug>/cover.webp`，高度不超过 168px。

用 `--out` 换数据目录后，检查也要带同一个 `--out`：`check all --out public`、`check products --out public`。

## `check`

```bash
node src/engine/cli/main.ts check pre        # 构建前：tables + hygiene
node src/engine/cli/main.ts check post       # 构建后：products
node src/engine/cli/main.ts check all        # 依次执行 pre 与 post
node src/engine/cli/main.ts check tables     # 单独执行某一项
node src/engine/cli/main.ts check products 夜明珠
node src/engine/cli/main.ts check hygiene --path 夜明珠
```

| 参数 | 命令 | 默认 | 说明 |
|---|---|---|---|
| `book` | `products` | 空＝全部 | 只查一本 |
| `-o, --out <目录>` | `products`、`post`、`all` | `config.paths.out`（`dist`） | 校验哪个输出根下的产物 |
| `--path <目录>` | `hygiene` | 仓库根 | 只查某个目录下的 `.txt` |
| `--quiet` | `hygiene` | 关 | 只打印问题，不打印统计 |

`pre` 只跑三表与正文编码，`post` 只跑产物校验，`all` 是两者之和，不会重复扫描；子检查按顺序执行，任一失败整体返回 1，并打印失败环节名。`check products` 是产物校验的唯一入口：一次读取每本书的产物，校验 Schema、版本与源摘要、封面、事件唯一性与引用、定位区间/跨段/删字点/occurrence、统计计数与分布、`needs_review` 与失效分片；`index.json` 不再按固定字节数判失败，而是输出 `[统计]`（原始/gzip 大小、章均字节）并在超过告警线时打印 `[告警]`。`hygiene` 只扫 `.txt` 并跳过 `config.hygiene.skip_dirs` 里的生成目录（`node_modules`、`dist` 等）。

## `page`

| 参数 | 默认 | 说明 |
|---|---|---|
| `-o, --out` | `config.paths.page`（`dist/reviewer.html`） | 输出路径（相对仓库根） |

数据用 gzip + base85 内嵌，可直接用浏览器打开，不依赖本地服务器。审阅页的 TypeScript 模块由 `scripts/bundle_single_page.mjs` 调用 Vite 打成单文件脚本后内联；该脚本由当前 Node 进程直接启动，不需要另找 `node`，但需要先执行 `npm install` 并已生成 `dist/data/`（`npm run build` 或 `npm run build:data`）。

## `locate`

```bash
npm run engine -- locate 穷鬼的上下两千年 ev_671eaefd
node src/engine/cli/main.ts locate 夜明珠 ev_b1e83b1d --context 16
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `event_id` | 必填 | 如 `ev_b1e83b1d` |
| `--context N` | `config.display.context`（10） | 区间左右各多显示几个字 |

只读取标注章：段落位于其他章节时直接报错退出（退出码 1），不会进行全书检索。定位口径见 [../internals/locating.md](../internals/locating.md)。

## `review`

```bash
npm run engine -- review 穷鬼的上下两千年 -o dist/review-sentences.csv   # 对照起点逐章原文
npm run engine -- review 夜明珠 -o dist/review-sentences.csv            # 对照各事件的参照结论
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填 | 书目目录名或 slug |
| `-o, --out PATH` | 空＝只打印 | 另存一份复核表 |

判定分三档：`与来源一致`、`来源同误（本条是有意订正）`、`来源无对照`。`来源无对照` 表示来源未覆盖该句（起点仅收免费章，夜明珠无起点来源），**不代表没有问题，而是必须人工查看的条目**。口径见 [../internals/locating.md](../internals/locating.md)。

## `scan`

```bash
npm run engine -- scan 夜明珠 --path <ocr 目录或文件> [-o out.csv] [--min-ratio 0.85] [--apply]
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

默认只出报告，`--apply` 才写回；它不碰定位、分类，所以构建与校验的口径不受影响。报告里剩下的多是「的／地／得」单字条目——这类按口径就只标一个字，人工判定保持原样，不算待办。分词使用随 npm 安装的 jieba（`@node-rs/jieba`，词典口径与既有结果一致）。

## `event`

```bash
npm run engine -- event id 夜明珠 --chapter ch012 --pid ch012-p003 --span 10:12 --before 良久 --after 好久
npm run engine -- event add 夜明珠 --json '{...}' --apply
npm run engine -- event regen 夜明珠            # 干跑，只报 ID 变化数
npm run engine -- event regen 夜明珠 --apply    # 两边相等才落盘
```

| 子命令 | 参数 | 说明 |
|---|---|---|
| `id` | `book`、`--chapter`、`--pid`、`--span 开始:结束`（半开区间，如 `12:14`，只认冒号）、`--before`、`--after`、`--subcategory` | 按内容铸 ID，只打印 |
| `add` | `book`、`--json`（必填，事件各列）、`--status`（默认 `approved`）、`--apply` | 追加一条事件 + 对应决策 |
| `regen` | `book`（留空＝全部）、`--apply` | 整表重铸 ID；默认干跑 |

`event` 是事件 ID 的唯一铸造入口，规则见 [../reference/data-model.md](../reference/data-model.md) 的「ID 铸造规则」。`regen` 默认干跑，只打印「ID 变化 N 条 / 去重后 M 个」，确认两者相等后再加 `--apply`；它同时改写 `events.csv` 与 `review_decisions.csv`，操作幂等。

## 典型流程

```bash
# 改一条事件（描述、依据、决策）之后
node src/engine/cli/main.ts check pre                 # 表自洽吗
npm run build:data                                    # 只重建数据（前端不动）；或 npm run build 全量
node src/engine/cli/main.ts build 夜明珠               # 只重建一本的数据
npm run engine -- check all                           # 产物、台账与编码检查
npm run check                                         # 类型检查 + 测试 + 业务检查

# 修改语法或定位相关逻辑后
npm run engine -- trim 夜明珠 --limit 20              # 检查是否存在被词切断的区间
npm run engine -- locate 夜明珠 ev_b1e83b1d --context 16
```

改分类、改正文、核对表入账、重铸 ID 的完整顺序见 [workflow.md](workflow.md)。

## 与 `scripts/` 的分界

**碰仓库外的世界 → `scripts/`，只碰仓库内的台账与产物 → `src/engine/`。** 抓起点（`scripts/fetch_qidian.mjs`）以及 GBK 转码、逐章 txt 合并、给阅读器导出 CRLF 副本（三个 Node 脚本）都在 `scripts/`；构建、校验、基线、单页导出与定位、复核、对照、收敛、事件操作全部在 `src/engine/`。目录与命名约定见 [../../src/engine/README.md](../../src/engine/README.md) 与 [../internals/ts-migration.md](../internals/ts-migration.md)。
