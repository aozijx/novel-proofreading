# src/engine/：TS 引擎与共享数据

引擎代码与共享数据都在本目录（TypeScript，Node.js 24+ 直接运行）：构建、校验、基线与全部交互命令都由 `node src/engine/cli/main.ts` 提供。前端 `web/` 与引擎共用仓库根 `shared/contracts/` 的数据契约与数据文件。

```
src/engine/
├── README.md                       # 本文件：目录速览与边界
├── cli/                            # 统一入口 main.ts、build/products 命令入口、产物回归基线 baseline.ts
├── ops/                            # 交互命令：locate / review / scan / trim / event 与参数解析
├── books/                          # 封面（Sharp 转码）、参照来源字典
├── text/                           # Unicode 码点/分行/空白、标点集合、正文解析
├── ledger/                         # 三表模型与校验；category_map.json 校对类型词表
├── proofread/                      # 事件铸造、定位、匹配、冲突
├── build/                          # 输入、分片、清单、指纹、构建编排
├── validate/                       # Ajv Schema 校验、产物校验、正文编码检查
│   └── schemas/                    # JSON Schema（book / event）
├── io/                             # JSON、CSV、哈希、文件系统
└── shared/                         # 常量、配置、路径、展示文本、配置正则
```

## 边界

- **与 `scripts/` 的分界**：涉及仓库外部世界的操作归 `scripts/`（抓取起点、转码、合并、CRLF 导出，用法见 [docs/guide/scripts.md](../../docs/guide/scripts.md)），仅涉及仓库内台账与产物的操作归 `src/engine/`（构建、校验、定位、复核、扫描对照、收敛核对与事件操作）。
- **与前端构建的分界**：引擎只把书籍数据写入 `<out>/data/`，不复制 `web/`、不清空输出根；`web/` 由根目录的 Vite 构建到 `dist/`；npm scripts 负责编排先后顺序。全量数据构建会清理已失效的书籍数据目录，单书构建保留其他书籍；`books.json` 每次构建后按当前已有数据的书目重写。
- **与前端源码的分界**：`web/` 不引用 `src/engine/` 下的任何模块，两边只共享仓库根 `shared/contracts/`；契约测试会断言这一点。

## 共享数据

- `ledger/category_map.json`：校对类型词表（primary 9 类 / secondary 85 类，二级归属唯一），`check tables` 与构建校验据此检查 `category` / `subcategory` 归属。
- `validate/schemas/*.json`：JSON Schema（Draft 2020-12），由 Ajv 在构建、产物校验与契约测试中加载；修改 Schema 会改变 `build_version`，需要重建产物。

这两份数据源随源码计入 `build_version`；前端不直接读取它们，类型通过 `shared/contracts/` 共享，Schema 由 `scripts/test-contracts.mjs` 对照真实产物校验。

## 文档

- 命令、参数、退出码与典型流程：[docs/guide/cli.md](../../docs/guide/cli.md)
- 引擎结构、共享契约、边界、回归基线、运行与代码约定：[docs/internals/engine.md](../../docs/internals/engine.md)
- 测试分层与固定样本：[docs/internals/testing.md](../../docs/internals/testing.md)
- 模块注释只说明职责与口径，不写用法、不引用文档路径；文档维护规则见 [docs/README.md](../../docs/README.md)。
