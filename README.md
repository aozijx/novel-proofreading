# 小说校对

个人校对用的工作仓库：一本书一个目录，正文、校对事件、人工决策、参照底本各归其位。

正文只留当前稿，不留「原版／修改版」副本；哪一轮改了什么、为什么改，看事件表与 git 提交。校对台 `web/` 只读，数据全部由表构建而来。

## 两份说明怎么分

仓库里有两级 README，写的内容不重叠：

| 位置 | 写什么 | 不写什么 |
|---|---|---|
| 根目录 `README.md`（本文件） | 仓库约定：目录结构、编码换行、通用校改体例、通用注意事项、数据与构建命令 | 任何一本书的人名、章号、情节、进度 |
| 书目录 `<书名>/README.md` | 这本书特有的判断：人名红线、异文与重号、屏蔽段、参照本边界、补录明细、校对进度 | 通用规矩，只指向根 README |

判断标准很简单：换个书名也照样成立的话写在这里；只对某一本书成立的话写进那本书的 README。

## 目录结构

```
小说校对/
├── README.md             # 本文件：仓库约定
├── docs/                 # 文档：guide/（操作）、reference/（参考）、internals/（实现），地图见 docs/README.md
├── scripts/              # 外部边界：fetch_qidian（Python）；merge_source、gbk_to_utf8、export_crlf（Node）；单页打包脚本；tests/ 按业务拆分的引擎测试（unit/ 纯逻辑与固定样本，integration/ 真实数据与构建）
├── web/                  # 前端源码（Vite 根，TypeScript）：审阅页 index.html、阅读页 reader/index.html、组件与样式
├── src/                  # TS 引擎（src/engine/）：构建、校验、基线、单页导出、交互命令、共享契约与共享数据（词表、Schema）；Node 24+ 直接运行
├── baseline/             # 产物回归基线 artifacts.json：事件、定位偏移、正文、索引与清单摘要
├── package.json          # npm 命令：dev / build / build:web / build:data / typecheck / test / check / preview / engine
├── tsconfig.json         # TypeScript 严格模式配置（只做类型检查，不产出文件）
├── vite.config.js        # 前端构建配置：多页入口、输出 dist/、开发期映射 dist/data
├── dist/                 # 构建产物（不入库）：Vite 前端 + TS 引擎数据
└── <书名>/
    ├── 《书名》作者.txt    # 正文
    ├── book.json         # 书目配置：slug、封面、四份输入的位置
    ├── ledger/           # 校对台账：chapters.csv（章节索引）、events.csv（校对事件）
    ├── review/           # review_decisions.csv（人工决策）
    ├── reference/        # 外部引入、只作参照的书：一版本一子目录（qidian、zhuhai、zxc、huaben）
    └── README.md         # 本书红线与进度
```

每本书一个目录，目录名即书名；这本书校到哪、有哪些红线，看该目录的 README。

**文件名、目录名一律英文**，只有书名与正文文件保留中文：`<书名>/`、`《书名》作者.txt`。新增脚本、表格、说明照此办，不写 `抓起点.py`、`_目录.csv` 这类名字。

**`ledger/` 与 `reference/` 不是一回事**：`ledger/` 是这本书自己的校对台账——chapter 的索引页加逐条事件账，构建输入，会被校验并进 web 数据；`reference/` 是从外面引进来的参照本（别的平台、别的版本的书，只读、不参与构建、不随书分发，随时可删可重建）。叫 `ledger` 而不是 `source`，是因为里面装的不是「原始数据」，而是校对过程中一笔笔记下来的账。

`reference/` 下一版本一子目录，目录名用该版本的标识（`qidian`、`zhuhai`、`zxc`、`huaben`），与 `book.json` 的 `reference_sources` 键、事件里的 `reference_source` 同名——看目录名就知道比对的是哪个版本。不写「原文」「底本」这类修饰，也不把多个版本塞进同一目录；参照本正文全在项目外时，只在本书 `reference/README.md` 表里登记，不建空目录。

## 通用注意事项

1. **异体同名不是错字，别按频次统一。** 同一角色因性别、身份、时期有不同名字的，按剧情各用各的，不合并、不按出现次数投票。具体红线写在各书 README。
2. **参照本不是标准答案。** 参照本常有免费区、缺章、删改，边界与可用范围以各书记录为准；边界外没有原文可对，不能拿「参照本没有」判本地缺文。
3. **参照本自己写错的，不跟。** 按语法或史实改，依据注明「参照本同错」，不为了对齐而迁就错字。
4. **本地比参照本多出的段与字，默认保留。** 多出来的多是被平台屏蔽或和谐的内容，不以参照本为准删；反过来，参照本少一段也不等于本地缺文，判缺文要另有旁证。
5. **章号与重名照权威本。** 权威本自己跳号、重号、同名两章，照原样保留并在事件里说明，不为编号连续而拆并重编。同一章有新旧两稿时两篇并存，标题注明「异文·…稿」「重写后」，不合并。
6. **分场符是作者的手艺，照录不统一。** 一串破折号、`······`、`＊＊＊` 都是分场标记，长度与形态照原文，章末那根也保留。
7. **拿不准就不改。** 事件照记一行，决策置 `pending`，等有旁证再定；不要为了清空待办而猜。
8. **一处一行，事件与决策分开。** 事件记「这里有什么问题」，决策记「最后怎么处理」；有意不改的写法同样要记，否则下一轮又会被当成新问题。
9. **表是唯一权威。** 改数据只改 `ledger/` 与 `review/` 里的表，然后重建；不要手改 `dist/`，那是产物。

## 校改体例

- **只动该动的**：错别字、异形词、脱字衍字、标点、语序、的／地／得。不换作者用词，不改情节，不替作者断句分段。
- **同音错字以字对字**：一处对一个字，不加字凑句——「小僧还要一事」改「还有一事」，不是「还要问一事」；「全且」改「权且」，不是「全都暂且」。确实脱字才补，只补语法必需的那一字。
- **依据有优先级**：正版电子书／权威本原载 ＞ 实体书（多为修订润色本，只用作人名与最终用词，不逐字照抄）＞ 网络转载本（同源同错，只作参照，不作底本）。
- **核对口径**：只有与权威本不一致的才记事件；改回原载字、按目录改编号这类向正版靠拢的改动，git 提交本身就是记录。
- **站点残留**：盗版站的水印、手打标记、「请刷新页面」「首发域名」一律删；作者本人的公告章保留，标题加注日期，不参与正文校对。
- **改完复查**：单字级替换必须逐条读前后文，不能只看词频——「睡觉的」「察觉的」「在见到…之前」都是只看搭配时误判的。一轮改完通读一遍，专盯：改过的句子是否还通、相邻两句有没有被带坏、同段还有没有同类错没改。
- **一轮一提交**：提交信息写清轮次与处数。临时报告改完即删，结论写进事件与决策，不留在仓库里。

## 易混用字速查

这几组字音同或形近，是误改高发区。判据只有一条：**看它后面接什么，不看读音**。

| 组 | 判据 | 常见错形 | 不能动的 |
|---|---|---|---|
| 的／地／得 | 定语用「的」，状语用「地」，补语用「得」 | 轻轻的推开→地；呜咽地声音→的；说的好听→说得 | 副词作定语仍用「的」：微微的火光、轻轻的鼾声；「睡觉的／察觉的／懒觉的」里的「觉的」不是「觉得」 |
| 以／已 | 「已经、已是、以来」用已；「以为、所以、是以」用以 | 以是→已是／是以；已为→以为 | 「已为军魂」「移作他用」「以至／以致」两可，不改 |
| 在／再 | 表处所、时段用「在」；表重复、继续用「再」 | 在见→再见、在来→再来 | 「现在也」「在见到…之前」「在墙上冲杀」——「在」是介词，不动 |
| 又／有 | 「又」表重复或反问，「有」表存在 | 又人→有人、又些→有些 | 「又怎么」「又点了一下头」正确 |
| 与／于 | 「与」表并列、伴随、比较；「于」表处所、时间、对象、被动 | 与战阵之中→于；于我说学→与；无异与→无异于 | 与众不同、可以与之匹敌、给与联军军粮（旧式「给与」） |
| 带／戴 | 「戴」只用于穿戴、佩挂；其余用「带」 | 带在脸上→戴在脸上、佩带→佩戴 | 带兵、带路、腰带、鞋带、一带山川——「带」本就正确 |
| 他／她／它 | 人名以底本为准，男身「他」、女身「她」，异体同名不合并 | 把两个名字统一成一个，或按性别想当然替换 | 各书点名的异体同名，见该书 README |

扫描顺序：先按固定搭配穷举（副词＋的、地＋名词、X 得＋补语、以是／已为、在见／在来、又人、与…中／间、于＋人＋动词），再逐条读前后文确认。

## 编码与换行（硬规矩）

| 项目 | 规定 | 原因 |
|---|---|---|
| 编码 | UTF-8 无 BOM；`*.csv` 带 BOM | GBK 换设备就乱码；BOM 会让某些阅读器首行多一个字符，章号正则匹配不上 |
| 换行 | 全仓库 LF | CRLF 会让 git 把行尾当内容，改一句报成整段重写；脚本也得额外剥 `\r` |
| 段首 | 两个全角空格 `　　`，章标题不缩进 | 阅读器的缩进靠它，混半角空格会时宽时窄 |
| 空行 | 只在章标题前留一个 | 段间空行会让朗读与 diff 都变碎 |

`.gitattributes` 管换行，`.editorconfig` 管编码与缩进，编辑器保存时自动照做；CSV 的 BOM 由 CSV 读写层保证。提交前可对正文 `.txt` 跑一遍编码自检（跳过 `node_modules`、`dist` 等生成目录）：

```bash
node src/engine/cli/main.ts check hygiene              # 查正文 .txt：BOM、非 UTF-8
```

外部小工具按需用：`python3 scripts/fetch_qidian.py`（重抓起点免费章，正文不入库）、`node scripts/gbk_to_utf8.mjs`（GBK 文本转 UTF-8）、`node scripts/merge_source.mjs`（逐章 txt 拼全文）、`node scripts/export_crlf.mjs`（给阅读器导出副本，副本不入库）。参数与示例见 `docs/guide/scripts.md`。

## 数据与产物

一本书的数据是三张表加一份正文：`chapters.csv`（章节索引）、`events.csv`（校对事件）、`review_decisions.csv`（人工决策）。列名英文，逐列含义、状态机、ID 规则见 `docs/reference/data-model.md`。

**环境要求**：构建、校验、单页导出与全部交互命令只需要 Node.js 24+（`>=24`）与 npm；`npm install` 会安装 TypeScript、Vite 以及运行期依赖 Sharp（封面转码）、Ajv（Schema 校验）、`@node-rs/jieba`（收敛核对分词）。`scripts/` 下的外部工具按需单独运行，不参与构建与检查：抓取起点的 `fetch_qidian.py` 仍为 Python 3.12+，转码、合并与 CRLF 导出脚本已迁为 Node（`gbk_to_utf8.mjs`、`merge_source.mjs`、`export_crlf.mjs`）。首次安装：

```bash
npm install
```

**职责与命令**：Vite 管前端（`web/` → `dist/`），TS 引擎管数据（三表 + 正文 → `dist/data/`），npm 只管执行顺序。数据构建只写 `<out>/data/`，不清空前端产物；Vite 构建会先清空 `dist/`，所以完整构建必须先前端、后数据。

```bash
npm run build:data   # 引擎生成书籍数据到 dist/data/（前端文件保持不动）
npm run build:web    # Vite 构建前端到 dist/（会清空 dist/）
npm run typecheck    # tsc --noEmit，按 web/ 与 src/engine/ 校验类型
npm test             # 契约测试 + 引擎测试：真实产物、定位形态、设置、请求竞态、共享契约、Unicode 偏移、构建与校验（不依赖基线快照）
npm run check        # 统一检查：typecheck → test → 引擎 check all（台账 + 正文编码 + 产物业务检查）
npm run build        # 依次执行 typecheck、build:web、build:data，得到完整站点
npm run dev          # Vite 开发服务器（自动打开浏览器）；/data 由中间件映射到 dist/data
npm run preview      # 预览 dist/ 完整产物（自动打开浏览器）
npm run engine -- page -o dist/reviewer.html   # 导出单文件审阅页（locate / review / scan / trim / event 同理）
# 产物回归基线不占 npm 脚本，直接运行：
node src/engine/cli/baseline.ts capture   # 从当前 dist/data 生成 baseline/artifacts.json
node src/engine/cli/baseline.ts verify    # 当前产物与基线逐项对照
```

数据构建支持单书与自定义输出根，检查命令带同一个 `--out`：

```bash
node src/engine/cli/main.ts check pre            # 构建前：三表自身 + 正文编码
node src/engine/cli/main.ts build 夜明珠          # 只重建一本；其他书籍数据目录保留
node src/engine/cli/main.ts build --out public   # 可选：换个数据输出根（前端仍需 Vite 输出到 dist/）
node src/engine/cli/main.ts check all --out public
```

各命令的参数、退出码、以及「什么逻辑进 src/engine/、什么留在 scripts/」的切分，见 `docs/guide/cli.md` 与 `src/engine/README.md`。开发时先跑一次 `npm run build:data` 生成数据；之后重跑 `npm run build:data`，刷新页面或等版本轮询即可看到新数据。

`web/` 是前端源码（HTML/CSS/TypeScript），Vite 以它为根目录，把审阅页 `web/index.html` 与阅读页 `web/reader/index.html` 两个入口构建到 `dist/`，资源路径用相对路径，可部署在任意子路径下（如 GitHub Pages 的 `/<仓库名>/`）。模块之间保留 `.js` 后缀的 import 写法，由 Vite 解析到同名 `.ts` 文件；`web/shared/theme-bootstrap.js` 与 `reader-bootstrap.js` 会被 Vite 插件按原文内联进 HTML，保持纯 JS（阅读设置脚本前置同一份 `web/shared/reader-config.json`）。前端在载入 JSON 的边界用 `web/core/validate/`（入口 `validate.ts`）校验并归一化数据，字段契约来自 `src/engine/shared/contracts/`（`web/types/` 只做转发）。`npm test` 用 `scripts/test-contracts.mjs` 对照真实产物、JSON Schema、TS 类型与运行时解析，覆盖定位边界、设置恢复、请求竞态、审阅正文按需请求与缓存淘汰；`scripts/test-engine.mjs` 是引擎测试入口，用例按业务拆在 `scripts/tests/`（`unit/` 纯逻辑与固定样本不依赖 `dist/data`，`integration/` 读取真实台账/完整产物或执行单书构建），覆盖 JSON/CSV 与既有口径逐字节对照、配置与配置正则、Schema 校验、SequenceMatcher、Unicode 码点偏移、定位固定样本、交互命令、单页编码与产物校验。TS 引擎结构、共享契约与基线用法见 [docs/internals/ts-migration.md](docs/internals/ts-migration.md)。TS 引擎只负责把数据写进 `dist/data/`，不再复制 `web/`、不再清空输出根。`--out <目录>` 只改数据输出根（相对仓库根，默认 `config.paths.out=dist`）。

完整构建后把 `dist/` 当站点根就能打开审阅台：

```bash
npm run build
npm run preview      # 预览完整产物
```

正式部署同样把 `dist/` 当站点根（nginx、对象存储、任意静态托管都行），**开 gzip，最好再开 Brotli**，构建侧不做预压缩。nginx 最少这几行：

```nginx
gzip on;
gzip_vary on;
gzip_types application/json text/css application/javascript text/plain image/svg+xml;
```

装了 ngx_brotli 的 nginx 再加这几行（Brotli 对 JSON 分片比 gzip 再小约 15%）：

```nginx
brotli on;
brotli_comp_level 6;
brotli_vary on;
brotli_types application/json text/css application/javascript text/plain image/svg+xml;
```

`gzip_types` 一定要带 `application/json`——nginx 默认只压 `text/html`，本项目的流量几乎全是 JSON 分片，漏了这一项等于没压（`index.json` 66 KB → 17 KB，单章 18 KB → 5.9 KB）。数据分片带 `?v=<data_version>`，可以长缓存，但 `data/books.json` 要 `no-store`：前端靠轮询它发现新构建。

压缩实测（2026-12-26，两本书 640 章，本地模拟部署端预压缩 gzip-9 / br-11）：全站 1,332 个文件原始 9.24 MB → gzip 3.73 MB → Brotli 3.16 MB；审阅页深链接首屏（含 CSS/JS 与选中事件的正文上下文）未压缩 170 KB → gzip 65 KB → Brotli 54 KB；阅读页夜明珠第一章 178 KB → 65 KB → 54 KB，穷鬼第一章 237 KB → 83 KB → 69 KB；单章事件分片均值 1.65 KB → gzip 0.64 KB → Brotli 0.49 KB。

改判定的流程只有一条：改 `review/review_decisions.csv` → 重跑构建 → 刷新页面。网页上点不改任何数据。

文档分层组织，先看 `docs/README.md` 文档地图：`guide/`（命令、脚本、流程、排错）、`reference/`（表结构、CSV 约定、产物契约、前端）、`internals/`（构建管线、定位口径、扩展指南）。

## 说明

仓库里的正文均为个人校对用的工作副本，版权归作者与原出版方所有；引用、比对仅限校勘目的。

## 许可

Copyright (C) 2026 aozijx

代码与文档采用 [GPL-3.0-only](LICENSE) 许可，即 GNU General Public License v3.0（仅该版本）。仓库内附带的书籍正文版权归原作者与原出版方所有，不在 GPL 授权范围内。
