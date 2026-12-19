# 小说校对

网络小说的文本校对仓库。一本书一个目录，正文、校记清单、版本资料、处理脚本各归其位；每一轮改动都是一次 git 提交，改了什么、为什么改，看提交记录与清单即知，不靠文件名区分“原版／修改版”。

## 目录结构

```
小说校对/
├── README.md              # 本文件：仓库说明、书目、体例
├── .gitignore
├── .gitattributes         # 换行规范（全仓库 LF）
├── .editorconfig          # 编码与缩进规范（UTF-8 无 BOM、LF）
└── 穷鬼的上下两千年/        # 书名目录（网络原名）
    └── 《穷鬼的上下两千年》非玩家角色.txt   # 正文：书名＋作者
```

每本书的目录内统一按下面长，缺哪项说明该项尚未做：

```
<书名>/
├── 《书名》作者.txt        # 正文，UTF-8、LF、段首两全角空格
├── 校对清单.csv            # 5 列：章节 / 原文 / 改为 / 类型依据 / 上下文
├── 待定_正文差异.csv        # 与权威本差异过大、暂不擅改的段落
├── 书签/                   # 阅读器导出的批注与对应清单
├── 版本/                   # 权威本、目录快照、实体书版权与节选
└── scripts/                # 可重跑的处理脚本，均支持 --dry-run
```

## 换行与编码（硬规矩）

| 项目 | 规定 | 为什么 |
|---|---|---|
| 编码 | **UTF-8，不带 BOM**（`*.csv` 例外，带 BOM） | GBK 在别的设备上满屏乱码；带 BOM 会让某些阅读器第一行多出一个“﻿”，章号正则 `^第X章` 直接匹配不上 |
| 换行 | **LF（`\n`）**，全仓库一致 | 原来混着 CRLF 与 LF 时，git 把每行结尾都当内容，改一句能报成整段重写，diff 全成噪音；脚本也得额外剥 `\r`，否则字符串比较、去重、正则全都悄悄失效 |
| 段首 | 两个全角空格 `　　`，章标题不缩进 | 阅读器缩进显示靠它；混用 4 个半角空格会时宽时窄 |
| 空行 | 只在章标题前保留一个 | 段间空行会让朗读/滚动出现停顿，也让 diff 变碎 |

### 谁来保证

两个配置文件兜底，不靠记性：

- **`.gitattributes`** 管换行：进库统一存 LF，检出也还原成 LF；`.bat` / `.cmd` 例外保留 CRLF，否则 Windows 脚本可能不执行。哪天用记事本打开另存成 CRLF，git 也会在提交时规范化掉，不污染历史。
- **`.editorconfig`** 管编码与缩进：`charset=utf-8`、`end_of_line=lf`、`insert_final_newline=true`、`trim_trailing_whitespace=true`，`*.csv` 单独指定 `utf-8-bom`。VS Code、JetBrains、Vim、Sublime 都认这个文件，编辑器保存时自动照做。

```
# .gitattributes
*      text=auto eol=lf
*.txt  text eol=lf
*.csv  text eol=lf
*.bat  text eol=crlf
*.epub binary

# .editorconfig
[*]
charset = utf-8
end_of_line = lf
[*.csv]
charset = utf-8-bom
```

Windows 上首次克隆建议再设一次客户端开关，避免检出阶段又变回 CRLF：

```
git config core.autocrlf input
```

### 提交前自检

换行：有输出就是还有文件是 CRLF

```
grep -rlU $'\r' --include='*.txt' --include='*.csv' --include='*.md' .
```

编码：列出所有不是 UTF-8 或带 BOM 的 txt/md

```
python - <<'EOF'
import glob
for f in glob.glob('**/*.txt',recursive=True)+glob.glob('**/*.md',recursive=True):
    b=open(f,'rb').read()
    if b.startswith(b'\xef\xbb\xbf'): print('BOM  ',f)
    try: b.decode('utf-8')
    except UnicodeDecodeError as e: print('非UTF8',f,e)
print('自检结束')
EOF
```

新收的 txt 若是 GBK，先在副本上转码、核对字数无误，再进仓库：

```
iconv -f GBK -t UTF-8 原文件.txt > 转码后.txt
```

临时导出给阅读器（legado、多看、Kindle）时，在**导出副本**里转 CRLF，仓库里的源文件始终留 LF：

```
python -c "import sys;p=sys.argv[1];d=open(p,'rb').read().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n');open(p.replace('.txt','_CRLF.txt'),'wb').write(d)" 穷鬼的上下两千年/《穷鬼的上下两千年》非玩家角色.txt
```

## 体例

- **命名**：目录用网络原名；正文文件用「《书名》作者」，不出现“原版”“修改版”“校对版”这类后缀——版本差异只由 git 提交承载。
- **格式**：UTF-8 无 BOM（csv 用带 BOM 的 UTF-8）、LF 换行、段首两全角空格 `　　`、段间不空行、单章标题独占一行作 `第X章：标题`。
- **校改原则**：只动错别字、异形词、脱字衍字、标点、语序、的地得；**不换作者用词、不改情节**。拿不准的不改，进 `待定` 清单。
- **依据**：优先实体书／正版电子书；其次起点的原载文本；网络转载本只作参照，不作底本。
- **记录**：每一处改动写进 `校对清单.csv` 一行，写明类型与依据；临时校验报告改完即删，不留档。
- **提交**：一轮一提交，提交信息写清轮次与处数，例如「第二轮：依书签改 80 处」。

## 书目

| 目录 | 书名 | 作者 | 状态 |
|---|---|---|---|
| `穷鬼的上下两千年/` | 穷鬼的上下两千年（实体书作《顾楠的上下两千年》） | 非玩家角色 | 已导入原始文本，校对进行中 |

## 说明

仓库里的正文均为个人校对用的工作副本，版权归作者与原出版方所有；引用、比对仅限校勘目的。

## 许可

Copyright (C) 2026 aozijx

代码与文档采用 [GPL-3.0-only](LICENSE) 许可，即 GNU General Public License v3.0（仅该版本）。仓库内附带的书籍正文版权归原作者与原出版方所有，不在 GPL 授权范围内。
