# 文档地图

`docs/` 按「操作 → 参考 → 实现」三层组织，各层只写本层内容，不相互重复。仓库级通用规则集中在本目录，根 [README.md](../README.md) 只做入口；只对某一本书成立的内容写在该书目录的 `README.md` 与该书 `reference/README.md`。

| 层 | 目录 | 内容 | 适用场景 |
|---|---|---|---|
| 操作层 | `guide/` | **操作步骤与通用约定**：命令、脚本用法、校对体例、仓库与协作约定、构建部署、改表与改正文的顺序、报错处理 | 日常校对、入账、维护与发布 |
| 参考层 | `reference/` | **定义与契约**：三表列定义、产物 JSON 字段、前端页面口径、CSV 书写约定 | 查阅字段、核对契约、写表前确认口径 |
| 实现层 | `internals/` | **实现说明**：引擎结构、构建五阶段、定位与复核口径、扩展点、测试体系 | 修改 `src/engine/` 或 `web/` 代码前 |

## 操作层 `guide/`

- [cli.md](guide/cli.md)：统一 Node 入口的全部命令（`build`/`check`/`locate`/`review`/`scan`/`trim`/`event`）与 npm 命令总表、参数、退出码、典型流程、配置覆盖
- [scripts.md](guide/scripts.md)：`scripts/` 四个外部脚本的用法（抓起点、GBK 转码、逐章合并、导出 CRLF 副本）
- [workflow.md](guide/workflow.md)：校对与入账流程（改表、改正文、重算章节哈希、重铸事件 ID、提交与发布步骤）
- [editorial.md](guide/editorial.md)：通用校对体例（通用注意事项、校改体例、易混用字速查）
- [conventions.md](guide/conventions.md)：仓库与协作约定（通用与单书分工、目录与命名、编码与换行、工具链与编辑器、生成物忽略规则、提交与检查）
- [deploy.md](guide/deploy.md)：构建、部署与发布（环境与依赖、Vite/TS 分工与构建顺序、静态托管与缓存、gzip/Brotli 压缩、GitHub Actions）
- [troubleshooting.md](guide/troubleshooting.md)：常见报错与处理

## 参考层 `reference/`

- [data-model.md](reference/data-model.md)：三表列定义、ID 铸造规则、状态机、表级校验清单
- [csv-conventions.md](reference/csv-conventions.md)：CSV 书写约定（文件层、引号与标点、词表口径、改前/改后写法、排序）
- [artifacts.md](reference/artifacts.md)：产物 JSON 契约（`books.json`、`index.json`、章分片、事件对象、`manifest.json`、`needs_review.csv`）
- [frontend.md](reference/frontend.md)：`web/` 模块结构、页面展示口径、缓存与路由

## 实现层 `internals/`

- [pipeline.md](internals/pipeline.md)：构建管线五阶段、统计口径、版本号、落盘与不变量
- [locating.md](internals/locating.md)：定位口径（仅查标注章）与句级复核口径
- [extending.md](internals/extending.md)：扩展指南（加类型、加列、加书、加参照来源）
- [engine.md](internals/engine.md)：引擎目录结构、与 `scripts/` 和前端构建的边界、共享数据文件、共享契约与运行时校验、依赖与产物回归基线、运行与代码约定、Unicode/序列化与 `build_version` 口径
- [testing.md](internals/testing.md)：测试入口与命令、契约测试、引擎单元/集成测试、固定样本、与基线的关系、新增测试的放置

## `docs/` 之外的文档

| 位置 | 内容 |
|---|---|
| 根 [README.md](../README.md) | 仓库入口：文档地图、目录结构、快速开始、数据与产物摘要、许可 |
| `<书名>/README.md` | 单书红线与进度（人名、异文、屏蔽段、补录明细） |
| `<书名>/reference/README.md` | 该书的参照本登记与用法 |
| [src/engine/README.md](../src/engine/README.md) | 引擎目录速览、与 `scripts/` 和前端构建的边界、共享数据文件入口 |

## 维护约定

- 命令与脚本参数只写在 `guide/cli.md`、`guide/scripts.md`；其他文档提到命令只写用途并链接过去，不另抄参数表。
- 代码文件注释只说明模块职责与口径，不记录用法，也不引用文档路径；用法统一写进 `docs/`。
- 字段增删改先改 `reference/`，再改共享契约 `shared/contracts/`、前端校验 `web/core/validate/`、引擎校验 `src/engine/validate/` 与 `src/engine/validate/schemas/`。
- 通用规则写 `docs/`，只对某一本书成立的内容写书目录 README；同一内容只留一处，其他位置链接，不复制。
- 命令、配置、契约或测试结构变化时同步对应文档：命令 → `guide/cli.md`，脚本 → `guide/scripts.md`，产物字段 → `reference/artifacts.md`，引擎结构与构建指纹 → `internals/engine.md`，测试分层 → `internals/testing.md`，依赖与部署 → `guide/deploy.md`。
- 文档之间使用相对路径互链，不写绝对路径。
- 占位统一用尖括号：中文占位用统一名称（`<书名>`、`<事件ID>`、`<命令>`、`<目录>`、`<路径>`、`<OCR目录>`），路径与字段占位沿用实际标识（`<out>`、`<slug>`、`<vol>`、`<chapter_id>`、`<event_id>`、`<data_version>`）；同一含义只用一个写法，不混用大小写或简写。
