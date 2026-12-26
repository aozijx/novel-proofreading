# Python 引擎迁移到 TypeScript

长期方向是统一为 TypeScript：前端已经在 `web/` 用 TS + Vite，引擎按阶段从 `engine/`（Python）迁到 `src/engine/`（TS），让数据契约、校验、工具函数与测试体系可以共享。Python 只保留外部采集、OCR、转码等各自独立用途的脚本。

## 目标结构

```
src/
├── engine/
│   ├── cli/           # 命令行入口（build / check / baseline 等）
│   ├── schemas/       # CSV 行模型与 JSON Schema 校验
│   ├── parsers/       # 正文解析：分卷、分章、分段
│   ├── locate/        # 事件定位、区间收窄、跨段匹配、冲突检测
│   ├── build/         # 分片、索引、统计、清单、封面
│   ├── check/         # tables / products / invariants / hygiene / frontend
│   ├── io/            # JSON、CSV、哈希、文件同步
│   ├── shared/        # 配置、路径、Unicode 与文本口径
│   ├── types/         # 书目、事件、章节、决策、配置类型
│   └── constants/     # 版本号、字段清单、正则、状态映射
└── web/               # 最终把现有 web/ 收进来；迁移期 web/ 保持原位不动
```

迁移期 `web/` 仍由 Vite 以 `web/` 为根构建；`src/engine/` 不参与前端打包，由 Node.js 直接运行（Node 24+ 原生执行 TS）。

## 阶段与状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| 0 | 建立产物回归基线（事件 ID、定位偏移、正文、索引、清单） | 已完成 |
| 1 | 基础层：路径、JSON、CSV、哈希、配置读取、行模型、Unicode 辅助 | 已完成 |
| 2 | 数据契约：统一事件、章节、决策、书籍类型，保留运行时校验 | 待做 |
| 3 | 正文与定位：分章分段、Unicode 偏移、跨段匹配、冲突检测 | 待做 |
| 4 | 构建与检查：JSON 分片、索引、统计、清单、产物校验 | 待做 |
| 5 | 切换入口：npm scripts 调 Node 引擎，双引擎产物对照一致后退出 Python 主流程 | 待做 |

阶段 5 完成前 `engine/cli.py` 仍是主入口；`scripts/` 下的外部脚本按用途继续保留 Python。

## 回归基线

`baseline/artifacts.json` 记录当前 Python 引擎产物的结构化快照，用于保证迁移前后一致：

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

`snapshot` 支持 `--out <目录>` 指向另一份产物根（例如 TS 引擎构建到 `dist-ts`），`compare` 比较两份快照；`verify` 默认检查 `config.paths.out`（`dist`）。基线只在**有意的数据或产物变更**后重新 `capture` 并随改动一起提交；日常改表、改正文后重建导致基线不一致是预期行为，先确认差异属于本次改动再更新基线。

双引擎对照流程：Python 构建到 `dist` 并确认 `baseline:verify` 通过；TS 引擎输出到 `dist-ts`；`snapshot --out dist-ts` 后与 `baseline/artifacts.json` `compare`。阶段 5 切换前，TS 引擎的 `build_version` 需按 Python 的 `build_fingerprint` 同口径计算（`category_map.json`、`config.py`、`schemas/*.json`、`engine/lib/*.py`、`engine/build/*.py`），否则 `data_version` 与清单会对不上；正式切换后再把指纹输入改为 TS 源码并有意更新一次基线。

## 运行与代码约定

- `src/engine/` 内相对导入写 `.ts` 后缀（Node 原生类型剥离不做 `.js` → `.ts` 映射）；`web/` 仍写 `.js` 后缀由 Vite 解析。`tsconfig.json` 已开启 `allowImportingTsExtensions` 并纳入 `src/**/*.ts`。
- 只用可擦除的 TS 语法：不用 `enum`、`namespace`、构造函数参数属性；类型导入用 `import type`（`verbatimModuleSyntax`）。
- 运行需要 Node.js 24+；类型检查需要 `@types/node`（已在 `devDependencies`）。
- 阶段 1 已迁移模块：`constants/index.ts`（`const.py`）、`io/json.ts` + `io/hash.ts`（`io.py` 的 JSON/哈希部分）、`io/csv.ts`（`io.py` 的 CSV 部分）、`io/fs.ts`、`shared/config.ts`（`config.py`）、`shared/paths.ts`（`lib/paths.py`）、`shared/unicode.ts` + `shared/textunits.ts`（Unicode 与 `lib/textunits.py`）、`schemas/rows.ts`（`schemas/rows.py`）、`cli/baseline.ts`。
- `scripts/test-engine.mjs` 覆盖基础层：真实产物 JSON 逐字节重序列化、真实台账 CSV 逐字节写回、配置合并、路径约束、行模型、Unicode 码点/行边界，并与 Python 计算的规范化哈希、CSV 边界行为对照。

## Unicode 与序列化口径

Python 与 JS 的差异集中在阶段 3 会大量用到的位置，基础层先固定口径：

- **索引单位**：Python `str` 的 `len`/切片按 Unicode 码点，JS 的 `length`/`slice` 按 UTF-16 码元；增补平面字符（如 `𠀀`）在 JS 里占 2 个码元。正文偏移、`span`、`occurrence`、跨段匹配统一使用 `shared/unicode.ts` 的 `codePointLength` / `codePointSlice`，不要直接对字符串用 `.length` / `.slice`。
- **排序**：Python `sorted` 按码点比较；`compareCodePoints` 用于目录名、键排序，避免 UTF-16 代理对顺序差异。
- **分行**：`splitLines` 覆盖 Python `str.splitlines()` 的全部边界（`\r\n`、`\v`、`\f`、`\x1c`–`\x1e`、`\x85`、`\u2028`、`\u2029`），不要用 `split("\n")` 代替。
- **JSON**：紧凑输出、`ensure_ascii=False`、无空格分隔、末尾 LF；`canonicalJson` 递归按码点排序键，与 Python `sort_keys=True` 对齐（已用真实产物逐字节验证）。
- **CSV**：UTF-8 带 BOM、LF、最小引号策略；解析覆盖引号内换行、双引号转义、空行跳过、缺列/多列（已用真实台账逐字节验证）。
