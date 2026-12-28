# 前端：结构与页面口径

`web/` 是前端源码（Vite 根目录），只读 JSON，不写任何文件。Vite 负责把前端构建到 `dist/`，TS 引擎只把数据生成到 `dist/data/`，npm scripts 负责执行顺序。产物结构见 [artifacts.md](artifacts.md)。

## 模块结构

前端按「页面入口 + HTML 自定义元素 + 共享模块」组织：

| 目录 | 内容 |
|---|---|
| 入口 | `index.html`（审阅）与 `reader/index.html`（阅读）各一个 Vite 多页入口，模块脚本指向 `review/app.ts` / `reader/app.ts` |
| `types.ts` + `types/` | 共享数据类型，按主题拆分、由 `types.ts` 统一再导出：`catalog.ts`（书目/索引）、`event.ts`（事件与定位形态）、`chapter.ts`（卷章与正文分片）三项直接转发仓库根 `shared/contracts/`，与 Node 引擎共用同一套契约；`settings.ts`（阅读设置与配置）、`route.ts`（`RouteInfo`）、`components.ts`（自定义元素接口）为前端本地类型。事件定位 `EventLocation` 按 `kind` 区分 `single` / `multi` / `deletion` / `chapter_only` / `unresolved` / `unassigned` / `revised`；可选字段在 `core/validate/` 归一化后，模块内部类型不再带可选问号 |
| `components/navigation/` | 导航模板 `nav.html`、元素实现与样式 `nav.ts` / `nav.css`；页面里的 `<book-list>` / `<volume-tree>` / `<sensitive-gate>` 是原生自定义元素 |
| `components/sensitive-gate/` | 敏感确认弹窗 |
| `components/` | 共享展示组件：`diff-view`（修改前后，审阅与阅读共用）、`reference-view`（参照原文，两页共用）、`context-view`（审阅详情的正文上下文，跨段事件按段渲染多个块并标出行号范围；正文分片加载失败时显示原因与「重新加载」按钮）；`app-header`（两页页头，模板 `index.html` 与主题图标 `icons.html` 分离，阅读模式下把阅读工具条渲染到书头右侧） |
| `shared/` | 基础能力：`dom.ts`（建节点、查询、`child` 取模板子节点、`requireElements` 一次性收齐必要元素、清空、公共小件）、`format.ts`（计数、截断、空值）、`labels.ts`（文案词表，含按 `index.reference_sources` 查来源的 `referenceSourceOf` 与 `basisLabel`）、`diff.ts`（逐字 diff）、`theme.ts`（主题）、`theme-bootstrap.js`（首屏主题预置）、`reader-config.json` + `reader-config.ts`（阅读设置的默认值、范围、字体栈、字重列表与配色预设，唯一配置来源；`parseReaderConfig` 做结构检查并报字段路径）、`reader-bootstrap.js`（首屏阅读设置预置，字重与自定义配色按同一配置校验）、`templates.ts`（组件模板加载：模板 HTML 用 Vite `?raw` 导入后解析，页面已内嵌时直接复用 DOM） |
| `core/` | 数据与通用业务能力：`data-client.ts`（取数与分片缓存，LRU 容量上限 32，超出淘汰最久未用条目）、`validate.ts` 与 `validate/{shared,catalog,event,chapter}.ts`（载入边界的数据校验与归一化：`parseCatalog` / `parseIndex` / `parseChapterData` / `parseTextPayload` / `parseEvents`）、`request-gate.ts`（`createRequestGate`：快速切章时旧请求晚到不得覆盖新状态）、`route.ts`（hash 路由解析）、`catalog.ts`（书目入口）、`event-model.ts`（事件的只读字段语义与 `groupEventsByCategory` 分类分组）、`book-model.ts`（卷章查询） |
| `review/` | 审阅侧：`app.ts`（只启动）、`controller.ts`（请求闸门、提交状态转换与渲染绑定、构建版本轮询）、`loader.ts`（`locateReviewChapter` 章节定位与 `loadReviewRoute` 取数，正文仅在事件已定位且有 `text_file` 时按需请求；正文分片加载失败记录原因供正文上下文提示重试，请求被取消时继续向上抛）、`render/`（`index.ts` 渲染编排与列表选中态；`shell.ts` 书头、封面、统计、卷章目录与章头翻页；`events.ts` 事件列表与错误态）、`detail/`（详情编排与审阅/合规/来源）、`state.ts`（状态、DOM 引用与状态转换函数）、`shared.ts`、`api.ts` |
| `reader/` | 阅读侧：`app.ts`（只启动）、`controller.ts`（请求闸门、状态提交与页头标题随滚动切换）、`interactions.ts`（DOM 事件绑定：面板、设置、事件定位与敏感确认）、`loader.ts`（`loadReaderRoute` 合并事件分片与正文分片，只取数解析不碰状态）、`store.ts`（状态、DOM 引用与状态转换函数）、`settings-model.ts`（设置读取/归一化/收敛/持久化与 `applySetting`，颜色只收 `#rgb/#rrggbb/rgb()/rgba()`、字重限定在配置列表内，纯数据不碰 DOM）、`settings-view.ts`（把设置写到 CSS 变量与控件、处理排版控件交互）、`focus.ts`（专注模式）、`panels.ts`（目录/纠错/排版设置侧栏开关、遮罩与焦点回收）、`sensitive.ts`（敏感内容确认弹窗入口）、`chapter.ts`、`content.ts`（单段与跨段事件逐段落高亮，仅首个片段持 `active-fragment`）、`events.ts`、`inspector.ts` |
| `styles/` | `tokens.css`（颜色变量）、`base.css`（基础与公共控件）、`layout.css`（布局与断点）、`toolbar.css`（共享工具栏：页头阅读工具条、排版设置下拉框与两页页头「阅读 / 审阅」按钮的统一高度、圆角、边框、间距与选中态）、`review.css`（审阅详情）、`reader.css`（阅读布局与正文）、`reader-panels.css`（阅读侧栏、纠错栏与排版设置视图） |

## 构建与开发

- **TypeScript**：`web/` 下模块统一用 `.ts`，`tsconfig.json` 开启 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noUnusedLocals`、`noUnusedParameters`、`verbatimModuleSyntax`、`noEmit`、`moduleResolution: "Bundler"`、`resolveJsonModule`，`target`/`lib` 为 `ES2023`，只做类型检查、不产出文件。源码里的 import 仍写 `.js` 后缀，由 Vite 解析到同名 `.ts`；类型导入一律用 `import type`（由 `verbatimModuleSyntax` 强制），数组与字典访问按可能越界处理。`web/types.ts` 是跨模块共享的数据契约入口（按主题拆分在 `web/types/`；事件、章节、书目类型来自仓库根 `shared/contracts/`，`web/types/` 只做转发），`npm run typecheck`（`tsc --noEmit`）已包含在 `npm run build` 里。首屏 bootstrap 两个文件保持纯 JS：Vite 插件按原文内联进 HTML，不经过 TS 编译。
- **类型、状态与数据校验**：
  - **显式数据契约**：`EventLocation` 按 `kind` 区分七种形态——`single`（单段）、`multi`（跨段，`parts` 至少两段）、`deletion`（删除点）、`chapter_only`（章级记录）、`unresolved`（未定位，含 `not_applicable`）、`unassigned`（未分章）、`revised`（作者改稿后）；`RouteInfo` 以 `kind` 区分根、书、章节、未分章。现行产物必填字段缺失直接报错（如事件的 `compliance` / `conflict`、`source.chapter`、`location.volume_id`，索引的 `schema_version` / `book` / `reference_sources` / `unassigned_events` 与完整 `stats`）；`problem.tags`、`change.origin`、`location.relocated`、`location.parts`、`location.deletion`、`location.occurrence` 等缺省字段由 `core/validate/` 在载入边界归一化（缺省 `tags` → `[]`，`change.origin` → `"proofread"`，`relocated` → `false`，`parts` → `[]`，`deletion` → `null`，`occurrence` → `null`）。`parseIndex` 还会校验 `schema_version` 落在支持窗口 `[MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION, MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION]` 内（当前均为 `3.1.0`）：低于最低版本提示用当前引擎重建，高于最高版本提示更新前端或重新构建；旧协议或已退役字段（`source.origin` / `raw_type`、`reference_label` / `reference_official`、`compliance_note`、`location.offset_unit`）不再兼容，需用当前引擎重建；偏移单位固定为 Unicode 码点（`span`、`parts[].span`、`deletion.at`），由 `schema_version` 管理，渲染时按码点切片（`Array.from`），详见 [artifacts.md](artifacts.md) 的「偏移单位（Unicode 码点）」。校验失败抛出带 JSON 路径的错误（`数据格式错误（index.json.volumes[0]…）：…`）；`located` 却缺少章/段/有效区间、`parts` 只有一段或互相矛盾的数据降级为 `unresolved`，不按已定位取区间。校验代码按 `catalog` / `event` / `chapter` 拆在 `core/validate/`，`core/validate.ts` 只做统一再导出。
  - **契约测试**：`npm test` 运行 `scripts/test-contracts.mjs`（`node:test`，零额外依赖），用 Vite SSR 直接加载 `web/` 的 TS 模块，对照 `dist/data` 真实产物与 `src/engine/validate/schemas/event.schema.json` 的必需字段、定位形态覆盖、分类分组、设置恢复与范围收敛、配置结构检查、请求闸门、审阅正文按需请求与失败/取消区分、阅读分片合并与缓存淘汰。测试入口、引擎测试分层与固定样本见 [../internals/testing.md](../internals/testing.md)。
  - **状态转换与请求竞态**：`review/state.ts` 与 `reader/store.ts` 各自导出 `apply…Route`、`set…Catalog`、`clear…Cache`、`select…Event`、`set…PendingSensitive`、`reveal…/hide…Sensitive`，并内置 `core/request-gate.ts` 的 `begin…Request` / `isCurrent…Request` 闸门；控制器只负责发起加载、判断闸门与提交转换函数，加载器（`reader/loader.ts`、`review/loader.ts`）只取数解析不碰状态，快速切章时旧请求晚到不会覆盖新页面；审阅正文分片加载失败记入 `textError` 交给详情展示，取消错误继续抛出由闸门丢弃。
  - **DOM 引用与初始化检查**：页面入口模块在 `await whenHeaderReady()` 之后用 `requireElements<T>(spec)` 一次收齐所有必要元素（缺失时列出全部缺项），组件模板内取子节点用 `child(root, selector, label)`，不再到处写可能为空的 `querySelector`。
  - **设置单一来源**：`shared/reader-config.json` 保存 `settingsKey`、`focusKey`、默认值、各设置项范围、字体栈、字重列表（`fontWeights`）与配色预设。TS 侧通过 `reader-config.ts` 导入并做结构检查；`reader-bootstrap.js` 由 Vite 插件在注入前拼接 `var __READER_CONFIG__ = …`，两处共用同一份数据，不再各维护一套默认值与范围。配置字段检查用 `Object.hasOwn()`。
  - **事件分类分组与不可变排序**：`core/event-model.ts` 的 `groupEventsByCategory()` 按主/二级分类分组，组与组内事件都保持原相对顺序，返回新数组、不改动传入列表。审阅与阅读的事件列表在超过一个分类时显示分类标题与条数，单分类保持平铺。排序统一用 ES2023 的 `toSorted()`（正文区间与边界排序），保留原始数组。
- **Vite 管前端**：`vite.config.js` 以 `web/` 为根，两个 HTML 入口构建到 `dist/`，资源用相对 `base: "./"`，部署在任意子路径下都能加载。组件模板通过 `import ... from "./index.html?raw"` 内联进脚本，不依赖额外的静态 HTML 请求；首屏主题与阅读设置脚本由 Vite 插件直接内联进 HTML，保持同步执行、避免闪屏（阅读设置脚本前置同一份 `reader-config.json`）。构建产物只含 `dist/index.html`、`dist/reader/index.html` 与 `dist/assets/`。
- **详情懒加载评估**：审阅页首屏 JS 为 review 分块 18.36 kB + 共享 reference-view 分块 31.85 kB（gzip 7.35 + 11.36 kB）。详情专属模块（`detail/index.ts`、`detail/panels.ts`、`context-view` 共约 13.6 kB 源码，占 review 分块源码约三分之一）拆出后最多省约 2–3 kB gzip，但首屏默认选中事件就要渲染详情，拆出会多一次异步请求与渲染竞态；共享分块还承担页头、导航、校验等两页共用代码，不能随详情一起延迟。因此保持现有页面级 JS/CSS 拆包，后续详情模块明显增大再按构建数据重评。
- **TS 引擎管数据**：`npm run build:data` 只写 `dist/data/`，不清空前端文件；`npm run build:web` 会清空 `dist/`，因此完整构建用 `npm run build`（前端 → 数据）。
- **数据路径**：前端用相对路径请求 `data/books.json` 与分片（阅读页在 `reader/` 下用 `../data/...`），与子路径部署兼容；`books.json` 里的 `data_path` 为 `data/<slug>/index.json`。
- **开发服务器**：`npm run dev` 启动 Vite（默认端口 5173，自动打开浏览器，并预热两个页面入口），`/data/*` 由配置里的中间件映射到 `dist/data/*`（先执行一次 `npm run build:data`）；`npm run preview` 在 4173 端口预览完整 `dist/`，同样自动打开浏览器。

## 页面展示口径

页面只留读者要判断的信息，内部标识不进版面：

- 不显示 `ev_…` 编号、`ch_…-pNNN` 段落号、`span [start, end)`、`occurrence`、CSV 行号、`data_version`；偏移与行号放在对应元素的 `title` 提示里，需要核对时悬停可查
- 零值统计不显示（`校对事件` 除外）；列表每条事件均显示审阅状态徽章（含「已通过」）
- `before` 与 `after` 均为空的整段或全书级事件，列表与「修改前后」改用说明文字，不显示两个「（空）」
- 只有一侧为空时（保留、补入），只显示有内容的一侧，不补「（空）」占位
- `保留`、`敏感保留` 已由审阅状态与敏感面板表达，不再作为标签重复展示
- 分类标题只在一处出现：小字是主分类，大标题是二级分类；事件列表超过一个分类时按分类分组显示，组内不再重复分类小字，单分类章节保持平铺

### 阅读页页头与工具栏

- 阅读工具条（目录 / 本章纠错 / 排版 / 专注）由 `app-header` 在 `mode="reader"` 下渲染到页头 `.header-actions` 内，位于书头（`.book-heading`）右侧；宽屏显示「排版」「专注」，≤70rem 才出现「目录」「本章纠错」两个抽屉入口，≤48rem 隐藏「专注」（两侧栏已是抽屉，正文占满宽度，无需再切换）。工具条常驻页头，不再随正文滚动，专注模式下也始终可见。
- 右侧栏 `#issues-panel` 有两个互斥视图：默认 `#issues-view`（随章校记），点击「排版」后切换为 `#reader-settings`（排版设置），`workspace.settings-open` 标记当前态；窄屏下排版设置随纠错抽屉一起滑出。关闭或再点「排版」回到随章校记，焦点回到触发按钮。焦点规则：打开设置面板后下一帧聚焦面板内首个控件；Escape、关闭按钮或点遮罩关闭时焦点归还触发按钮；从设置切到目录/纠错时焦点留在刚点的按钮上；点击章节链接切章等导航关闭面板时不抢焦点（`closePanels({ returnFocus: false })`）。
- 跨段事件（`location.kind === "multi"`）：阅读页按 `parts` 逐段高亮，同一事件的所有片段共享 `data-eid`，仅首个片段持 `active-fragment`；审阅详情按段渲染多个上下文块，说明行号范围与「N 段改动」。
- 专注模式（`workspace.focus-mode`）下呼出目录、本章纠错或排版设置时**不退出专注**，只展开当前那一栏（`focus-mode.toc-open` 只给左栏宽度，`focus-mode.issues-open` / `focus-mode.settings-open` 只给右栏宽度，另一栏保持收起）；关闭后回到两侧栏全收起的专注状态。≤48rem 隐藏「专注」按钮，小屏默认就是两侧栏收起的单栏排版；桌面端保存的专注状态在小屏仍按同一套抽屉规则展开。
- 排版设置项：字号、字体（宋体 / 楷体 / 仿宋 / 黑体 / 雅黑 / 幼圆 / 等线 / 系统）、字重、行高、字间距、段间距、每行字数（`readingWidth`，写入 `--reader-measure`，28–56 字）、对齐方式（两端对齐 / 左对齐，写入 `--reader-text-align`）、阅读配色预设（跟随主题 / 纸白 / 羊皮 / 护眼 / 夜间，实质是写入 `color` 与 `backgroundColor`，并联动 `--reader-mark-*` / `--reader-sensitive-*` 高亮配色）、自定义文字/背景颜色、恢复默认。全部保存在 `localStorage` 的 `proofread:reader-settings`。
- 滚动 `#reader-main`：章头（`.reader-chapter-header`）滚出视口后 `workspace.chapter-in-header` 置位，页头书名换为当前章节标题、作者行换为卷名；滚回章头恢复书名与「作者 · 数据版本」。两页均不再展示重复的 `#chapter-meta`。

## 缓存与路由

- 前端先取 `data/books.json`，用 `book.data_version` 请求 `index.json`，再用 `index.data_version` 作后续所有分片请求的 `?v=` 标签；构建后版本变化，浏览器自动失效旧分片。`volumes/` 与 `texts/` 两类分片都用同一个 `?v=` 标签。
- **按需取分片**：审阅页只请求事件分片（`volumes/…`）；展开正文上下文时才按需请求对应章的 `texts/…`（仅 `located` 事件时；加载失败只在正文上下文提示原因与「重新加载」，不阻塞事件区，请求被新路由取消时静默丢弃）。阅读页并行请求 `file` 与 `text_file`，合并为 `{chapter, events, text}`，正文段落只从 `text` 分片读取。分片契约要求章引用的 `text_file` 必填，不再兼容旧产物把段落放在卷分片 `paragraphs` 里的形态；已保存的旧阅读设置（含旧字号数值）仍会读取并按当前范围收敛，缺失字段按默认值处理。分片缓存为 LRU，默认容量 32（`createDataClient(cache, limit)`），长时间阅读不会无限保留已读章节。
- **请求竞态与中止**：`core/request-gate.ts` 每次 `begin()` 递增编号并新建 `AbortController`，同时中止上一轮尚未完成的信号；控制器只把当前 token 的 `signal` 绑进 `request` 函数，旧 token 晚到的响应或错误都不会提交。`data-client` 的 `get/fresh` 接受 `{ signal }`：带 signal 的在途请求被中止时立即移出缓存、调用方以 `AbortError` 结束，新路由不会复用已中止的 Promise；已缓存的成功结果不受旧 signal 中止影响。
- **自动更新**：书目入口 `data/books.json` 用 `no-store` 取，不受缓存影响；页面每 60 秒（切回标签页、窗口重新聚焦时也各查一次）取一次它，比对 `data_version`；书名旁的封面图（无封面时为书名首字占位）可点，随时手动触发一次检查，不必等轮询。变化后清除内存分片缓存并原地重载当前路由，不停留在旧数据上：章节、事件与滚动位置均保持不变。自动轮询与聚焦检查不播报，避免干扰读屏；仅手动点击封面触发时播报「校对数据已更新到最新构建，共 N 条事件」，不覆盖路由自身的播报。封面缺失或图片加载失败（`onerror`）的书目统一使用同一占位：书名首字，由构建按书名自动生成（`books[].cover_text`），前端不硬编码；图片 `alt` 仅写「封面」，不带书名。上述两种情况下按钮均可正常点击，手动入口不会消失。若原事件在新的构建中已被删除，则跳转至其所属章节。
- 路由：`#/book/<slug>/chapter/<chapter_id>/event/<event_id>`；未分章事件走 `#/book/<slug>/unassigned`（带事件时为 `#/book/<slug>/unassigned/event/<event_id>`）。
- 敏感事件：带 `compliance` 时默认折叠原文、上下文与合规说明，列表只显示占位文案。

## 前端只读，决策回写在表里

审阅台不提供写接口：改决策要改 `review/review_decisions.csv`，重跑 `npm run build:data`（或 `npm run build`）。若需在网页中点击按钮修改状态，需要另行增加本地写服务或导出后合并，当前未实现。
