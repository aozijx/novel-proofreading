# TS 引擎：结构、契约与约定

引擎与共享数据都在 `src/engine/`：构建、校验与交互命令统一由 Node.js 24+ 直接运行 TypeScript；共享契约放在仓库根 `shared/contracts/`，由 Node 引擎与前端 `web/` 共同引用。外部脚本（抓取、转码、合并、CRLF 导出）也全部是 Node 脚本。`category_map.json` 与 JSON Schema 分别归入 `src/engine/ledger/` 与 `src/engine/validate/schemas/`，随源码计入 `build_version`。产物对照以 `baseline/artifacts.json` 为准。

相关文档：命令与参数见 [../guide/cli.md](../guide/cli.md)，外部脚本见 [../guide/scripts.md](../guide/scripts.md)，构建流程见 [pipeline.md](pipeline.md)，定位口径见 [locating.md](locating.md)，扩展步骤见 [extending.md](extending.md)，测试分层见 [testing.md](testing.md)，文档与代码注释规则见 [../README.md](../README.md)。

## 边界

- **与 `scripts/` 的分界**：**涉及仓库外部世界的操作归 `scripts/`，仅涉及仓库内台账与产物的操作归 `src/engine/`。** 抓取起点（`scripts/fetch_qidian.mjs`）、转码、合并与 CRLF 导出（`scripts/gbk_to_utf8.mjs`、`scripts/merge_source.mjs`、`scripts/export_crlf.mjs`）归 `scripts/`；构建、校验、基线、定位、复核、扫描对照、收敛核对与事件操作全部在 `src/engine/`。
- **与前端构建的分界**：**引擎只把书籍数据写入 `<out>/data/`，不复制 `web/`、不清空输出根；`web/` 由根目录的 Vite 构建到 `dist/`；npm scripts 负责编排前端与数据的先后顺序。** 全量数据构建会清理已失效的书籍数据目录，单书构建保留其他书籍；`books.json` 每次构建后按当前已有数据的书目重写。
- **与前端源码的分界**：`src/engine/` 不参与前端打包，由 Node.js 24+ 直接运行 TS（相对导入写 `.ts`）；前端也不直接依赖 `src/engine/` 下的任何模块，两边只共享 `shared/contracts/`，契约测试会遍历 `web/` 断言这一点。

## 目录结构

```
src/engine/
├── README.md            # 目录约定与边界
├── cli/
│   ├── main.ts          # 统一入口：build / check / locate / review / scan / trim / event
│   ├── build.ts         # build 命令入口：参数解析与逐书构建
│   ├── products.ts      # check products 命令入口：逐书输出产物校验结果
│   └── baseline.ts      # 产物回归基线：capture / verify
├── ops/
│   ├── args.ts          # 命令行参数解析（长/短选项、位置参数、--help、UsageError）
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
│   ├── meta.ts          # build_version（构建入口可达模块与 JSON 指纹）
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
    ├── constants/       # 版本号、字段清单、正则、状态映射、封面常量
    ├── config.ts        # 配置默认值、深合并与字段校验
    ├── paths.ts         # 仓库路径与书目解析
    ├── display.ts       # 报错/展示用文本格式（quoteText/displayText/listText/dictText）
    └── regex.ts         # 书目配置正则（JS 语法；不支持内联标志）
```

`web/` 仍由 Vite 以 `web/` 为根构建，位置未动；`web/types/{event,chapter,catalog}.ts` 直接转发仓库根 `shared/contracts/*.ts`。`src/engine/` 不参与前端打包，由 Node.js 24+ 直接运行 TS（相对导入写 `.ts`）；前端也不直接依赖 `src/engine/` 下的任何模块，两边只共享 `shared/contracts/`。

## 共享数据文件

- `ledger/category_map.json`：校对类型词表（primary 9 类 / secondary 85 类，二级归属唯一），`check tables` 与构建校验据此检查 `category` / `subcategory` 归属。
- `validate/schemas/book.schema.json`、`validate/schemas/event.schema.json`：JSON Schema（Draft 2020-12），由 Ajv 在构建、产物校验与契约测试中加载。修改 Schema 会改变 `build_version`，需要重建产物；`build_version` 只覆盖数据构建入口可达的模块与全部 JSON，修改 CLI、交互命令或校验工具不改变该值。

这两个数据源由引擎与契约测试共同读取；前端不直接读取它们，类型通过仓库根 `shared/contracts/` 共享，Schema 由 `scripts/test-contracts.mjs` 对照真实产物校验。

## 共享数据契约与运行时校验

- 仓库根 `shared/contracts/` 是唯一类型来源：`event.ts`（事件与定位）、`chapter.ts`（卷章与正文分片）、`catalog.ts`（书目/索引/统计/清单）、`book.ts`（book.json）、`json.ts`（JSON 值）。前端 `web/types/` 只做转发，引擎与前端不再各写一份；契约目录不导入 Node 内置模块，也不依赖 contracts 之外的引擎模块。
- 事件枚举（动作、审阅状态、执行状态、定位状态、问题依据、风险等级、合规动作等）在 `contracts/event.ts` 导出为 `as const` 常量数组，类型由数组派生；前端 `web/core/validate/event.ts` 直接复用这些数组做 `asEnum` 校验，`validate/schemas/event.schema.json` 的枚举由契约测试逐项比对，避免三处各写一份。
- 契约同时定义两套形态：
  - **归一化形态**（`ProofEvent`、`EventLocation` 判别联合、`ChapterData` 等）：前端在载入边界校验后消费，缺省字段已补齐（`tags`、`origin`、`relocated`、`parts`、`deletion` 等）。
  - **产物原始形态**（`WireProofEvent`、`WireEventLocation`、`BookIndex`、`BookManifest` 等）：引擎落盘与产物校验使用，保留缺省语义（空字段可省略），序列化键序与缺省字段与既有产物逐字节一致。
- **读取边界保留运行时校验**：
  - 引擎读 `book.json` 用 `validate/schemas.ts` 的 `assertBookConfig`（schema 单一维护在 `validate/schemas/book.schema.json`）；
  - 产物校验用 `validate/products.ts` 与 `validate/json-schema.ts`（Ajv 按 `validate/schemas/event.schema.json` 校验每个事件对象）；`json-schema.ts` 只负责编译缓存、路径解析与统一报错格式，Schema 加载与格式化集中在 `schemas.ts`；
  - 前端用 `web/core/validate/`（入口 `validate.ts`）校验并归一化 `books.json`、`index.json`、章节分片与正文分片，失败抛出带 JSON 路径的错误。

## 入口与命令

- 统一入口 `src/engine/cli/main.ts`：`build` / `check` / `locate` / `review` / `scan` / `trim` / `event`；`npm run engine -- <命令>` 等价于 `node src/engine/cli/main.ts <命令>`。命令参数、退出码、典型流程与 npm 命令总表见 [../guide/cli.md](../guide/cli.md)。
- `npm run build` 依次执行 `typecheck`、`build:web`、`build:data`；`npm run check` 依次执行 `typecheck`、`test`、`check all`。
- 产物回归基线不占日常 npm 脚本，直接运行 `node src/engine/cli/baseline.ts capture|verify`，见下文「回归基线」。
- 外部脚本均为 Node：`node scripts/fetch_qidian.mjs`（抓起点）；`node scripts/gbk_to_utf8.mjs`、`node scripts/merge_source.mjs`、`node scripts/export_crlf.mjs`，见 [../guide/scripts.md](../guide/scripts.md)。

## 依赖

- 运行期依赖、Node 版本要求与安装见 [../guide/deploy.md](../guide/deploy.md) 的「环境与依赖」。
- `validate/schemas/book.schema.json` 的 `cover.pattern` 使用字符类写法（`\.[Pp][Nn][Gg]$|...`），因为 Ajv 使用 JS 正则，不支持内联标志。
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

`capture`/`verify` 支持 `--out <目录>` 指向另一份产物根、`-f/--file <路径>` 指定基线文件；`verify` 默认检查 `config.paths.out`（`dist`）。基线只在**有意的数据或产物变更**后重新 `capture` 并随改动一起提交；日常改表、改正文后重建导致基线不一致是预期行为，先确认差异属于本次改动再更新基线。基线属于产物对照工具，不纳入 `npm test`；`npm test` 只验证契约与引擎功能（单书构建可重复且自洽、快照生成与差异定位），不会因全库快照变化而失败。测试入口与分层见 [testing.md](testing.md)。

## 运行与代码约定

- `src/engine/` 内相对导入写 `.ts` 后缀（Node 原生类型剥离不做 `.js` → `.ts` 映射）；`web/` 仍写 `.js` 后缀由 Vite 解析。`tsconfig.json` 已开启 `allowImportingTsExtensions` 并纳入 `src/**/*.ts`、`web/**/*.ts` 与 `shared/**/*.ts`。
- 只用可擦除的 TS 语法：不用 `enum`、`namespace`、构造函数参数属性；类型导入用 `import type`（`verbatimModuleSyntax`）。
- 命令行参数统一由 `ops/args.ts` 的 `parseArgs` / `expectPositionals` / `UsageError` 解析：缺参数、未知选项、类型不对、`--json` 非法等用法错误打印到 stderr 并退出 `2`，业务失败退出 `1`，成功退出 `0`；`cli/main.ts` 与 `cli/baseline.ts` 入口都按此约定处理异常。`event parseSpan`、`scan --path` 等参数错误同样抛 `UsageError`。
- 配置（`shared/config.ts`）在加载时整体校验：`PROOF_CONFIG` 先与 `DEFAULTS` 深合并，再逐键检查类型与范围（`paths.*` 非空字符串、`scan.min_ratio*` 为 `0`–`1` 数字、`display.context/limit` 为非负整数、`hygiene.skip_dirs` 为非空字符串数组、`reference.source_hints` 为非空字符串映射），未知键也报错；错误信息带键路径并一次性列出。`DEFAULTS satisfies ProofConfig`，读取结果按字段构造，不再使用双重类型断言。
- 运行需要 Node.js 24+；类型检查需要 `@types/node`（已在 `devDependencies`）。
- 状态规则、配置与枚举用 `as const` / `satisfies` 约束（如 `config.ts` 的 `DEFAULTS satisfies ProofConfig`、`web/shared/labels.ts` 的状态标签表按契约联合穷尽）；适合不可变排序的代码统一用 ES2023 `toSorted()`。
- 判别联合继续按 `kind` 穷尽处理：前端 `web/shared/never.ts` 的 `assertNever()` 用于 `location.kind` 的 switch 默认分支，新增形态时由编译器指出漏处理的分支。
- 前端只接受现行分片与阅读设置：`ChapterRef.text_file` 必填、卷分片不再解析 `paragraphs`、阅读页始终并行读取 `volumes/` 与 `texts/`；阅读设置缺失字段按默认值处理，旧字号设置由 `web/reader/settings-model.ts` 迁移。现行产物必填字段在 `web/core/validate/` 与事件 Schema 中对齐（事件含 `compliance`/`conflict`/`source.chapter`/`location.volume_id`，索引含 `schema_version`/`book`/`reference_sources`/`unassigned_events` 与完整 `stats`），`parseIndex` 只接受 `schema_version` 落在 `MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION` 与 `MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION` 之间（当前均为 `3.1.0`）：低于最低版本提示用当前引擎重建，高于最高版本提示更新前端或重新构建；已退役字段（`source.origin`/`raw_type`、`reference_label`/`reference_official`、`compliance_note`、`location.offset_unit`、`book_slug`）不再输出也不再读取，旧产物需用当前引擎重建；其中 `location.offset_unit` 退役后偏移单位固定为 Unicode 码点（`span`、`parts[].span`、`deletion.at`），由 `schema_version` 管理，见 [../reference/artifacts.md](../reference/artifacts.md)。
- 配置正则 `shared/regex.ts` 统一按 JS RegExp 语法编译：`compileConfigMatch` 包裹 `^(?:…)` 实现行首匹配；Python 风格的行首内联标志（`(?i)`、`(?m)`、`(?s)` 等）与无法编译的模式给出明确报错。
- 测试入口与分层见 [testing.md](testing.md)：`scripts/test-contracts.mjs` 覆盖前端运行时校验、定位形态、设置、请求竞态、审阅正文按需请求与失败/取消区分、分片加载与共享契约护栏；`scripts/test-engine.mjs` 按 `scripts/tests/unit/`（纯逻辑与固定样本，不依赖 `dist/data`）与 `integration/`（真实台账/完整产物或单书构建）拆分；基线 `src/engine/cli/baseline.ts` 作为手动验收入口，不纳入 `npm test`。
- 模块注释只说明职责与口径，不写用法、命令示例，也不引用文档路径；用法统一查阅 [../guide/cli.md](../guide/cli.md) 与 [../guide/scripts.md](../guide/scripts.md)，文档维护规则见 [../README.md](../README.md)。

## 构建写盘

`build/payload.ts` 的 `writeVolumes` 先按卷建好目录，再用 `node:fs/promises` 并发写各章的事件分片与正文分片（结果与顺序无关，产物逐字节不变）；其余耗时主要在目录同步与产物校验，暂不需要进一步并发化。

## Unicode 与序列化口径

正文偏移与序列化固定如下口径：

- **索引单位**：偏移统一按 Unicode 码点计（JS 的 `length`/`slice` 按 UTF-16 码元，增补平面字符如 `𠀀` 在 JS 里占 2 个码元）。正文偏移、`span`、`occurrence`、跨段匹配统一使用 `text/unicode.ts` 的 `codePointLength` / `codePointSlice` / `codePointArray` 等函数，不要直接对字符串用 `.length` / `.slice`。
- **排序**：目录名、键排序使用 `compareCodePoints`（按码点比较），避免 UTF-16 代理对顺序差异。
- **分行**：`splitLines` 覆盖 `\r\n`、`\v`、`\f`、`\x1c`–`\x1e`、`\x85`、`\u2028`、`\u2029`，不要用 `split("\n")` 代替。
- **JSON**：紧凑输出、不转义非 ASCII、无空格分隔、末尾 LF；`canonicalJson` 递归按码点排序键。
- **CSV**：UTF-8 带 BOM、LF、最小引号策略；解析覆盖引号内换行、双引号转义、空行跳过、缺列/多列。
- **build_version**：从数据构建入口 `build/assemble.ts` 沿相对导入遍历到的 TS 模块（含仓库根 `shared/contracts/` 的共享契约），加上 `src/engine/**/*.json`（Schema 与分类词表等配置），按仓库相对路径排序后逐文件计入内容哈希取前 8 位；修改 CLI 入口、交互命令或校验工具不会改变 `build_version`。
