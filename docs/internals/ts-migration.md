# TS 引擎（原 Python 引擎迁移）

引擎已统一为 TypeScript：构建与校验主流程在 `src/engine/`，前端 `web/` 与 Node 引擎直接引用同一套共享契约；Python 只保留 `engine/cli.py` 的单页导出与交互命令（`page`、`locate`、`review`、`scan`、`trim`、`event`）、封面转码脚本 `scripts/cover_webp.py`，以及 `scripts/` 下的外部采集/转码脚本。

## 目录结构

```
src/engine/
├── cli/
│   ├── main.ts          # 统一入口：build / check
│   └── baseline.ts      # 产物回归基线：capture / verify / snapshot / compare
├── books/
│   ├── cover.ts         # 封面查找、首字占位、webp 转码（调用 scripts/cover_webp.py）
│   └── reference.ts     # 参照来源字典与标签
├── text/
│   ├── unicode.ts       # 码点长度/切片/比较、Python splitlines/strip 口径
│   ├── textunits.ts     # 标点与空白集合、收窄用的 trim/opener 判断
│   └── parse.ts         # 正文分卷分章分段、行号偏移、解析结果类型
├── ledger/
│   ├── rows.ts          # 三表行模型、字段读取与问题定位
│   ├── vocabulary.ts    # category_map 词表与 labels
│   └── tables.ts        # 三表自身校验（表头、ID、引用、状态机）
├── proofread/
│   ├── events.ts        # 事件铸造：词表展开、决策合并、合规标注
│   ├── match.ts         # 与 Python difflib.SequenceMatcher 等价的匹配器
│   ├── locate.ts        # 章 → 段 → 区间定位、收窄、纯删字、跨段
│   └── conflicts.ts     # 同段区间重叠冲突分组
├── build/
│   ├── inputs.ts        # 读 book.json、正文、三表并与 chapters.csv 对齐
│   ├── payload.ts       # 统计、章节分片、索引、清单、封面
│   ├── manifest.ts      # 源摘要与 data_version
│   ├── meta.ts          # build_version（TS 源码指纹）
│   └── assemble.ts      # 构建编排：临时目录 → 校验 → 同步 → 书目
├── validate/
│   ├── json-schema.ts   # Draft 2020-12 子集校验器，报错文案对齐 Python
│   ├── schemas.ts       # book.json / 事件对象的运行时校验入口
│   ├── products.ts      # 产物校验：manifest/索引/分片/事件/定位/前端
│   ├── invariants.ts    # 产物不变量与体积预算
│   ├── hygiene.ts       # 编码、BOM、换行检查
│   └── frontend.ts      # 前端护栏：CSS 变量、裸色值、px 字号、import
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
    ├── pyformat.ts      # Python repr/str 对齐（错误信息与 needs_review）
    └── regex.ts         # Python 正则内联标志兼容
```

`web/` 仍由 Vite 以 `web/` 为根构建，位置未动；`web/types/{event,chapter,catalog}.ts` 现在直接转发 `src/engine/shared/contracts/*.ts`。`src/engine/` 不参与前端打包，由 Node.js 24+ 直接运行 TS（相对导入写 `.ts`）。

## 共享数据契约与运行时校验

- `src/engine/shared/contracts/` 是唯一类型来源：`event.ts`（事件与定位）、`chapter.ts`（卷章与正文分片）、`catalog.ts`（书目/索引/统计/清单）、`book.ts`（book.json）、`json.ts`（JSON 值）。前端 `web/types/` 只做转发，引擎与前端不再各写一份。
- 契约同时定义两套形态：
  - **归一化形态**（`ProofEvent`、`EventLocation` 判别联合、`ChapterData` 等）：前端在载入边界校验后消费，缺省字段已补齐（`tags`、`origin`、`relocated`、`parts`、`deletion` 等）。
  - **产物原始形态**（`WireProofEvent`、`WireEventLocation`、`BookIndex`、`BookManifest` 等）：引擎落盘与产物校验使用，保留缺省语义（空字段可省略），序列化键序与缺省字段与旧产物逐字节一致。
- **读取边界保留运行时校验**：
  - 引擎读 `book.json` 用 `validate/schemas.ts` 的 `assertBookConfig`（schema 仍单一维护在 `engine/schemas/book.schema.json`）；
  - 产物校验用 `validate/products.ts` 与 `validate/json-schema.ts`，按 `engine/schemas/event.schema.json` 校验每个事件对象；
  - 前端用 `web/core/validate/`（入口 `validate.ts`）校验并归一化 `books.json`、`index.json`、章节分片与正文分片，失败抛出带 JSON 路径的错误。
- `engine/category_map.json` 与 `engine/schemas/*.json` 继续作为数据源由 TS 引擎读取；改动它们会改变 `build_version`。

## 阶段与状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| 0 | 建立产物回归基线（事件 ID、定位偏移、正文、索引、清单） | 已完成 |
| 1 | 基础层：路径、JSON、CSV、哈希、配置、行模型、Unicode 辅助 | 已完成 |
| 2 | 数据契约：共享 TS 类型与运行时校验 | 已完成 |
| 3 | 正文与定位：分章分段、Unicode 码点偏移、跨段匹配、冲突检测 | 已完成 |
| 4 | 构建与检查：分片、索引、统计、清单、产物与仓库校验 | 已完成 |
| 5 | 切换入口：npm scripts 调用 Node 引擎，退出 Python 构建/检查主流程 | 已完成 |

切换前已用双引擎对照验证：TS 引擎产物与 Python 产物在 `baseline/artifacts.json` 上逐项一致（2 本、1287 个文件、1221 条事件，整体摘要 `1678f907c951…`）；`node src/engine/cli/main.ts check all --out dist-ts` 与 Python 检查输出一致。切换后 `build_version` 改为 TS 源码指纹并有意更新基线（整体摘要 `08e9233aece5…`），此后以 TS 引擎产物为基线。

## 入口与命令

- `npm run build:data` → `node src/engine/cli/main.ts build`：全量数据构建，支持 `[书]`、`-o/--out`、`--only-with-events`。
- `npm run check` → `node src/engine/cli/main.ts check all`：三表 + 编码换行 + 产物 + 前端 + 不变量；也可单跑 `check tables|products|invariants|hygiene` 或 `check pre`。
- `npm run baseline:capture` / `baseline:verify` / `baseline:snapshot` 与 `node src/engine/cli/baseline.ts compare <a> <b>`：产物回归基线。
- `python engine/cli.py page|locate|review|scan|trim|event`：单页导出与交互命令保留在 Python；`scripts/cover_webp.py` 负责封面转码（需要 Pillow，缺失时构建退回直接复制）。

## 回归基线

`baseline/artifacts.json` 记录当前 TS 引擎产物的结构化快照，用于保证后续重构与改动前后一致：

- 书级：`data_version`、`build_version`、`stats`、`counts`（事件/章节/正文分片/未分章事件）、文件数、整树摘要 `tree_sha256`
- 分类摘要：`events`（章内事件 + 未分章事件）、`locations`（按 `eid` 排序的定位对象，含 `pid`/`span`/`parts`/`deletion`/`status`）、`texts`（章节正文段落）、`chapters`（章元数据）、`index`、`manifest`
- 整体摘要 `overall` 与 `books_json`
- 清单的 `generated_at` 不参与比较（重建时间不同不应算差异）；其余文件按字节哈希，清单按去掉时间戳后的规范化哈希

命令：

```bash
npm run baseline:capture                 # 从当前 dist/data 生成基线（默认 baseline/artifacts.json）
npm run baseline:verify                  # 当前产物与基线逐项对照，不一致时列出差异路径
npm run baseline:snapshot -- --out dist-ts -f /tmp/ts-snapshot.json
node src/engine/cli/baseline.ts compare baseline/artifacts.json /tmp/ts-snapshot.json
```

`snapshot` 支持 `--out <目录>` 指向另一份产物根，`compare` 比较两份快照；`verify` 默认检查 `config.paths.out`（`dist`）。基线只在**有意的数据或产物变更**后重新 `capture` 并随改动一起提交；日常改表、改正文后重建导致基线不一致是预期行为，先确认差异属于本次改动再更新基线。

## 运行与代码约定

- `src/engine/` 内相对导入写 `.ts` 后缀（Node 原生类型剥离不做 `.js` → `.ts` 映射）；`web/` 仍写 `.js` 后缀由 Vite 解析。`tsconfig.json` 已开启 `allowImportingTsExtensions` 并纳入 `src/**/*.ts`。
- 只用可擦除的 TS 语法：不用 `enum`、`namespace`、构造函数参数属性；类型导入用 `import type`（`verbatimModuleSyntax`）。
- 运行需要 Node.js 24+；类型检查需要 `@types/node`（已在 `devDependencies`）。
- `scripts/test-engine.mjs` 覆盖引擎各层：真实产物 JSON 逐字节重序列化、真实台账 CSV 逐字节写回、配置合并、路径约束、行模型、Unicode 码点/行边界、共享契约 schema 校验、SequenceMatcher 与 Python difflib 样本对照、正文解析与定位（增补平面字符偏移、删字点、revised、冲突）、校验层真实仓库通过、单书构建产物与基线一致。

## Unicode 与序列化口径

Python 与 JS 的差异集中在正文偏移与序列化，TS 引擎固定如下口径：

- **索引单位**：Python `str` 的 `len`/切片按 Unicode 码点，JS 的 `length`/`slice` 按 UTF-16 码元；增补平面字符（如 `𠀀`）在 JS 里占 2 个码元。正文偏移、`span`、`occurrence`、跨段匹配统一使用 `text/unicode.ts` 的 `codePointLength` / `codePointSlice` / `codePointArray` 等函数，不要直接对字符串用 `.length` / `.slice`。
- **排序**：Python `sorted` 按码点比较；`compareCodePoints` 用于目录名、键排序，避免 UTF-16 代理对顺序差异。
- **分行**：`splitLines` 覆盖 Python `str.splitlines()` 的全部边界（`\r\n`、`\v`、`\f`、`\x1c`–`\x1e`、`\x85`、`\u2028`、`\u2029`），不要用 `split("\n")` 代替。
- **JSON**：紧凑输出、`ensure_ascii=False`、无空格分隔、末尾 LF；`canonicalJson` 递归按码点排序键，与 Python `sort_keys=True` 对齐（已用真实产物逐字节验证）。
- **CSV**：UTF-8 带 BOM、LF、最小引号策略；解析覆盖引号内换行、双引号转义、空行跳过、缺列/多列（已用真实台账逐字节验证）。
- **build_version**：由 `engine/category_map.json`、`engine/schemas/*.json`、`src/engine/**/*.ts`、`scripts/cover_webp.py` 按仓库相对路径排序后逐文件计入内容哈希取前 8 位。
