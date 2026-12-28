# 文档索引

- [guide/cli.md](guide/cli.md)：命令、参数、退出码与典型流程
- [guide/scripts.md](guide/scripts.md)：`scripts/` 外部脚本用法
- [guide/workflow.md](guide/workflow.md)：改表、改正文、重铸 ID、提交与发布
- [guide/editorial.md](guide/editorial.md)：通用校对体例与易混用字
- [guide/conventions.md](guide/conventions.md)：目录命名、编码换行、提交与检查
- [guide/deploy.md](guide/deploy.md)：构建、部署与发布
- [guide/troubleshooting.md](guide/troubleshooting.md)：常见报错与处理
- [reference/data-model.md](reference/data-model.md)：三表列定义、ID 规则、状态机
- [reference/csv-conventions.md](reference/csv-conventions.md)：CSV 书写约定
- [reference/artifacts.md](reference/artifacts.md)：产物 JSON 契约
- [reference/frontend.md](reference/frontend.md)：`web/` 模块结构、页面口径、缓存与路由
- [internals/engine.md](internals/engine.md)：引擎结构、共享契约、回归基线、代码约定
- [internals/pipeline.md](internals/pipeline.md)：构建管线与版本号
- [internals/locating.md](internals/locating.md)：定位与复核口径
- [internals/extending.md](internals/extending.md)：扩展指南
- [internals/testing.md](internals/testing.md)：测试分层与固定样本

单书红线与进度见各书目录的 `README.md`，参照本登记见该书 `reference/README.md`；引擎目录速览见 [src/engine/README.md](../src/engine/README.md)。

## 维护约定

- 通用规则写 `docs/`，只对某一本书成立的内容写书目录 README；同一内容只留一处，其他位置链接，不复制。
- 命令与脚本参数只写在 `guide/cli.md`、`guide/scripts.md`。
- 代码注释只说明模块职责与口径，不写用法，也不引用文档路径。
- 字段增删改先改 `reference/`，再改共享契约 `shared/contracts/`、前端校验 `web/core/validate/`、引擎校验 `src/engine/validate/` 与 `src/engine/validate/schemas/`。
- 命令、配置、契约或测试结构变化时同步对应文档；文档之间使用相对路径互链，不写绝对路径。
- 占位统一用尖括号：中文占位用统一名称（`<书名>`、`<事件ID>`、`<命令>`、`<目录>`、`<路径>`、`<OCR目录>`），路径与字段占位沿用实际标识（`<out>`、`<slug>`、`<vol>`、`<chapter_id>`、`<event_id>`、`<data_version>`）；同一含义只用一个写法。
