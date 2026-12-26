# 前端数据契约

`web/` 是纯静态站源码，只读 JSON，不写任何文件。构建时源码复制到输出根（默认 `dist/`），数据生成在 `dist/data/`，每次构建先清空整个输出目录，**手改产物会被下次构建覆盖**；`build --out <目录>` 可换输出根。

前端按「页面入口 + HTML 自定义元素 + 共享模块」组织：`index.html`（审阅）与 `reader/index.html`（阅读）各有一个入口，页面里的 `<book-list>` / `<volume-tree>` / `<sensitive-gate>` 是原生自定义元素；导航模板在 `components/navigation/nav.html`，元素实现与样式在 `components/navigation/nav.js` / `components/navigation/nav.css`；敏感确认弹窗在 `components/sensitive-gate/`。共享展示组件在 `components/`：`diff-view`（修改前后，审阅与阅读共用）、`reference-view`（参照原文，两页共用）、`context-view`（审阅详情的正文上下文）；`app-header`（两页页头，阅读模式下把阅读工具条渲染到书头右侧）。基础能力在 `shared/`：`dom.js`（建节点、清空、公共小件）、`format.js`（计数、截断、空值）、`labels.js`（文案词表，含按 `index.reference_sources` 查来源的 `referenceSourceOf` 与 `basisLabel`）、`diff.js`（逐字 diff）、`theme.js`（主题）、`templates.js`（组件模板加载）。数据与通用业务能力在 `core/`：`data-client.js`（取数与缓存）、`route.js`（hash 路由解析）、`catalog.js`（书目入口）、`event-model.js`（事件的只读字段语义）、`book-model.js`（卷章查询）。审阅侧在 `review/`：`app.js`（只启动）、`controller.js`（路由加载、交互绑定、构建版本轮询）、`render.js`（书头、事件列表）、`detail/`（详情编排与审阅/合规/来源）、`state.js`、`shared.js`、`api.js`。阅读侧在 `reader/`：`app.js`（只启动）、`controller.js`（路由加载、交互与页头标题随滚动切换）、`store.js`（状态与公共小件）、`chapter.js`、`content.js`、`events.js`、`inspector.js`、`panels.js`（阅读侧栏、排版设置与专注模式）。样式在 `styles/`：`tokens.css`（颜色变量）、`base.css`（基础与公共控件）、`layout.css`（布局与断点）、`toolbar.css`（共享工具栏：页头阅读工具条、排版设置下拉框与两页页头「阅读 / 审阅」按钮的统一高度、圆角、边框、间距与选中态）、`review.css`（审阅详情）、`reader.css`（阅读布局与正文）、`reader-panels.css`（阅读侧栏、纠错栏与排版设置视图）。

```
dist/data/
├── books.json                            # 书目列表（前端入口）
├── qiong-gui/
│   ├── manifest.json                     # 版本、源摘要、统计
│   ├── index.json                        # 卷目录（内联章节引用）、统计、未定位事件、来源字典
│   ├── cover.webp                        # 封面缩略图（高度 ≤168px，3 倍屏够用）
│   ├── needs_review.csv                  # 待人工确认清单
│   ├── volumes/vol01/ch_e5d3aa0e.json    # 事件分片：章元数据 + 事件
│   └── texts/vol01/ch_e5d3aa0e.json      # 正文分片：段落正文
```

每章拆两份：`volumes/` 放章元数据与事件，`texts/` 放正文段落。审阅页只需要事件（只请求 `file`），阅读页才要正文（并行请求 `file` 与 `text_file`）；审阅页展开正文上下文时才按需请求 `text_file`。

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
| `books[].cover_text` | string | 封面占位的首字，构建从书名自动取；不写这种占位不要手填 |
| `books[].data_version` | string | 与 index 的 `data_version` 相同，用于首次请求破缓存 |

```json
{"books": [{
  "slug": "qiong-gui",
  "title": "穷鬼的上下两千年",
  "author": "非玩家角色",
  "visibility": "private",
  "data_path": "data/qiong-gui/index.json",
  "data_version": "<构建时重算>"
}]}
```

`data_path` 与 `data_version` 缺一不可：前端拿 `book.data_path` 请求首页，拿 `data_version` 拼 `?v=` 缓存标签，缺了会请求到 `undefined`。书名旁的封面就是「检查更新」入口：点一次等于手动跑一遍版本检查。示例里不写死具体值——`data_version` 每次构建按源摘要重算（见《构建管线》）。

## index.json

| 字段 | 类型 | 说明 |
|---|---|---|
| `schema_version` | string | 产物结构版本，当前 `3.1.0` |
| `data_version` | string | 源摘要前 20 位，前端后续请求的缓存键 |
| `book` | object | `slug` / `title` / `author` / `visibility` / `cover` / `cover_text` |
| `reference_sources` | object | 书级来源字典：`{来源 ID: {source_id, label, official}}`，事件只留 `reference_source_id`，显示名与「正版」标记由前端查这张表 |
| `volumes` | array | 卷目录，卷内章节全部内联 |
| `stats` | object | 统计，见下 |
| `unassigned_events` | array | 没有章节归属的事件（全书级规则），结构与章内事件相同 |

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

卷索引只出在 `index.json` 的 `volumes[].chapters` 里，`volumes/<id>/` 与 `texts/<id>/` 下只有章节分片，没有卷级索引文件。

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
| `needs_review` | `needs_review.csv` 行数 |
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

上面是某一版构建的实际值，只作字段示例；数字以 `dist/data/qiong-gui/index.json` 为准，文档不追着每次构建改。

## 章分片

每章两份文件，由 `index.json` 的章引用分别指向 `file` 与 `text_file`：

**事件分片** `volumes/<vol>/<ch>.json`：

| 字段 | 说明 |
|---|---|
| `chapter` | `id` / `title` / `volume_id` / `source_line`（章标题在正文里的行号）/ `paragraph_count` / `line_gaps` |
| `events` | 本章事件，按 `span` 起点排序，无区间者排在后面 |

**正文分片** `texts/<vol>/<ch>.json`：

| 字段 | 说明 |
|---|---|
| `chapter_id` | 与章引用 `id` 相同，用于对账 |
| `paragraphs` | 段落数组：只有 `pid` / `text`，`pid` 形如 `<chapter_id>-p001`；没有事件且 `--only-with-events` 构建时为空数组 |

两份文件都不再带 `schema_version`、`book_slug`；段落正文只出现在 `texts/`，事件分片里没有 `paragraphs` 键。

## 事件对象

前端渲染完全靠这份结构，每个字段都能追回 `events.csv` 或 `review_decisions.csv`。

| 字段 | 说明 |
|---|---|
| `eid` | 事件 ID，深链与决策对齐用 |
| `source` | `row`（该表里的行号，含表头从 2 起）/ `chapter`（记录时写的章名，章节拆并后可与当前不同）；`origin` 缺省不写，缺省即 `events.csv`（将来决策表单独成条时才写别的值）；`raw_type` 已不再输出，分类看 `problem.category` |
| `location` | 定位块，见下 |
| `problem` | 问题块，见下 |
| `change` | `action` / `before` / `after`；`origin` 缺省不写，缺省即 `proofread`（本次校对），仅 `author_revision` 作者改稿时写出，前端在「来源与判断依据」显示「改动来源：作者改稿」 |
| `review` | `status` / `priority` |
| `execution` | `status` |
| `compliance` | 敏感事件才有，见下；其余为 `null` |
| `conflict` | `id` / `status` / `related_event_ids`；无重叠为 `null` |
| `reference_source_id` | 参照来源 ID，如 `qidian` |
| `reference_text` | 可直接比对的参照原文，可空 |

参照来源的显示名与「正版」标记不写在事件里：查 `index.json` 的 `reference_sources[reference_source_id]`（`label` / `official`）。`local_manuscript` 在历史数据里有两种 label，字典取首见值，事件里不再保留逐条差异。

### location

| 字段 | 说明 |
|---|---|
| `volume_id` | 记录时所在卷；章节改挂卷后仍能追回当时的归属 |
| `chapter_id` | 章 ID；全书级事件为 `null`，是定位链的键 |
| `offset_unit` | `span` 的单位，**缺省不写，缺省即 `unicode_codepoint`**；将来换 UTF-16 或字节偏移时才写出别的值 |
| `pid` | 段落 ID；无区间时为 `null` |
| `span` | `[start, end)`，单位 Unicode 码点；无区间为 `null` |
| `status` | `located` 区间成立 / `unresolved` 区间取字不符 / `chapter_only` 挂章但无区间 / `revised` 作者改稿后旧句不在正文 / `unassigned` 无章节 / `not_applicable` |
| `occurrence` | 该片段在段落里第几次出现，1 起；**仅非空时输出**（无区间或首次出现不写该键，读方按 `1` 处理） |
| `parts` | 跨段改动才有：`[{pid, span}]`，按正文顺序每段一条、段落编号递增，`change` 文本按 `⏎` 切出的第 i 段对应 `parts[i]`。`pid`/`span` 仍是 `parts[0]`，老代码不用改 |
| `anchor` | 定位片段原文；跨段事件是各段之间用 `\n` 连起来的整段 |

### 跨段改动

一条事件改到相邻几段时，`change.before/after` 里用 `⏎` 表示换段，`location.parts` 把这些段按顺序列出来。页面上：

- **正文上下文**：每段起一条引文，各自框各自的区间，行号显示「第 1207–1208 行」
- **修改前后**：`⏎` 渲染成压暗的换段记号（`.para-break`），不吞掉也不当成普通字处理
- 高亮粒度是**段**：这类改动的本体就是「怎么分段」，再往下逐字收缩会把拆分本身藏起来

### 段落行号

段落没有自己的 `source_line`：行号＝`chapter.source_line + 段落序号 + 1`，段间夹了空行才偏。偏掉的段落在 `chapter.line_gaps` 里记成 `[段落下标, 累计偏移]`，前端照这张稀疏表加回去。一本书五十多万字，逐段存行号要占全文一成的体积，而它只有一个用途——详情里那行「第 37 行」。

没有事件的章节在 `--only-with-events` 构建下 `texts/` 分片的 `paragraphs` 为空数组（`paragraph_count` 仍如实给出），页头照旧显示「43 段正文」，列表显示「本章没有校对事件」。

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

`compliance_note` 已不再随事件输出：前端按该条自己的 `visibility`／`target_platform`／`risk_level` 现拼（如「保留原文，仅内部可见，发布口径为原始版本；风险中。」），口径与旧字段一致；事件本身的说明在 `problem.description`，两处不重复。

正文高亮只画 `location.span`，而 `span` 在构建时已收窄到改动的字，所以高亮不会跨过未改动的标点；整句范围要靠「正文上下文」的上下文读，不靠高亮长度。
「修改前后」只摆一个最小可读单位（字词优先，收不到词就留字），整段正文由下方的「正文上下文」负责，两处不要重复；该口径由 `engine/cli.py trim` 报告、人工定稿后写进 events.csv，前端不再二次截断。

### 缺省字段（读方必须自己补）

JSON Schema 里的 `default` 只是文档说明，**不参与校验、不会在产物里补值**。以下字段缺省时由读方显式兜底：

| 字段 | 缺省值 | 前端兜底 |
|---|---|---|
| `source.origin` | `events.csv` | `event.source.origin || "events.csv"` |
| `location.offset_unit` | `unicode_codepoint` | 不读该字段（固定按码点） |
| `location.occurrence` | `1` | 不读该字段 |
| `change.origin` | `proofread` | `event.change?.origin === "author_revision"` 才当作者改稿 |
| `problem.tags` | `[]` | `(event.problem.tags || [])` |
| `reference_sources[id].label` / `official` | 来源 ID / `false` | `referenceSourceOf()` 返回 `{id, label, official}` |

旧版产物里的 `schema_version`、`book_slug`（章分片顶层）、`source.raw_type`、`source.origin`、`reference_label`、`reference_official`、`compliance_note`、`location.offset_unit` 均已停止输出，新前端不再读它们。

## manifest.json

| 字段 | 说明 |
|---|---|
| `schema_version` | 产物结构版本 |
| `build_version` | 构建工具的指纹（`engine/lib/*.py` + `engine/build/*.py` + `schemas/*.json` + `category_map.json` 的内容哈希，8 位），改了工具自动变，不靠人记着加一 |
| `data_version` | 必须与 `index.json` 相同 |
| `generated_at` | ISO8601 UTC；源未变时沿用旧值，保证幂等 |
| `sources` | 每份输入一项：`path` / `bytes` / `sha256` |
| `stats` | 必须与 `index.json` 的 `stats` 逐字相同 |

## needs_review.csv

表头固定四列：`eid`、`章节`、`问题`、`说明`，四类问题：

| `问题` | 触发条件 |
|---|---|
| `anchor` | `span` 取出的文字与 `anchor_text` 不一致 |
| `paragraph_id` | 段落 ID 不在该章 |
| `conflict` | 同段区间与其他事件重叠 |
| `status` | 决策状态为空 |

行数必须等于 `stats.needs_review`。

## 页面展示口径

页面只留读者要判断的信息，内部标识不进版面：

- 不显示 `ev_…` 编号、`ch_…-pNNN` 段落号、`span [start, end)`、`occurrence`、CSV 行号、`data_version`；偏移与行号放在对应元素的 `title` 提示里，需要核对时悬停可查
- 零值统计不占位（`校对事件` 除外）；列表每条事件都挂审阅状态徽章（含「已通过」）
- `before`/`after` 都为空的整段或全书级事件，列表与「修改前后」改用说明文字，不摆两个「（空）」
- 只有一侧为空时（保留、补入）只摆有内容的一侧，不补「（空）」占位
- `保留`、`敏感保留` 已由审阅状态与敏感面板表达，不再作为标签重复展示
- 分类标题只在一处出现：小字是主分类，大标题是二级分类

### 阅读页页头与工具栏

- 阅读工具条（目录 / 本章纠错 / 排版 / 专注）由 `app-header` 在 `mode="reader"` 下渲染到页头 `.header-actions` 内，位于书头（`.book-heading`）右侧；宽屏只显示「排版」「专注」，≤70rem 才出现「目录」「本章纠错」两个抽屉入口。工具条常驻页头，不再随正文滚动，专注模式下也始终可见。
- 右侧栏 `#issues-panel` 有两个互斥视图：默认 `#issues-view`（随章校记），点「排版」后切换为 `#reader-settings`（排版设置），`workspace.settings-open` 标记当前态；窄屏下排版设置随纠错抽屉一起滑出。关闭或再点「排版」回到随章校记，焦点回到触发按钮。
- 专注模式（`workspace.focus-mode`）下呼出目录、本章纠错或排版设置时**不退出专注**，只展开当前那一栏（`focus-mode.toc-open` 只给左栏宽度，`focus-mode.issues-open` / `focus-mode.settings-open` 只给右栏宽度，另一栏保持收起）；关闭后回到两侧栏全收起的专注状态。
- 排版设置项：字号、字体（宋体 / 楷体 / 仿宋 / 黑体 / 雅黑 / 幼圆 / 等线 / 系统）、字重、行高、字间距、段间距、每行字数（`readingWidth`，写入 `--reader-measure`，28–56 字）、对齐方式（两端对齐 / 左对齐，写入 `--reader-text-align`）、阅读配色预设（跟随主题 / 纸白 / 羊皮 / 护眼 / 夜间，实质是写入 `color` 与 `backgroundColor`，并联动 `--reader-mark-*` / `--reader-sensitive-*` 高亮配色）、自定义文字/背景颜色、恢复默认。全部保存在 `localStorage` 的 `proofread:reader-settings`。
- 滚动 `#reader-main`：章头（`.reader-chapter-header`）滚出视口后 `workspace.chapter-in-header` 置位，页头书名换为当前章节标题、作者行换为卷名；滚回章头恢复书名与「作者 · 数据版本」。两页均不再展示重复的 `#chapter-meta`。

## 缓存与路由

- 前端先取 `data/books.json`，用 `book.data_version` 请求 `index.json`，再用 `index.data_version` 作后续所有分片请求的 `?v=` 标签；构建后版本变化，浏览器自动失效旧分片。`volumes/` 与 `texts/` 两类分片都用同一个 `?v=` 标签。
- **按需取分片**：审阅页只请求事件分片（`volumes/…`）；展开正文上下文时才按需请求对应章的 `texts/…`（仅 `located` 事件且 `text_file` 存在时，失败不阻塞事件区）。阅读页并行请求 `file` 与 `text_file`，合并为 `{chapter, paragraphs, events}`。
- **自动更新**：书目入口 `data/books.json` 用 `no-store` 取，不受缓存影响；页面每 60 秒（切回标签页、窗口重新聚焦时也各查一次）取一次它，比对 `data_version`；书名旁的封面图（无封面时为书名首字占位）可点，随时手动触发一次检查，不必等轮询。变了就清掉内存分片缓存、原地重载当前路由，不停在旧数据上：章节、事件、滚动位置都不跳走。自动轮询与聚焦检查不播报，避免打扰读屏；手动点封面触发时才播一句「校对数据已更新到最新构建，共 N 条事件」，不覆盖路由自身的播报。封面缺失、或图片加载失败（`onerror`）的书都落到同一个占位：书名首字，字由构建按书名自动算（`books[].cover_text`），前端不写死；图片 `alt` 只说「封面」，不带书名。两种情况下按钮都照常可点，手动入口不会消失。若原事件在新的构建里已被删除，退到它所属章节。
- 路由：`#/book/<slug>/chapter/<chapter_id>/event/<event_id>`；未分章事件走 `#/book/<slug>/unassigned`（带事件时为 `#/book/<slug>/unassigned/event/<event_id>`）。
- 敏感事件：带 `compliance` 时默认折叠原文、上下文与合规说明，列表只显示占位文案。

## 前端只读，决策回写在表里

审阅台不提供写接口：改决策要改 `review/review_decisions.csv`，重跑 `python3 engine/cli.py build`。要做「网页点按钮改状态」，得另加本地写服务或导出后合并，当前没有。
