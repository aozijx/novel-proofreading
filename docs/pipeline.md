# 构建管线

把四份原件变成审阅台能直接读的静态 JSON。整条链路对「校对类型」零感知：**分类只是数据里的字符串**，代码里没有任何 `if category == ...` 分支。

```
正文 TXT + chapters.csv + events.csv + review_decisions.csv
        │
        ├─ ① 读取：表头齐备性、行数、编码（utf-8-sig）
        │
        ├─ ② 校验：章节对齐正文、事件挂段、决策一一对应
        │
        ├─ ③ 标准化：ID、偏移量、分类标签、证据状态、合规块
        │
        ├─ ④ 组装：章分片、长段对照、冲突、统计
        │
        └─ ⑤ 落盘：清空 <out> → 复制 web/ → 临时目录校验 → 同步 <out>/data/<slug>/
```

命令：

```bash
python3 engine/cli.py check pre            # 构建前：三表自身 + 仓库编码/换行
python3 engine/cli.py build                # 构建全部书（扫 */book.json）
python3 engine/cli.py build qiong-gui      # 只构建一本
python3 engine/cli.py build --out public   # 换输出目录（默认 dist/）
python3 engine/cli.py check all            # 构建后：三表 + 产物 + 前端 + 不变量
python3 engine/cli.py check all --out public # 检查指定输出目录
python3 engine/cli.py page                 # 导出 dist/reviewer.html
```

四个逐条命令按需用：`check tables`（只看 CSV）、`check products`（只看产物与前端）、`check invariants`（只看产物不变量）、`check hygiene`（只看编码换行）。每个命令的参数见 `engine/README.md`。

`cli.py trim` 默认只出报告，`--apply` 才写回；它不碰定位、分类，所以构建与校验的口径不受影响。报告里剩下的多是「的／地／得」单字条目——这类按口径就只标一个字，人工判定保持原样，不算待办。

`cli.py event` 是事件 ID 的唯一铸造入口，规则见 `docs/data-model.md` 的「ID 铸造规则」。`regen` 默认干跑，只打印「ID 变化 N 条 / 去重后 M 个」，两边相等才加 `--apply`；它同时改写 events 与 review_decisions，幂等。

## ① 读取

| 检查 | 失败行为 |
|---|---|
| `book.json` 符合 `engine/schemas/book.schema.json` | 中止 |
| `volume_mode` 必须是 `auto`（卷由正文 `第X卷　卷名` 决定） | 中止 |
| 表头包含 `REQUIRED_FIELDS` 列出的字段 | 中止，报缺哪几列 |
| 编码 utf-8-sig、LF | 由读写方式保证 |

表头检查只要求「字段齐备」，**允许多出列**：以后往 events.csv 加备注列、加标签列，不需要改构建。

## ② 校验

| 检查 | 失败行为 |
|---|---|
| `chapters.csv` 行数 = 正文解析出的章数 | 中止 |
| 每行 `chapter_no` 等于它在正文里的序号 | 中止 |
| 每行 `volume_id` 与正文该章所属卷一致 | 中止 |
| 每行 `content_hash` = 正文该章段落 sha256 | 中止（正文改过但表没更新） |
| 每个事件都能在决策表里找到决策 | 中止 |
| 决策表没有多余条目 | 中止（孤儿决策） |

`paragraph_id` 找不到、`anchor_text` 取不到，**不中止**：事件降级为 `unresolved`，写进 `needs_review.csv`，正文照常出片。

## ③ 标准化

| 输入 | 输出 | 规则 |
|---|---|---|
| `category` / `subcategory` 码 | 中文显示名 | 查 `engine/category_map.json` 的 `labels`；查不到就用码本身 |
| `reference_status` | `problem.basis` | `matched→matched_source`、`also_wrong→also_wrong`、`unavailable→no_source`、`none→uncertain`、`editorial→editorial` |
| `reference_text` 长度 ≥ 30 | `type=paragraph` + 独立 `compares/*.json` | 否则 `type=short`，行内替换 |
| `risk_level` 非空 | `compliance` 块 | `action=retain`、`approval_status=pending`、`visibility`/`target_platform` 取表值 |
| `before_text` / `after_text` | `change.before` / `change.after` | 若 `anchor_text` 与两者都不等（原文带「…」或批注），改用 `anchor_text` 保证区间成立 |
| `start_offset` / `end_offset` | `location.span` + `location.status` | 区间内文字与 `anchor_text` 相同 → `located`；不同 → `unresolved`；有章无区间 → `chapter_only`；无章 → `unassigned`；`change_origin=author_revision` 且无区间 → `revised` |
| `occurrence` | `location.occurrence` | 直接取表值；`cli.py check products` 拿正文数一遍，不符就报「occurrence 应为 N」，构建不替你改 |

`reference_label` 与 `reference_official` 取自 `book.json` 的 `reference_sources`（如 `qidian → 起点、official: true`），不写在表里。

## ④ 组装

- **章分片**：每章一个 `volumes/<vol>/<chapter_id>.json`，段落原样带 `pid` / `source_line`，事件按 `span` 起点排序。
- **长段对照**：本地侧取 `change.before`，改前为空（补入/追加）时取 `change.after`，避免出现「本地空、来源有全文」；`type=paragraph` 的事件各生成一份 `compares/<compare_id>.json`，`compare_id = cmp-` + 事件、双方文本的 sha256 前 12 位，对照里只存两段原文、来源标签与 `elided`，增删字由页面按同一份 diff 现算。参照去掉省略号、本地侧对齐到摘录窗口之后，若两边只剩段首缩进/空白的差别，就不再生成这份对照——一份「只差两个全角空格」的双栏对照没有信息量，`compares` 计数也会灌水。
- **同段冲突**：同一段落内事件区间重叠即归为一组，生成 `conflict-xxxx`，组内事件互指 `related_event_ids`，并各写一条 `needs_review`。当前 0 处（整段标点事件已收窄到改动点，不再压盖段内字词事件）。
- **统计**：全部由事件现算，不读历史数字。

| 指标 | 定义 |
|---|---|
| `located` / `unresolved` | `location.status` 计数 |
| `chapter_only` | 挂在章上、没有区间的版式类与章题类事件 |
| `revised` | 作者改稿：改前旧句不在正文，无区间可定位 |
| `unassigned` | **只数没有章节归属的事件**（全书级规则），按 `location.status=unassigned` 计数 |
| `conflicts` | 带 `conflict` 块的事件数 |
| `needs_review` | `needs_review.csv` 行数（锚点不符 + 段落缺失 + 冲突） |
| `sensitive` | 带 `compliance` 块的事件数 |
| `compares` | `compares/` 文件数 |
| `by_review_status` / `by_execution_status` | 决策状态分布 |

**不变量**：

- `chapters.csv 行数 = 正文章数 = 章分片数`
- `events.csv 行数 = 决策行数 = located + unresolved + chapter_only + revised + unassigned`

当前实测（两本合计）：`location.status` 共 1079 = 1025 located + 0 unresolved + 49 chapter_only + 1 revised + 4 unassigned。`unassigned` 只算没有章节归属的 4 条，都进 `index.unassigned_events`，前端照样渲染，只是不画定位高亮。

## ⑤ 落盘

1. 清空输出根（默认 `dist/`），把 `web/` 的静态源码复制过去；`dist/` 因此永远只含本次构建结果，可直接作为静态站点根发布。
2. 在书目录下建临时目录 `.data-build-xxxx/`，先在里头写全。
3. 跑 `validate_book()`：schema（对象一律 `additionalProperties: false`，多一个键就报错，所以给事件加字段必须同步 `event.schema.json`）、`compare_id` 引用、`reference_source` 配置、span 与正文一致性、`occurrence` 重算、stats 自洽。有一条不过就抛错；输出目录在构建开始时已清空，中途失败会留下半成品，重跑即可。
4. 逐文件比对后同步到 `<out>/data/<slug>/`：内容相同不重写，源里没有的删掉。
5. 生成 `<out>/data/books.json`：`slug / title / author / visibility / data_path / data_version`。
6. `--only-with-events`：没有事件的章节只写章节信息（`paragraph_count`、`line_gaps`），不写正文段落。校对台从不在这些章里展示正文，留着就是白流量——穷鬼一本 8.5 MB → 5.3 MB（JSON 实测）。默认仍出全量。
7. 落盘的 JSON 一律紧凑（`separators=(",", ":")`，不缩进）：产物只给浏览器读、不进 git，缩进纯属浪费带宽和 dumps 时间。封面同理——`data/<slug>/cover.webp` 是缩到 168px 高的缩略图（页面按 56px 显示，3 倍屏够用），书目录里的原图不动。

三个版本各管一件事，别混：

- `schema_version`（`2.0.0`）：载荷**契约**的人为语义版本，字段增删改、含义变了才动它。
- `build_version`：**构建工具**的指纹，`engine/lib/*.py`、`engine/build/*.py`、`engine/schemas/*.json`、`engine/category_map.json` 的内容一起哈希取前 8 位。改工具就自动变，不需要手记「提到几了」；`cli.py check products` 拿它跟产物比，脚本改了没重建会直接报「构建工具已变，需要重建」。
- `data_version`：**产物**的版本，见下。

`data_version` = sha256(`{schema_version, build_version, build_flags, book, sources}` 的规范化 JSON) 前 20 位，`book` 是 `book.json` 全文、`sources` 是四份输入的 `path/bytes/sha256`，`build_flags`（目前只有 `only_with_events`）也在里面——同一份源用两种模式构建出来的分片内容不同，版本号必须跟着变，否则浏览器会拿旧分片凑新索引。源不动，重建产物逐字节不变、`generated_at` 也不变——构建结果幂等（`dist/` 每次整目录重建，但内容一致）。

## 扩展指南

**加一种校对类型**：只改 `engine/category_map.json`：

```json
"labels": {
  "primary":   { "sensitive_compliance": "敏感合规" },
  "secondary": { "personal_information": "个人信息" }
}
```

然后在 `events.csv` 里写 `sensitive_compliance,personal_information`。构建与校验自动认得，无需改代码（已实测：加类型后 `cli.py check tables` 与 `cli.py build` 均通过，产物显示「敏感合规·个人信息」）。

**加一列**：往 CSV 加列不打断构建；若要进 JSON，才需要在 `engine/lib/events.py` 的 `make_event` 里加映射，并同步 `engine/schemas/event.schema.json`。

**加一本书**：新建 `<书名>/`，放正文 + `book.json` + `ledger/` + `review/`（有参照本再加 `reference/`），跑 `python3 engine/cli.py build`。`books.json` 自动收录。

**加一个参照来源**：`book.json` 的 `reference_sources` 加 `"qidian_x": {"label": "起点新版", "official": false}`，事件里 `reference_source` 写该键即可；参照本原件放 `reference/qidian_x/`（目录名用同一个键），只读、不入构建。网文正版与实体出版版可以并存，两条都写 `official: true`，靠 `label` 区分。

## 常见报错

| 报错 | 原因 | 处理 |
|---|---|---|
| `chapters.csv N 行，正文解析出 M 章` | 正文加/删了章，表没跟上 | 补表或改正文 |
| `content_hash 与正文不一致` | 正文被改 | 重算该章 sha256 写回表 |
| `缺列：[...]` | 表头被改 | 补回该列 |
| `有 N 条决策找不到事件` | 事件删了决策没删 | 删对应决策行 |
| `某事件没有对应决策` | 新增事件没建决策 | 补 `pending` 决策 |
| `span 越界` / `anchor 不一致且无法唯一定位` | 偏移量过期、或这一段里同一片段出现多次 | 用 `engine/cli.py locate` 看一眼，补 `occurrence` 或把偏移留空；唯一匹配的会由构建自己挪回 |
| `未配置的参照来源` | `reference_source` 没登记 | 在 `reference_sources` 里加 |

## 自测兜底

`python3 engine/cli.py check invariants [--build]` 只查产物必须成立的关系（另有体积预算：`index.json` > 120 KB、封面缩略图 > 24 KB 就报错），不比对某一版的具体数字：事件不重不漏、`located / unresolved / chapter_only` 三个计数与 `stats` 一致、`span` 与删字点不越界、`compare_id` 都指得到、事件与对照一一对应。改定位或收窄逻辑后先跑它，比逐页翻页面快。

## 定位口径：只查标注章，不做全文检索

每条事件的 `chapter_id` 就是它的标注章，正文只从这一章的段落里取，顺序固定：

1. **章**：`chapter_id` 在 `chapters.csv` 里换出标题、`chapter_no`，据此读正文对应章节（构建时还用 `content_hash` 校验正文没被改过）；
2. **段**：`paragraph_id` 必须在这一章里存在。指向别章、或段落已不存在 —— 直接记问题，**不跨章找**；
3. **区间**：`span` 只在这一段里核对 `anchor_text`。对不上时先试一次**唯一重定位**：`anchor_text` 在这一段里只出现一次就直接挪过去（记 `location.relocated`，不算错）；出现多次就用 `occurrence` 消歧；两样都定不下来才记 `unresolved`。改正文导致偏移整体位移，靠这一步自愈，不必手工重跑。

要人工看一眼某条落在哪，用：

```bash
python3 engine/cli.py locate 穷鬼的上下两千年 ev_671eaefd        # 章 / 段 / 区间 / 上下文
python3 engine/cli.py locate 夜明珠 ev_b1e83b1d --context 16
```

它同样只读标注章：段落在别章会直接报错退出，不会去全书搜同一句话。

## 复核单位是句，不是词

逐条复核按整句判断，把「本地整句 + 改前改后 + 判定」摊在一张表里：

```bash
python3 engine/cli.py review 穷鬼的上下两千年 -o dist/review-sentences.csv   # 对照起点逐章原文
python3 engine/cli.py review 夜明珠 -o dist/review-sentences.csv            # 对照清单上下文
```

判定分三档：`与来源一致`、`来源同误（本条是有意订正）`、`来源无对照`。
`来源无对照` 表示来源没覆盖到这句（起点只收 176 章、夜明珠没有起点），
**不等于没问题，而是必须人看的条目**，结论写进表里的「结论」列。

按词看会漏掉的例子：「几名骑兵顺着山路奔远」——只比「骑／名」两字像形近误写，
放到整句里就立刻看出「名兵」不成话，正文本来是对的。所以改前改后只作线索，
成立与否看整句读不读得通。
