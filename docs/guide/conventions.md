# 仓库与协作约定

通用规则集中在本文件与同层文档；根 [README.md](../../README.md) 只做入口。只对某一本书成立的判断（人名红线、异文与重号、屏蔽段、参照本边界、补录明细、校对进度）写在该书目录的 `README.md`；该书参照本的登记与用法写在该书 `reference/README.md`。

## 通用与单书的分工

判断标准只有一条：**换个书名也照样成立的话写进 `docs/`；只对某一本书成立的话写进那本书的 README。** 单书 README 不重复通用规则，只写本书特有的事，并链接到本目录。

## 目录与命名

- 一本书一个目录，目录名即书名；目录内固定为正文 txt、`book.json`、`ledger/`、`review/`、`reference/` 与 `README.md`。
- **文件名、目录名一律英文**，只有书名与正文文件保留中文：`<书名>/`、`《书名》作者.txt`。新增脚本、表格、说明照此办，不写 `抓起点.py`、`_目录.csv` 这类名字。
- **`ledger/` 与 `reference/` 不是一回事**：`ledger/` 是这本书自己的校对台账——章节索引加逐条事件账，构建输入，会被校验并进 web 数据；`reference/` 是从外面引进来的参照本（别的平台、别的版本的书，只读、不参与构建、不随书分发，随时可删可重建）。叫 `ledger` 而不是 `source`，是因为里面装的不是「原始数据」，而是校对过程中一笔笔记下来的账。
- `reference/` 下一版本一子目录，目录名用该版本的标识（`qidian`、`zhuhai`、`zxc`、`huaben`），与 `book.json` 的 `reference_sources` 键、事件里的 `reference_source` 同名——看目录名就知道比对的是哪个版本。不写「原文」「底本」这类修饰，也不把多个版本塞进同一目录；参照本正文全在项目外时，只在本书 `reference/README.md` 表里登记，不建空目录。

## 编码与换行（硬规矩）

| 项目 | 规定 | 原因 |
|---|---|---|
| 编码 | UTF-8 无 BOM；`*.csv` 带 BOM | GBK 换设备就乱码；BOM 会让某些阅读器首行多一个字符，章号正则匹配不上 |
| 换行 | 全仓库 LF（Windows 批处理 `.bat`/`.cmd` 例外，保留 CRLF） | CRLF 会让 git 把行尾当内容，改一句报成整段重写；脚本也得额外剥 `\r` |
| 段首 | 两个全角空格 `　　`，章标题不缩进 | 阅读器的缩进靠它，混半角空格会时宽时窄 |
| 空行 | 只在章标题前留一个 | 段间空行会让朗读与 diff 都变碎 |

`.gitattributes` 管换行，`.editorconfig` 管编码与缩进，编辑器保存时自动照做；CSV 的 BOM 由 CSV 读写层保证（`src/engine/io/csv.ts`），文本字段只去首尾 ASCII 空白、不动 `\u3000`，详见 [../reference/csv-conventions.md](../reference/csv-conventions.md)。提交前可对正文 `.txt` 跑编码自检（跳过 `node_modules`、`dist` 等生成目录）：

```bash
node src/engine/cli/main.ts check hygiene              # 查正文 .txt：BOM、非 UTF-8
```

## 工具链与编辑器

- 仓库自带 `.editorconfig`、`.gitattributes` 与 `.vscode/settings.json`（关闭在线 JSON Schema 下载，并为 `tsconfig.json` 指定本地内联 schema，避免离线时提示无法从 schemastore 加载架构）。
- 不引入 ESLint、Stylelint、Prettier：格式由编辑器配置、`tsc --noEmit` 严格模式与现有代码风格约束；改动代码以 `npm run typecheck` 与 `npm run check` 为准。
- 外部小工具按需用：`node scripts/fetch_qidian.mjs`（重抓起点免费章，正文不入库）、`node scripts/gbk_to_utf8.mjs`（GBK 文本转 UTF-8）、`node scripts/merge_source.mjs`（逐章 txt 拼全文）、`node scripts/export_crlf.mjs`（给阅读器导出副本，副本不入库）。参数与示例见 [scripts.md](scripts.md)。

## 生成物与忽略规则

以下文件由脚本或构建生成，不入库（规则见 `.gitignore`）：`dist/`、`<书名>/data/`、构建临时目录 `.data-build-*` 与 `*.backup-*`、起点逐章正文 `*/reference/qidian/[0-9][0-9][0-9]_*.txt`、`merged.txt`、`*_utf8.txt`、`*_CRLF.txt`、`*.zip`/`*.bak`/`*.tmp`。各书 `reference/qidian/index.csv` 与 `manifest.json` 入库，供复查抓取范围。

## 提交与检查

- 一次提交只包含相关文件：正文、`chapters.csv`、`events.csv`、`review_decisions.csv`；核对表（各书 `review/` 下的 `*_核对.csv` 等未跟踪文件）不得 `git add`。
- 提交信息用中文，写明书名、轮次与处数（如「夜明珠：错字核对表确认修改条目入账（4 处），正文同步」）；代码或文档改动写明范围与目的。
- 提交前 `npm run check` 须全部通过（类型检查 + 测试 + `check all`，其中 `check hygiene` 已包含）。
- 一轮一提交；临时报告改完即删，结论写进事件与决策，不留在仓库里。
- 基线 `baseline/artifacts.json` 只在**有意的数据或产物变更**后重新 `capture` 并随改动一起提交；日常改表、改正文后重建导致基线不一致是预期行为，先确认差异属于本次改动再更新，详见 [../internals/engine.md](../internals/engine.md) 的「回归基线」。
