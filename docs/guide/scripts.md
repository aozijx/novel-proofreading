# 外部脚本：`scripts/`

`scripts/` 只放**碰仓库外世界**的小工具：抓网络、转外部文件编码、合并外部逐章文本、给阅读器导出副本。只碰仓库内台账与产物的命令在 `src/engine/cli/main.ts`，见 [cli.md](cli.md)。

外部工具现为 4 个 Node 脚本：

| 脚本 | 运行环境 | 干什么 | 产物 |
|---|---|---|---|
| `fetch_qidian.mjs` | Node 24+ | 抓起点手机版免费章，按目录序号逐章落盘 | `reference/qidian/*.txt`（不入库）、`index.csv`（入库）、`manifest.json` |
| `gbk_to_utf8.mjs` | Node 24+ | GBK/GB18030/Big5 的 txt 转 UTF-8 副本并核对字数（非 UTF-8 需显式 `--encoding`） | `<原名>_utf8.txt`（不入库） |
| `merge_source.mjs` | Node 24+ | 按目录顺序把逐章 txt 合并成全文 | `<来源目录>/merged.txt`（不入库） |
| `export_crlf.mjs` | Node 24+ | 给阅读器导出 CRLF 副本（同源拒绝、已存在需 `--force`） | `<原名>_CRLF.txt`（不入库） |

四个脚本都支持 `-h/--help`，不需要安装依赖；构建、校验与交互命令都不依赖这些脚本。

---

## `fetch_qidian.mjs` — 抓起点免费章

起点原文不入库，只留目录索引 `index.csv` 与抓取说明；需要原文时现场重抓。书的信息写在 `book.json` 的 `qidian` 块里，不散落在命令行：

```json
"qidian": {
  "book_id": 1010696881,            // 必填：起点书号，也可以写整条链接
  "source_dir": "reference/qidian", // 落盘目录，相对书目录；默认 reference/qidian
  "free_only": true,                // 默认 true：只抓 sS=1 的免费章
  "delay": 1.2,                     // 每章间隔秒数
  "note": "起点已下架，无原文"        // 可选：写了就跳过这本书，并把这句当原因打印
}
```

**用法（按书抓，读 `book.json`）：**

```bash
node scripts/fetch_qidian.mjs <书名>
node scripts/fetch_qidian.mjs <slug> --limit 3        # 也可用 slug 或书名
node scripts/fetch_qidian.mjs --all-books                # 所有配了 qidian 的书
```

**临时抓取未配置的书目**（书号或链接均可，必须指定落盘目录）：

```bash
node scripts/fetch_qidian.mjs 1010696881 /tmp/qd --limit 3
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `book` | 必填（或 `--all-books`） | 书名 / 目录名 / slug，或起点书号 / 链接 |
| `out_dir` | — | 直接给书号或链接时必填的落盘目录 |
| `--all-books` | 关 | 抓所有配了 `qidian` 的书 |
| `--all` | 关 | 连 VIP 章一起抓（正文被截断，仅调试用） |
| `--limit N` | 0＝不限 | 每本只抓前 N 章，试跑用；**试跑不写 `index.csv` 与 `manifest.json`** |
| `--delay 秒` | 取 `book.json` 的 `delay`（1.2） | 每章间隔秒数 |
| `--skip-existing` | 关 | 已存在的章文件跳过不重抓（断点续跑） |

**落盘格式**：

```
<序号:03d>_<章名>.txt   首行章名，空一行，之后每段一行、段首两个全角空格
index.csv              序号,卷,章名,章id,免费,字数,发布
manifest.json          书号 / 书名 / 目录章数 / 标免费 / 成功 / 失败 / 抓取时间
```

- 默认只取 `sS=1`（免费、正文完整）；VIP 章正文被截断，一律跳过，不留不完整文本。`--all` 仅用于查看截断后的内容，不得用于校勘。
- 落盘的 `*.txt` 被 `.gitignore` 忽略（`*/reference/qidian/[0-9][0-9][0-9]_*.txt`），`index.csv` 入库。
- 抓完可用 `merge_source.mjs` 拼成 `merged.txt` 供对照；`review` 命令优先读逐章 txt，其次 `merged.txt`。

---

## `gbk_to_utf8.mjs` — GBK 转 UTF-8 副本

```bash
node scripts/gbk_to_utf8.mjs 原文件.txt                  # UTF-8 文件：生成 原文件_utf8.txt
node scripts/gbk_to_utf8.mjs 原文件.txt --encoding gb18030  # 非 UTF-8：显式指定原编码
node scripts/gbk_to_utf8.mjs 原文件.txt -o 指定输出.txt
node scripts/gbk_to_utf8.mjs 原文件.txt --force          # 输出已存在时覆盖
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `src` | 必填 | 待转的 txt |
| `-o, --out` | `<原名>_utf8.txt` | 输出路径；不能与原文件同名 |
| `--force` | 关 | 输出已存在时覆盖 |
| `--encoding` | — | 非 UTF-8 时显式指定 `gb18030` / `gbk` / `big5`；不指定则拒绝自动猜 |

约定：

- 只读取原文件，绝不覆盖；输出写入新文件，核对无误后再决定是否替换。
- 只自动识别 UTF-8（带 BOM 的 `utf-8-sig` 或用 `utf-8` 严格模式）；非 UTF-8 必须用 `--encoding` 指定 `gb18030` / `gbk` / `big5`，否则报错退出。Big5 字节常也能被 GBK 解码，不自动猜，避免静默乱码。
- 输出 UTF-8 无 BOM、LF；段首缩进不在这里补，交给排版步骤。
- 转换后读回输出文件核对三项：汉字数、总字符数、行数；一致只说明写出/读回一致，编码是否正确仍需人工抽查；不一致返回 1，不得放入仓库。

---

## `merge_source.mjs` — 逐章 txt 合并全文

```bash
node scripts/merge_source.mjs <书名>/reference/qidian
node scripts/merge_source.mjs <书名>/reference/qidian -o /tmp/qd.txt
node scripts/merge_source.mjs <书名>/reference/qidian --all        # 含非免费章
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `src` | 必填 | 参照本目录（如 `<书名>/reference/qidian`） |
| `-o, --out` | `<来源目录>/merged.txt` | 输出路径 |
| `--all` | 关 | 目录带「免费」列时也合非免费章 |

顺序与格式：

- 顺序一律取该目录 `index.csv` 的「序号」列，不按文件名排序：逐章文件名前缀与章名中的中文数字存在错位（如 `109_第一百零六章…`），按字典序拼接会导致章节顺序错乱。没有 `index.csv` 时退回文件名顺序并给出提示。只把 `^\d{3,}_` 前缀的 `.txt` 当章文件，`merged.txt` 等其它顶层文本不会混入或覆盖自己。
- `index.csv` 带「免费」列时默认只合 `免费=1` 的行，`--all` 则全合。
- 章文件收在子目录里（如 `章原文/`）时向下找一层；目录条目找不到对应章文件的，警告并跳过。
- 输出格式与抓取落盘一致：两个空行起头，章间空两行，末尾一个换行。
- `merged.txt` 被 `.gitignore` 忽略，属可再生的中间产物。

---

## `export_crlf.mjs` — 导出 CRLF 副本

```bash
node scripts/export_crlf.mjs <书名>/《书名》作者.txt
# 生成 …非玩家角色_CRLF.txt
node scripts/export_crlf.mjs <源文件> -o <输出文件>
node scripts/export_crlf.mjs <源文件> --force               # 输出已存在时覆盖
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `src` | 必填 | 源 txt |
| `-o, --out` | `<原名>_CRLF.txt` | 输出路径 |
| `--force` | 关 | 输出已存在时覆盖；输出与源同一个文件始终拒绝 |

- 给阅读器（legado、多看、Kindle 等）导出用；仓库里的源文件永远是 LF，CRLF 只存在于导出副本里。
- 先归一成 LF 再统一转 CRLF，源文件不动；副本名带 `_CRLF` 后缀，被 `.gitignore` 忽略（`*_CRLF.txt`），不入库。
