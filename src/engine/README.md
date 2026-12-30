# src/engine/：引擎与共享数据

引擎代码与共享数据都在本目录，由 `node src/engine/cli/main.ts` 提供构建、校验、基线与交互命令；前端 `web/` 与引擎共用仓库根 `shared/contracts/`。

```
src/engine/
├── README.md                       # 本文件：目录速览与边界
├── cli/                            # 统一入口 main.ts、build/products 命令入口、产物回归基线 baseline.ts
├── ops/                            # 交互命令：locate / review / scan / trim（jieba 候选与定位白名单）/ event 与参数解析
├── books/                          # 封面（Sharp 转码）、参照来源字典
├── text/                           # Unicode 码点/分行/空白、标点集合、正文解析、jieba 分词（segment.ts）
├── ledger/                         # 三表模型与校验；category_map.json 校对类型词表
├── proofread/                      # 事件铸造、定位、匹配、冲突
├── build/                          # 输入、分片、清单、指纹、构建编排
├── validate/                       # Ajv Schema 校验、产物校验、正文编码检查
│   └── schemas/                    # JSON Schema（book / event / patch）
├── io/                             # JSON、CSV、哈希、文件系统
└── shared/                         # 常量、配置、路径、展示文本、配置正则
```

## 边界

- **与 `scripts/` 的分界**：涉及仓库外部世界的操作归 `scripts/`，仅涉及仓库内台账与产物的操作归 `src/engine/`。
- **与前端的分界**：引擎只把书籍数据写入 `<out>/data/`，`web/` 不引用 `src/engine/` 的 TypeScript 模块，两边只共享 `shared/contracts/`；唯一例外是 patch 模式构建期引用 `ledger/category_map.json`（纯 JSON 词表）。

## 共享数据

- `ledger/category_map.json`：校对类型词表，`check tables` 与构建校验据此检查归属。
- `validate/schemas/*.json`：JSON Schema，由 Ajv 加载；修改 Schema 会改变 `build_version`。

## 文档

- [docs/guide/cli.md](../../docs/guide/cli.md)
- [docs/internals/engine.md](../../docs/internals/engine.md)
- [docs/internals/testing.md](../../docs/internals/testing.md)
