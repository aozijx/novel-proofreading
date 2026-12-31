# 前端：结构与页面口径

`web/` 是前端源码，静态站只读 JSON、不写任何服务器文件（patch 模式只在浏览器 IndexedDB 保存待导出补丁）；`npm run dev` 与自托管 `npm run serve` 另挂 `/api/edit`，供阅读页改写把正文与三张表写回仓库（见下文「阅读页改写」）。产物结构见 [artifacts.md](artifacts.md)。

## 模块结构

前端按「一个应用入口、共享书籍工作区、两个按需加载视图」组织。目录与入口统一为「同名文件 + 同名目录」：`foo.ts` 是该模块的入口，`foo/` 放内部模块与模板；视图、组件与工作区都按这一形式组织，门面文件与内部目录同名（如 `core/edit.ts` 与 `core/edit/`）。

| 目录 | 内容 |
|---|---|
| 入口 | `index.html` 是唯一的 Vite 入口，内联主题与阅读设置预置脚本，并静态加载两个关键样式 `styles/tokens.css`、`styles/base.css`（其余样式不进 HTML）；页面只加载 `app.ts`；壳层与共享件样式由 `app.ts` 引入；`app.ts` 注册自定义元素、初始化工作区、绑定全局事件、轮询构建版本，并按当前路由动态导入阅读或审阅视图 |
| `app/` | 应用层：`router.ts`（`parseRoute` 与 `bookHash` / `chapterHash` / `unassignedHash`，路由解析与链接生成；旧格式 hash 回落根路由）、`store.ts`（唯一应用状态、共享分片缓存、请求闸门、状态提交与敏感揭示集合）、`loader.ts`（`loadWorkspaceRoute` 按路由取数，阅读与审阅共用）；`app/workspace.ts`（初始化外框并绑定壳层事件，仅导出 `initWorkspace`），`workspace/` 按壳层职责拆分：`dom.ts`（外框元素引用与 `WorkspaceDom` 结构）、`frame.ts`（外框渲染编排）、`header.ts`（页头书目信息、阅读工具、模式切换、跳过链接与滚动切换页头标题）、`sidebar.ts`（书目列表、封面、统计、卷章目录与未分章入口）、`overlays.ts`（窄屏目录抽屉、共享遮罩与敏感弹窗入口）、`status.ts`（读屏播报与加载态）、`patches.ts`（待导出补丁入口、计数与列表；对话框本体由 `components/patch-dialog` 提供，首次用到时挂到 `body`） |
| `types.ts` + `types/` | 共享数据类型，按主题拆分、由 `types.ts` 统一再导出：`catalog.ts`（书目/索引）、`event.ts`（事件与定位形态）、`chapter.ts`（卷章与正文分片）三项直接转发仓库根 `contracts/`，与引擎共用同一套契约；`settings.ts`（阅读设置与配置）、`route.ts`（`RouteInfo` 与 `ViewMode`）、`view.ts`（`AppView` 视图接口）、`components.ts`（自定义元素接口）为前端本地类型。事件定位 `EventLocation` 按 `kind` 区分 `single` / `multi` / `deletion` / `chapter_only` / `unresolved` / `unassigned` / `revised`；可选字段在 `core/validate/` 归一化后，模块内部类型不再带可选问号 |
| `components/` | 原生自定义元素与共享展示组件（约定：带模板的组件是 `components/<名字>/index.ts` 行为 + `index.html` 结构，图标等静态资源也在该目录；无模板、纯 DOM 拼装的展示件保持单文件 `components/<名字>.ts`）：`app-header`（统一页头：目录抽屉按钮、品牌、封面、书名与作者、阅读工具容器、模式切换、主题切换；主题图标的月亮 / 太阳是 `icons/` 下的独立 SVG 文件，用 CSS `mask-image` 取色，由 `data-mode` 切换，不经过 JS 拼接）、`navigation/`（`<book-list>` 与 `<volume-tree>`，卷展开状态由应用传入并经 `volume-toggle` 事件回写）、`sensitive-gate`（敏感确认弹窗）、`patch-dialog`（待导出补丁对话框：模板与结构放在组件目录内，首次用到时挂到 `body`）、`chapter-pager`（上一章 / 下一章，两个视图共用）、`event-item`（事件列表项公共件：链接骨架、顶行分类与审阅徽章、改前→改后预览、敏感占位、定位异常/敏感状态徽章、分组渲染与选中态；阅读与审阅共用，样式类名与截断长度由视图传入）、`diff-view`（修改前后）、`context-view`（审阅详情的正文上下文，单段事件复用多片段展示派生，跨段事件按段渲染多个块并标出行号范围；正文分片加载失败时显示原因与「重新加载」按钮）、`reference-view`（参照原文） |
| `views/reader.ts` + `views/reader/` | 阅读视图：`reader.ts` 动态加载 `styles/reader/*.css` 与模板并导出 `createReaderView`；`reader/` 内：`index.html`（只放视图骨架，改写与撤销对话框以 `<template>` 内嵌，创建视图时克隆进根节点）、`dom.ts`、`chapter.ts`（章头与翻章）、`content.ts`（单段与跨段事件逐段落高亮：单段事件先按展示派生结果绘制多个区间，失败回退原 `span`；按码点切片，仅首个片段持 `active-fragment`）、`events.ts`、`inspector.ts`、`panels.ts`（纠错与排版侧栏互斥、窄屏抽屉、遮罩与焦点回收）、`settings-model.ts`（设置读取/归一化/收敛/持久化与 `applySetting`，颜色只收 `#rgb/#rrggbb/rgb()/rgba()`、字重限定在配置列表内，纯数据不碰 DOM）、`settings-controls.ts`（按 `reader-config.json` 的 `controls` 生成排版控件：滑块范围、下拉选项与顺序都不在 HTML 里重复）、`settings-view.ts`（把设置写到 CSS 变量与控件、处理排版控件交互）、`focus.ts`（专注模式）、`edit/`（阅读页改写：`index.ts` 装配与能力探测，`selection.ts` 选区→按码点范围，`tools.ts` 浮动按钮定位与收起，`dialog.ts` 词表、输入与写回/生成补丁，`context.ts` 每次视图一份的会话状态） |
| `views/review.ts` + `views/review/` | 审阅视图：`review.ts` 动态加载 `styles/review/*.css` 与模板并导出 `createReviewView`；`review/` 内：`index.html`、`dom.ts`、`render.ts`（章头、翻章、事件列表与列表选中态）、`detail.ts`（详情编排：修改前后 → 正文上下文 → 参照原文 → 合规/冲突/来源）、`panels.ts`（审阅条、敏感/合规、冲突与来源）、`shared.ts` |
| `shared/` | 基础能力：`dom.ts`（建节点、`child` 取模板子节点、`requireElements` 一次性收齐必要元素、`FOCUSABLE_SELECTOR` 面板焦点选择器、清空、公共小件：状态徽章 `statusBadge` / `reviewBadge`、空状态 `emptyState`、载入失败 `errorState`、`sectionHeading`、悬挂缩进）、`format.ts`（计数、截断、空值）、`labels.ts`（文案词表，含按 `index.reference_sources` 查来源的 `referenceSourceOf` 与 `basisLabel`）、`diff.ts`（逐字 diff，`diffTextsDetailed` 同时返回是否完整计算）、`change-hunks.ts`（由 `change.before` / `change.after` 派生多片段展示区间，失败回退原 `span`，供阅读页与审阅上下文复用）、`theme.ts`（主题）、`theme-bootstrap.js`（首屏主题预置）、`reader-config.json` + `reader-config.ts`（阅读设置的默认值、范围与步长、字体标签与字体栈、字重列表、配色预设与排版控件描述（`controls`：顺序、标签、滑块范围、下拉选项）的唯一配置来源；`parseReaderConfig` 做结构检查并报字段路径，断言复用 `core/validate/shared` 的 `createValidators`）、`reader-bootstrap.js`（首屏阅读设置预置，字重与自定义配色按同一配置校验）、`templates.ts`（按 id 收齐组件模板：页面已内嵌时直接复用 DOM，否则解析 `?raw` 导入的 HTML 文本） |
| `core/` | 数据与通用业务能力：`data-client.ts`（取数与分片缓存，LRU 容量上限 32，超出淘汰最久未用条目）、`validate.ts` 与 `validate/{shared,catalog,event,chapter}.ts`（载入边界的数据校验与归一化：`parseCatalog` / `parseIndex` / `parseChapterData` / `parseTextPayload` / `parseEvents`）、`request-gate.ts`（`createRequestGate`：快速切章时旧请求晚到不得覆盖新状态）、`catalog.ts`（书目唯一的读取入口：`fetchCatalog` 取 `data/books.json` 并解析，`findBook` 按 slug 查找；`app/loader.ts` 与版本刷新共用，不再各自取数）、`event-model.ts`（事件的只读字段语义与 `groupEventsByCategory` 分类分组）、`book-model.ts`（卷章查询与 `locateChapter`：显式章节必须命中，未指定时审阅优先带事件的章节、阅读取第一章）、`edit.ts`（阅读页改写门面：按能力探测分派到 server / patch 后端）、`edit/capabilities.ts`（`GET api/edit/capabilities` 探测与缓存，只接受 JSend `status=success` 的 `data`，未知 mode 按只读）、`edit/http-backend.ts`（`api/edit/apply`、`revert`、`vocabulary` 请求、JSend 解析与鉴权头：成功取 `data`，失败取 `fail.data.message` 或 `error.message`）、`edit/patch-backend.ts`（离线词表、整段补丁构造、补丁文件导出）、`edit/patch-store.ts`（IndexedDB 存储与同段合并）、`edit/edit-model.ts`（最小改动核复用、选区与既有事件区间重叠判断、提交前预校验与 `ReaderEdit` 组装）、`validate/vocabulary.ts`（分类词表响应校验） |
| `styles/` | 按加载时机分层，层内再按段落拆小（单文件 ≤300 行，测试有回归）：关键层 `tokens.css`（颜色变量与语义状态色，唯一允许写十六进制的变量层）与 `base.css`（重置、排版工具类、按钮、弹窗等全局基础）是 `index.html` 里唯一的两个 `link`，其余样式都不写在 HTML 里；`shell/`（`header`、`controls`、`frame`、`navigation`、`responsive` 五段，首屏必需，由 `app.ts` 引入，构建后与共享件同属入口 chunk）；`components/`（`shared`、`pager`、`badges`、`empty-state`、`forms`、`diff` 随入口，`dialog.css` 只在打开待导出补丁对话框时由 `patches.ts` 动态拉取）；`reader/`（`layout`、`inspector`、`settings`、`palette`、`editor`、`responsive`）与 `review/`（`list`、`detail`、`responsive`）随各自视图动态加载。拆文件时保持原段落顺序，响应式段留在该层最后；视图层只保留本视图独有的选择器 |

## 构建与开发

- **TypeScript**：源码里的 import 仍写 `.js` 后缀，由 Vite 解析到同名 `.ts`；类型导入一律用 `import type`。`web/types.ts` 是共享数据契约入口，`web/types/` 只转发仓库根 `contracts/`。首屏 bootstrap 两个文件保持纯 JS，由 Vite 插件按原文内联进 HTML。类型检查按运行环境拆成两个复合工程：`tsconfig.engine.json`（`node` 类型，只收 `src/engine/`、`src/server/` 与 `contracts/`）与 `tsconfig.web.json`（`DOM` 与 `vite/client` 类型，`web/` 与 `contracts/`），根 `tsconfig.json` 只做引用，`npm run typecheck` 运行 `tsc -b` 依次校验；前端误用 Node 类型、引擎误用 DOM 类型或两边互相引用都会在类型检查阶段报错。
- **类型、状态与数据校验**：
  - **显式数据契约**：`EventLocation` 按 `kind` 区分七种形态——`single`（单段）、`multi`（跨段，`parts` 至少两段）、`deletion`（删除点）、`chapter_only`（章级记录）、`unresolved`（未定位，含 `not_applicable`）、`unassigned`（未分章）、`revised`（作者改稿后）；`RouteInfo` 以 `kind` 区分根、书、章节、未分章，并带 `mode: "read" | "review"`。现行产物必填字段缺失直接报错（如事件的 `compliance` / `conflict`、`source.chapter`、`location.volume_id`，索引的 `schema_version` / `book` / `reference_sources` / `unassigned_events` 与完整 `stats`）；`problem.tags`、`change.origin`、`location.relocated`、`location.parts`、`location.deletion`、`location.occurrence` 等缺省字段由 `core/validate/` 在载入边界归一化（缺省 `tags` → `[]`，`change.origin` → `"proofread"`，`relocated` → `false`，`parts` → `[]`，`deletion` → `null`，`occurrence` → `null`）。`parseIndex` 还会校验 `schema_version` 落在支持窗口 `[MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION, MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION]` 内（当前均为 `3.2.0`）：低于最低版本提示用当前引擎重建，高于最高版本提示更新前端或重新构建；索引的 `content_version` 用于书名旁的「数据」标识（代表数据本身，不随代码指纹变化），`data_version` 只作缓存键，见下条。已退役字段（`source.origin` / `raw_type`、`reference_label` / `reference_official`、`compliance_note`、`location.offset_unit`）不读取。偏移单位固定为 Unicode 码点（`span`、`parts[].span`、`deletion.at`），由 `schema_version` 管理，渲染时按码点切片（`Array.from`），详见 [artifacts.md](artifacts.md) 的「偏移单位（Unicode 码点）」。校验失败抛出带 JSON 路径的错误（`数据格式错误（index.json.volumes[0]…）：…`）；`located` 却缺少章/段/有效区间、`parts` 只有一段或互相矛盾的数据降级为 `unresolved`，不按已定位取区间。校验代码按 `catalog` / `event` / `chapter` 拆在 `core/validate/`，`core/validate.ts` 只做统一再导出。
  - **契约测试**：`npm test` 运行 `scripts/tests/contracts.test.mjs`（`node:test`，零额外依赖），用 Vite SSR 直接加载 `web/` 的 TypeScript 模块，对照 `dist/data` 真实产物与 `src/engine/validate/schemas/event.schema.json` 的必需字段、定位形态覆盖、分类分组、设置恢复与范围收敛、配置结构检查、请求闸门、路由解析、审阅正文按需请求与失败/取消区分、阅读分片合并、跨视图请求复用、单入口页面元信息与缓存淘汰；缺少 `dist/data` 时真实产物用例跳过并提示，不自动构建。测试入口、引擎测试分层与固定样本见 [../internals/testing.md](../internals/testing.md)。
  - **状态转换与请求竞态**：`app/store.ts` 持有唯一应用状态（书籍、章节、事件选择、范围、目录展开集合、分片缓存、敏感揭示集合）与请求闸门；`app/loader.ts` 只取数解析、不碰状态；`app.ts` 只负责按路由发起加载、判断当前 token 并提交结果。快速切章时旧请求晚到不会覆盖新页面；审阅正文分片加载失败记入 `textError` 交给详情展示，取消错误继续向上抛出由闸门丢弃。
  - **DOM 引用与初始化检查**：应用入口调用 `initWorkspace()`，内部先 `await whenHeaderReady()`，再由 `workspace/dom.ts` 的 `initWorkspaceDom()` 用 `requireElements<T>(spec)` 一次收齐所有外框元素，业务模块通过 `workspaceDom()` 取到带类型的 `WorkspaceDom`；视图创建时各自用 `queryReaderDom()` / `queryReviewDom()` 收齐视图内元素，缺失时列出全部缺项；组件模板内取子节点用 `child(root, selector, label)`，不再到处写可能为空的 `querySelector`。
  - **设置单一来源**：`shared/reader-config.json` 保存 `settingsKey`、`focusKey`、默认值、各设置项范围与步长、字体标签与字体栈、字重列表（`fontWeights`）、配色预设与排版控件描述（`controls`）。`reader-config.ts` 导入并做结构检查；`reader-bootstrap.js` 由 Vite 插件在注入前拼接 `var __READER_CONFIG__ = …`，两处共用同一份数据，不再各维护一套默认值与范围。排版面板的控件顺序、标签、滑块 `min`/`max`/`step` 与下拉选项全部来自配置，HTML 里只留容器，改范围不会漏改界面。配置字段检查用 `Object.hasOwn()`。
  - **事件分类分组与不可变排序**：`core/event-model.ts` 的 `groupEventsByCategory()` 按主/二级分类分组，组与组内事件都保持原相对顺序，返回新数组、不改动传入列表。审阅与阅读的事件列表在超过一个分类时显示分类标题与条数，单分类保持平铺。排序统一用 ES2023 的 `toSorted()`（正文区间与边界排序），保留原始数组。
- **Vite 管前端**：`vite.config.js` 以 `web/` 为根，`appType: "spa"`，只保留 `index.html` 一个入口，`base` 由部署挂载点 `EDIT_BASE` 决定（缺省 `./`，资源随页面相对；应用/子路径部署写 `/novel/`）。路由通过动态 `import()` 加载两个视图，对应 JS 与 CSS 按需拆包；JSON 分片仍由引擎生成在 `dist/data/`。组件模板通过 `?raw` 内联进脚本；首屏主题与阅读设置脚本由 Vite 插件直接内联进 HTML，保持同步执行、避免闪屏。开发服务器预热入口与两个视图入口。
- **拆包现状**：入口 `index` 约 63.7 kB JS（gzip 22.3 kB）与共享样式约 38.2 kB CSS（gzip 7.9 kB，含 `components.css`）；阅读视图约 40.6 kB JS（gzip 13.9 kB）+ 12.9 kB CSS；审阅视图约 11.5 kB JS + 7.0 kB CSS，另有共享的 `reference-view` 约 4.0 kB JS。跨视图共用的 diff-view、对话框与徽章样式放在入口静态加载的 `components.css`，不再随视图拆包，避免「有没有样式取决于访问顺序」。审阅默认选中事件即渲染详情，详情不单独拆出，避免多一次异步请求与渲染竞态。
- **数据路径**：前端用相对路径请求 `data/books.json` 与分片，与子路径部署兼容；`books.json` 里的 `data_path` 为 `data/<slug>/index.json`。
- **开发服务器**：`/data/*` 由 Vite 中间件映射到 `dist/data/*`，开发前先执行一次 `npm run build:data`；接口由同一服务器的 `editApi()` 插件转给 `src/server/edit-api.ts`，地址是「挂载点 + `api/edit/`」，只在 `npm run dev` 时存在。自托管 `npm run serve` 提供同一套 `/api/edit/*` 与静态服务，见 [deploy.md](../guide/deploy.md)。

## 页面展示口径

页面只留读者要判断的信息，内部标识不进版面：

- 不显示 `ev_…` 编号、`ch_…-pNNN` 段落号、`span [start, end)`、`occurrence`、CSV 行号、`data_version`；偏移与行号放在对应元素的 `title` 提示里，需要核对时悬停可查
- 零值统计不显示（`校对事件` 除外）；列表每条事件均显示审阅状态徽章（含「已通过」）
- 状态色按语义取 `tokens.css` 的 `--status-*`：待处理（待审阅 / 待复核 / 待作者）、已处理（已通过）、保留（`retained` 用中性蓝灰）、驳回（已驳回 / 误报）、定位异常（`unresolved`）、敏感内容。详情审阅条里的审阅状态与未定位状态同样用徽章
- `before` 与 `after` 均为空的整段或全书级事件，列表与「修改前后」改用说明文字，不显示两个「（空）」
- 只有一侧为空时（保留、补入），只显示有内容的一侧，不补「（空）」占位
- `保留`、`敏感保留` 已由审阅状态与敏感面板表达，不再作为标签重复展示
- 分类标题只在一处出现：小字是主分类，大标题是二级分类；事件列表超过一个分类时按分类分组显示，组内不再重复分类小字，单分类章节保持平铺
- 按钮、下拉框、分页与预设按钮统一取 `--control-height` / `--control-radius` / `--control-border` / `--control-padding`；选中态统一取 `--selected-*`（工具条、模式切换、预设、列表选中行、导航当前项）。标题、正文、辅助信息分别取 `--text-display` / `--text-title` / `--text-heading` / `--text-body` / `--text-small` / `--text-caption`，阅读正文基准单独用 `--text-reading`
- 加载、空数据与载入失败共用同一套状态结构：空状态用 `emptyState()`（`.empty-state`，列表用 `.compact`），载入失败用 `errorState()`（`.error-state`，由应用放进 `#view-root` 内的 `.view-error` 容器，保留统一的重试按钮）。

### 共享外框与两个视图

- **共享页头**：显示书名、作者与数据版本，右侧依次是阅读工具（仅阅读模式：本章纠错 / 排版 / 专注，由应用渲染进 `#header-tools`，切到审阅时清空）、模式切换（阅读 / 审阅）与主题切换；切换模式保留当前章节与选中的事件，未分章范围没有阅读视图，阅读入口回到书目默认章节。窄屏 ≤48rem 页头右侧显示「目录」按钮打开目录抽屉，目录抽屉顶部有关闭按钮；≤53.75rem 收起品牌，≤38.75rem 收紧书头、隐藏「专注」并把「本章纠错」缩为「纠错」，≤32rem 隐藏封面。
- **左侧目录**：书目列表、书籍统计、卷章目录与未分章入口由应用统一渲染；卷展开状态归应用所有，两个视图与模式切换共用，切换书目时重置并展开当前卷。窄屏 ≤48rem 目录变为左侧抽屉，打开时遮罩覆盖内容区。
- **阅读视图**：章头包含卷名、章节标题与章节翻页；正文按设置渲染并按事件高亮。右侧栏 `#issues-panel` 默认收起，宽屏展开后与正文并排，≤70rem 变为右侧抽屉；`#issues-view`（随章校记）与 `#reader-settings`（排版设置）互斥，`workspace.issues-open` / `workspace.settings-open` 标记当前态。选中正文标记或带事件进入时自动展开纠错栏（专注模式下不打断）；关闭或再点「排版」回到随章校记，焦点回到触发按钮。焦点规则：打开抽屉后下一帧聚焦面板内首个可聚焦元素，宽屏展开侧栏不抢焦点；Escape、关闭按钮或点遮罩关闭时焦点归还触发按钮；点击章节链接切章等导航关闭面板时不抢焦点；收起的抽屉置 `visibility: hidden`，键盘不会落进不可见面板。
- **审阅视图**：章节标题与翻章下方是事件列表，右侧是事件详情，宽屏为三栏（目录 | 事件列表 | 事件详情）；未分章范围标题为「未分章事件」。≤53.75rem 事件列表与详情上下堆叠，在视图内部滚动。
- **专注模式**：`workspace.focus-mode` 下收起目录与右侧栏，只保留正文；呼出本章纠错或排版设置时不退出专注，只展开当前那一栏，关闭后回到两侧栏全收起的状态。目录宽度、位移与右侧栏一样带过渡动画，`prefers-reduced-motion: reduce` 时关闭。≤48rem 隐藏「专注」按钮，小屏两侧栏已是抽屉、正文占满宽度；桌面端保存的专注状态在小屏仍按同一套抽屉规则展开。
- **排版设置项**：字号、字体（宋体 / 楷体 / 仿宋 / 黑体 / 雅黑 / 幼圆 / 等线 / 系统）、字重、行高、字间距、段间距、每行字数（`readingWidth`，写入 `--reader-measure`，28–56 字）、页边距（`gutter`，写入 `--reader-gutter`，0.5–6rem，窄屏自动收窄）、对齐方式（两端对齐 / 左对齐，写入 `--reader-text-align`）、阅读配色预设（跟随主题 / 纸白 / 羊皮 / 护眼 / 夜间，实质是写入 `color` 与 `backgroundColor`，并联动 `--reader-mark-*` / `--reader-sensitive-*` 高亮配色）、自定义文字/背景颜色、恢复默认。控件的顺序、标签、滑块范围与步长、下拉选项都由 `reader-config.json` 的 `controls` 生成，HTML 里只有一个容器 `#reader-settings-body`（面板表头与内边距随容器保留）。全部保存在 `localStorage` 的 `proofread:reader-settings`。
- **滚动与页头标题**：阅读视图滚动 `#reader-main` 时，章头（`.reader-chapter-header`）滚出视口后 `workspace.chapter-in-header` 置位，页头书名换为当前章节标题、作者行换为卷名；滚回章头恢复书名与「作者 · 数据版本」。审阅视图页头固定显示书名与「作者 · 数据版本」。
- **跨段事件**（`location.kind === "multi"`）：阅读视图按 `parts` 逐段高亮，同一事件的所有片段共享 `data-eid`，仅首个片段持 `active-fragment`；审阅详情按段渲染多个上下文块，说明行号范围与「N 段改动」。

## 阅读页改写（server / patch 模式）

前端启动时探测「挂载点 + `api/edit/capabilities`」（接口基址来自 `import.meta.env.BASE_URL`，与页面所在路径无关，见 `web/core/edit/api-base.ts`）（一次性、2 秒超时，按 `Content-Type` 而非状态码判断）：JSON 且 JSend `status=success` 的 `data.mode=server` 为服务端写入；`200 + HTML`、`404`、超时或 fetch 抛错为 patch 模式（待导出补丁）；`mode=off` 或 `apply=false` 为只读。`npm run dev` 与 `npm run serve` 是 server 模式；静态站与 `npm run preview` 是 patch 模式。写入口径见 [data-model.md](data-model.md) 的「阅读页改写生成的行」。

- **入口**：只在 `#reader-content` 内、同一 `.reader-paragraph`、段落未标 `data-masked`、且选中了段内文字（非折叠）时显示浮动按钮「改写选区」与「编辑整段」。点进段落（折叠光标）、跨段、跨容器、空选区都不显示。点按钮前先记下选区，滚动正文、切章或打开对话框时收起按钮。
- **偏移口径**：用 `Range` 从段落起点量到选区端点，按码点计数，再与 `state.chapterData.text.paragraphs` 的权威段落文本逐字比对；对不上（例如正文已被外部修改）就不提交。
- **展示区间**：单段 `replace` 事件由 `change.before` / `change.after` 的字符 diff 派生多个展示区间（`shared/change-hunks.ts`），相等部分不染色、纯删除不画零宽点；条件不符、文本不一致或 diff 超限时回退 `location.span`。展示区间只影响阅读页与审阅上下文高亮，不改产物、保存、构建或撤销。
- **对话框**：上方只读「原文（reference）」，下方「改写后（after）」预填原文、光标置于末尾（不整段选中，避免整块选中底色），清空即纯删，一级分类必填、二级分类按一级过滤，`<details>` 内可填说明与依据；错误就地显示。server 模式的分类词表取 `api/edit/vocabulary`，会话内缓存；patch 模式直接引用 `contracts/category_map.json` 并经共享适配函数生成词表，无网络也能选分类。
- **保存（server）**：`POST api/edit/apply` 期间按钮显示「正在写入并重建…」；成功后关闭对话框、清空选区、播报「已写入改写并重建数据」，并派发 `proofread:data-changed`，应用随即静默重载当前路由（不再重复播报版本更新）。失败保留输入并显示服务端原因，正文与三张表保持原样。
- **保存（patch）**：按钮显示「保存待导出」；补丁粒度是整段（`before` 为原段、`after` 为当前整段），保存在 IndexedDB（键为书籍 slug + 段落 pid）。同段再次编辑覆盖合并为一条补丁，不会产生两条互相 stale 的选区补丁。成功后只派发 `proofread:patch-added`，不触发 `proofread:data-changed`；正文不做乐观改写，页面明示尚未写入。存储失败（隐私模式、配额等）显示原因并自动下载补丁文件兜底。顶栏「待导出」按钮带计数，列表可看 diff、下载与删除；下载文件可用 `npm run engine -- patch <文件> --apply` 导入。
- **提交前预校验**：客户端先用最小改动核判断是否与本章既有事件区间重叠、是否无改动/含换行/删空整段/删段尾文字，能拦下的不发给服务端；服务端仍按同一口径再校验一次。
- **敏感段**：含隐藏敏感占位的段落带 `data-masked="true"`，不提供改写入口，需先在纠错栏确认查看、重渲染后再改。
- **撤销**：纠错栏对 `tags` 含「阅读页改写」的事件多一个「撤销改写」按钮（只在 server 模式出现；patch 模式不实现 revert，删除待导出补丁即可）。点开的是应用内的确认对话框（与改写对话框同一套样式：标题、说明、`原文→改写后` 一行、取消 / 撤销并重建），不用浏览器原生 confirm；确认后 `POST api/edit/revert`，按钮显示「正在撤销并重建…」，失败原因就地在对话框内显示，成功后关闭对话框、派发 `proofread:data-changed` 静默重载。
- **展示口径**：事件 `problem.tags` 含「阅读页改写」时，审阅详情与阅读侧栏改用 `reference_text` 作为 before 侧、`change.after` 作为 after 侧渲染「原文与改写后」（两栏标签为「原文（reference）」「改写后（after）」），并跳过单独的参照原文区，避免同一段原文出现两次。

## 缓存与路由

- 前端先取 `data/books.json`，用 `book.data_version` 请求 `index.json`，再用 `index.data_version` 作后续所有分片请求的 `?v=` 标签；构建后版本变化，浏览器自动失效旧分片。`volumes/` 与 `texts/` 两类分片都用同一个 `?v=` 标签。
- **按需取分片**：审阅视图只请求事件分片（`volumes/…`）；选中事件有正文定位（`located`）时按需请求对应章的 `texts/…`，加载失败只在正文上下文提示原因与「重新加载」，不阻塞事件区，请求被新路由取消时静默丢弃。阅读视图并行请求 `file` 与 `text_file`，合并为 `{chapter, events, text}`，正文段落只从 `text` 分片读取。阅读与审阅共用同一份分片缓存与在途请求，同一章节在两个视图间切换不重复取数。分片契约要求章引用的 `text_file` 必填，卷分片不含 `paragraphs`；已保存的阅读设置按当前范围收敛，缺失或非法字段按默认值/空串容错（无 `preset` 的旧存储由页面按颜色反推）。分片缓存为 LRU，默认容量 32（`createDataClient(cache, limit)`），长时间阅读不会无限保留已读章节。
- **请求竞态与中止**：`core/request-gate.ts` 每次 `begin()` 递增编号并新建 `AbortController`，同时中止上一轮尚未完成的信号；应用只把当前 token 的 `signal` 绑进 `request` 函数，旧 token 晚到的响应或错误都不会提交。`data-client` 的 `get/fresh` 接受 `{ signal }`：带 signal 的在途请求被中止时立即移出缓存、调用方以 `AbortError` 结束，新路由不会复用已中止的 Promise；已缓存的成功结果不受旧 signal 中止影响。
- **自动更新**：书目入口 `data/books.json` 用 `no-store` 取，不受缓存影响；页面每 60 秒（切回标签页、窗口重新聚焦时也各查一次）取一次它，比对 `data_version`；书名旁的封面图（无封面时为书名首字占位）可点，随时手动触发一次检查，不必等轮询。变化后清除内存分片缓存并原地重载当前路由，不停留在旧数据上：章节、事件与视图保持不变。当前事件在新构建里已被删除时只把地址换成章节地址，不再整页再重载一次；阅读视图也只在换书换章时重置滚动，单纯重建数据不会跳回顶部。自动轮询与聚焦检查不播报，避免干扰读屏；仅手动点击封面触发时播报「校对数据已更新到最新构建，共 N 条事件」，不覆盖路由自身的播报。封面缺失或图片加载失败（`onerror`）的书目统一使用同一占位：书名首字，由构建按书名自动生成（`books[].cover_text`），前端不硬编码；图片 `alt` 仅写「封面」，不带书名。上述两种情况下按钮均可正常点击，手动入口不会消失。若原事件在新的构建中已被删除，则回退到其所属章节或未分章列表。
- **路由**：阅读为 `#/book/<slug>/chapter/<chapter_id>/read`，审阅为 `#/book/<slug>/chapter/<chapter_id>/review`，带事件时追加 `/event/<event_id>`；书目默认章节为 `#/book/<slug>/read` 与 `#/book/<slug>/review`；未分章事件为 `#/book/<slug>/unassigned/review`（带事件时追加 `/event/<event_id>`）；根路径 `#/` 进入审阅。其他路径按根路由处理。
- **敏感事件**：带 `compliance` 时默认折叠原文、上下文与合规说明，列表只显示占位文案。

## 只读范围与写入口

静态站（`npm run preview`、GitHub Pages）不提供任何写接口：阅读页改写进入 patch 模式，只把待导出补丁存在浏览器里；改决策要改 `review/review_decisions.csv`，重跑 `npm run build:data`（或 `npm run build`）。自托管 `npm run serve` 额外挂载 `/api/edit`（`src/server/edit-api.ts`），`npm run dev` 由 `vite.config.js` 的 `editApi()` 插件调用同一实现，只供阅读页改写写回正文、`chapters.csv`、`events.csv` 与 `review_decisions.csv` 后重建本书数据。审阅视图不加编辑入口，状态与判定仍然只在表里改。
