# 产物契约（`dist/data/`）

数据由引擎生成在 `dist/data/`，**手工修改的产物会被下次构建覆盖**；`build --out <目录>` 只换数据输出根。

```
dist/data/
├── books.json                            # 书目列表（前端入口）
├── qiong-gui/
│   ├── manifest.json                     # 版本、源摘要、统计
│   ├── index.json                        # 卷目录（内联章节引用）、统计、未定位事件、来源字典
│   ├── cover.webp                        # 封面缩略图（高度 ≤168px，满足 3 倍屏）
│   ├── volumes/vol01/ch_e5d3aa0e.json    # 事件分片：章元数据 + 事件
│   └── texts/vol01/ch_e5d3aa0e.json      # 正文分片：段落正文
```

构建状态放在输出根的 `<out>/.build-state/<slug>.json`（每章分片摘要与构建版本、开关），供增量构建判断哪些章节需要重写；它不属于产物契约，不随 `data/` 发布。

每章拆两份：`volumes/` 放章元数据与事件，`texts/` 放正文段落。审阅页只需要事件（只请求 `file`），阅读页才要正文（并行请求 `file` 与 `text_file`）；审阅页展开正文上下文时才按需请求 `text_file`，该请求失败只在正文上下文显示原因与「重新加载」按钮，不影响事件列表与审阅，切换路由导致的中止则静默丢弃。

## 偏移单位（Unicode 码点）

产物中所有指向正文的偏移都以 **Unicode 码点**为单位、从 `0` 起计数，具体包括：

| 字段 | 语义 |
|---|---|
| `location.span` | 段落正文里的半开区间 `[start, end)` |
| `location.parts[].span` | 跨段改动中每一段各自的半开区间 `[start, end)` |
| `location.deletion.at` | 纯删字的删除点，`0` 起；等于段落码点长度时表示删在段尾 |

这不是 UTF-8 字节偏移，也不是 JavaScript 的 UTF-16 码元偏移。JS 的 `length` / `slice` 按 UTF-16 码元计数：遇到增补平面字符（如生僻字 `𠀀` 或表情 `😀`）时，一个码点在 JS 里占两个码元，直接拿偏移去 `slice` 会让高亮错位、定位漂移。前端按码点渲染与切片（`web/views/reader/content.ts` 用 `Array.from(text)` 拆成码点数组后再按 `span` 切片），引擎侧统一使用 `src/engine/text/unicode.ts` 的 `codePointLength` / `codePointSlice` / `codePointArray`。

偏移单位属于**产物协议语义**，由 `index.json` 的 `schema_version` 统一管理，不再在每个事件里写 `location.offset_unit`（该字段已退役）。若未来改变偏移单位（例如改用 UTF-16 或字节）或任何字段含义，必须递增 `schema_version`、同步 `MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION` / `MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION` 与前端版本校验，旧产物需用当前引擎重建，不能新旧混用。

## books.json

| 字段 | 类型 | 说明 |
|---|---|---|
| `books` | array | 书目列表，按标题排序 |
| `books[].slug` | string | 目录与 URL 用的短名 |
| `books[].title` | string | 书名 |
| `books[].author` | string | 作者 |
| `books[].visibility` | string | `private` / `public` |
| `books[].data_path` | string | 指向该书 `index.json`，如 `data/qiong-gui/index.json` |
| `books[].cover` | string | 可选，封面路径 `data/<slug>/cover.webp`；书目录里没有图时不出现 |
| `books[].cover_text` | string | 封面占位的首字，构建从书名自动取；该字段由构建生成，不需手工填写 |
| `books[].data_version` | string | 与 index 的 `data_version` 相同，用于首次请求破缓存 |

```json
{"books": [{
  "slug": "qiong-gui",
  "title": "穷鬼的上下两千年",
  "author": "非玩家角色",
  "visibility": "private",
  "data_path": "data/qiong-gui/index.json",
  "cover_text": "穷",
  "data_version": "<构建时重算>"
}]}
```

`data_path`、`data_version`、`cover_text` 缺一不可：前端使用 `book.data_path` 请求首页，使用 `data_version` 拼接 `?v=` 缓存标签，封面占位字用 `cover_text`。书名旁的封面是「检查更新」入口，点击一次即手动执行一次版本检查。示例中不写死具体值，`data_version` 每次构建按源摘要重算（见 [../internals/pipeline.md](../internals/pipeline.md)）。

## index.json

| 字段 | 类型 | 说明 |
|---|---|---|
| `schema_version` | string | 产物协议版本，当前 `3.2.0`；管理字段契约与偏移单位（Unicode 码点）等协议语义，变更须递增版本。前端只接受最低支持版本与最高支持版本之间的产物（当前均为 `3.2.0`）：低于最低版本提示用当前引擎重建，高于最高版本提示更新前端或重新构建，缺失或格式不符直接报错 |
| `content_version` | string | 内容版本：`{schema_version, build_flags, book, sources}` 的规范化哈希前 20 位，只随数据（`book.json` 与三表/正文）变化，不受代码指纹影响；用于判补丁是否过期、判数据是否最新 |
| `data_version` | string | 缓存键：`{content_version, build_version}` 的规范化哈希前 20 位，前端后续请求的 `?v=` 用它；代码升级后分片内容可能变，靠它让旧缓存失效 |
| `book` | object | `slug` / `title` / `author` / `visibility` / `cover`（可选） / `cover_text` |
| `reference_sources` | object | 书级来源字典：`{来源 ID: {source_id, label, official}}`，事件只留 `reference_source_id`，显示名与「正版」标记由前端查这张表 |
| `volumes` | array | 卷目录，卷内章节全部内联 |
| `stats` | object | 统计，见下；字段全部必填 |
| `unassigned_events` | array | 没有章节归属的事件（全书级规则），结构与章内事件相同 |

以上字段全部为现行产物必填字段（`cover` 仅在书目录里有封面图时出现）。

```json
"volumes": [{
  "id": "vol01",
  "title": "第一卷　战国烽烟",
  "chapter_count": 154,
  "event_count": 276,
  "chapters": [{
    "id": "ch_e5d3aa0e",
    "title": "第一章：并不是所有老人家都是手脚不灵便的",
    "file": "volumes/vol01/ch_e5d3aa0e.json",
    "text_file": "texts/vol01/ch_e5d3aa0e.json",
    "event_count": 12
  }]
}]
```

卷与章的字段：

| 层级 | 字段 | 说明 |
|---|---|---|
| 卷 | `id` / `title` | 卷 ID（`vol01`）与卷名 |
| 卷 | `chapter_count` | 本章节数 |
| 卷 | `event_count` | 本卷事件数 |
| 卷 | `chapters` | 章引用数组 |
| 章 | `id` / `title` | 章 ID（`ch_d3aa0e` 类短哈希）与章标题 |
| 章 | `file` | 事件分片相对路径，前端直接拼 `data/<slug>/` 请求 |
| 章 | `text_file` | 正文分片相对路径；审阅页只在展开上下文时按需请求，阅读页并行请求 |
| 章 | `event_count` | 本章事件数 |

卷索引只出在 `index.json` 的 `volumes[].chapters` 里，`volumes/<vol>/` 与 `texts/<vol>/` 下只有章节分片，没有卷级索引文件。

### stats

| 字段 | 说明 |
|---|---|
| `events` | 事件总数 |
| `chapters` | 章数 |
| `volumes` | 卷数 |
| `located` | 区间成立的事件数 |
| `unresolved` | 区间取字不符的事件数 |
| `chapter_only` | 挂章但没有区间的事件数 |
| `revised` | 作者改稿、旧句不在正文的事件数 |
| `unassigned` | **没有章节归属**的事件数（全书级规则） |
| `conflicts` | 同段区间重叠的事件数 |
| `needs_review` | 待复核问题数（锚点不符 + 段落缺失 + 冲突） |
| `sensitive` | 带 `compliance` 块的事件数 |
| `by_review_status` | 决策状态分布 |
| `by_execution_status` | 执行状态分布 |

```json
"stats": {
  "events": 756, "chapters": 480, "volumes": 5,
  "located": 659, "unresolved": 0, "chapter_only": 34, "revised": 1, "unassigned": 2, "conflicts": 0,
  "needs_review": 0, "sensitive": 10,
  "by_review_status": {"approved": 706, "retained": 52},
  "by_execution_status": {"applied": 706, "not_applied": 52}
}
```

以上为某次构建的实际值，仅作字段示例；具体数字以 `dist/data/qiong-gui/index.json` 为准，文档不随每次构建更新。

## 章分片

每章两份文件，由 `index.json` 的章引用分别指向 `file` 与 `text_file`：

**事件分片** `volumes/<vol>/<chapter_id>.json`：

| 字段 | 说明 |
|---|---|
| `chapter` | `id` / `title` / `volume_id` / `source_line`（章标题在正文里的行号）/ `paragraph_count` / `line_gaps` |
| `events` | 本章事件，按 `span` 起点排序，无区间者排在后面 |

**正文分片** `texts/<vol>/<chapter_id>.json`：

| 字段 | 说明 |
|---|---|
| `chapter_id` | 与章引用 `id` 相同，用于对账 |
| `paragraphs` | 段落数组：只有 `pid` / `text`，`pid` 形如 `<chapter_id>-p001`；没有事件且 `--only-with-events` 构建时为空数组 |

两份文件都不再带 `schema_version`、`book_slug`；段落正文只出现在 `texts/`，事件分片里没有 `paragraphs` 键。

## 事件对象

前端渲染完全依赖此结构，每个字段均可追溯至 `events.csv` 或 `review_decisions.csv`。

| 字段 | 说明 |
|---|---|
| `eid` | 事件 ID，深链与决策对齐用 |
| `source` | `row`（`events.csv` 里的行号，含表头从 2 起）/ `chapter`（记录时写的章名，章节拆并后可与当前不同） |
| `location` | 定位块，见下 |
| `problem` | 问题块，见下 |
| `change` | `action` / `before` / `after`；`origin` 缺省不写，缺省即 `proofread`（本次校对），仅 `author_revision` 作者改稿时写出，前端在「来源与判断依据」显示「改动来源：作者改稿」 |
| `review` | `status` / `priority` |
| `execution` | `status` |
| `compliance` | 敏感事件才有，见下；其余为 `null`（字段必填） |
| `conflict` | `id` / `status` / `related_event_ids`；无重叠为 `null`（字段必填） |
| `reference_source_id` | 参照来源 ID，如 `qidian` |
| `reference_text` | 可直接比对的参照原文，可空 |

参照来源的显示名与「正版」标记不写在事件里：查 `index.json` 的 `reference_sources[reference_source_id]`（`label` / `official`）。`local_manuscript` 在历史数据里有两种 label，字典取首见值，事件里不再保留逐条差异。

### location

| 字段 | 说明 |
|---|---|
| `volume_id` | 记录时所在卷；章节改挂卷后仍能追回当时的归属 |
| `chapter_id` | 章 ID；全书级事件为 `null`，是定位链的键 |
| `pid` | 段落 ID；无区间时为 `null` |
| `span` | 半开区间 `[start, end)`，单位 Unicode 码点（不是字节或 UTF-16 码元）；无区间为 `null` |
| `status` | `located` 区间成立 / `unresolved` 区间取字不符 / `chapter_only` 挂章但无区间 / `revised` 作者改稿后旧句不在正文 / `unassigned` 无章节 / `not_applicable` |
| `occurrence` | 该片段在段落里第几次出现，1 起；**仅非空时输出**（无区间或首次出现不写该键，读方按 `1` 处理） |
| `parts` | 跨段改动才有：`[{pid, span}]`，按正文顺序每段一条、段落编号递增，`change` 文本按 `⏎` 切出的第 i 段对应 `parts[i]`；每段 `span` 同为 `[start, end)`、单位 Unicode 码点。单段事件的 `pid`/`span` 即 `parts[0]` |
| `deletion` | 纯删字才有：`{at, text}`；`at` 是删除点（单位 Unicode 码点，0 起，可等于段落码点长度表示删在段尾），`text` 为被删原文；无删除点时不写该键（读方按 `null` 处理） |
| `anchor` | 定位片段原文；跨段事件是各段之间用 `\n` 连起来的整段 |

### 跨段改动

一条事件改到相邻几段时，`change.before/after` 里用 `⏎` 表示换段，`location.parts` 把这些段按顺序列出来。页面上：

- **正文上下文**：每段起一条引文，各自框各自的区间，行号显示「第 1207–1208 行」
- **修改前后**：`⏎` 渲染为压暗的换段记号（`.para-break`），既不省略，也不按普通字符处理
- 高亮粒度为**段**：此类改动的核心即「如何分段」，进一步逐字收缩会掩盖拆分本身

### 段落行号

段落没有独立的 `source_line`：行号＝`chapter.source_line + 段落序号 + 1`，段落之间夹有空行时会产生偏差。偏差记录在 `chapter.line_gaps` 中，格式为 `[段落下标, 累计偏移]`，前端按此稀疏表补回。全书五十余万字，逐段存储行号会占用全文约一成的体积，而其唯一用途是详情中的「第 37 行」。

没有事件的章节在 `--only-with-events` 构建下 `texts/` 分片的 `paragraphs` 为空数组（`paragraph_count` 仍如实给出），页头仍显示「43 段正文」，列表显示「本章没有校对事件」。

### problem

| 字段 | 说明 |
|---|---|
| `category` | `primary` / `secondary` 中文显示名，由分类码查注册表得到 |
| `tags` | 标签数组；**空数组省略**（读方按 `[]` 处理） |
| `description` | 审阅说明；为空时退用 `reason` |
| `basis` | 证据标签：`matched_source` / `also_wrong` / `no_source` / `uncertain` / `editorial` / `source_conflict` |
| `rule_source` | 规则来源：`qidian` / `editorial` / `uncertain` |
| `reference` | 参照说明原话（`reference_note`），可空 |

### compliance

| 字段 | 说明 |
|---|---|
| `risk_level` | `low` / `medium` / `high` / `critical` |
| `action` | 固定 `retain`（标注不改） |
| `visibility` | `public` / `internal` / `restricted` |
| `target_platform` | 发布口径，如 `original` |
| `approval_required` | 固定 `true` |
| `approval_status` | `pending` / `approved` / `rejected` |
| `approval_by` | 审批人，可空 |
| `approval_at` | 审批时间，可空 |

合规处理说明由前端按该条自身的 `visibility`／`target_platform`／`risk_level` 拼接生成（如「保留原文，仅内部可见，发布口径为原始版本；风险中。」）；事件本身的说明在 `problem.description`，两处不重复。

产物只为每个事件保存一个定位区间 `location.span`（构建时已收窄至改动的字）；前端可在不改产物的前提下，由 `change.before` / `change.after` 的 diff 派生多个**展示区间**（`web/shared/change-hunks.ts`）：仅 `replace`、单段、`span` 原文与 `afterCore` 完全一致时生效，改后侧的插入/替换片段染色，相等部分不染色，纯删除不画零宽点；条件不符、文本不一致或 diff 超限时回退原 `span`。展示区间不写回产物，也不参与构建、保存或撤销。
「修改前后」只展示一个最小可读单位（优先取词，无法取词时保留单字），整段正文由下方「正文上下文」展示，两处不重复；该口径由 `npm run engine -- trim <书名>` 报告，人工定稿后写入 `events.csv`，前端不做二次截断。

### 缺省字段（读方必须自己补）

JSON Schema 里的 `default` 只是文档说明，**不参与校验、不会在产物里补值**。以下字段缺省时由读取方显式补值：

| 字段 | 缺省值 | 前端处理 |
|---|---|---|
| `change.origin` | `proofread` | 仅 `author_revision` 时写出；缺省按本次校对处理 |
| `problem.tags` | `[]` | 空数组省略，读方补 `[]` |
| `location.relocated` | `false` | 仅自动挪回原位时写出 |
| `location.occurrence` | `null` | 无区间或未记录时为 `null` |

**产物协议最低支持版本为 `3.2.0`**：`index.json` 的 `schema_version` 必填，前端只接受落在支持窗口 `[MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION, MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION]` 内的产物（当前最低与最高均为 `3.2.0`）：低于最低版本提示用当前引擎重建，高于最高版本提示更新前端或重新构建，缺失或格式不符直接报错。已退役字段（`book_slug`、`source.origin`、`source.raw_type`、`reference_label`、`reference_official`、`compliance_note`、`location.offset_unit`）不再输出也不再读取，事件 Schema 会拒绝包含这些字段的对象。偏移单位已提升为协议级固定约定——`span`、`parts[].span`、`deletion.at` 一律为 Unicode 码点偏移，由 `schema_version` 管理，语义见「偏移单位（Unicode 码点）」，不逐事件重复声明。

## manifest.json

| 字段 | 说明 |
|---|---|
| `schema_version` | 产物协议版本（与 `index.json` 相同，管理字段契约与偏移单位等协议语义） |
| `build_version` | 构建工具的指纹（数据构建入口 `build/assemble.ts` 可达的模块（含仓库根 `contracts/`）、`src/engine/**/*.json` 与 `contracts/category_map.json`，按相对路径排序后的内容哈希，8 位），只随参与数据构建的代码与配置变化，CLI 与交互命令等改动不影响该值 |
| `content_version` | 必须与 `index.json` 相同，且等于按 `{schema_version, build_flags, book, sources}` 重算的结果 |
| `data_version` | 必须与 `index.json` 相同，且等于按 `{content_version, build_version}` 重算的结果 |
| `generated_at` | ISO8601 UTC；`content_version` 未变时沿用旧值，保证幂等 |
| `sources` | 每份输入一项：`path` / `bytes` / `sha256` |
| `stats` | 必须与 `index.json` 的 `stats` 逐字相同 |

## 待复核清单（`export` 命令导出）

待复核清单不再作为构建产物落盘，由 `node src/engine/cli/main.ts export <书> [-o 文件]` 按需导出，文件本身不属于静态站产物。表头固定四列：`eid`、`章节`、`问题`、`说明`，四类问题：

| `问题` | 触发条件 |
|---|---|
| `anchor` | `span` 取出的文字与 `anchor_text` 不一致 |
| `paragraph_id` | 段落 ID 不在该章 |
| `conflict` | 同段区间与其他事件重叠 |
| `status` | 决策状态为空 |

导出前请先重建产物，行数与 `stats.needs_review` 对齐。
