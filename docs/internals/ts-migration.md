# TS 引擎（原 Python 引擎迁移）

引擎与共享数据都在 `src/engine/`：构建、校验、交互命令与单页导出统一由 Node.js 24+ 直接运行 TypeScript；前端 `web/` 与 Node 引擎引用同一套共享契约。`engine/` 目录已移除，`category_map.json` 与 JSON Schema 分别归入 `src/engine/ledger/` 与 `src/engine/validate/schemas/`；Python 仅剩外部采集脚本 `scripts/fetch_qidian.py`（转码、合并与 CRLF 导出已迁为 Node 脚本），不参与构建、检查与校对操作。

## 目录结构

```
src/engine/
├── README.md            # 目录约定与边界
├── cli/
│   ├── main.ts          # 统一入口：build / check / page / locate / review / scan / trim / event
│   └── baseline.ts      # 产物回归基线：capture / verify
├── ops/
│   ├── args.ts          # 命令行参数解析（长/短选项、位置参数、--help）
│   ├── locate.ts        # locate：按事件 ID 输出章/段/区间/上下文
│   ├── review.ts        # review：导出人工复核表 CSV
│   ├── scan.ts          # scan：在正文中重新扫描错字（5-gram 投票 + 相似度）
│   ├── trim.ts          # trim：用 jieba 词典分词收敛定位区间
│   └── event.ts         # event：事件 id / add / regen
├── books/
│   ├── cover.ts         # 封面查找、首字占位、webp 转码（Sharp）
│   └── reference.ts     # 参照来源字典与标签
├── text/
│   ├── unicode.ts       # 码点长度/切片/比较、Unicode 分行与空白裁剪
│   ├── textunits.ts     # 标点与空白集合、收窄用的 trim/opener 判断
│   └── parse.ts         # 正文分卷分章分段、行号偏移、解析结果类型
├── ledger/
│   ├── category_map.json # 校对类型词表（primary 9 类 / secondary 85 类）
│   ├── rows.ts          # 三表行模型、字段读取与问题定位
│   ├── vocabulary.ts    # category_map 词表与 labels
│   └── tables.ts        # 三表自身校验（表头、ID、引用、状态机）
├── proofread/
│   ├── events.ts        # 事件铸造：词表展开、决策合并、合规标注
│   ├── match.ts         # 编辑距离匹配器与相似度 ratio
│   ├── locate.ts        # 章 → 段 → 区间定位、收窄、纯删字、跨段
│   └── conflicts.ts     # 同段区间重叠冲突分组
├── build/
│   ├── inputs.ts        # 读 book.json、正文、三表并与 chapters.csv 对齐
│   ├── payload.ts       # 统计、章节分片、索引、清单、封面
│   ├── manifest.ts      # 源摘要与 data_version
│   ├── meta.ts          # build_version（src/engine 下 TS 与 JSON 指纹）
│   ├── singlePage.ts    # 单页导出：内联 CSS/JS 与 base85+gzip 数据
│   └── assemble.ts      # 构建编排：临时目录 → 校验 → 同步 → 书目
├── validate/
│   ├── schemas/         # JSON Schema（book / event）
│   ├── json-schema.ts   # JSON Schema Draft 2020-12 校验（Ajv 薄封装）
│   ├── schemas.ts       # book.json / 事件对象的运行时校验入口
│   ├── products.ts      # 统一产物校验：manifest/索引/分片/事件/定位/统计与体积告警
│   └── hygiene.ts       # 正文 .txt 编码检查（BOM、UTF-8）
├── io/
│   ├── json.ts          # 紧凑 JSON、规范化 JSON、哈希
│   ├── csv.ts           # 带 BOM CSV 读写与表头检查
│   ├── hash.ts          # sha256
│   └── fs.ts            # 文本读取、路径工具、目录同步
└── shared/
    ├── contracts/       # 前后端共享数据契约（类型）
    ├── constants/       # 版本号、字段清单、正则、状态映射、封面常量
    ├── config.ts        # 配置默认值与深合并
    ├── paths.ts         # 仓库路径与书目解析
    ├── display.ts       # 报错/展示用文本格式（quoteText/displayText/listText/dictText）
    └── regex.ts         # 书目配置正则（JS 语法；兼容行首内联标志 (?i)/(?m)/(?s)）
```

`web/` 仍由 Vite 以 `web/` 为根构建，位置未动；`web/types/{event,chapter,catalog}.ts` 直接转发 `src/engine/shared/contracts/*.ts`。`src/engine/` 不参与前端打包，由 Node.js 24+ 直接运行 TS（相对导入写 `.ts`）。

## 共享数据契约与运行时校验

- `src/engine/shared/contracts/` 是唯一类型来源：`event.ts`（事件与定位）、`chapter.ts`（卷章与正文分片）、`catalog.ts`（书目/索引/统计/清单）、`book.ts`（book.json）、`json.ts`（JSON 值）。前端 `web/types/` 只做转发，引擎与前端不再各写一份。
- 契约同时定义两套形态：
  - **归一化形态**（`ProofEvent`、`EventLocation` 判别联合、`ChapterData` 等）：前端在载入边界校验后消费，缺省字段已补齐（`tags`、`origin`、`relocated`、`parts`、`deletion` 等）。
  - **产物原始形态**（`WireProofEvent`、`WireEventLocation`、`BookIndex`、`BookManifest` 等）：引擎落盘与产物校验使用，保留缺省语义（空字段可省略），序列化键序与缺省字段与既有产物逐字节一致。
- **读取边界保留运行时校验**：
  - 引擎读 `book.json` 用 `validate/schemas.ts` 的 `assertBookConfig`（schema 单一维护在 `validate/schemas/book.schema.json`）；
  - 产物校验用 `validate/products.ts` 与 `validate/json-schema.ts`（Ajv 按 `validate/schemas/event.schema.json` 校验每个事件对象）；`json-schema.ts` 只负责编译缓存、路径解析与统一报错格式，Schema 加载与格式化集中在 `schemas.ts`；
  - 前端用 `web/core/validate/`（入口 `validate.ts`）校验并归一化 `books.json`、`index.json`、章节分片与正文分片，失败抛出带 JSON 路径的错误。
- `ledger/category_map.json` 与 `validate/schemas/*.json` 是引擎与契约测试共同读取的数据源；两者都在 `src/engine` 下，自动计入 `build_version`。

## 阶段与状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| 0 | 建立产物回归基线（事件 ID、定位偏移、正文、索引、清单） | 已完成 |
| 1 | 基础层：路径、JSON、CSV、哈希、配置、行模型、Unicode 辅助 | 已完成 |
| 2 | 数据契约：共享 TS 类型与运行时校验 | 已完成 |
| 3 | 正文与定位：分章分段、Unicode 码点偏移、跨段匹配、冲突检测 | 已完成 |
| 4 | 构建与检查：分片、索引、统计、清单、产物与仓库校验 | 已完成 |
| 5 | 切换入口：npm scripts 调用 Node 引擎，退出 Python 构建/检查主流程 | 已完成 |
| 6 | 收尾：Sharp 封面、交互命令迁移到 TS、单页导出统一入口、Ajv 校验、命令编排 | 已完成 |
| 7 | 整理归属：词表与 Schema 迁入 `src/engine`，清理兼容层，外部脚本迁为 Node | 已完成 |

切换前已用双引擎对照验证：TS 引擎产物与 Python 产物在 `baseline/artifacts.json` 上逐项一致（2 本、1287 个文件、1221 条事件，整体摘要 `1678f907c951…`）；`node src/engine/cli/main.ts check all --out dist-ts` 与 Python 检查输出一致。切换后 `build_version` 改为 TS 源码指纹并有意更新基线，此后以 TS 引擎产物为基线。

阶段 6 迁移的交互命令（`locate`/`review`/`scan`/`trim`/`event`）与单页导出（`page`）均与旧 Python 版逐项对照：stdout 与写回 CSV 一致，`trim` 用 `@node-rs/jieba` 分词 + 词典判定与 Python 版输出逐行一致，`scan` 在整段 OCR 文本上对照一致；封面改由 Sharp 转码（尺寸与质量参数与原脚本一致，编码体积略有差异，基线已更新）；单页导出两次运行逐字节一致。

阶段 7 把 `engine/` 下的 `category_map.json` 与 `schemas/` 移入 `src/engine/`（`ledger/category_map.json`、`validate/schemas/`），`build_version` 改为对 `src/engine/**/*.{ts,json}` 整体取指纹；外部脚本中 `merge_source.mjs`、`gbk_to_utf8.mjs`、`export_crlf.mjs` 迁为 Node 并对照旧 Python 输出验证，`fetch_qidian.py` 因涉及独立采集流程保留 Python。

## 入口与命令

- `npm run build`：类型检查 + 前端构建 + 数据构建（`build:web` + `build:data`）。
- `npm run build:data` → `node src/engine/cli/main.ts build`：全量数据构建，支持 `[书]`、`-o/--out`、`--only-with-events`。
- `npm run check`：统一执行 `typecheck` + `test` + `node src/engine/cli/main.ts check all`（`pre` = 三表 + 正文编码；`post` = 统一产物校验；`all` = pre + post，不重复扫描）；也可单跑 `check tables|products|hygiene`。
- `npm run engine -- <命令>`：引擎子命令统一入口，等价于 `node src/engine/cli/main.ts <命令>`；`check all`、`page`、`locate`、`review`、`scan`、`trim`、`event` 都从这里走，参数说明见 `docs/guide/cli.md`。
- 产物回归基线不占日常 npm 脚本，直接运行 `node src/engine/cli/baseline.ts capture|verify`；迁移期用于双引擎对照的 `snapshot`/`compare` 子命令已移除（`captureSnapshot`/`compareSnapshots` 仍作为测试用导出函数保留）。
- 外部脚本：`python3 scripts/fetch_qidian.py`（抓起点）；`node scripts/gbk_to_utf8.mjs`、`node scripts/merge_source.mjs`、`node scripts/export_crlf.mjs`，见 `docs/guide/scripts.md`。

## 依赖

- 运行期（`package.json` `dependencies`）：`sharp`（封面 webp 转码）、`ajv`（JSON Schema 校验）、`@node-rs/jieba`（`trim` 分词）。
- `validate/schemas/book.schema.json` 的 `cover.pattern` 使用字符类写法（`\.[Pp][Nn][Gg]$|...`），因为 Ajv/JS 正则不支持 Python 的内联 `(?i)`。
- `scripts/gbk_to_utf8.mjs` 用 Node `TextDecoder` 的 `gb18030` / `gbk` / `big5` 严格模式解码，不引入额外依赖。

## 回归基线

`baseline/artifacts.json` 记录当前 TS 引擎产物的结构化快照，用于保证后续重构与改动前后一致：

- 书级：`data_version`、`build_version`、`stats`、`counts`（事件/章节/正文分片/未分章事件）、文件数、整树摘要 `tree_sha256`
- 分类摘要：`events`（章内事件 + 未分章事件）、`locations`（按 `eid` 排序的定位对象，含 `pid`/`span`/`parts`/`deletion`/`status`）、`texts`（章节正文段落）、`chapters`（章元数据）、`index`、`manifest`
- 整体摘要 `overall` 与 `books_json`
- 清单的 `generated_at` 不参与比较（重建时间不同不应算差异）；其余文件按字节哈希，清单按去掉时间戳后的规范化哈希

命令：

```bash
node src/engine/cli/baseline.ts capture  # 从当前 dist/data 生成基线（默认 baseline/artifacts.json）
node src/engine/cli/baseline.ts verify   # 当前产物与基线逐项对照，不一致时列出差异路径
```

`capture`/`verify` 支持 `--out <目录>` 指向另一份产物根、`-f/--file <路径>` 指定基线文件；`verify` 默认检查 `config.paths.out`（`dist`）。基线只在**有意的数据或产物变更**后重新 `capture` 并随改动一起提交；日常改表、改正文后重建导致基线不一致是预期行为，先确认差异属于本次改动再更新基线。基线属于迁移与产物对照工具，不纳入 `npm test`；`npm test` 只验证契约与引擎功能（单书构建可重复且自洽、快照生成与差异定位），不会因全库快照变化而失败。

## 运行与代码约定

- `src/engine/` 内相对导入写 `.ts` 后缀（Node 原生类型剥离不做 `.js` → `.ts` 映射）；`web/` 仍写 `.js` 后缀由 Vite 解析。`tsconfig.json` 已开启 `allowImportingTsExtensions` 并纳入 `src/**/*.ts`。
- 只用可擦除的 TS 语法：不用 `enum`、`namespace`、构造函数参数属性；类型导入用 `import type`（`verbatimModuleSyntax`）。
- 命令行入口 `cli/main.ts` 的 `main` 为 async：`UsageError`（参数/用法错误）打印到 stderr 并退出 2，其余错误退出 1。
- 运行需要 Node.js 24+；类型检查需要 `@types/node`（已在 `devDependencies`）。
- 状态规则、配置与枚举用 `as const` / `satisfies` 约束（如 `config.ts` 的 `DEFAULTS satisfies ProofConfig`、`web/shared/labels.ts` 的状态标签表按契约联合穷尽）；适合不可变排序的代码统一用 ES2023 `toSorted()`。
- 判别联合继续按 `kind` 穷尽处理：前端 `web/shared/never.ts` 的 `assertNever()` 用于 `location.kind` 的 switch 默认分支，新增形态时由编译器指出漏处理的分支。
- 前端不再兼容旧分片与旧阅读设置：`ChapterRef.text_file` 必填、卷分片不再解析 `paragraphs`、阅读页始终并行读取 `volumes/` 与 `texts/`；旧版字号存储键已移除，缺失字段按默认值处理。现行产物必填字段在 `web/core/validate/` 与事件 Schema 中对齐（事件含 `compliance`/`conflict`/`source.chapter`/`location.volume_id`，索引含 `schema_version`/`book`/`reference_sources`/`unassigned_events` 与完整 `stats`），`parseIndex` 只接受 `schema_version >= 3.1.0`；已退役字段（`source.origin`/`raw_type`、`reference_label`/`reference_official`、`compliance_note`、`location.offset_unit`、`book_slug`）不再输出也不再读取，旧产物需用当前引擎重建。
- 配置正则 `shared/regex.ts` 统一按 JS RegExp 语法编译：两本书现有 `volume_pattern`/`extra_chapter_pattern` 不含 Python 专有语法；仅保留行首 `(?i)/(?m)/(?s)` 翻译，`compileConfigMatch` 先拆标志再包裹 `^(?:…)`，其它 Python 内联标志与无法编译的模式给出明确报错。
- `scripts/test-engine.mjs` 是引擎测试入口，用例按业务拆在 `scripts/tests/`：`unit/` 为纯逻辑与固定样本（JSON、哈希、CSV 解析与固定样本写回、配置与配置正则、路径、Unicode/标点、行模型异常、Schema 契约、定位固定样本 `fixtures/locating.json`、交互命令、单页 base85），不依赖 `dist/data`；`integration/` 读取真实仓库数据、完整产物或执行构建（真实台账 CSV 逐字节写回与三表行模型、真实产物 JSON 重序列化、产物快照与差异定位、校验层真实仓库通过、单书构建产物可重复且自洽）。`fixtures/csv-writeback.json` 固定了 BOM/引号/逗号/换行/空值的 CSV 写回样本。`scripts/test-contracts.mjs` 继续覆盖前端运行时校验、定位形态、设置、请求竞态与分片加载；基线 `src/engine/cli/baseline.ts` 仍作为手动验收入口，不纳入 `npm test`。

## Unicode 与序列化口径

Python 与 JS 的差异集中在正文偏移与序列化，TS 引擎固定如下口径：

- **索引单位**：旧 Python 版 `str` 的 `len`/切片按 Unicode 码点，JS 的 `length`/`slice` 按 UTF-16 码元；增补平面字符（如 `𠀀`）在 JS 里占 2 个码元。正文偏移、`span`、`occurrence`、跨段匹配统一使用 `text/unicode.ts` 的 `codePointLength` / `codePointSlice` / `codePointArray` 等函数，不要直接对字符串用 `.length` / `.slice`。
- **排序**：目录名、键排序使用 `compareCodePoints`（按码点比较），避免 UTF-16 代理对顺序差异。
- **分行**：`splitLines` 覆盖 `\r\n`、`\v`、`\f`、`\x1c`–`\x1e`、`\x85`、`\u2028`、`\u2029`，不要用 `split("\n")` 代替。
- **JSON**：紧凑输出、不转义非 ASCII、无空格分隔、末尾 LF；`canonicalJson` 递归按码点排序键（已用真实产物逐字节验证）。
- **CSV**：UTF-8 带 BOM、LF、最小引号策略；解析覆盖引号内换行、双引号转义、空行跳过、缺列/多列（已用真实台账逐字节验证）。
- **build_version**：由 `src/engine/**/*.{ts,json}`（TS 源码、Schema 与分类词表等配置）按仓库相对路径排序后逐文件计入内容哈希取前 8 位。
