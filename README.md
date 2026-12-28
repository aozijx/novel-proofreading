# 小说校对

个人校对用的工作仓库：一本书一个目录，正文、校对事件、人工决策、参照底本各归其位。

正文只留当前稿，不留「原版／修改版」副本；哪一轮改了什么、为什么改，看事件表与 git 提交。校对台 `web/` 只读，数据全部由表构建而来。

## 文档怎么找

通用规则集中在 [docs/](docs/README.md)，本文件只做仓库入口与快速开始；完整地图与维护约定见 [docs/README.md](docs/README.md)。判断标准：**换个书名也照样成立的话写进 `docs/`；只对某一本书成立的话写进那本书的 README。**

| 想知道什么 | 看哪里 |
|---|---|
| 校对体例、通用判断、易混用字 | [docs/guide/editorial.md](docs/guide/editorial.md) |
| 仓库命名、编码换行、提交与检查 | [docs/guide/conventions.md](docs/guide/conventions.md) |
| 命令、脚本、流程、排错 | [cli.md](docs/guide/cli.md)、[scripts.md](docs/guide/scripts.md)、[workflow.md](docs/guide/workflow.md)、[troubleshooting.md](docs/guide/troubleshooting.md) |
| 构建、部署与发布 | [docs/guide/deploy.md](docs/guide/deploy.md) |
| 表结构与 CSV 写法、产物契约、前端 | [data-model.md](docs/reference/data-model.md)、[csv-conventions.md](docs/reference/csv-conventions.md)、[artifacts.md](docs/reference/artifacts.md)、[frontend.md](docs/reference/frontend.md) |
| 引擎结构、构建管线、定位、扩展、测试 | [engine.md](docs/internals/engine.md)、[pipeline.md](docs/internals/pipeline.md)、[locating.md](docs/internals/locating.md)、[extending.md](docs/internals/extending.md)、[testing.md](docs/internals/testing.md) |
| 某本书特有的红线、异文、进度 | `<书名>/README.md` |

## 目录结构

```
小说校对/
├── README.md             # 本文件：仓库入口
├── docs/                 # 文档：guide/（操作与通用约定）、reference/（参考与契约）、internals/（实现与测试），地图见 docs/README.md
├── scripts/              # 外部边界：fetch_qidian、merge_source、gbk_to_utf8、export_crlf（均 Node）；tests/ 引擎测试（unit/ 纯逻辑与固定样本，integration/ 真实数据与构建）
├── web/                  # 前端源码（Vite 根，TypeScript）：审阅页 index.html、阅读页 reader/index.html、组件与样式
├── shared/               # 前后端共享契约（纯类型与枚举常量，无 Node 依赖）：书目、章节、事件
├── src/                  # TS 引擎（src/engine/）：构建、校验、基线、交互命令与共享数据（词表、Schema）；Node 24+ 直接运行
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

每本书一个目录，目录名即书名；这本书校到哪、有哪些红线，看该目录的 README。目录命名、`ledger/` 与 `reference/` 的分工见 [docs/guide/conventions.md](docs/guide/conventions.md)。

## 快速开始

环境：Node.js 24+（`engines.node >= 24`）与 npm；依赖、职责分工与部署见 [docs/guide/deploy.md](docs/guide/deploy.md)。

```bash
npm install
npm run build        # 类型检查 → Vite 前端 → TS 引擎数据，得到完整 dist/
npm run check        # 类型检查 + 测试 + 三表 + 正文编码 + 产物校验
npm run dev          # 开发服务器（先跑一次 npm run build:data）
npm run preview      # 预览完整产物
npm run engine -- locate 夜明珠 ev_b1e83b1d   # 交互命令统一入口
node src/engine/cli/baseline.ts capture|verify  # 产物回归基线（不占 npm 脚本）
```

完整命令表、参数、退出码与典型流程见 [docs/guide/cli.md](docs/guide/cli.md)；外部脚本见 [docs/guide/scripts.md](docs/guide/scripts.md)；改表、改正文、重铸 ID 的流程见 [docs/guide/workflow.md](docs/guide/workflow.md)。

## 数据与产物

一本书的数据是三张表加一份正文：`chapters.csv`（章节索引）、`events.csv`（校对事件）、`review_decisions.csv`（人工决策）与正文 txt，全部在书目录下。**CSV 是唯一权威**：改数据只改 `ledger/` 与 `review/` 里的表，然后重建；`dist/` 是产物，不手改。列定义、状态机与 ID 规则见 [docs/reference/data-model.md](docs/reference/data-model.md)。

改判定的流程只有一条：改 `review/review_decisions.csv` → 重跑构建 → 刷新页面。网页上点不改任何数据。

数据由 TS 引擎写到 `dist/data/`，前端由 Vite 从 `web/` 构建到 `dist/`，共享类型在 `shared/contracts/`；构建与部署细节见 [docs/guide/deploy.md](docs/guide/deploy.md)，产物契约见 [docs/reference/artifacts.md](docs/reference/artifacts.md)，前端结构见 [docs/reference/frontend.md](docs/reference/frontend.md)，引擎结构见 [docs/internals/engine.md](docs/internals/engine.md)。

## 说明

仓库里的正文均为个人校对用的工作副本，版权归作者与原出版方所有；引用、比对仅限校勘目的。

## 许可

Copyright (C) 2026 aozijx

代码与文档采用 [GPL-3.0-only](LICENSE) 许可，即 GNU General Public License v3.0（仅该版本）。仓库内附带的书籍正文版权归原作者与原出版方所有，不在 GPL 授权范围内。
