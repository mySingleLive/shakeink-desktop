# 641 选区工具栏固定宽度 测试用例 v2

> v2 依据独立审核（`docs/641-selection-toolbar-fixed-width-test-cases-review.md`）修订：修正「完整可见」判据（单行工具栏圆角漏判）、拆分 R3/R4 视口口径、隐藏标签页用例补触发路径与可见性断言、滚动用例改为窗格滚动、新增「覆盖兄弟面板」用例、去掉空断言与恒真断言、补齐真机前置条件。
> 对应方案 `docs/641-selection-toolbar-fixed-width-plan.md` v2；规则 R1–R6 见方案 §3。
> 覆盖范围（用户 2026-12-14 确认）：文本双层卡片、作品正文单行工具栏、表格单元格文字卡片。
> 明确不测（应保持现状）：表格控件卡片 AI 行、修改要求输入框、处理面板与撤销条。

## 0. 口径

- **宽度恒定**：同一变体在不同编辑器宽度下卡片 `getBoundingClientRect().width` 相差 ≤ 1px。实现后实测：文本双层卡片自然宽 **424px**（浏览器层）/ **429.55px**（真实 Electron，字体与缩放环境不同）、表格单元格文字卡片 **390.55px**（340 与 900 编辑器宽下一致）、作品正文单行工具栏 **429.55px**（真实 Electron）。
- **完整可见**：在卡片边框盒内缩 **10px**（大于 `border-radius: 8px`，避免圆角排除区）取四角与四边中点共 8 点，`document.elementFromPoint` 全部命中卡片自身或其后代。
- **可操作（溢出侧）**：点击溢出侧最右的格式工具（「清除格式」）后，文档 / 模型内容发生对应变化——直接证明溢出部分可见且可点。
- **视口口径分两档**：
  - R3 档「在视口内」：`left ≥ 8` 且 `right ≤ innerWidth - 8`。
  - R4 档「比 App 宽」：`left === 8` 且 `right > innerWidth`，**报告里记录超出像素数**（已知限制，不做 `max-width`）。
- **超出编辑器**：卡片 `left < 根.left - 0.5` 或 `right > 根.right + 0.5`。
- **输入修改要求为文字**：`getComputedStyle(.selection-ai-ask span).display !== "none"` **且** `.selection-ai-ask` 宽度 ≥ 148px（删掉 `.compact` 规则后前者恒真，宽度才是判别式），且工具栏无 `.compact` 类。
- 浏览器层 = 真实 Chromium + 真实组件（`tests/browser`），仅为浏览器模拟证据；真实 Electron 证据见 §3。

## 1. 单元用例（`npm test`）

| ID | 位置 | 断言 |
| --- | --- | --- |
| STW-U01 | `tests/unit/selection-ai.test.ts` | 放得下时行为不变：`view={left:0,right:800,top:100,bottom:700}`、size 宽 200 → left 夹在 `8 … 592`；传入 `bounds` 不改变结果（SAU-07/08/09 原断言全部保留） |
| STW-U02 | 同上 | 放不下时只夹 `bounds`：`view={left:100,right:400}`、size 宽 460、`bounds={left:0,right:1280}`、选区中心 250 → `left` 以中心为基准（`20`），允许 `left < view.left`；不传 `bounds` 时退回 `view`（`left === view.left + 8`） |
| STW-U03 | 同上 | 一侧出 App 时向另一侧突出：`bounds={left:0,right:1280}`、size 宽 460；选区中心 100 → `left === 8`；选区中心 1200 → `left === 1280 - 8 - 460`；两种情形返回对象都不含 `width` 字段（宽度由 CSS 决定，函数不改宽度） |
| STW-U04 | 同上 | 比 App 还宽：`bounds={left:0,right:380}`、size 宽 460 → `left === 8`（不缩小、不居中） |
| STW-U05 | 同上 | `align`（单元格卡片）：`view={left:100,right:400}`、size 宽 300、`align=120` → 放得下时 `left === 120`；`view` 宽 200 时 `bounds={left:0,right:1280}` → `left === 120`（不被 `view` 夹回）；`align` 落在 `bounds` 外时夹到 `bounds` |
| STW-U06 | `tests/unit/floating-layers.test.ts`（新增） | `registerFloatingLayer` 后 `floatingOwner(容器内后代)` 返回 owner；容器自身命中；容器外返回 `null`；未登记容器返回 `null`；注销后返回 `null`；两个容器互不串 |
| STW-U07 | `tests/unit/markdown-live-commands.test.ts` | 浮层归属：焦点目标与层元素都在浮层容器内时 `liveEscapeTop` 仍返回该层；`liveEditorEscapeOwner` / `liveSelectionAiEscapeAllowed` 互斥关系不变；`liveLayerEditor` 对浮层内元素返回 owner 根、对普通元素返回 `closest` 结果 |
| STW-U08 | `tests/unit/selection-ai.test.ts` | `selectionAiEscapeOwner`：焦点在浮层内且 owner 根匹配 → 命中；浮层属于另一个根 → 不命中；`wants` 为假 → 不命中（SAU-14 原断言保留） |
| STW-U09 | `tests/unit/command-scope.test.ts` | 浮层内按钮 → `preview`；浮层内 `<input>` → `input`；未登记浮层 → `none`；现有 Monaco / find / comment 断言不变 |

被取代的单元用例：`tests/unit/markdown-live-misc.test.ts` 的 **WU-11（format row fitting）删除**（`fitFormatRow` 随 `format-fit.ts` 一并删除）。

## 2. 浏览器用例（`node --import tsx --test tests/browser/<file>`）

| ID | 位置 | 断言 |
| --- | --- | --- |
| STW-B01 | `tests/browser/selection-toolbar-width.test.ts`（新增） | 宽编辑器 900：两层同宽（±1px）；格式行 14 个工具按序全在；**无「更多格式」按钮**、无 `.selection-ai-fmenu`；输入修改要求为文字（口径 §0）；卡片 `scrollWidth === clientWidth`（未被挤压）；卡片在编辑器根内 |
| STW-B02 | 同上 | 窄编辑器 380 / 480 / 500：卡片宽度与 900 时一致（±1px）；14 个工具全在；无「更多格式」、无 `.compact`；输入修改要求为文字；两层同宽 |
| STW-B03 | 同上（新增） | 窄编辑器下卡片**超出编辑器**（口径 §0）；完整可见（8 点 `elementFromPoint`）；R3 档在视口内；点击溢出侧「清除格式」后文档发生对应变化 |
| STW-B04 | 同上（新增） | 编辑器贴 App 左缘：卡片 `left ≥ 8`（不越 App 边界），改为向右突出；把面板移到视口右缘时对称（`right ≤ innerWidth - 8`） |
| STW-B05 | `tests/browser/markdown-live-keys.test.ts`（既有 WB-250 / WB-253 / WB-258，无需新增） | 浮层归属：标题菜单 / 链接地址行打开时 `f.liveEditorEscapeOwner()` 仍为 `menu` / `link`；Esc 逐层关闭（菜单 → 卡片）；`selectionAi.escape` 在浮层内焦点下仍可用。（链接行宽度与 Enter 写入已由 WB-72 / WB-250 覆盖，不重复） |
| STW-B06 | `tests/browser/selection-toolbar-width.test.ts` | 点击卡片按钮不关闭卡片；点击编辑器文本关闭卡片；`data-selection-ai-layer` 仍在卡片上（外部点击判定不变） |
| STW-B07 | 同上 | 不可见守卫：卡片打开后给编辑器根加 `hidden`（与 `ContentTabs` 的 `hidden={!active}` 一致）→ 经根 `ResizeObserver` 触发重排后，`document.querySelectorAll('.selection-ai-card')` 中每个元素 `getClientRects().length === 0`；去掉 `hidden` 后卡片恢复可见。（`card(ctx)` 不过滤可见性，本用例不得用它判定） |
| STW-B08 | `tests/browser/selection-ai.test.ts`（改写 SA-13） | 章节宿主：先量 `root.width` 与工具栏宽度，**前提断言 `root.width < 工具栏宽`**（宿主宽度取 340 / 360，确保必然溢出）；无 `.selection-ai-toolbar.compact`；输入修改要求为文字；工具栏超出 `.desktop-markdown-editor` 但完整可见且 R3 档在视口内；宽面板（默认）行为不变 |
| STW-B09 | `tests/browser/markdown-live-table.test.ts`（WB-140 旁新增） | 表格单元格文字卡片：9 个工具全在、宽度恒定（与宽编辑器一致 ±1px）、窄窗格下超出编辑器且完整可见；格式化仍写入单元格（沿用 WB-140 的写入断言） |
| STW-B10 | `tests/browser/selection-toolbar-width.test.ts` | Monaco 代码视图选区：同 STW-B01/B02 规则（14 工具全在、宽度恒定、窄窗格下超出窗格但完整可见） |
| STW-B11 | 新增 `tests/browser/selection-toolbar-width.test.ts` | 重定位：`f.lv().scrollDOM.scrollTop += 200` 后卡片与选区相对偏移 ≤ 2px；`page.setViewportSize` 改变视口后卡片仍在视口内（R3 档） |
| STW-B12 | 同上（新增） | R5 覆盖兄弟面板：在编辑器旁放一个 `position:absolute; z-index:40; width:200px` 的兄弟面板，与卡片溢出区重叠处 `document.elementsFromPoint` 中卡片下标小于兄弟面板（卡片在上） |
| STW-B13 | 同上（新增） | R4 浏览器档：`scenario(..., { viewport: { width: 380, height: 900 } })` → 卡片宽度与宽视口一致，`left === 8`，`right > innerWidth`，记录超出像素数 |
| STW-B14 | 同上（新增） | 双编辑器归属：`f.harness({ pair })` 挂两个编辑器，各自打开卡片时 `floatingOwner` 不串（另一编辑器的浮层不响应本编辑器的 Escape / 不被其根判定命中） |

被取代 / 改写的浏览器用例：`markdown-live-format.test.ts` **WB-68**（折叠与紧凑）删除，由 STW-B02/B03 取代；`markdown-live-ai.test.ts` **WB-237**（紧凑图标）删除，由 STW-B02 取代；`selection-ai.test.ts` **SA-13**（紧凑 + 卡片完全在根内）改写为 STW-B08；`tests/helpers/markdown-live-ai.ts` 删除 `compact` 字段。

## 3. 真实 Electron 用例（`node scripts/verify-selection-toolbar-width.mjs <label>`）

前置条件（照 `scripts/verify-markdown-selection-contrast.mjs`）：`npm run build:ui` 产出的 `out/` + 既有 `dist/main`；数据根 / userData / 日志全部 `mkdtemp` 隔离；走完 onboarding 的「暂不配置」；不使用真实模型与 Key。证据写入 `docs/641-selection-toolbar-fixed-width-evidence/<label>/`（report.json + PNG）。

| ID | 场景 | 断言 |
| --- | --- | --- |
| STW-E01 | 100% 缩放、默认窗口（1440）、宽内容面板 | 文本双层卡片：14 工具全在、无「更多格式」、输入修改要求为文字、卡片在编辑器内；截图 |
| STW-E02 | 100% 缩放、窗口宽 1000（内容面板 `minSize 30%` → 约 300） | **前提断言**：编辑根宽 < 卡片宽；卡片宽度与 E01 一致（±1px）；超出编辑器；完整可见；R3 档在视口内；截图 |
| STW-E03 | 窄面板且贴 App 左缘 | 卡片不越 App 左边界（`left ≥ 8`），向右突出；截图 |
| STW-E04 | 设置 → 外观 →「界面缩放」选 **200%**（走真实设置项，不用 `webContents.setZoomFactor`）+ 最小窗口（760） | R4：卡片宽度仍与 E01 一致（CSS px），`left === 8`，`right > innerWidth`，**报告记录超出像素数**（已知限制） |
| STW-E05 | 作品正文章节编辑器，窄面板 | 单行工具栏：无紧凑、输入修改要求为文字；前提断言根宽 < 工具栏宽时超出编辑器且完整可见 |
| STW-E06 | 全程 | 无 `pageerror`；无外部网络请求 |

## 4. 回归口径与文档更新

- `npm run typecheck` 通过。
- §1 单元、§2 浏览器相关文件全绿。
- 全量 `npm test` 按仓库有界口径运行（`--test-concurrency=4 --test-timeout=60000`），结果如实记录；与本轮改动无交集的既有失败单独列出，不计为本轮通过。
- 文档：`docs/630-markdown-wysiwyg-plan.md`、`docs/630-markdown-wysiwyg-test-cases.md`（含 WU-11、WB-68 条目）、`docs/630-markdown-wysiwyg-code-review.md` 中折叠 / `compactWidth` 相关条目标注「已被 docs/641 取代」；`docs/implementation-boundaries.md` 记录本次用户指令；`docs/requirements-traceability.json` 同步。
