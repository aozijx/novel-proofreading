# 常见报错与处理

## 构建与校验

| 报错 | 原因 | 处理 |
|---|---|---|
| `chapters.csv N 行，正文解析出 M 章` | 正文增删了章节，表未同步 | 补表或恢复正文 |
| `content_hash 与正文不一致` | 正文被修改，`chapters.csv` 未更新 | 按 [workflow.md](workflow.md) 第 3 节重算该章 `content_hash` 并写回表 |
| `缺列：[...]` | 表头被修改 | 补回该列（`src/engine/shared/constants/index.ts` 的 `REQUIRED_FIELDS`） |
| `有 N 条决策找不到事件` | 删除事件时未删除对应决策 | 删除对应决策行 |
| `某事件没有对应决策` | 新增事件时未创建决策 | 补充 `pending` 决策 |
| `span 越界` / `anchor 不一致且无法唯一定位` | 偏移量过期，或同一片段在该段中出现多次 | 用 `npm run engine -- locate <书> <事件>` 查看，补充 `occurrence` 或将偏移留空；唯一匹配时构建会自动迁移 |
| `未配置的参照来源` | `reference_source` 未登记 | 在 `book.json` 的 `reference_sources` 中添加 |
| `构建工具已变，需要重建` | `src/engine/` 源码、schema 或类别映射已修改，产物仍是旧版 | 重新执行 `build` |
| `[告警] index.json ... 超过告警线` | 索引随章节数或事件字段增长 | 查看 `check products` 的 `[统计]`（原始/gzip 大小、章均字节），按需精简字段或评估加载性能；告警不阻止构建 |
| `cover.webp ... 超出 24 KB 预算` | 封面未缩放或转码未生效 | 检查 Sharp 是否安装成功（`npm install`）；正常构建应生成 168px 高的 WebP |
| 构建中途失败，目标书籍旧数据仍在 | 数据先写入临时目录并校验，通过后才同步 | 按报错修复后重新执行构建；`dist/` 不入库，不会丢失历史数据 |
| `dist/` 只有页面没有 `data/` | `npm run build:web` 会清空 `dist/`，之后未重建数据 | 执行 `npm run build`（前端 + 数据）或单独补 `npm run build:data` |
| `npm run dev` 页面报 404 / 无法读取 `data/books.json` | 尚未生成数据，或 `dist/data/` 被清空 | 先执行 `npm run build:data`，再刷新页面 |
| 封面转码失败（`封面转码失败：…`） | 源图损坏、格式不支持，或 Sharp 未正确安装 | 先执行 `npm install` 确认 Sharp 可用；仍失败时检查书目录里的封面源文件，必要时换成标准 PNG/WebP/JPG |
| `npm run build` 在 `tsc --noEmit` 阶段报类型错误 | 前端模块与共享契约（`src/engine/shared/contracts/`）、`web/types/` 或 DOM 类型不符 | 按报错文件修正；可单独执行 `npm run typecheck` 复现 |
| `npm test` 失败，报产物字段缺失或定位形态不符 | 真实产物与 JSON Schema、TS 类型或运行时解析不同步 | 先跑 `npm run build:data` 确保 `dist/data` 为最新产物；若仍失败，按报错检查对应校验模块（`web/core/validate/`、`src/engine/validate/`）与 schema |
| `npm test` 报找不到 `dist/data` | 尚未构建数据 | 先执行 `npm run build:data` 再跑 `npm test` |
| `node src/engine/cli/baseline.ts verify` 报差异 | 当前 `dist/data` 与 `baseline/artifacts.json` 不一致：数据/产物有意变更，或引擎实现出现回归 | 确认差异属于本次有意改动后执行 `node src/engine/cli/baseline.ts capture` 更新基线；否则按差异路径（`digests.events` / `digests.locations` / `digests.texts` / `tree_sha256` 等）排查实现 |
| 运行 `src/engine/` 下 TS 命令报未知扩展名 `.ts` 或类型语法错误 | Node.js 版本低于 24，不支持原生类型剥离 | 升级到 Node.js 24+（`engines.node >= 24`），并确认 `node` 指向该版本 |
| 编辑器提示 `tsconfig.json` 无法从 `schemastore.org` 加载架构（json 65541） | 离线或网络受限，VS Code 尝试下载在线 JSON Schema | 仓库 `.vscode/settings.json` 已关闭 schema 下载并为 `tsconfig.json` 指定本地内联 schema；若仍显示旧提示，重开窗口或执行「Developer: Reload Window」 |
| `npm run engine -- page` 报打包失败 | 单页导出经 Vite 打包审阅页脚本 | 确认已执行 `npm install` 且 Node.js 24+ 可用；若提示缺少 `dist/data`，先执行 `npm run build:data` 或 `npm run build` |

## 事件 ID 与重铸

| 现象 | 原因 | 处理 |
|---|---|---|
| 修改 `subcategory` 后 `check tables` 报 ID 相关错误 / 决策对不上 | `subcategory` 参与 `event_id` 哈希，ID 已变化但未重铸 | 先执行 `event regen <书>` 干跑确认，再执行 `--apply` |
| `event regen` 报「有碰撞，先别写」 | 去重后条数少于总行数，存在两条 payload 完全相同 | 查找重复行（同章、同段、同改动），删除重复行或修改到可区分后再执行 regen |
| regen 后多出若干「同子类」的 ID 变化 | 同 payload 的兄弟行 `dup_index` 前移 | 正常现象；确认两张表已同步即可 |
| 修改 `description` 后 ID 未变化 | 描述不参与哈希 | 检查表中文字是否已写入；只有位置、改动文本、`subcategory` 会改变 ID |

## 复核与对照

| 现象 | 原因 | 处理 |
|---|---|---|
| `review` 报「起点原文不在仓库里。先跑…」 | 起点逐章 txt 未抓取（被 `.gitignore` 忽略） | 先执行 `python3 scripts/fetch_qidian.py <书>`，或将 `-o` 指向已有对照表 |
| `review` 中大量「来源无对照」 | 来源未覆盖这些章节（起点仅收免费章；夜明珠无起点来源） | 此类条目供人工判断，不属于错误；结论写入 `review_decisions.note` |
| `locate` 报「章节表里没有 ch_…」/「段落不在标注章」 | 事件标注的章节或段落与当前正文不一致 | 用 `locate` 核对章号，修改事件表的 `chapter_id` / `paragraph_id` |

## 仓库卫生

| 现象 | 原因 | 处理 |
|---|---|---|
| `check hygiene` 报带 BOM / 非 UTF-8 | 正文 `.txt` 被保存成带 BOM 或非 UTF-8 编码 | 用编辑器另存为 UTF-8 无 BOM 后重跑；换行由 `.gitattributes`/`.editorconfig` 保证，CSV 的 BOM 由 CSV 读写层保证 |
| 文本文件中混入 `\r` | 外部脚本或 Windows 工具写出 | 同上；脚本写出统一使用 `newline="\n"` |
