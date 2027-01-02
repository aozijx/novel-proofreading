# 数据模型

校对数据只有四份输入加一份配置，全部在书目录 `穷鬼的上下两千年/` 下：

```
《穷鬼的上下两千年》非玩家角色.txt   # 正文，构建时的唯一文本依据
book.json                            # 书目配置：slug、卷模式、封面、四份输入路径
ledger/chapters.csv                  # 章节索引（台账的目录页）
ledger/events.csv                    # 校对事件（核心表）
review/review_decisions.csv          # 人工决策
```

`dist/` 是构建产物，不入库，不手工修改。**CSV 是唯一权威**，任何修改均通过改表完成，随后重跑构建。

以上五份之外的输入均不参与构建。`ledger/` 是校对台账，`reference/` 是外部引入的参照本（只读、可删除后重建），目录名与 `reference_sources` 的键一致；两者不得混用。

写表时的引号、词表、描述口径见 [csv-conventions.md](csv-conventions.md)；本文件只讲结构。

---

## 一、chapters.csv

一行一章，顺序即正文顺序。5 列。

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `chapter_id` | string | ✓ | 章节稳定 ID，形如 `ch_e5d3aa0e`（`ch_` + 8 位十六进制）。修改标题或位置时不得更改此值 |
| `volume_id` | string | ✓ | 所属卷，`vol01`…`vol05`。卷标题由正文里的 `第X卷　卷名` 行决定，不写在这里 |
| `chapter_no` | int | ✓ | 正文里的章序，从 1 连续到 N，对应正文第 N 个章标题。**不是标题里的数字**：本书第八十四章有旧稿与重写两篇，所以从那里起 `chapter_no` 恒比标题号大 1（标题「第一百一十五章」是 `chapter_no=116`）。向读者说明章号时使用 `title`，不使用该数值 |
| `title` | string | ✓ | 章节标题，必须与正文里的章标题行逐字相同；标题里的数字才是书里的章号，允许重号 |
| `content_hash` | string | ✓ | sha256(章节所有段落按 `\n` 拼接)，用于判断正文是否被修改 |

约束：`chapter_id` 全书唯一；`chapter_no` 不允许断号或重号；`content_hash` 对不上，构建直接中止（说明正文改了但表没更新）。

## 二、events.csv

一行一条校对事件：一个位置、一种问题、一个建议动作。24 列。

### 身份与位置

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `event_id` | string | ✓ | 事件 ID，如 `ev_b1e83b1d`。**决策表靠它对齐**；由 `event` 命令按内容确定性铸出，规则见下节 |
| `chapter_id` | string | 可空 | 所属章节；空表示全书级规则（跨章、不挂具体段落），构建时进 `unassigned_events` |
| `paragraph_id` | string | 可空 | 段落 ID，形如 `ch_e5d3aa0e-p001`，必须以前面的 `chapter_id` 开头 |
| `parts` | 数组 | 可空 | 跨段改动：`[{pid, span}]`，按正文顺序**每段一条、段落编号递增**（`⏎` 表示相邻段落，能连号时优先连号；补入内容偶尔分散在章首与中段两三处，此时允许跳段，但每段都必须在章内唯一命中）。`change` 文本按 `⏎` 切段的第 i 段对 `parts[i]`；单段事件不写这一项，`start_offset`/`end_offset` 与 `parts[0]` 保持一致；每段 `span` 与 `start_offset`/`end_offset` 同为 Unicode 码点偏移 |
| `anchor_text` | string | 可空 | 定位片段：**应当与正文 `text[start_offset:end_offset]` 逐字相同**；不一致时构建先尝试唯一重定位（在该段中只出现一次，或 `occurrence` 可消歧），仍无法确定时才降级为待确认 |
| `start_offset` | int | 可空 | 片段起点，单位是 Unicode 码点（不是字节，也不是 UTF-16） |
| `end_offset` | int | 可空 | 片段终点，半开区间 `[start, end)` |
| `occurrence` | int | 可空 | 该片段在段落里第几次出现（1 起）。构建直接采用表值，`node src/engine/cli/main.ts check products` 按正文重新计数，不一致即报错 |

`start_offset` 与 `end_offset` 必须同时有或同时空。有偏移就必须有 `anchor_text`。

产物中的 `location.span`、`location.parts[].span`、`location.deletion.at` 沿用同一单位（Unicode 码点，`0` 起），不再逐事件输出 `offset_unit`；单位由产物协议 `schema_version` 管理，详见 [artifacts.md](artifacts.md) 的「偏移单位（Unicode 码点）」。

### ID 铸造规则

ID 由统一函数计算，`npm run engine -- event id|add|regen`（即 `node src/engine/cli/main.ts event`）是唯一入口，手写 ID 一律视为错误。

| ID | 规则 |
|---|---|
| `chapter_id` | `ch_` + 8 位小写十六进制。建表时一次性铸，**不可重算、不可重铸**：正文改动只更新 `content_hash`，ID 沿用 |
| `paragraph_id` | `chapter_id` + `-p` + 3 位段序（`-p001` 起），按正文行序现算 |
| `event_id` | `ev_` + `sha256(规范化 JSON{chapter_id, paragraph_id, start_offset, end_offset, before_text, after_text, subcategory, dup_index})` 前 8 位 |
| `decision_id` | `dec_` + 同一条 `event_id` 的后 8 位（一事件一决策，固定推导） |

`dup_index` 是「同一份 payload 在表里第几次出现」（0 起，按行序现数），仅用于区分同章两处字段完全相同的版式事件（如「同一段 → 断为两段」）；不写入 CSV。

因此：**位置与改动不变时 ID 不变；修改描述措辞时 ID 不变**；修改 `subcategory` 会改变 ID（须执行 `regen`）；仅当新增或删除一份完全相同的 payload 时，排在后面的兄弟行 `dup_index` 才会前移。整表重铸使用 `regen`（先干跑，确认「ID 变化」与「去重后条数」相等后再加 `--apply`），两张表同时改写，操作幂等，再次执行应报告 0 条变化。

### 无区间事件

**只写章、不写段落只适用于版式类改动**（补空行、分场符、卷章标题）。正文中改动的字若能在标注章的段落中唯一找到，构建会直接报错并指出段落序号与 `pid`。「可定位却标为 `chapter_only`」属于最易遗漏的一类，不能依赖人工排查。

跨段事件的写法：`before_text`/`after_text` 里用 `⏎` 分段（如 `亭旁的泉水淌着……⏎光穿过树叶……`），构建时逐段在标注章内检索，**每段各命中一次且段落编号递增**方为有效（存在多条递增链时仅采用全连号的一条）；任一段未找到或落点不唯一，整条退回 `chapter_only`，不做推测，也不跨章检索。

`span` 只框住改动本身，不附带句末标点：标点不是改动时，片段止于句末标点之前即可，两侧对齐的标点不参与比对；只有标点本身是改动（增删、半角改全角、断句）时，才把那个标点纳入 `span` 与 `anchor_text`。

没有区间的事件分三种状态：**按章级记录**（挂在章上、`chapter_only`，版式类改动与章题更正都走这里）、**作者改稿**（`revised`，改前旧句已被作者改稿覆盖，如第 84 章重写后那一篇，前端写明「无区间可定位」）、**全书级规则**（无 `chapter_id`，`unassigned`，进 `index.unassigned_events`，前端不画高亮）。

### 分类

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `category` | 枚举 | ✓ | 一级分类码，见 `contracts/category_map.json` 的 `labels.primary`（9 个） |
| `subcategory` | 枚举 | 可空 | 二级分类码，见 `labels.secondary`（85 个）；其一级归属由 `secondary_parent` 唯一指定 |
| `tags` | string | 可空 | 细粒度标签，多个用 `;` 分隔，自由扩展，不需要改词表 |
| `action` | 枚举 | ✓ | 建议动作：`replace` / `delete` / `insert` / `retain` |

分类码是**数据**，不是代码分支：新增二级类型时，在 `category_map.json` 的 `labels.secondary` 登记中文名、在 `secondary_parent` 写明其归属的一级分类，无需修改转换程序。

当前词表（`contracts/category_map.json`，`version: 3`）：9 个一级分类定稿，每个二级分类只归属一个一级分类；`category` 与 `secondary_parent` 不一致时，`check tables` 会报错。

| 一级（9 类） | 二级（85 个，归属唯一） |
|---|---|
| `word_correction` 字词纠错 | `wrong_character` 错别字、`homophone` 同音字、`lookalike` 形近字、`extra_character` 多字、`missing_character` 漏字、`duplicate_character` 重复字、`idiom_misspelling` 成语误写、`proper_noun_misspelling` 专名误写、`number_error` 数字错误、`measure_word` 量词错误 |
| `punctuation` 标点规范 | `missing` 缺失、`redundant` 多余、`punctuation_misuse` 误用、`punctuation_pairing` 配对错误、`dialogue_punctuation` 对话标点、`ellipsis` 省略号、`dash` 破折号、`book_title_marks` 书名号、`cjk_latin_punctuation` 中英文标点 |
| `formatting` 格式排版 | `char_width` 全半角、`whitespace` 空格、`indentation` 缩进、`blank_line` 空行、`line_break` 换行、`paragraph_split` 段落拆分、`heading` 章节标题、`numbering` 序号、`separator` 分隔符、`number_format` 数字格式、`script_conversion` 繁简转换 |
| `grammar` 语法病句 | `word_order` 语序、`incomplete_component` 成分残缺、`collocation` 搭配不当、`unclear_reference` 指代不明、`logical_connection` 逻辑连接、`sentence_length` 长短句调整、`redundancy` 重复冗余、`ambiguity` 歧义 |
| `style` 润色风格 | `colloquial_tone` 口语调整、`formal_tone` 书面语调整、`rhythm` 节奏、`emotional_intensity` 情绪强度、`description_tuning` 描写调整、`filler_removal` 删水、`synonym` 同义替换、`dialogue_flow` 对话自然度、`scene_transition` 场景过渡、`cliche_phrase` 模板句 |
| `consistency` 内容一致性 | `character_name` 人名、`place_name` 地名、`faction` 势力、`technique` 招式、`item` 物品、`rank` 等级、`title_form` 称谓、`age` 年龄、`timeline` 时间线、`relationship` 人物关系、`setting_conflict` 设定矛盾、`foreshadowing` 伏笔 |
| `version_diff` 版本差异 | `platform_adaptation` 平台适配、`deletion` 删减、`addition` 增补、`title_change` 标题变化、`chapter_merge` 章节合并、`censored_word_replacement` 屏蔽词替换、`redacted` 敏感段落留白、`author_note` 广告与作者话差异、`text_variant` 异文 |
| `sensitive` 敏感与合规 | `sensitive_word` 敏感词、`violence` 暴力、`sexual` 色情、`minor` 未成年、`profanity` 脏话、`discrimination` 歧视、`personal_information` 个人信息、`contact_info` 联系方式、`external_link` 外链、`copyright_platform_rules` 版权与平台规则 |
| `structure` 结构问题 | `chapter_order` 章节顺序、`missing_chapter` 章节缺失、`duplicate_chapter` 章节重复、`paragraph_structure` 段落结构、`pov_switch` 视角切换、`plot_transition` 剧情衔接 |

`tags` 不进入词表，可存任意字符串，用于临时细分；现有取值共八种（`无起点原文`、`起点同错`、`起点差异`、`作者改写`、`保留`、`敏感保留`、`作者的话`、`阅读页改写`），新增时无需修改词表。

二级归属只有一条：在 `events.csv` 里写二级码时，`category` 必须与它的归属一致；`check tables` 会先自检词表（二级都有归属、归属都在一级词表、归属表没有多余码），再逐行核对事件。

### 文本

| 列 | 类型 | 说明 |
|---|---|---|
| `before_text` | string | 改前原文，取**最小可读单位**（见 [csv-conventions.md](csv-conventions.md)「改前/改后的书写口径」）；`retain`/说明级可空 |
| `after_text` | string | 建议改后的文本，口径同 `before_text`；`retain` 时可空 |
| `description` | string | 审阅说明（人工撰写） |
| `reason` | string | 判断依据（修改理由） |
| `change_origin` | 枚举，可空 | 改动来源：空＝本次校对（`proofread`）；`author_revision`＝作者后来的改稿，改前文本只存在于旧稿，构建把这类无区间事件记成 `location.status=revised` |

纯删字（`action=replace` 且 `after` 为空）另记 `location.deletion = {at, text}`：被删的字在正文中已不存在，`at` 为删除点，前端在此处显示空格子，为 diff 提供背景；保留类（`action=retain`）不记录，因为未删除任何内容。

没有第三方来源的删字，**删除前的本地原文写在 `events.csv` 的 `reference_text` 中**，配 `reference_source=local_manuscript`、`reference_status=editorial`，页面标题显示「删前整句（本地还原）」，不会被视为底本原文。该句属于编辑判断，构建不还原、不补字：CSV 中留空时，页面只显示被删的字与空格子。

纯漏字、纯删字等只有一侧有字的改动，前后各保留三个字作为锚点（`给顾楠过一个` / `给顾楠立过一个`），否则另一侧为空，页面无法展示 diff；区间与 `anchor_text` 随窗口一并修改。

`span` 仅框定改动本身，不框定整段短语：CSV 中的区间是定位时使用的短语范围，构建时会按 `before/after` 收窄至实际改动的字（纯删、纯补收窄至 1 个字），避免正文高亮跨过未改动的标点；收窄后按新片段重算 `occurrence`。保留类（`action=retain`）没有改动可框，不收窄：`span` 保持 CSV 给出的短语范围，否则整句会被缩成一个字，页面高亮到无关的字。`anchor_text` 仍保留原短语。

`before_text` 与 `anchor_text` 含义不同：前者是供人阅读的改前原文（可能带「…」截断），后者是机器定位用的精确片段。构建时若 `anchor_text` 与 `before/after` 均不一致，且该事件尚无 `span`/`parts`（说明级），才回退使用 `anchor_text` 作为改动文本；已定位到具体片段的补入事件不采用此回退，否则「（无）→ 新增整段」会被填成「整段 → 整段」，页面无法体现补入。比较前先去除段首缩进，否则带全角空格的 anchor 会被误判为不一致。收窄时首尾标点一并修正（集合见 `src/engine/text/textunits.ts` 的 `PUNCT`），`……` 改 `···` 这类纯标点改动不会使整句被高亮。

改动文本的窗口由 `npm run engine -- trim <书名>` **仅报告、不自动改写**：它按最小差异计算改动核心，列出区间切断正文词语的条目（如 `撤夜不` 断在「不」），并打印原区间、候选词范围与整句；具体取哪几个字由人工根据句子确定，确认后加 `--apply` 落盘。结构助词（的／地／得）只标一个字，不在此列。

- 阅读页改写记录（`tags` 含「阅读页改写」）跳过，避免覆盖选区证据与撤销坐标；候选词在本段重复出现、与既有事件区间重叠或无法核对正文时也跳过，并在报告里说明原因。
- `--apply` 只更新定位字段 `anchor_text` / `start_offset` / `end_offset` / `occurrence`，不改 `before_text` / `after_text` / `reference_text` / `description` 或正文；`start_offset` / `end_offset` 属于事件 ID 身份字段，写回后需按现有流程运行 `event regen <书名>` 同步 ID。
- 分词只用于人工报告候选，不参与保存、构建或浏览器端依赖。构建不参与截断；前端「修改前后」的截断与展示派生见 [artifacts.md](artifacts.md)。

### 阅读页改写生成的行

server 模式（`npm run dev` 或 `npm run serve`）的阅读页改写（`src/engine/write/edit.ts`，写接口见 [../internals/engine.md](../internals/engine.md)）按编辑单位是「整段」或「段内选区」各生成一行事件与一行决策，口径固定：

- `before_text` 与 `reference_text` 都写编辑前的完整原文（整段或选区，按用户口径作比对原文）；`after_text` 写改写后的完整文本，纯删为空。高亮与定位仍只用最小改动核，不把整段涂亮。
- 定位：按码点去掉 `before` / `after` 的公共前后缀得到改动核，替换与补入取 `afterCore` 在新段中的区间，`anchor_text=afterCore`；纯删取删除点到句末标点（。！？…）或最多 40 码点的窗口作 `anchor_text`，`span` 为同一窗口。`occurrence` 按最终段落文本重算。
- 固定列：`action=replace`、`tags=阅读页改写`、`reference_status=editorial`、`rule_source=editorial`；`reference_source`、`reference_note`、`risk_level`、`visibility`、`target_platform`、`change_origin` 留空。
- `category` 由用户在对话框选择，`subcategory` 可空，服务端按词表与归属校验。`description` 留空时按核生成（`「beforeCore」→「afterCore」。`、`删去「…」。`、`补入「…」。`，核超过 30 码点截断加 `…`），`reason` 留空为 `本地自判`。
- 决策行：`status=approved`、`execution_status=applied`、`priority=normal`、`note=阅读页改写`，`reviewer` / `action_override` / `final_text` 空，`decided_at` / `applied_at` 写 UTC 秒级 ISO。
- 新行追加到两张表末尾（与 `event add` 一致），不改既有行的顺序与区间；正文改动后既有事件按各自 `anchor_text` 由构建重定位，`event_id` 不漂移。
- 替换记录（行动区「编辑」旧记录，或 `POST /api/write/update-event`）原地更新既有事件，不追加新行、`event_id` / `decision_id` 不变：对话框按旧记录预填「原文」「改正」与分类、说明、依据；保存时先找出这条记录在正文里的旧段（已落地取旧 `after_text`，未落地取旧 `before_text`），把旧段换成新的 `after` 后按同一改动核重算位置并更新正文，同时更新事件行的 `after_text`、定位字段、`category`、`subcategory`、`description` 与 `reason`；只改分类/说明/依据（`after` 不变）时只更新事件行、不动正文与决策。纯删记录、正文对不上、新改正与同段其他记录相交时整条拒绝。未落地记录被改成有改正时，决策行转为 `approved` / `applied`；仍为 `retain` 的旧 `action` 同步转为 `replace` 或 `insert`。
- 还原文本（阅读页纠错栏的「撤销」，或 `POST /api/write/restore-text`）会把正文按同一改动核改回，并删除这条事件行与对应决策行；删除前会核对其余事件 ID 不因 `dup_index` 前移而变化，改不回去（正文已被改动）时整条拒绝。
- 删除记录（行动区「删除」，或 `POST /api/write/delete-event`）要看这条改动在不在正文里，不能只删行：`tags` 含「阅读页改写」的行委托还原文本处理；其余行按决策的 `execution_status` 判断，`applied` / `verified` 表示替换已经落到正文，先按改动核把正文改回 `before`（同时更新 `chapters.csv` 的 `content_hash`），再删事件行与决策行；`not_applied` / `failed` / `rolled_back` 或正文已对不上时只删两行，交给重建校验把关，`unresolved` / `needs_review` / `conflicts` 任一变大即整条回滚。与撤销同口径核对其余事件 ID 不因 `dup_index` 前移而漂移。删除与其余写操作一样先记事务日志与审计 `begin`，成功补 `commit`。
- 还原区间有两种口径：阅读页改写写的是改动核起点（需减公共前后缀），历史人工台账写的多是整段 `after` 起点。还原时两种起点都试，取「正文里确实等于 `after`」的那一个，都不命中视为正文已对不上，不猜。段落里被删的若只是较早一条，同段其余事件的 `start_offset` 会随之漂移，重建会按 `anchor_text` 重新定位，不需要回写坐标。
- 写入是事务：正文只改目标段落那一行并重算该章 `content_hash`，同时快照正文、三张表与本书产物；构建失败或 `unresolved` / `needs_review` / `conflicts` 任一增加即整体回滚。事务开始前先把正文与三张台账的原字节记进 `<书目录>/.journal`，并落一条审计 `begin`；强杀留下的未完成事务在下次写入或构建时自动写回。写入期间持书级写锁，绕开界面直接跑的命令与网页写入互斥。
- patch 模式（静态站、`npm run preview`）不写服务器：页面把同段多次编辑合并成一条整段补丁（`before` 为原段、`after` 为当前整段）存在浏览器 IndexedDB，回到仓库后用 `npm run engine -- import-patch <文件> --write` 导入。删除与替换记录同样能走补丁：`kind: "delete-event"` 的条目只带书、`content_version`、`event_id` 与展示用的章节/段落/前后文字，导入时按同一套删除逻辑执行（已落地的改动先改回正文）；`kind: "update-event"` 按事件各存一条、不做合并，导入时按同一套替换记录逻辑原地更新，不改 `event_id`。文本补丁导入仍走 `writeText`，按整段生成事件与决策行，因此台账口径与「改整段」一致；补丁文件与条目版本为 2（`kind` 为 `text` / `delete-event` / `update-event`），旧版本直接拒绝；补丁的 `content_version` 不匹配或正文已变化时拒绝导入（409），不覆盖文件。

### 起点证据

### 起点证据

| 列 | 类型 | 说明 |
|---|---|---|
| `reference_text` | string | 参照本（起点）在改动点附近的原文摘录，仅在可直接比对时填写；只取足以定位的一小段，不整段照抄，首尾有省略时用「…」标出 |
| `reference_source` | string | 参照来源 ID，取值见 `book.json` 的 `reference_sources`（穷鬼 `qidian`；夜明珠 `zhuhai`（四册出版扫描）/ `zxc`（知轩藏书全本）/ `huaben`（话本转载，唯一含番外）；删字用 `local_manuscript`；无参照时留空、配 `editorial`） |
| `reference_note` | string | 不可直接比对时的说明原话，如「起点无此句」「起点此段整段不同」；能贴原文的改写 `reference_text`，这一列当前全空 |
| `reference_status` | 枚举 | **证据状态**，构建据此出标签：`matched`（有可比原文）/ `also_wrong`（参照本同错）/ `unavailable`（参照本无此文）/ `none`（没做参照）；另有 `editorial`（无参照、按编辑规范定） |

`reference_text` 与 `reference_note` 互斥：有原文就不写说明，有说明就不贴原文。

**来源登记**：`book.json` 的 `reference_sources` 一条一来源，值固定为 `{"label": 显示名, "official": 布尔}`。

- `official: true` 表示正版平台或正版出版物（穷鬼是起点，夜明珠是珠海版出版扫描）。**允许同时标多个**：一本书可能既有网文正版又有实体出版版，两条都标 `true`，各自按来源名区分，不做唯一性约束。构建把它收进 `index.json` 的 `reference_sources` 字典（事件只留 `reference_source_id`），页面查字典后在来源名旁标「正版」。
- `local_manuscript` 也是登记在册的来源，`label` 为「本地原稿」、`official` 为 `false`，仅用于纯删字的删前整句；它不是第三方版本，不参与「有来源 / 无来源」的统计。

### 规则与合规

| 列 | 类型 | 说明 |
|---|---|---|
| `rule_source` | string | 规则来源：`qidian`（按参照本改）/ `editorial`（编辑规范）/ `uncertain` |
| `risk_level` | 枚举 | `low` / `medium` / `high` / `critical`，空=非敏感 |
| `visibility` | 枚举 | `public` / `internal` / `restricted` |
| `target_platform` | string | 发布口径，如 `original` |

`risk_level` 非空即视为敏感内容事件：构建会生成合规块（`action=retain`、`approval_status=pending`），其中合规说明由本行的可见范围、发布口径、风险等级拼接生成，不复制 `description`；前端默认折叠原文。

## 三、review_decisions.csv

一行一条决策，**与事件一一对应**。11 列。

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `decision_id` | string | ✓ | 决策 ID，如 `dec_8b23627d` |
| `event_id` | string | ✓ | 对应事件，必须存在 |
| `status` | 枚举 | ✓ | `pending` 待判 / `approved` 采纳 / `rejected` 拒绝 / `needs_author` 待作者 / `false_positive` 误报 / `retained` 有意保留 |
| `action_override` | 枚举 | 可空 | 人工改写的动作，覆盖事件里的 `action` |
| `final_text` | string | 可空 | 只有人工二次改写才填；与 `after_text` 冲突时以本列为最终稿 |
| `reviewer` | string | 可空 | 审核人 |
| `decided_at` | ISO8601 | 可空 | 决策时间 |
| `note` | string | 可空 | 人工理由原话，如「按起点改」「按本地保留」 |
| `priority` | 枚举 | 可空 | `normal` / `high` |
| `execution_status` | 枚举 | ✓ | `not_applied` / `applied` / `verified` / `failed` / `rolled_back` |
| `applied_at` | ISO8601 | 可空 | 实际落地时间 |

**状态与执行必须自洽**：只有 `approved` 允许出现 `applied` / `verified` / `failed` / `rolled_back`；其余状态一律 `not_applied`。校验器按白名单卡这条。

## 四、状态机

```
事件产生 ──► pending ──┬─► approved ──► applied ──► verified
                       │        └────► failed
                       ├─► rejected / false_positive
                       ├─► needs_author
                       └─► retained
```

- 事件与决策分表：**未发现问题不代表无需处理，未作修改也不代表没有问题**。事件记录「这里有什么问题」，决策记录「最终如何处理」。
- 重新构建不会覆盖决策：决策表是人工维护的独立输入。
- 事件删除必须连带删决策，否则构建报「有决策找不到事件」。

## 五、ID 与稳定性

| 对象 | 形态 | 谁生成 | 稳定性要求 |
|---|---|---|---|
| `chapter_id` | `ch_` + 8 hex | **数据里给定**（按章标题归一化后取 sha1 前 8 位），构建只校验形态，不重算 | 修改后等同于更换章节：事件、深链、`content_hash` 全部失效 |
| `event_id` | `ev_` + 8 hex | **数据里给定**，按事件内容取哈希（见「ID 铸造规则」）；新增事件用 `event add` 或 `regen` 铸 | 决策依赖其对齐，修改后构建报「事件没有决策」+「决策找不到事件」 |
| `decision_id` | `dec_` + 8 hex | 与 `event_id` 用同一段哈希（约定，非校验） | 仅作表内主键，前端不读取 |
| `paragraph_id` | `<chapter_id>-pNNN` | **构建生成**：按正文段落顺序 `p001` 起编号 | 不写进表也能用，写了必须与章匹配，否则事件降级 `unresolved` |
| `conflict_id` | `conflict-` + 10 hex | 构建生成：同段重叠事件 `eid` 排序后哈希 | 同上 |

`chapter_no` 只用于排序，**不参与**身份计算；插章不会改写已有 `chapter_id`，但要同步更新 `content_hash` 与后续 `chapter_no`。

## 六、表级校验（`check tables`）

`node src/engine/cli/main.ts check tables` 仅检查 CSV，不检查产物：

1. `chapter_id` 唯一、`chapter_no` 1..N 连续、`volume_id` 合法、`content_hash` 是 sha256
2. `event_id` 唯一、`chapter_id` 存在、`paragraph_id` 前缀匹配
3. `category` / `subcategory` 在注册表内、`action` 在词表内、`reference_status` 在词表内
4. 偏移量是整数且 `start < end`，有偏移必须有 `anchor_text`
5. `reference_text` 与 `reference_note` 互斥
6. 决策与事件一一对应，无孤儿、无缺失
7. `status` / `execution_status` 在词表内，且符合状态×执行白名单
8. 非 `approved` 不得有 `final_text`

`content_hash` 与正文是否一致由 `build` 校验（`check tables` 仅校验形态）。
