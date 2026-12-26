# 校对与入账流程

按修改对象分为以下固定流程。每条流程均以 `check all` 全部通过收尾，随后按需提交。

## 1. 仅修改表内文字或决策

适用场景：修改 `description`、`reason`、`tags`、`note`，修改 `status`、`priority`，增删标签。此流程不修改 `subcategory`，也不修改正文。

```bash
python3 engine/cli.py check pre
python3 engine/cli.py build 夜明珠        # 或留空重建全部
python3 engine/cli.py check all
```

修改 `description`、`reason`、`tags`、`note` 不影响 `event_id`，因为 ID 仅由位置、改动文本与 `subcategory` 决定。

## 2. 修改分类归属（`subcategory` / `category`）

`subcategory` 参与 `event_id` 的哈希计算，修改后必须整表重铸：

```bash
python3 engine/cli.py event regen 夜明珠           # 干跑：输出「ID 变化 N 条 / 去重后 M 个」
python3 engine/cli.py event regen 夜明珠 --apply   # N 与 M 相等且无碰撞时落盘
python3 engine/cli.py build 夜明珠
python3 engine/cli.py check all
```

要点：

- `category` 必须与 `engine/category_map.json` 的 `secondary_parent` 一致，`check tables` 会校验此项。
- `regen` 同时改写 `events.csv` 与 `review_decisions.csv`，`decision_id` 随 `event_id` 变化，操作幂等。
- 同一份 payload 存在兄弟行（同章、同段、同改动）时，`dup_index` 随行序变化，可能产生额外的 ID 变化，属于正常现象。
- 仅修改 `description` 的前缀无需修改 `subcategory`；前缀仅供阅读，归属以 `subcategory` 为准。

## 3. 修改正文（含核对表入账）

正文是构建的唯一文本依据。修改一个字需要同步三项：`content_hash`、相关事件的 `span` 与 `anchor_text`、事件与决策行。

**顺序：**

1. **修改正文 txt**（`《书名》作者.txt`）。只修改目标位置，保持 LF、UTF-8 无 BOM。
2. **重算受影响章节的 `content_hash`** 并写回 `ledger/chapters.csv`。正文修改后若表未更新，构建会报 `content_hash 与正文不一致`：

   ```python
   import sys; sys.path.insert(0, '.')
   from pathlib import Path
   from engine.lib.io import read_json, chapter_hash, read_csv_fields, write_csv
   from engine.lib.text import parse_main_text

   book_dir = Path('夜明珠')
   book = read_json(book_dir / 'book.json')
   text = (book_dir / book['sources']['main_text']).read_bytes().decode('utf-8-sig')
   path = book_dir / book['sources']['chapters_csv']
   fields, rows = read_csv_fields(path)
   _, chapters = parse_main_text(book, text)
   assert len(rows) == len(chapters)
   for row, ch in zip(rows, chapters):
       row['content_hash'] = chapter_hash(ch)
   write_csv(path, fields, rows)
   ```

3. **添加事件与决策**。新事件的 `start_offset`、`end_offset`、`anchor_text` 按**修改后**正文计算，`anchor_text` 须与正文 `text[start:end]` 逐字相同；`occurrence` 为该片段在段落中第几次出现（从 1 起）。以下两种方式任选其一：
   - `python3 engine/cli.py event add 夜明珠 --json '{...}' --apply`（自动铸造 ID 并追加决策行）；
   - 直接向两张表各追加一行，再执行 `event regen 夜明珠 --apply` 铸造 ID；干跑时须确认已有事件的 ID 没有漂移。
4. **核对表记录**：若该条来自 `review/夜明珠_错字核对.csv` 等核对表，入账后从核对表中删除对应行（核对表不纳入版本控制）。
5. 重建与校验：

   ```bash
   python3 engine/cli.py check pre
   python3 engine/cli.py build 夜明珠
   python3 engine/cli.py check all
   ```

**注意事项：**

- 修改正文后，已有事件的偏移会整体位移。构建会先尝试「唯一重定位」（`anchor_text` 在段落中只出现一次时自动迁移），不唯一时使用 `occurrence` 消歧，仍无法确定时才降级为 `unresolved`。修改完成后运行 `check products`，确认 `unresolved` 数量未增加。
- 纯删字、纯补入、跨段改动的写法见 [../reference/data-model.md](../reference/data-model.md) 与 [../reference/csv-conventions.md](../reference/csv-conventions.md)。
- 事件与决策必须成对增删；删除事件时未删除对应决策，构建会报「有决策找不到事件」。

## 4. 删除或回退一条事件

- 删除事件时，同时删除 `review_decisions.csv` 中对应的行。
- 删除行不影响其他事件的 ID；若删除的是「同一 payload 的兄弟行」，后续兄弟行的 `dup_index` 会前移，须先用 `event regen` 干跑确认，再执行 `--apply`。
- 若需保留记录但撤销改动：将决策的 `status` 改为 `rejected` 或 `retained`，`execution_status` 必须为 `not_applied`（仅 `approved` 允许 `applied`），同时还原正文中对应内容，并重算该章 `content_hash`。

## 5. 提交

- 一次提交只包含相关文件：正文、`chapters.csv`、`events.csv`、`review_decisions.csv`；核对表等未跟踪文件不得 `git add`。
- 提交信息写明书名、轮次与处数（如「夜明珠：错字核对表确认修改条目入账（4 处），正文同步」）。
- 提交前 `python3 engine/cli.py check all` 须全部通过；`check hygiene` 已包含在其中。

## 6. 发布

```bash
python3 engine/cli.py build --out dist
python3 engine/cli.py check all --out dist
python3 -m http.server --directory dist 8000    # 本地预览：http://localhost:8000/
```

推送到 `master` 后，GitHub Actions（`.github/workflows/`）会执行 `build --out dist`、`check all --out dist` 并部署 Pages。部署侧的 gzip / Brotli 配置见根 [README.md](../../README.md) 的「数据与产物」。
