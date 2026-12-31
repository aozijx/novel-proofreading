# 构建管线

将四份原件转换为审阅台可直接读取的静态 JSON。整条链路对「校对类型」无感知：**分类只是数据中的字符串**，代码中没有任何 `if category == ...` 分支。

```
正文 TXT + chapters.csv + events.csv + review_decisions.csv
        │
        ├─ ① 读取：表头齐备性、行数、编码（utf-8-sig）
        │
        ├─ ② 校验：章节对齐正文、事件挂段、决策一一对应
        │
        ├─ ③ 标准化：ID、偏移量、分类标签、证据状态、合规块
        │
        ├─ ④ 组装：章分片、冲突、统计
        │
        └─ ⑤ 落盘：清理失效书目目录 → 与现有产物比对只写变化文件 → 校验（失败还原）→ 更新 books.json
```

命令见 [../guide/cli.md](../guide/cli.md)；定位口径见 [locating.md](locating.md)；扩展见 [extending.md](extending.md)；报错见 [../guide/troubleshooting.md](../guide/troubleshooting.md)。

## ① 读取

| 检查 | 失败行为 |
|---|---|
| `book.json` 符合 `src/engine/validate/schemas/book.schema.json` | 中止 |
| `volume_mode` 必须为 `auto`（卷由正文 `第X卷　卷名` 决定） | 中止 |
| 表头包含 `REQUIRED_FIELDS` 列出的字段 | 中止，报告缺少的列 |
| 编码 UTF-8（CSV 可带 BOM）、LF | 由读写方式保证 |

表头检查只要求「字段齐备」，**允许多出列**：后续向 `events.csv` 增加备注列或标签列时，无需修改构建代码。

## ② 校验

| 检查 | 失败行为 |
|---|---|
| `chapters.csv` 行数 = 正文解析出的章数 | 中止 |
| 每行 `chapter_no` 等于其在正文中的序号 | 中止 |
| 每行 `volume_id` 与正文该章所属卷一致 | 中止 |
| 每行 `content_hash` = 正文该章段落 sha256 | 中止（正文已修改但表未更新） |
| 每个事件都能在决策表中找到决策 | 中止 |
| 决策表没有多余条目 | 中止（孤儿决策） |

`paragraph_id` 找不到、`anchor_text` 取不到时**不中止**：事件降级为 `unresolved`，写入 `needs_review.csv`，正文正常输出。

## ③ 标准化

| 输入 | 输出 | 规则 |
|---|---|---|
| `category` / `subcategory` 码 | 中文显示名 | 查 `contracts/category_map.json` 的 `labels`；查不到则使用码本身 |
| `reference_status` | `problem.basis` | `matched→matched_source`、`also_wrong→also_wrong`、`unavailable→no_source`、`none→uncertain`、`editorial→editorial` |
| `risk_level` 非空 | `compliance` 块 | `action=retain`、`approval_status=pending`、`visibility`/`target_platform` 取表值 |
| `before_text` / `after_text` | `change.before` / `change.after` | 若 `anchor_text` 与两者均不等（原文带「…」或批注），改用 `anchor_text` 保证区间成立 |
| `start_offset` / `end_offset` | `location.span` + `location.status` | 区间内文字与 `anchor_text` 相同 → `located`；不同 → `unresolved`；有章无区间 → `chapter_only`；无章 → `unassigned`；`change_origin=author_revision` 且无区间 → `revised` |
| `occurrence` | `location.occurrence` | 直接取表值；`node src/engine/cli/main.ts check products` 按正文重新计数，不一致时报告「occurrence 应为 N」，构建不会自动修改 |

参照来源的显示名与「正版」标记不放事件里：构建将 `book.json` 的 `reference_sources`（如 `qidian → 起点、official: true`）收进 `index.json` 的 `reference_sources` 字典，事件只保留 `reference_source_id`，前端查字典取得显示名与「正版」标记。

## ④ 组装

- **章分片**：每章拆为两份，`volumes/<vol>/<chapter_id>.json` 存放章元数据与事件（`{chapter, events}`），`texts/<vol>/<chapter_id>.json` 存放正文（`{chapter_id, paragraphs}`）；`index.json` 的章引用同时给出 `file` 与 `text_file`。段落仅含 `pid` / `text`，事件按 `span` 起点排序。审阅视图只读 `volumes/`，阅读视图并行读取两份。
- **同段冲突**：同一段落内事件区间重叠即归为一组，生成 `conflict-xxxx`，组内事件互指 `related_event_ids`，并各写一条 `needs_review`。当前为 0 处（整段标点事件已收窄到改动点，不再覆盖段内字词事件）。
- **统计**：全部由事件实时计算，不读取历史数字。

| 指标 | 定义 |
|---|---|
| `located` / `unresolved` | `location.status` 计数 |
| `chapter_only` | 挂在章上、没有区间的版式类与章题类事件 |
| `revised` | 作者改稿：改前旧句不在正文，无区间可定位 |
| `unassigned` | **仅统计没有章节归属的事件**（全书级规则），按 `location.status=unassigned` 计数 |
| `conflicts` | 带 `conflict` 块的事件数 |
| `needs_review` | `needs_review.csv` 行数（锚点不符 + 段落缺失 + 冲突） |
| `sensitive` | 带 `compliance` 块的事件数 |
| `by_review_status` / `by_execution_status` | 决策状态分布 |

**不变量**：

- `chapters.csv 行数 = 正文章数 = 章分片数`
- `events.csv 行数 = 决策行数 = located + unresolved + chapter_only + revised + unassigned`

## ⑤ 落盘

引擎只负责数据：只写 `<out>/data/` 与构建状态目录 `<out>/.build-state/`，不复制 `web/`、不清空输出根。

1. 全量构建（不带书名）先清理 `<out>/data/` 下已不在仓库里的书籍数据目录；单书构建不动其他书籍的目录。`<out>/data/books.json` 每次构建后按当前已有数据的书目重写。
2. 产物直接在内存里生成（`build/payload.ts` 的纯函数）：每章两份分片、`index.json`、`manifest.json`、`needs_review.csv` 与封面 webp 字节。
3. 与 `<out>/data/<slug>/` 逐文件比对：内容相同的跳过，有变化的先记下旧字节再原子替换（临时文件 + rename），目录里不在本次产出清单内的旧文件删掉并清理空目录；因此单书重建只影响该书目录。
4. 有文件新增、改写或删除时执行统一产物校验 `validateBook()`：Schema（对象一律 `additionalProperties: false`，为事件增加字段必须同步 `event.schema.json`）、`reference_source` 是否在来源字典中、span 与正文一致性、`occurrence` 重算、stats 自洽。任一项不通过即按备份把改动过的文件原样还原（新增的删除、删除的恢复）并抛错，目标书籍旧数据保持不变。一个文件都没动时说明目录里已是本次构建的产出，上次构建已校验过同一份字节与构建指纹，跳过重复校验。
5. 生成 `<out>/data/books.json`：`slug / title / author / visibility / data_path / data_version / cover_text`，有封面时附 `cover`。
6. `--only-with-events`：没有事件的章节在 `texts/` 分片中的 `paragraphs` 写为空数组（`chapter.paragraph_count`、`line_gaps` 仍如实给出）。校对台不会在这些章节中展示正文，保留正文只会浪费带宽。默认仍输出全量。
7. 落盘的 JSON 一律紧凑，不缩进。封面 `data/<slug>/cover.webp` 是高度缩至 168px 的缩略图（页面按 56px 显示），书目录中的原图保持不变。
8. **增量构建**（阅读页写回、撤销、删除，以及 CLI 的 `--changed` / `--chapter`）与全量共用同一套差异落盘（`build/commit.ts`），区别只是不逐章比对全部产物：装配与统计仍在内存按全书算，只把落盘、校验与写入快照收窄到受影响章节。
   - **构建状态**：每次全量构建成功后写 `<out>/.build-state/<slug>.json`，记录 `build_version`、`only_with_events`、`content_version`、封面摘要，以及每章两份分片内容的 sha256（`chapters` 映射）。状态与产物同生共死，不进 `dist/data/`（不参与静态发布与基线摘要）。
   - **判定**：`build/incremental.ts` 的 `planIncremental` 要求现有 `manifest.json`、`index.json` 与状态文件三者一致：`build_version` 相同、`only_with_events` 相同、`index.content_version` 等于 `manifest.content_version`、卷与章的顺序/标题/`file`/`text_file`/`chapter_count` 及封面声明都没变且封面文件存在、封面摘要一致。任一不满足（例如首次增量、刚改过构建代码、章节增删改名、换封面）即回落全量并重建状态。受影响章节 = 摘要变化的章节 ∪ 调用方指定章节，所以不依赖调用方标得全。指定了不存在的章节 ID 直接报错「找不到章节」。
   - **落盘**：只生成受影响章节的两份分片（`volumes/<vol>/<id>.json`、`texts/<vol>/<id>.json`）与全书级小文件（`index.json`、`manifest.json`、`needs_review.csv`）；每个文件先与磁盘旧字节比较，内容相同跳过，不同则原子替换（临时文件 + rename）。封面不重编码，只校验。
   - **校验**：`validate/products.ts` 的 `validateBookDelta` 做全书级核对（版本、Schema、封面、`needs_review`、统计、事件引用/定位/冲突）并只重读受影响章节的分片；不通过则把本次写过的文件按旧字节还原（原本不存在则删除）后抛错。随后更新状态文件。
   - **`books.json`**：CLI 构建结束后重写；阅读页写回在 `updateCatalog` 为真时重写。`index.data_version` 随 `build_version` / `content_version` 变化，浏览器只取当前章，不受影响。

## 四个版本号

- `schema_version`（`3.2.0`）：载荷**契约**的人工语义版本，管理字段增删改、缺省语义以及偏移单位（当前固定为 Unicode 码点，覆盖 `span`、`parts[].span`、`deletion.at`）等协议语义；这些内容有任何变化都必须递增版本，并同步前端支持窗口 `MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION` / `MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION`，旧产物需重建，高于当前版本的产物需更新前端。
- `build_version`：**构建工具**的指纹，由数据构建入口 `build/assemble.ts` 沿相对导入遍历到的模块（含仓库根 `contracts/`）、`src/engine/**/*.json`（Schema 等）与 `contracts/category_map.json` 按仓库相对路径排序后逐文件内容哈希取前 8 位。参与数据构建的代码或配置修改后自动变化，无需人工维护版本号；修改 CLI 入口、交互命令或校验工具不会改变该值。`node src/engine/cli/main.ts check products` 将其与产物比对，构建相关源码修改后未重建时会报「构建工具已变，需要重建」。
- `content_version`：**数据内容**的版本，sha256(`{schema_version, build_flags, book, sources}` 的规范化 JSON) 前 20 位。`book` 为 `book.json` 全文，`sources` 为四份输入的 `path/bytes/sha256`，`build_flags`（目前仅有 `only_with_events`）也参与计算；不含代码指纹，因此改引擎代码不会让它变。补丁是否过期、基线内容差异、阅读页改写前的「数据是否最新」都以它判定。
- `data_version`：**分片缓存键**，sha256(`{content_version, build_version}`) 前 20 位。代码指纹变化时它跟着变，保证「分片内容可能变了，URL 一定变」——`/data/*` 按 immutable 长缓存，这是让浏览器失效旧分片的唯一手段。前端 `?v=` 与 `books.json` 的 `data_version` 继续用它。

两个字段的分工：`content_version` 回答「数据变了吗」，`data_version` 回答「缓存能复用吗」。源未变化时重建，`content_version` 与 `generated_at` 都保持不变；只改构建代码时 `content_version` 不变，只有 `build_version` 与 `data_version` 会变。

## 自测校验

`node src/engine/cli/main.ts check products [--out <目录>]` 是产物校验的唯一入口，校验 Schema、版本与源摘要、封面、事件唯一性与引用、定位区间/跨段/删字点/occurrence、统计计数与分布、`needs_review` 与失效分片。`index.json` 输出 `[统计]` 并在超过告警线时给 `[告警]`；封面保留 24 KB 预算。
