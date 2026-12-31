# 仓库与协作约定

只对某一本书成立的判断（人名红线、异文与重号、屏蔽段、参照本边界、补录明细、校对进度）写在该书目录的 `README.md`；该书参照本的登记与用法写在该书 `reference/README.md`。

## 通用与单书的分工

判断标准只有一条：**换个书名也照样成立的话写进 `docs/`；只对某一本书成立的话写进那本书的 README。**

## 目录与命名

- **文件名、目录名一律英文**，只有书名与正文文件保留中文：`<书名>/`、`《书名》作者.txt`。
- **`ledger/` 与 `reference/` 不是一回事**：`ledger/` 是校对台账，构建输入；`reference/` 是外部参照本，只读、不参与构建、可删可重建。
- `reference/` 下一版本一子目录，目录名用该版本的标识，与 `book.json` 的 `reference_sources` 键同名；参照本正文在项目外时，只在本书 `reference/README.md` 登记，不建空目录。

## 编码与换行（硬规矩）

| 项目 | 规定 |
|---|---|
| 编码 | UTF-8 无 BOM；`*.csv` 带 BOM |
| 换行 | 全仓库 LF（Windows 批处理 `.bat`/`.cmd` 例外，保留 CRLF） |
| 段首 | 两个全角空格 `　　`，章标题不缩进 |
| 空行 | 只在章标题前留一个 |

`.gitattributes` 管换行，`.editorconfig` 管编码与缩进；CSV 的 BOM 由 `src/engine/io/csv.ts` 保证。提交前可对正文 `.txt` 跑编码自检：

```bash
node src/engine/cli/main.ts check hygiene              # 查正文 .txt：BOM、非 UTF-8
```

## 工具链与编辑器

- 不引入 ESLint、Stylelint、Prettier：格式由编辑器配置、`tsc -b` 严格模式与现有代码风格约束。
- 外部小工具见 [scripts.md](scripts.md)。

## 生成物与忽略规则

以下文件由脚本或构建生成，不入库（规则见 `.gitignore`）：`dist/`、`<书名>/data/`、`.data-build-*`、`*.backup-*`、起点逐章正文 `*/reference/qidian/[0-9][0-9][0-9]_*.txt`、`merged.txt`、`*_utf8.txt`、`*_CRLF.txt`、`*.zip`/`*.bak`/`*.tmp`。各书 `reference/qidian/index.csv` 与 `manifest.json` 入库。

`.env` / `.env.local` 可能含 `EDIT_TOKEN` 与 Basic 凭据，不入库；提交前确认 `.env` 未被 `git add`。

## 提交与检查

- 一次提交只包含相关文件：正文、`chapters.csv`、`events.csv`、`review_decisions.csv`；核对表不得 `git add`。
- 提交信息用中文，写明书名、轮次与处数；代码或文档改动写明范围与目的。
- 提交前 `npm run check` 须全部通过。
- 一轮一提交；临时报告改完即删，结论写进事件与决策，不留在仓库里。
- 基线 `baseline/artifacts.json` 只在**有意的数据变更**（正文、三表、`book.json`、协议或构建开关）后重新 `capture` 并随改动一起提交；它只比内容，纯代码重构或升级构建工具不需要重录，日常改表、改正文后重建导致基线不一致是预期行为，先确认差异属于本次改动再更新，详见 [../internals/engine.md](../internals/engine.md) 的「回归基线」。
