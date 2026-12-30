# 校对与入账流程

按修改对象分为以下固定流程。通用校对体例与判断见 [editorial.md](editorial.md)，命名、编码与提交规则见 [conventions.md](conventions.md)。每条流程均以 `npm run check` 通过收尾，随后按需提交。

## 1. 仅修改表内文字或决策

适用场景：修改 `description`、`reason`、`tags`、`note`，修改 `status`、`priority`，增删标签。此流程不修改 `subcategory`，也不修改正文。

```bash
node src/engine/cli/main.ts check pre
node src/engine/cli/main.ts build <书名>  # 只重建本书数据；全量用 npm run build:data
npm run check
```

修改 `description`、`reason`、`tags`、`note` 不影响 `event_id`，因为 ID 仅由位置、改动文本与 `subcategory` 决定。

## 2. 修改分类归属（`subcategory` / `category`）

`subcategory` 参与 `event_id` 的哈希计算，修改后必须整表重铸：

```bash
npm run engine -- event regen <书名>           # 干跑：输出「ID 变化 N 条 / 去重后 M 个」
npm run engine -- event regen <书名> --apply   # N 与 M 相等且无碰撞时落盘
node src/engine/cli/main.ts build <书名>
npm run check
```

要点：

- `category` 必须与 `src/engine/ledger/category_map.json` 的 `secondary_parent` 一致，`check tables` 会校验此项。
- `regen` 同时改写 `events.csv` 与 `review_decisions.csv`，`decision_id` 随 `event_id` 变化，操作幂等。
- 同一份 payload 存在兄弟行（同章、同段、同改动）时，`dup_index` 随行序变化，可能产生额外的 ID 变化，属于正常现象。
- 仅修改 `description` 的前缀无需修改 `subcategory`；前缀仅供阅读，归属以 `subcategory` 为准。

## 3. 修改正文（含核对表入账）

正文是构建的唯一文本依据。修改一个字需要同步三项：`content_hash`、相关事件的 `span` 与 `anchor_text`、事件与决策行。

**顺序：**

1. **修改正文 txt**（`《书名》作者.txt`）。只修改目标位置。
2. **重算受影响章节的 `content_hash`** 并写回 `ledger/chapters.csv`。正文修改后若表未更新，构建会报 `content_hash 与正文不一致`：

   ```bash
   node --input-type=module <<'EOF'
   import { readJson, chapterHash } from './src/engine/io/json.ts';
   import { readCsvFields, writeCsv } from './src/engine/io/csv.ts';
   import { readTextStripBom } from './src/engine/io/fs.ts';
   import { parseMainText } from './src/engine/text/parse.ts';

   const bookDir = '<书名>';
   const book = readJson(`${bookDir}/book.json`);
   const text = readTextStripBom(`${bookDir}/${book.sources.main_text}`);
   const path = `${bookDir}/${book.sources.chapters_csv}`;
   const table = readCsvFields(path);
   const { chapters } = parseMainText(book, text);
   if (table.rows.length !== chapters.length) throw new Error('章节数与表不一致');
   for (let index = 0; index < chapters.length; index += 1) {
     table.rows[index].values.content_hash = chapterHash(chapters[index]);
   }
   writeCsv(path, table.fields, table.rows.map((row) => row.values));
   EOF
   ```

3. **添加事件与决策**。新事件的 `start_offset`、`end_offset`、`anchor_text` 按**修改后**正文计算，`anchor_text` 须与正文 `text[start:end]` 逐字相同；`occurrence` 为该片段在段落中第几次出现（从 1 起）。以下两种方式任选其一：
   - `npm run engine -- event add <书名> --json '{...}' --apply`（自动铸造 ID 并追加决策行）；
   - 直接向两张表各追加一行，再执行 `event regen <书名> --apply` 铸造 ID；干跑时须确认已有事件的 ID 没有漂移。
4. **核对表记录**：若该条来自 `review/<书名>_错字核对.csv` 等核对表，入账后从核对表中删除对应行（核对表不纳入版本控制）。
5. 重建与校验：

   ```bash
   node src/engine/cli/main.ts check pre
   node src/engine/cli/main.ts build <书名>
   npm run check
   ```

**注意事项：**

- 修改正文后，已有事件的偏移会整体位移。构建会先尝试「唯一重定位」（`anchor_text` 在段落中只出现一次时自动迁移），不唯一时使用 `occurrence` 消歧，仍无法确定时才降级为 `unresolved`。修改完成后运行 `check products`，确认 `unresolved` 数量未增加。
- 纯删字、纯补入、跨段改动的写法见 [../reference/data-model.md](../reference/data-model.md) 与 [../reference/csv-conventions.md](../reference/csv-conventions.md)。
- 事件与决策必须成对增删；删除事件时未删除对应决策，构建会报「有决策找不到事件」。

## 4. 阅读页改写（本地 dev 直接写）

适用场景：在本地 `npm run dev` 的阅读页读到一处要改的文字，就地改写。它走的是和上面第 3 节同一套写入，只是由页面代为完成：正文只改目标段落那一行、重算该章 `content_hash`、向 `events.csv` 与 `review_decisions.csv` 各追加一行、重建本书数据并刷新页面。

```bash
npm run build:data   # 前置：当前产物必须是最新构建，否则页面改写会被拒
npm run dev          # 页面打开后选中段落或段内文字
```

**步骤：**

1. 选中段内的一段文字，出现「改写选区」与「编辑整段」两个入口；点进段落（只有光标、没有选中）不显示入口，跨段、空选区、被敏感占位遮住的段落同样不提供入口。
2. 在对话框里选一级分类（二级可选），按需填说明与依据，确认「改写后（after）」后点「保存并写入」。写入期间按钮显示「正在写入并重建…」。
3. 成功后对话框关闭、页面静默重载当前章节；新正文与该事件的高亮立即可见，审阅视图的「原文与改写后」用 `reference_text` 与 `after_text` 展示。

**收尾检查：**

```bash
node src/engine/cli/main.ts check all
node src/engine/cli/baseline.ts verify   # 数据已变，基线通常需要重新 capture
```

- 新行追加在两张表末尾、`tags=阅读页改写`、决策 `note=阅读页改写`，口径见 [../reference/data-model.md](../reference/data-model.md) 的「阅读页改写生成的行」。
- 写入是事务：正文、三张表与本书产物同时快照，构建失败或 `unresolved` / `needs_review` / `conflicts` 任一增加就整体回滚，文件保持原样。
- 不需要的改写用阅读页纠错栏的「撤销改写」按钮撤回（正文还原、当时追加的事件与决策行删除并重建）；也可以用 git 还原（`git checkout -- <书名>/` 并重建），页面没有别的撤销入口。
- 静态站与 `npm run preview` 没有编辑入口，改表仍走第 1–3 节的手工流程；补丁导出/导入尚未实现。

## 5. 删除或回退一条事件

- 删除事件时，同时删除 `review_decisions.csv` 中对应的行。
- 删除行不影响其他事件的 ID；若删除的是「同一 payload 的兄弟行」，后续兄弟行的 `dup_index` 会前移，须先用 `event regen` 干跑确认，再执行 `--apply`。
- 若需保留记录但撤销改动：将决策的 `status` 改为 `rejected` 或 `retained`，`execution_status` 必须为 `not_applied`（仅 `approved` 允许 `applied`），同时还原正文中对应内容，并重算该章 `content_hash`。

## 6. 提交

- 一次提交只包含相关文件：正文、`chapters.csv`、`events.csv`、`review_decisions.csv`；核对表等未跟踪文件不得 `git add`。
- 提交信息写明书名、轮次与处数（如「<书名>：错字核对表确认修改条目入账（4 处），正文同步」）。
- 提交前 `npm run check` 须全部通过；`check hygiene` 已包含在其中。

完整规则见 [conventions.md](conventions.md) 的「提交与检查」。

## 7. 发布

```bash
npm run build      # 类型检查 → 前端 → 数据
npm run check      # 类型检查 + 测试 + 三表 + 正文编码 + 产物校验
npm run preview    # 本地预览
```

推送到 `master` 后，GitHub Actions 会执行 `npm run build`、`npm run check` 并部署 Pages。部署配置见 [deploy.md](deploy.md)。
