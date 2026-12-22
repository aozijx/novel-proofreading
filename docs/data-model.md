# 数据模型

校对数据只有四份输入加一份配置，全部在书目录 `穷鬼的上下两千年/` 下：

```
《穷鬼的上下两千年》非玩家角色.txt   # 正文，构建时的唯一文本依据
book.json                            # 书目配置：slug、卷模式、封面、四份输入路径
ledger/chapters.csv                  # 章节索引（台账的目录页）
ledger/events.csv                    # 校对事件（核心表）
review/review_decisions.csv          # 人工决策
```

`dist/` 是构建产物（默认输出，`web/` 只是站点源码），不入库、不手改。**CSV 是唯一权威**，任何修改都改表、然后重跑构建。

上面五份以外都不进构建。`ledger/` 放的是校对台账——章节索引加逐条事件账，不是「原始数据」，所以不叫 `source`。`reference/` 是外部引入的参照本（别的平台/版本的书，一版本一子目录，只读、可删可重建），名字与 `reference_sources` 的键、事件的 `reference_source_id` 对得上；它和 `ledger/` 不是同类，别混。

---

## 一、chapters.csv

一行一章，顺序即正文顺序。5 列。

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `chapter_id` | string | ✓ | 章节稳定 ID，形如 `ch_e5d3aa0e`（`ch_` + 8 位十六进制）。改标题、挪位置都不许改这个值 |
| `volume_id` | string | ✓ | 所属卷，`vol01`…`vol05`。卷标题由正文里的 `第X卷　卷名` 行决定，不写在这里 |
| `chapter_no` | int | ✓ | 正文里的章序，从 1 连续到 N，对应正文第 N 个章标题。**不是标题里的数字**：本书第八十四章有旧稿与重写两篇，所以从那里起 `chapter_no` 恒比标题号大 1（标题「第一百一十五章」是 `chapter_no=116`）。对读者说章号时用 `title`，别用这个数 |
| `title` | string | ✓ | 章节标题，必须与正文里的章标题行逐字相同；标题里的数字才是书里的章号，允许重号 |
| `content_hash` | string | ✓ | sha256(章节所有段落按 `\n` 拼接)，用来判断正文有没有被改过 |

约束：`chapter_id` 全书唯一；`chapter_no` 不允许断号或重号；`content_hash` 对不上，构建直接中止（说明正文改了但表没更新）。

## 二、events.csv

一行一条校对事件：一个位置、一种问题、一个建议动作。24 列。

### 身份与位置

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `event_id` | string | ✓ | 事件 ID，如 `ev_b1e83b1d`。**决策表靠它对齐**；由 `engine/cli.py event` 按内容确定性铸出，规则见下节 |

### ID 铸造规则

一个函数算全部，`python3 engine/cli.py event id|add|regen` 是唯一入口，手写 ID 一律视为错。

| ID | 规则 |
|---|---|
| `chapter_id` | `ch_` + 8 位小写十六进制。建表时一次性铸，**不可重算、不可重铸**：正文改动只更新 `content_hash`，ID 沿用 |
| `paragraph_id` | `chapter_id` + `-p` + 3 位段序（`-p001` 起），按正文行序现算 |
| `event_id` | `ev_` + `sha256(规范化 JSON{chapter_id, paragraph_id, start_offset, end_offset, before_text, after_text, subcategory, dup_index})` 前 8 位 |
| `decision_id` | `dec_` + 同一条 `event_id` 的后 8 位（一事件一决策，固定推导） |
| `compare_id` | 构建期派生，不落 CSV：`cmp-` + `sha256({eid, base, reference, reference_source_id})` 前 12 位 |

`dup_index` 是「同一份 payload 在表里第几次出现」（0 起，按行序现数），只用来分开同章两处「同一段 → 断为两段」这种字段全同的版式事件；不写进 CSV。

因此：**位置和改动不变 → ID 不变；改描述措辞 → ID 不变**；只有新增或删除一份完全相同的 payload，才会让排在它后面的兄弟行 `dup_index` 挪位。整表重铸用 `regen`（先干跑，确认「ID 变化」与「去重后条数」相等再加 `--apply`），两表同时改写，幂等——再跑一次应当报 0 条变化。

| `chapter_id` | string | 可空 | 所属章节；空表示全书级规则（跨章、不挂具体段落），构建时进 `unassigned_events` |
| `paragraph_id` | string | 可空 | 段落 ID，形如 `ch_e5d3aa0e-p001`，必须以前面的 `chapter_id` 开头 |
| `parts` | 数组 | 可空 | 跨段改动：`[{pid, span}]`，按正文顺序**每段一条、段落编号递增**（`⏎` 本意是相邻段，能连号就优先连号；补入的内容偶尔分散在章首与中段两三处，这时允许跳段，但每段都必须在章内唯一命中）。`change` 文本按 `⏎` 切段的第 i 段对 `parts[i]`；单段事件不写这一项，`start_offset`/`end_offset` 与 `parts[0]` 保持一致 |
| `anchor_text` | string | 可空 | 定位片段：**应当与正文 `text[start_offset:end_offset]` 逐字相同**；对不上时构建先试唯一重定位（这一段里只出现一次，或 `occurrence` 能消歧），仍定不下来才降级为待确认 |
| `start_offset` | int | 可空 | 片段起点，单位是 Unicode 码点（不是字节，也不是 UTF-16） |
| `end_offset` | int | 可空 | 片段终点，半开区间 `[start, end)` |
| `occurrence` | int | 可空 | 该片段在段落里第几次出现（1 起）。构建照抄，`cli.py check products` 用正文数一遍，不一致就报错 |

`start_offset` 与 `end_offset` 必须同时有或同时空。有偏移就必须有 `anchor_text`。

**只写章、不写段落只适用于版式类改动**（补空行、分场符、卷章标题）。正文里改的字若能在标注章的段落里唯一找到，构建会直接报错并指出是第几段、哪个 `pid`——「这条找得到却标成 chapter_only」是最容易漏的一类，不能靠人眼扫。

跨段事件的写法：`before_text`/`after_text` 里用 `⏎` 分段（如 `亭旁的泉水淌着……⏎光穿过树叶……`），构建时逐段在标注章内检索，**每段各命中一次、段落编号递增**才认（有多条递增链时只认全连号的那一条）；一旦某段找不到或找不到唯一落点，整条退回 `chapter_only`，不猜也不跨章搜。

`span` 只框住改动本身，不附带句末标点：标点不是改动时，片段止于句末标点之前即可，两侧对齐的标点不参与比对；只有标点本身是改动（增删、半角改全角、断句）时，才把那个标点纳入 `span` 与 `anchor_text`。

没有区间的事件分三种状态：**按章级记录**（挂在章上、`chapter_only`，版式类改动与章题更正都走这里）、**作者改稿**（`revised`，改前旧句已被作者改稿覆盖，如第 84 章重写后那一篇，前端写明「无区间可定位」）、**全书级规则**（无 `chapter_id`，`unassigned`，进 `index.unassigned_events`，前端不画高亮）。

### 分类

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `category` | 枚举 | ✓ | 一级分类码，见 `engine/category_map.json` 的 `labels.primary`（9 个） |
| `subcategory` | 枚举 | 可空 | 二级分类码，见 `labels.secondary`（85 个）；其一级归属由 `secondary_parent` 唯一指定 |
| `tags` | string | 可空 | 细粒度标签，多个用 `;` 分隔，自由扩展，不需要改词表 |
| `action` | 枚举 | ✓ | 建议动作：`replace` / `delete` / `insert` / `retain` |

分类码是**数据**，不是代码分支：新增二级类型时，在 `category_map.json` 的 `labels.secondary` 登记中文名、在 `secondary_parent` 写明它归属哪个一级分类，转换程序不动。

当前词表（`engine/category_map.json`，`version: 3`）：9 个一级分类定稿，每个二级分类只归属一个一级分类；`category` 与 `secondary_parent` 不一致时，`check tables` 会报错。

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

`tags` 不进词表，任意字符串都能存，用来做临时细分；现有取值只七种（`无起点原文`、`起点同错`、`起点差异`、`作者改写`、`保留`、`敏感保留`、`作者的话`），新增不必改词表。

二级归属只有一条：在 `events.csv` 里写二级码时，`category` 必须与它的归属一致；`check tables` 会先自检词表（二级都有归属、归属都在一级词表、归属表没有多余码），再逐行核对事件。

### 文本

| 列 | 类型 | 说明 |
|---|---|---|
| `before_text` | string | 改前原文，取**最小可读单位**（见下）；`retain`/说明级可空 |
| `after_text` | string | 建议改后的文本，口径同 `before_text`；`retain` 时可空 |
| `description` | string | 审阅说明（人写的话） |
| `reason` | string | 判断依据（为什么这么改） |
| `change_origin` | 枚举，可空 | 改动来源：空＝本次校对（`proofread`）；`author_revision`＝作者后来的改稿，改前文本只存在于旧稿，构建把这类无区间事件记成 `location.status=revised` |

纯删字（`action=replace` 且 `after` 为空）另记 `location.deletion = {at, text}`：被删的字在正文里已经不存在，`at` 是删除点，前端在那里落一个空格子，让 diff 有背景可染；保留类（`action=retain`）不记，因为它没删任何东西。

没有第三方来源的删字，**删之前那句本地原文写在 `events.csv` 的 `reference_text` 里**，配 `reference_source=local_manuscript`、`reference_status=editorial`，页面标题显示「删前整句（本地还原）」，不会冒充足本。这句是编辑判断，构建不还原、不补字：CSV 里空着，页面就只显示被删的字和空格子。

纯漏字 / 纯删字这种只有一侧有字的改动，前后各留三个字做锚（`给顾楠过一个` / `给顾楠立过一个`），否则另一侧为空、页面上就没有 diff 可看；区间与 `anchor_text` 跟着窗口一起改。

`span` 只框改动本身，不框整段短语：CSV 里的区间是当初定位用的短语范围，构建时会按 `before/after` 收窄到真正改动的字（纯删 / 纯补收到 1 个字），避免正文高亮跨过没动的标点；收窄后按新片段重算 `occurrence`。保留类（`action=retain`）没有改动可框，不收窄：`span` 停在 CSV 给的短语上，否则整句会被缩成一个字，页面上高亮到一个不相干的字。`anchor_text` 仍保留原短语。

`before_text` 与 `anchor_text` 是两种东西：前者是给人看的改前原文（可能带「…」截断），后者是机器定位用的精确片段。构建时若 `anchor_text` 与 `before/after` 都对不上、且这条事件还没有 `span`/`parts`（说明级），才退回用 `anchor_text` 当改动文本；已经定位到具体片段的补入事件不这么兜底，否则「（无）→ 新增整段」会被填成「整段 → 整段」，页面上就看不出是补进去的。比较前先去掉段首缩进，否则带全角空格的 anchor 会被误判成对不上。收窄时首尾标点一并修掉（集合见 `engine/lib/textunits.py` 的 `PUNCT`），`……` 改 `···` 这类纯标点改动不会把句子一起涂上。

#### 改前/改后的书写口径：只留改动

整段正文已经在「正文上下文」里原样展示，`before_text` / `after_text` 不再负责把话说通，只负责指出改了什么：

1. **只有改动本身**（默认，`--units min`）：`响` → `晌`、`望` → `往`、`入过` → `如果`。纯删字只有 `before_text`（如 `走了`），纯补入只有 `after_text`。
2. **不重复正文**：不再为「读得通」加前后文；读者靠下方高亮的正文上下文理解。
3. **纯删字只留被删的字**：正文里已经没有被删的字，按三级来源取——① `reference_text`（起点同错）与 `span` 做块级比对；② 审阅说明里「」括出来的那段（`「走了」是衍文` → `走了`）；③ 都不成立才退回 `span` 原文。取到字时 `before_text` 只放被删的字、`after_text` 为空，前端「修改后」显示「（删除）」并注明改前文字的来源。
4. **保留 / 说明级 / 无 span**：本来就没有两侧可 diff，窗口取所在句子，`after_text` 留空。
5. **段首缩进不带进片段**，两端也不带上一句的收尾标记；引号内的字不从中间断开（只对 `clause` / `sentence` 档有效）。

改动文本由 `python3 engine/cli.py trim <书目录>` **只报告、不代改**：它按最小差异算改动核，列出区间切断正文里的词的条目（`撤夜不` 断在「不」），连整句一起打印；取哪几个字由人看句子定，确认后加 `--apply` 落盘。成分助词（的／地／得）只标一个字，不在此列。构建不参与截断。

### 起点证据

| 列 | 类型 | 说明 |
|---|---|---|
| `reference_text` | string | 参照本（起点）在改动点附近的原文摘录，仅当可直接比对时填写；只取够定位的一小段，不整段照抄，首尾有省略时用「…」标出 |
| `reference_source` | string | 参照来源 ID，取值见 `book.json` 的 `reference_sources`（穷鬼 `qidian`；夜明珠 `zhuhai`（四册出版扫描）/ `zxc`（知轩藏书全本）/ `huaben`（话本转载，唯一含番外）；删字用 `local_manuscript`；无参照时留空、配 `editorial`） |
| `reference_note` | string | 不可直接比对时的说明原话，如「起点无此句」「起点此段整段不同」；能贴原文的改写 `reference_text`，这一列当前全空 |
| `reference_status` | 枚举 | **证据状态**，构建据此出标签：`matched`（有可比原文）/ `also_wrong`（参照本同错）/ `unavailable`（参照本无此文）/ `none`（没做参照） |

`reference_text` 与 `reference_note` 互斥：有原文就不写说明，有说明就不贴原文。

**来源登记**：`book.json` 的 `reference_sources` 一条一来源，值固定为 `{"label": 显示名, "official": 布尔}`。

- `official: true` 表示正版平台或正版出版物（穷鬼是起点，夜明珠是珠海版出版扫描）。**允许同时标多个**：一本书可能既有网文正版又有实体出版版，两条都标 `true`，各自按来源名区分，不做唯一性约束。构建把它写进事件与对照的 `reference_official`，页面在来源名旁标「正版」。
- `local_manuscript` 也是登记在册的来源，`label` 是「本地原稿」、`official` 为 `false`，只给纯删字的删前整句用——它不是第三方版本，不参与「有来源 / 无来源」的统计。

### 规则与合规

| 列 | 类型 | 说明 |
|---|---|---|
| `rule_source` | string | 规则来源：`qidian`（按参照本改）/ `editorial`（编辑规范）/ `uncertain` |
| `risk_level` | 枚举 | `low` / `medium` / `high` / `critical`，空=非敏感 |
| `visibility` | 枚举 | `public` / `internal` / `restricted` |
| `target_platform` | string | 发布口径，如 `original` |

`risk_level` 非空即视为敏感内容事件：构建会生成合规块（`action=retain`、`approval_status=pending`），其中合规说明由本行的可见范围、发布口径、风险等级拼出，不抄 `description`；前端默认折叠原文。

## 三、review_decisions.csv

一行一条决策，**与事件一一对应**（756 事件 = 756 决策）。11 列。

| 列 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `decision_id` | string | ✓ | 决策 ID，如 `dec_8b23627d` |
| `event_id` | string | ✓ | 对应事件，必须存在 |
| `status` | 枚举 | ✓ | `pending` 待判 / `approved` 采纳 / `rejected` 拒绝 / `needs_author` 待作者 / `false_positive` 误报 / `retained` 有意保留 |
| `action_override` | 枚举 | 可空 | 人工改写的动作，覆盖事件里的 `action` |
| `final_text` | string | 可空 | 只有人工二次改写才填；与 `after_text` 冲突时以本列为最终稿 |
| `reviewer` | string | 可空 | 审核人 |
| `decided_at` | ISO8601 | 可空 | 决策时间 |
| `note` | string | 可空 | 人工理由原话，如「已按起点改」「未改；改法需定，不猜」 |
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

- 事件与决策分表：**没问题不代表不用改，不改也不代表没问题**。事件记录「这里有什么问题」，决策记录「最后怎么处理」。
- 重新构建不会覆盖决策：决策表是人工维护的独立输入。
- 事件删除必须连带删决策，否则构建报「有决策找不到事件」。

## 五、ID 与稳定性

| 对象 | 形态 | 谁生成 | 稳定性要求 |
|---|---|---|---|
| `chapter_id` | `ch_` + 8 hex | **数据里给定**（迁移时按章标题归一化后取 sha1 前 8 位），构建只校验形态，不重算 | 改了等于换章：事件、深链、`content_hash` 全部对不上 |
| `event_id` | `ev_` + 8 hex | **数据里给定**，迁移时按事件内容取哈希；新增事件自己给一个不重复的 | 决策靠它对齐，改了构建报「事件没有决策」+「决策找不到事件」 |
| `decision_id` | `dec_` + 8 hex | 与 `event_id` 用同一段哈希（约定，非校验） | 只作表内主键，前端不读 |
| `paragraph_id` | `<chapter_id>-pNNN` | **构建生成**：按正文段落顺序 `p001` 起编号 | 不写进表也能用，写了必须与章匹配，否则事件降级 `unresolved` |
| `compare_id` | `cmp-` + 12 hex | 构建生成：`eid`＋本地原文＋参照原文＋来源的 sha256 前 12 位 | 源不变则不变 |
| `conflict_id` | `conflict-` + 10 hex | 构建生成：同段重叠事件 `eid` 排序后哈希 | 同上 |

`chapter_no` 只用于排序，**不参与**身份计算；插章不会改写已有 `chapter_id`，但要同步更新 `content_hash` 与后续 `chapter_no`。

## 六、一表能过、一表不能过的校验

`python3 engine/cli.py check tables` 检查（只看 CSV，不看产物）：

1. `chapter_id` 唯一、`chapter_no` 1..N 连续、`volume_id` 合法、`content_hash` 是 sha256
2. `event_id` 唯一、`chapter_id` 存在、`paragraph_id` 前缀匹配
3. `category` / `subcategory` 在注册表内、`action` 在词表内、`reference_status` 在词表内
4. 偏移量是整数且 `start < end`，有偏移必须有 `anchor_text`
5. `reference_text` 与 `reference_note` 互斥
6. 决策与事件一一对应，无孤儿、无缺失
7. `status` / `execution_status` 在词表内，且符合状态×执行白名单
8. 非 `approved` 不得有 `final_text`

---

## 七、CSV 书写约定

校验器管「结构对不对」，下面这些管「看起来像不像同一份表」。手改、脚本改都照这个来，`engine/cli.py check hygiene` 会兜住编码与换行。

**文件层**

- 编码 `utf-8-sig`，换行 `\n`（`csv.DictWriter(..., lineterminator="\n")`），不带 BOM 之外的任何头尾字节
- 列顺序固定，写表一律先写 `.tmp`、断言行数、再 `shutil.move`，避免中途抛错留下半张表
- 文本字段只去首尾 ASCII 空白，**不动 `\u3000`**：段首全角缩进是正文的一部分，偏移量按它算

**引用与标点**

- 引号统一用 `「」`，不出现 `『』`
- 并列两个写法用 `／`（全角），不用半角 `/`；英文括号一律换全角 `（）`
- 不叠标点：`。；`、`；。`、`；；` 收成一个 `；`
- `description` 是一句完整的话，句末带 `。`；以 `」` 或 `）` 收尾的不再补句号

**词表**

- `tags` 是可选项集合，用 ASCII `;` 分隔、去重、按「事实标签在前、处理标签在后」排：`无起点原文`、`起点同错`、`起点差异`、`作者改写`、`作者的话`、`保留`、`敏感保留`
- `description` 只答「改了什么」：`半响→半晌：「响」是「晌」的形近误写。`、`「在」是「再」的误写。`、`状语用「地」。`、`定语用「的」。`、`删去衍字「的」。`、`脱「十」，补入。`；整句改写写实际动作（`移至「军阵」之前`、`补脱字「的」，并补问号断句`）
- `reason` 只答「凭什么」，取值由**文本事实**决定，不能拿 `reference_status` 反推（有原文可比 ≠ 本地就照起点改）：
  - `reference_text` 为空 → 无原文可对：`subscription` 类写 `订阅区无起点原文，按文意改`（`retain` 写 `起点无原文可对，本地保留`），`none` 写 `本地自判`
  - `anchor_text`（正文现状）出现在 `reference_text` 里 → 起点与本地同一写法：`replace` 写 `按起点改`，`retain` 写 `与起点一致，保留`
  - `before_text`（改前）出现在 `reference_text` 里 → 起点仍是旧写法：起点也错写 `起点同错，硬错亦改`，否则写 `本地自判`
  - 两者都不出现 → 整句改写：`retain` 写 `起点此处删改，本地完整，按本地保留`，`replace` 写 `本地自判`
- 某条另有具体依据时（如「作者全篇用医生」「起点自己也错 4 处」）直接写在这列，不写进 `description`
- 两列不重复：同一句话不既进 `description` 又进 `reason`；`description` 结尾不挂「起点同错」「第154章后无起点原文可对」这类依据短语，这些归 `reason`
- `review_decisions.note` 只用四句：`按起点改`、`按起点补`、`按本地保留`、`硬错自改，起点同错亦改`；「按本地改」类只在本地与起点两误时才写，并补一句依据

**编号与顺序**

- 表内按 `chapter_no` → `paragraph_id` → `start_offset` 升序排，同段再按 `event_id`；归不到章的老残迹置末
- 新增事件插到对应章的位置，不追加到表尾；重排不影响任何 `id`
- `event_id` / `decision_id` 一旦进表不再改；删事件连带删决策
