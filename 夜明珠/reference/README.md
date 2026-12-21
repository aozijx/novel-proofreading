# reference/：外部引入的参照本

这里放的是从外部引进、**只作参照**的书，不是本书的台账。一版本/平台一子目录，目录名即该版本在 `book.json` 的 `reference_labels` 与事件 `reference_source_id` 里的标识；同一个人从不同站点抓的同一网络版，算两个版本，各占一个子目录。目录内只留「说明 + 索引」，正文原件与转换件放项目外，仓库不存。

| 子目录 | 来源 | 网址 | 规格 | 现状 |
|---|---|---|---|---|
| `epub/` | 网文来源（EPUB 电子书） | https://z-library.biz/book/ZlEYQAPvl0/夜明珠.html （EPUB 版书目页；下载名带 `z-library.sk, 1lib.sk, z-lib.sk`） | epub掌上书苑 2010-08-11 制作；146 章、750,021 汉字 | 正本暂在项目外，待入库 |
| `isyd/` | 网文重抓本（爱上阅读站，与 EPUB 同源的另一份转载） | 书籍页 https://www.isyd.net/books/1871/ ；TXT 直链 https://www.isyd.net/books/1871/1880.txt | 144 章、747,997 汉字、2,577,740 字节（sha256 前 12 位 `a50978b73aea`），2026-12-21 抓取；站点自报「151 章 / 867973 字」与实文不符；无第六部番外、分场符仅 7 处、开头 3 行站点声明 | 暂在项目外：`_工作区/夜明珠/来源/isyd/夜明珠_爱上阅读_144章.txt` |
| `pdf/` | 珠海版扫描（珠海出版社 2008 年 7 月第 1 版第一册，即该书 PDF 版） | https://z-library.biz/book/Wl2dzPoZK4/夜明珠.html （PDF 版书目页；文件内另附 Anna's Archive 元信息页，两者互为镜像） | 321 页、原书页码到 313、整页图无文字层 | 扫描件不存档，只留结论 |
| `huaben/` | 第三方在线转载本（起点连载的转载，上传者「辉欧巴」；`reference_labels.original`，即事件里的 `original`） | 书籍页 https://www.ihuaben.com/book/324983 ；目录接口 https://www.ihuaben.com/book/chapters/324983 ；正文接口 https://www.ihuaben.com/book/app/chapter?bookId=324983&chapterId=<章节ID> | 170 章、689,729 汉字，2026-12-19 抓全 | 暂在项目外；第五部后 14 篇番外「与夜共舞」已收为正文第六部，其余仅存档 |

卷首「内容简介」取自出版社封底的简介文字，四个站点同文（抖音百科 https://m.baike.com/wiki/夜明珠4/3711776 、当当 https://product.m.dangdang.com/detail20311817-0-1.html 、孔夫子 https://mbook.kongfz.com/780488/9576533769/ 、百道网 http://m.bookdao.com/Book.aspx?bookid=496182 ），扫描本印作「国宝领先明珠」「内部官蛀虫」「破茧页出」「浮出水画」，录入时按文意订正为「国宝夜明珠」「内部蛀虫」「破茧而出」「浮出水面」。

**isyd 的定位：旁证，不是底本。** 它与 EPUB 是同一网络版分支的两次抓取，好处是没有 EPUB 那些 `p><p`、`*******`、「啊！！！」音效残留和重复字损坏；坏处是结构残缺：无第六部 14 篇番外、几乎无分场符、带下书站声明。已登记为 `book.json` 的 `reference_labels` 里的 `isyd`，可作 `reference_source` 写进事件，用来判定某处是「网络版原错」还是「某一份抓坏了」；不改用它的章数或分场，正文结构仍以本地为准。

转换件与比对中间产物不入库。项目外的素材目录仍沿用旧名 `_工作区/夜明珠/来源/`（不在本仓库内，未随本次改名调整），与仓库里的 `reference/` 一一对应：`来源/epub.txt`、`来源/isyd/`、`来源/话本/`、`来源/夜明珠.epub`。

`校对清单.csv` 是建表时的人工改动台账（122 行，列：章节／现状（改后）／原文（改前）／类型依据／上下文），已一次性导入 `ledger/events.csv` 与 `review/review_decisions.csv`，仅作溯源留档，后续增改直接编辑这两张表。
