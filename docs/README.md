# 文档地图

`docs/` 按「操作 → 参考 → 实现」三层组织。各层只写本层内容，不相互重复。

| 层 | 目录 | 内容 | 适用场景 |
|---|---|---|---|
| 操作层 | `guide/` | **操作步骤**：命令、脚本用法、改表与改正文的顺序、报错处理 | 日常校对、入账与维护 |
| 参考层 | `reference/` | **定义与契约**：三表列定义、产物 JSON 字段、前端页面口径、CSV 书写约定 | 查阅字段、核对契约、写表前确认口径 |
| 实现层 | `internals/` | **实现说明**：构建五阶段、定位与复核口径、扩展点 | 修改 `src/engine/` 代码前 |

## 操作层 `guide/`

- [cli.md](guide/cli.md)：统一 Node 入口的全部命令（`build`/`check`/`page`/`locate`/`review`/`scan`/`trim`/`event`）与 npm 命令总表、参数、退出码、典型流程、配置覆盖
- [scripts.md](guide/scripts.md)：`scripts/` 四个外部脚本的用法（抓起点、GBK 转码、逐章合并、导出 CRLF 副本）
- [workflow.md](guide/workflow.md)：校对与入账流程（改表、改正文、重算章节哈希、重铸事件 ID）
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
- [ts-migration.md](internals/ts-migration.md)：引擎目录结构、共享契约与运行时校验、依赖与产物回归基线、Unicode/序列化与 `build_version` 口径

## `docs/` 之外的文档

| 位置 | 内容 |
|---|---|
| 根 [README.md](../README.md) | 仓库约定：目录结构、编码换行、通用校改体例、易混用字速查、许可 |
| `<书名>/README.md` | 单书红线与进度（人名、异文、屏蔽段、补录明细） |
| `<书名>/reference/README.md` | 该书的参照本登记与用法 |
| [src/engine/README.md](../src/engine/README.md) | TS 引擎目录与共享数据（词表与 Schema）、与 `scripts/` 的分界、命名与参数约定 |

## 维护约定

- 命令与脚本参数只写在 `guide/cli.md`、`guide/scripts.md`；代码文件的注释只说明模块职责与口径，不记录用法，也不引用文档路径。
- 字段增删改先改 `reference/`，再改共享契约 `src/engine/shared/contracts/`、前端校验 `web/core/validate/`、引擎校验 `src/engine/validate/` 与 `src/engine/validate/schemas/`。
- 文档之间使用相对路径互链，不写绝对路径。
