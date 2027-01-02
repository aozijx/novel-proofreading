# src/engine/：引擎与共享数据

引擎代码在本目录，由 `node src/engine/cli/main.ts` 提供构建、校验、基线与交互命令；前端 `web/` 与引擎共用仓库根 `contracts/` 与 `contracts/category_map.json`。

```
src/engine/
├── README.md                       # 本文件：目录速览与边界
├── cli/                            # 统一入口 main.ts、build/check/scan/trim 等命令入口、产物回归基线 baseline.ts
├── ops/                            # 交互命令：locate / review / event 与参数解析
├── write/                          # 阅读页写回领域：文本写操作、请求解析、错误码、文本辅助、事务日志、事务与补丁
├── audit/                          # 写入审计流水：写前 begin、写后 commit / rollback
├── books/                          # 封面（Sharp 转码）、参照来源字典
├── text/                           # Unicode 码点/分行/空白、标点集合、正文解析、jieba 分词（segment.ts）
├── ledger/                         # 三表模型、输入装载、事件 ID、行索引与校验（词表读 contracts/category_map.json）
├── proofread/                      # 事件铸造、定位、匹配、冲突、扫描对照与词边界候选算法
├── build/                          # 构建模型、分片、清单、指纹、目录与构建编排
├── validate/                       # Ajv Schema 校验、产物校验、正文编码扫描
│   └── schemas/                    # JSON Schema（book / event / patch）
├── io/                             # JSON、CSV、哈希、文件系统
└── common/                         # 常量、配置、路径、展示文本、书级写锁、配置正则
```

## 边界

- **与 `scripts/` 的分界**：涉及仓库外部世界的操作归 `scripts/`，仅涉及仓库内台账与产物的操作归 `src/engine/`。
- **与前端的分界**：引擎只把书籍数据写入 `<out>/data/`，`web/` 不引用 `src/engine/` 的模块，两边只共享仓库根 `contracts/`（契约与 `contracts/category_map.json`）。

## 共享数据

- `contracts/category_map.json`：校对类型词表，`check tables` 与构建校验据此检查归属；服务端与 patch 模式经 `contracts/write.ts` 的 `categoryVocabularyFromMap()` 共用同一份适配。路径按代码模块位置定位，与 `WRITE_ROOT` 无关；写入校验与下发前端的词表始终同源。
- `validate/schemas/*.json`：JSON Schema，由 Ajv 加载；修改 Schema 会改变 `build_version`。

## 文档

- [docs/guide/cli.md](../../docs/guide/cli.md)
- [docs/internals/engine.md](../../docs/internals/engine.md)
- [docs/internals/testing.md](../../docs/internals/testing.md)
