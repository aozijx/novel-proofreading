# 小说校对

个人校对用的工作仓库：一本书一个目录，正文、校对事件、人工决策、参照底本各归其位。

## 目录结构

```
小说校对/
├── .github/              # GitHub Pages 发布工作流
├── .audit/               # 写入审计流水：audit.log（JSONL，写事务的 begin / commit / rollback）
├── docs/                 # 文档索引见 docs/README.md
├── scripts/              # 外部脚本；tests/ 放单元、集成与契约测试
├── web/                  # 前端源码（Vite 根）
├── contracts/            # 前后端共享契约与校对类型词表
├── src/
│   ├── engine/           # 引擎：构建、校验、交互命令与写回支撑库（速览见 src/engine/README.md）
│   └── server/           # 自托管写服务：静态托管与 /api/write 写接口
├── baseline/             # 产物回归基线
├── package.json          # npm 脚本与依赖
├── vite.config.js        # 前端构建与开发服务器配置
├── tsconfig.json         # TypeScript 复合工程根（引用 engine / web 两个工程）
├── .env.example          # 自托管写服务环境变量示例
└── <书名>/
    ├── .journal/         # 仅事务进行中存在：未完成时改前原字节与 manifest
    ├── 《书名》作者.txt    # 正文
    ├── book.json         # 书目配置：slug、封面、四份输入的位置
    ├── ledger/           # 校对台账：chapters.csv（章节索引）、events.csv（校对事件）
    ├── review/           # review_decisions.csv（人工决策）
    ├── reference/        # 外部引入、只作参照的书：一版本一子目录（qidian、zhuhai、zxc、huaben）
    └── README.md         # 本书红线与进度
```

每本书一个目录，目录名即书名；这本书校到哪、有哪些红线，看该目录的 README。

## 快速开始

环境：Node.js 24+ 与 npm；依赖与部署见 [docs/guide/deploy.md](docs/guide/deploy.md)。

```bash
npm install
npm run build        # 类型检查 → 前端 → 数据
npm run verify       # 构建 + 测试 + 三表 + 正文编码 + 产物校验（本地与 CI 的一键全量入口）
npm run check        # 类型检查 + 测试 + 三表 + 正文编码 + 产物校验
npm run serve        # 自托管写服务（先 npm run build；配置见 .env.example）
npm run dev          # 开发服务器（先跑一次 npm run build:data）
npm run preview      # 预览完整产物
npm run engine -- locate <书名> <事件ID>     # 交互命令统一入口
node src/engine/cli/baseline.ts capture|verify  # 产物回归基线
```

完整命令与流程见 [docs/guide/cli.md](docs/guide/cli.md)、[docs/guide/scripts.md](docs/guide/scripts.md)、[docs/guide/workflow.md](docs/guide/workflow.md)。

## 数据与产物

一本书的数据是三张表加一份正文：`chapters.csv`（章节索引）、`events.csv`（校对事件）、`review_decisions.csv`（人工决策）与正文 txt。**CSV 是唯一权威**：改数据只改 `ledger/` 与 `review/` 里的表，然后重建；`dist/` 是产物，不手改。列定义、状态机与 ID 规则见 [docs/reference/data-model.md](docs/reference/data-model.md)。

改判定的流程只有一条：改 `review/review_decisions.csv` → 重跑构建 → 刷新页面。静态站（`npm run preview`、Pages）的阅读页改写只保存为浏览器内的待导出补丁，不写服务器，回到仓库后用 `npm run engine -- import-patch <文件> --write` 导入；本地 `npm run dev` 与自托管 `npm run serve` 的阅读页可直接选中段落改写，写回正文与三张 CSV 后自动重建。见 [docs/reference/frontend.md](docs/reference/frontend.md) 的「阅读页改写」。

## 说明

仓库里的正文均为个人校对用的工作副本，版权归作者与原出版方所有；引用、比对仅限校勘目的。

## 许可

Copyright (C) 2026 aozijx

代码与文档采用 [GPL-3.0-only](LICENSE) 许可，即 GNU General Public License v3.0（仅该版本）。仓库内附带的书籍正文版权归原作者与原出版方所有，不在 GPL 授权范围内。
