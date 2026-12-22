# 前端数据契约

`web/` 是纯静态站源码，只读 JSON，不写任何文件。构建时源码复制到输出根（默认 `dist/`），数据生成在 `dist/data/`，每次构建先清空整个输出目录，**手改产物会被下次构建覆盖**；`build --out <目录>` 可换输出根。

前端拆成五个模块，各管一段，互不回头引用：`app.js`（路由与轮询）、`render.js`（书头、卷目录、事件列表）、`detail.js`（详情面板）、`shared.js`（建节点、空态、缩进抵消这类小件）、`state.js` + `api.js` + `diff.js` + `theme.js`（状态、取数、逐字 diff、主题）。

```
dist/data/
├── books.json                            # 书目列表（前端入口）
├── qiong-gui/
│   ├── manifest.json                     # 版本、源摘要、统计
│   ├── index.json                        # 卷目录（内联章节引用）、统计、未定位事件
│   ├── cover.webp                        # 封面缩略图（高度 ≤168px，3 倍屏够用）
│   ├── needs_review.csv                  # 待人工确认清单
│   ├── compares/cmp-xxxxxxxxxxxx.json    # 长段双栏对照
│   └── volumes/vol01/ch_e5d3aa0e.json    # 章分片：段落 + 事件
```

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

`data_path` 与 `data_version` 缺一不可：前端拿 `book.data_path` 请求首页，拿 `data_version` 拼 `?v=` 缓存标签，缺了会请求到 `undefined`。书名旁的封面就是「检查更新」入口：点一次等于手动跑一遍版本检查。示例里不写死具体值——`data_version` 每次构建按源摘要重算（见《构建管线》），`compare_id` 由内容哈希生成。

## index.json

| 字段 | 类型 | 说明 |
|---|---|---|
| `schema_version` | string | 产物结构版本，当前 `2.0.0` |
| `data_version` | string | 源摘要前 20 位，前端后续请求的缓存键 |
| `book` | object | `slug` / `title` / `author` / `visibility` / `cover` / `cover_text` |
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
| 章 | `file` | 分片相对路径，前端直接拼 `data/<slug>/` 请求 |
| 章 | `event_count` | 本章事件数 |

卷索引只出在 `index.json` 的 `volumes[].chapters` 里，`volumes/<id>/` 下只有章节分片，没有卷级索引文件。

### stats

| 字段 | 说明 |
|---|---|
| `events` | 事件总数 |
| `chapters` | 章数 |
| `volumes` | 卷数 |
| `compares` | 长段对照文件数 |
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
  "events": 756, "chapters": 480, "volumes": 5, "compares": 75,
  "located": 659, "unresolved": 0, "chapter_only": 34, "revised": 1, "unassigned": 2, "conflicts": 0,
  "needs_review": 0, "sensitive": 10,
  "by_review_status": {"approved": 706, "retained": 52},
  "by_execution_status": {"applied": 706, "not_applied": 52}
}
```

上面是某一版构建的实际值，只作字段示例；数字以 `dist/data/qiong-gui/index.json` 为准，文档不追着每次构建改。

## 章分片

| 字段 | 说明 |
|---|---|
| `schema_version` | 与 index 相同 |
| `book_slug` | 书目短名 |
| `chapter` | `id` / `title` / `volume_id` / `source_line`（章标题在正文里的行号）/ `paragraph_count` / `line_gaps` |
| `paragraphs` | 段落数组：只有 `pid` / `text`，`pid` 形如 `<chapter_id>-p001` |
| `events` | 本章事件，按 `span` 起点排序，无区间者排在后面 |

## 事件对象

前端渲染完全靠这份结构，每个字段都能追回 `events.csv` 或 `review_decisions.csv`。

| 字段 | 说明 |
|---|---|
| `eid` | 事件 ID，深链与决策对齐用 |
| `type` | `short` 行内替换；`paragraph` 段落对照（配 `compare_id`） |
| `source` | `origin`（出自哪张表，目前只有 `events.csv`；决策表将来也能单独成条）/ `row`（该表里的行号，含表头从 2 起）/ `chapter`（记录时写的章名，章节拆并后可与当前不同）/ `raw_type`（类别原样拼法「一级·二级」，映射表改了也能追回原始标注） |
| `location` | 定位块，见下 |
| `problem` | 问题块，见下 |
| `change` | `action` / `before` / `after` / `origin`（`proofread` 本次校对；`author_revision` 作者改稿，前端在「来源与判断依据」显示「改动来源：作者改稿」） |
| `review` | `status` / `priority` |
| `execution` | `status` |
| `compliance` | 敏感事件才有，见下；其余为 `null` |
| `conflict` | `id` / `status` / `related_event_ids`；无重叠为 `null` |
| `compare_id` | 指向 `compares/<id>.json`；无长段为 `null` |
| `reference_source_id` | 参照来源 ID，如 `qidian` |
| `reference_label` | 参照来源显示名，如 `起点` |
| `reference_official` | 布尔，该来源是否为正版平台/正版出版物；为 `true` 时来源名旁标「正版」 |
| `reference_text` | 可直接比对的参照原文，可空 |

### location

| 字段 | 说明 |
|---|---|
| `volume_id` | 记录时所在卷；章节改挂卷后仍能追回当时的归属 |
| `chapter_id` | 章 ID；全书级事件为 `null`，是定位链的键 |
| `offset_unit` | `span` 的单位，现为 `unicode_codepoint`；将来换 UTF-16 或字节偏移时，读的人不用猜 |
| `pid` | 段落 ID；无区间时为 `null` |
| `span` | `[start, end)`，单位 Unicode 码点；无区间为 `null` |
| `status` | `located` 区间成立 / `unresolved` 区间取字不符 / `chapter_only` 挂章但无区间 / `revised` 作者改稿后旧句不在正文 / `unassigned` 无章节 / `not_applicable` |
| `occurrence` | 该片段在段落里第几次出现，1 起；无区间为 `null` |
| `parts` | 跨段改动才有：`[{pid, span}]`，按正文顺序每段一条、段落编号递增，`change` 文本按 `⏎` 切出的第 i 段对应 `parts[i]`。`pid`/`span` 仍是 `parts[0]`，老代码不用改 |
| `anchor` | 定位片段原文；跨段事件是各段之间用 `\n` 连起来的整段 |

### 跨段改动

一条事件改到相邻几段时，`change.before/after` 里用 `⏎` 表示换段，`location.parts` 把这些段按顺序列出来。页面上：

- **正文上下文**：每段起一条引文，各自框各自的区间，行号显示「第 1207–1208 行」
- **修改前后**：`⏎` 渲染成压暗的换段记号（`.para-break`），不吞掉也不当成普通字处理
- 高亮粒度是**段**：这类改动的本体就是「怎么分段」，再往下逐字收缩会把拆分本身藏起来

### 段落行号

段落没有自己的 `source_line`：行号＝`chapter.source_line + 段落序号 + 1`，段间夹了空行才偏。偏掉的段落在 `chapter.line_gaps` 里记成 `[段落下标, 累计偏移]`，前端照这张稀疏表加回去。一本书五十多万字，逐段存行号要占全文一成的体积，而它只有一个用途——详情里那行「第 37 行」。

没有事件的章节默认不写正文段落（`--only-with-events` 构建），`paragraph_count` 仍如实给出，页头照旧显示「43 段正文」，列表显示「本章没有校对事件」。

### problem

| 字段 | 说明 |
|---|---|
| `category` | `primary` / `secondary` 中文显示名，由分类码查注册表得到 |
| `tags` | 标签数组 |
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
| `compliance_note` | 合规处理策略，由该条自己的 `visibility`／`target_platform`／`risk_level` 拼成（如「保留原文，仅内部可见，发布口径为原始版本；风险中。」）；事件本身的说明在 `problem.description`，两处不重复 |

## compares/*.json

| 字段 | 说明 |
|---|---|
| `compare_id` | `cmp-` + 12 位哈希 |
| `type` | 与事件相同，`paragraph` |
| `reference_source_id` | 参照来源 ID |
| `reference_label` | 参照来源显示名 |
| `reference_official` | 布尔，来源是否为正版；为 `true` 时右侧栏标题带「（正版）」 |
| `base_text` | 本地原文 |
| `reference_text` | 参照原文 |
| `elided` | `{head, tail}`：参照摘录两端是否带省略号（见下） |

```json
{
  "compare_id": "cmp-<12 位哈希>",
  "type": "paragraph",
  "reference_source_id": "qidian",
  "reference_label": "起点",
  "reference_official": true,
  "base_text": "本地原文…",
  "reference_text": "起点原文…",
  "elided": {"head": true, "tail": false}
}
```

只有 `reference_text` 长度 ≥ 30 的事件才生成对照文件，短句的参照原文直接放在事件里，不额外发请求。

参照摘录用「…」标「前后还有，这里省略了」。那是记号不是正文，构建时剥掉：剥掉后按省略方向把本地整段收到对得上的窗口（头省略对齐到摘录起始那句，尾省略截到结尾那句），再逐字比对，剥下来的方向记在 `elided`。不收窗口的话，一个「…」会多报「新增 1 字」，省略掉的前后半段会被整片算成删除。没有省略号的对照仍是整段，双栏要的是完整证据。

对照只存两段原文，不预存增删数字：页面按渲染用的同一份逐字 diff 现算「新增／删除／相同」，数字和彩色标记必然一致，不会出现摘要说 26 字、画出来 22 字的情况。段首全角缩进只在显示层抵消——块级元素按缩进字符数设负 `text-indent`、溢出裁剪，复制出去的仍是原文。

正文高亮只画 `location.span`，而 `span` 在构建时已收窄到改动的字，所以高亮不会跨过未改动的标点；整句范围要靠「正文上下文」的上下文读，不靠高亮长度。
「修改前后」只摆一个最小可读单位（字词优先，收不到词就留字），整段正文由下方的「正文上下文」负责，两处不要重复；该口径由 `engine/cli.py trim` 报告、人工定稿后写进 events.csv，前端不再二次截断。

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

- 不显示 `ev_…` / `cmp-…` 编号、`ch_…-pNNN` 段落号、`span [start, end)`、`occurrence`、CSV 行号、`data_version`；偏移与行号放在对应元素的 `title` 提示里，需要核对时悬停可查
- 零值统计不占位（`校对事件` 除外）；列表每条事件都挂审阅状态徽章（含「已通过」）
- `before`/`after` 都为空的整段或全书级事件，列表与「修改前后」改用说明文字，不摆两个「（空）」
- 只有一侧为空时（保留、补入）只摆有内容的一侧，不补「（空）」占位
- `保留`、`敏感保留` 已由审阅状态与敏感面板表达，不再作为标签重复展示
- 分类标题只在一处出现：小字是主分类，大标题是二级分类

## 缓存与路由

- 前端先取 `data/books.json`，用 `book.data_version` 请求 `index.json`，再用 `index.data_version` 作后续所有分片请求的 `?v=` 标签；构建后版本变化，浏览器自动失效旧分片。
- **自动更新**：书目入口 `data/books.json` 用 `no-store` 取，不受缓存影响；页面每 60 秒（切回标签页、窗口重新聚焦时也各查一次）取一次它，比对 `data_version`；书名旁的封面图（无封面时为书名首字占位）可点，随时手动触发一次检查，不必等轮询。变了就清掉内存分片缓存、原地重载当前路由，不停在旧数据上：章节、事件、滚动位置都不跳走。自动轮询与聚焦检查不播报，避免打扰读屏；手动点封面触发时才播一句「校对数据已更新到最新构建，共 N 条事件」，不覆盖路由自身的播报。封面缺失、或图片加载失败（`onerror`）的书都落到同一个占位：书名首字，字由构建按书名自动算（`books[].cover_text`），前端不写死；图片 `alt` 只说「封面」，不带书名。两种情况下按钮都照常可点，手动入口不会消失。若原事件在新的构建里已被删除，退到它所属章节。
- 路由：`#/book/<slug>/chapter/<chapter_id>/event/<event_id>`；未分章事件走 `#/book/<slug>/unassigned`（带事件时为 `#/book/<slug>/unassigned/event/<event_id>`）。
- 敏感事件：带 `compliance` 时默认折叠原文、上下文与合规说明，列表只显示占位文案。

## 前端只读，决策回写在表里

审阅台不提供写接口：改决策要改 `review/review_decisions.csv`，重跑 `python3 engine/cli.py build`。要做「网页点按钮改状态」，得另加本地写服务或导出后合并，当前没有。
