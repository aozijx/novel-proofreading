# 常见报错与处理

## 构建与校验

| 报错 | 原因 | 处理 |
|---|---|---|
| `chapters.csv N 行，正文解析出 M 章` | 正文增删了章节，表未同步 | 补表或恢复正文 |
| `content_hash 与正文不一致` | 正文被修改，`chapters.csv` 未更新 | 按 [workflow.md](workflow.md) 第 3 节重算该章 `content_hash` 并写回表 |
| `缺列：[...]` | 表头被修改 | 补回该列（`src/engine/common/constants/index.ts` 的 `REQUIRED_FIELDS`） |
| `有 N 条决策找不到事件` | 删除事件时未删除对应决策 | 删除对应决策行 |
| `某事件没有对应决策` | 新增事件时未创建决策 | 补充 `pending` 决策 |
| `span 越界` / `anchor 不一致且无法唯一定位` | 偏移量过期，或同一片段在该段中出现多次 | 用 `npm run engine -- locate <书名> <事件ID>` 查看，补充 `occurrence` 或将偏移留空；唯一匹配时构建会自动迁移 |
| `未配置的参照来源` | `reference_source` 未登记 | 在 `book.json` 的 `reference_sources` 中添加 |
| `构建工具已变，需要重建` | `src/engine/` 或共享契约 `contracts/` 的构建相关源码、schema 或类别映射已修改，产物与当前构建工具不一致 | 重新执行 `build` |
| `[告警] index.json ... 超过告警线` | 索引随章节数或事件字段增长 | 查看 `check products` 的 `[统计]`（原始/gzip 大小、章均字节），按需精简字段或评估加载性能；告警不阻止构建 |
| `cover.webp ... 超出 24 KB 预算` | 封面未缩放或转码未生效 | 检查 Sharp 是否安装成功（`npm install`）；正常构建应生成 168px 高的 WebP |
| 构建中途失败，目标书籍旧数据仍在 | 只原子替换有变化的文件并记住旧字节，校验不通过即按备份原样还原 | 按报错修复后重新执行构建 |
| `dist/` 只有页面没有 `data/` | `build:web` 清空了 `dist/`，之后未重建数据 | 执行 `npm run build` 或补 `npm run build:data` |
| `npm run dev` 页面报 404 / 无法读取 `data/books.json` | 尚未生成数据 | 先执行 `npm run build:data`，再刷新页面 |
| `npm run serve` 启动失败，报 `WRITE_AUTH_MODE=none 只能绑定 loopback` | `none` 模式下 `WRITE_HOST` 不是 loopback 地址 | 改回 `127.0.0.1` / `localhost`，或改用 `WRITE_AUTH_MODE=token` / `basic` 并提供凭据 |
| `npm run serve` 启动失败，报 `WRITE_DIST_DIR 必须落在 WRITE_ROOT 内` | 静态目录越出仓库根 | 把 `WRITE_DIST_DIR` 改成 `WRITE_ROOT` 内的相对路径（默认 `dist`），不要指向根目录或外部目录 |
| `npm run serve` 页面 404 / 无 `index.html` | 启动前没有构建，或 `WRITE_DIST_DIR` 指错 | 先执行 `npm run build`，确认 `dist/index.html` 存在 |
| `npm run serve` 写入一直 401 | `token` / `basic` 模式凭据不匹配，或浏览器保存了旧令牌 | 核对 `.env` 的 `WRITE_TOKEN` / `WRITE_BASIC_*`；`token` 模式清掉 `localStorage` 的 `proofread:write-token` 后重试 |
| `npm run serve` 写接口回 403 `Host 不允许` | `none` 模式只接受 loopback 直连，反向代理转发了公网 `Host` | 改用 `WRITE_AUTH_MODE=token` / `basic`，或直接访问 `127.0.0.1` / `localhost` |
| 封面转码失败（`封面转码失败：…`） | 源图损坏、格式不支持，或 Sharp 未正确安装 | 先执行 `npm install` 确认 Sharp 可用；仍失败时检查书目录里的封面源文件，必要时换成标准 PNG/WebP/JPG |
| `npm run build` 在 `tsc -b` 阶段报类型错误 | 前端模块与共享契约（`contracts/`）、`web/types/` 或 DOM 类型不符；引擎侧则可能误用了前端/Node 之外的类型 | 按报错文件与所属工程（`tsconfig.engine.json` / `tsconfig.web.json`）修正；可单独执行 `npm run typecheck` 复现 |
| `npm test` 失败，报产物字段缺失或定位形态不符 | 真实产物与 Schema、类型或解析不同步 | 先跑 `npm run build:data`；仍失败时按报错检查 `web/core/validate/`、`src/engine/validate/` 与 schema |
| `npm test` 跳过真实产物用例并提示缺少 `dist/data` | 尚未构建数据；`npm test` 不自举构建 | 需要这些用例时先执行 `npm run build:data`，或直接跑 `npm run verify` |
| `node src/engine/cli/baseline.ts verify` 报差异 | 当前 `dist/data` 与 `baseline/artifacts.json` 不一致：数据/产物有意变更，或引擎实现出现回归 | 确认差异属于本次有意改动后执行 `node src/engine/cli/baseline.ts capture` 更新基线；否则按差异路径（`digests.events` / `digests.locations` / `digests.texts` / `tree_sha256` 等）排查实现 |
| 运行 `src/engine/` 下 TS 命令报未知扩展名 `.ts` 或类型语法错误 | Node.js 版本低于 24 | 升级到 Node.js 24+ |
| 编辑器提示 `tsconfig.json` 无法加载架构 | VS Code 尝试下载在线 JSON Schema | 仓库已指定本地 schema；仍提示时重开窗口 |

## 阅读页改写（server / patch 模式）

| 现象 | 原因 | 处理 |
|---|---|---|
| 页面上没有「改选区 / 改整段」浮动按钮 | 能力探测为只读（`mode=off` 或 `write_text=false`），或只点了段落没有选中文字（折叠光标），或选区跨段、落在正文之外，或段落带敏感占位（`data-masked`） | 静态站与 `npm run preview` 是 patch 模式，`npm run dev` 与 `npm run serve` 是 server 模式；在同一个 `.reader-paragraph` 内选中文字；带敏感占位的段落先在纠错栏确认查看、重渲染后再改 |
| 保存报「当前数据不是最新构建，请先执行 npm run build:data」 | `dist/data` 与源文件摘要不一致，前后统计与重叠判断不可信 | 先跑 `npm run build:data`，刷新页面再改 |
| 保存报「正文已变化，请重新选择」 | 段落文本或选区切片与当前正文不一致（正文被外部改动，或页面还是旧数据） | 刷新页面重新选中；确认没有别的进程同时改正文 |
| 保存报「选区与既有校对记录重叠，请先处理已有记录或缩小范围」 | 改动核落在本章既有已定位事件的区间内 | 先处理或删除旧事件，或把选区缩到不与旧记录重叠的位置 |
| 保存报「暂不支持删除段尾文字」/「被删文字在本段其他位置仍出现，无法按纯删字登记」 | 纯删在正文里没有可作 anchor 的窗口，或删掉的字在改写后的段落别处仍存在 | 保留一个字、改为替换写法，或调整选区位置 |
| 保存报「改写会改变卷章或段落结构，已取消」 | 改写文本里带了换行、空行或章节标题样式 | 去掉换行；不能借改写新建或拆分段落 |
| 保存报「此改动会使既有校对记录无法定位或产生冲突，已取消写入」 | 重建后 `unresolved` / `needs_review` / `conflicts` 会增加（通常是旧事件被改得无法按 `anchor_text` 重定位） | 缩小改动范围，先处理受影响的既有记录；正文与三张表已回滚，无需手工还原 |
| 保存成功但页面仍是旧正文 | 开发服务器的 `/data/*` 读的是 `dist/data`，或浏览器还持有旧分片；patch 模式正文本来就不会乐观改写 | 确认构建日志无报错；server 模式页面会在收到 `proofread:data-changed` 后静默重载，仍未更新时手动刷新；patch 模式看顶栏「待导出」 |
| 纠错栏没有「撤销」按钮 | 该事件不是阅读页改写（`tags` 无「阅读页改写」），或当前是 patch / 只读模式 | 普通事件改表回退；server 模式（`npm run dev` / `npm run serve`）下才会出现该按钮；patch 模式删除待导出补丁即可 |
| 撤销报「正文已被改动，无法撤销这条改写」 | 改写后正文又被改过，按改动核还原不上 | 用 git 还原该书的正文与三张表，或手工改回后再删行 |
| 撤销报「删除这条记录会改变其他事件的 ID」 | 删掉这行会让同 payload 的兄弟行 `dup_index` 前移 | 先 `event regen` 干跑确认，再手工删除两张表的对应行 |
| `/api/write/*` 返回 404 / 403 / 401 | 写接口只在 `npm run dev` 与 `npm run serve` 存在，要求同源、`Content-Type: application/json` 与 `X-Proofread-Write: 1`；`serve` 的 `token` / `basic` 模式还要求鉴权 | 用对应服务器打开页面；`token` 模式在提示时输入 `WRITE_TOKEN`，`basic` 模式按浏览器提示登录 |
| 静态站保存后提示待导出，但正文没变 | patch 模式只把补丁存在浏览器，不写服务器 | 在顶栏「待导出」下载补丁文件，回到仓库执行 `npm run engine -- import-patch <文件> --write` |
| 保存报「这本书正在被另一个进程写入（pid …）」 | 书级写锁被占：另一个 CLI 正在改同一本书，或服务进程里有未结束的写入 | 等对方结束再试；确认没有遗留 `node` 进程后重试，持有者已退出时残留锁会自动清理 |
| 写入或构建时打印「已回滚 <书名> 上次未完成的写入」 | 上次写事务被强杀或崩溃，事务日志处于未完成状态 | 正常恢复：正文与三张表已按原字节写回，`.journal` 已清理；重跑构建后继续 |

`/api/write/*` 与自托管 JSON 响应遵循 JSend：`status` 为 `success` 时数据在 `data`；为 `fail` 时说明在 `data.message`（`data.reason` 是机器可读原因）；为 `error` 时看 `message` 与数字 `code`。

## 事件 ID 与重铸

| 现象 | 原因 | 处理 |
|---|---|---|
| 修改 `subcategory` 后 `check tables` 报 ID 相关错误 / 决策对不上 | `subcategory` 参与 `event_id` 哈希，ID 已变化但未重铸 | 先执行 `event regen <书名>` 干跑确认，再执行 `--apply` |
| `event regen` 报「有碰撞，先别写」 | 去重后条数少于总行数，存在两条 payload 完全相同 | 查找重复行（同章、同段、同改动），删除重复行或修改到可区分后再执行 regen |
| regen 后多出若干「同子类」的 ID 变化 | 同 payload 的兄弟行 `dup_index` 前移 | 正常现象；确认两张表已同步即可 |
| 修改 `description` 后 ID 未变化 | 描述不参与哈希 | 检查表中文字是否已写入；只有位置、改动文本、`subcategory` 会改变 ID |

## 复核与对照

| 现象 | 原因 | 处理 |
|---|---|---|
| `review` 报「起点原文不在仓库里。先跑…」 | 起点逐章 txt 未抓取（被 `.gitignore` 忽略） | 先执行 `node scripts/fetch_qidian.mjs <书名>`，或将 `-o` 指向已有对照表 |
| `review` 中大量「来源无对照」 | 来源未覆盖这些章节（起点仅收免费章，部分书没有起点来源） | 此类条目供人工判断，不属于错误；结论写入 `review_decisions.note` |
| `locate` 报「章节表里没有 ch_…」/「段落不在标注章」 | 事件标注的章节或段落与当前正文不一致 | 用 `locate` 核对章号，修改事件表的 `chapter_id` / `paragraph_id` |

## 仓库卫生

| 现象 | 原因 | 处理 |
|---|---|---|
| `check hygiene` 报带 BOM / 非 UTF-8 | 正文 `.txt` 被保存成带 BOM 或非 UTF-8 编码 | 用编辑器另存为 UTF-8 无 BOM 后重跑；换行由 `.gitattributes`/`.editorconfig` 保证，CSV 的 BOM 由 CSV 读写层保证 |
| 文本文件中混入 `\r` | 外部脚本或 Windows 工具写出 | 同上；脚本写出统一使用 LF（`\n`），不要沿用 Windows 默认 CRLF |
