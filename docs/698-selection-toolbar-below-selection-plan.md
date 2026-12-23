# 698 选区 AI 工具栏竖直定位：始终在选区下方，只受 App 窗口上下边界约束

日期：2026-12-23。用户反馈（附截图，角色面板「角色简介」字段）：Markdown 编辑器里框选文字后弹出的 AI 助手工具栏遮住了所框选的文字。要求：

1. 工具栏和原设计一样，位于所框选文字的下方，不遮住所框选的文字。
2. 不得因为 Markdown 编辑器的上下边界把工具栏上移或下移。
3. 与左右边界一样，允许工具栏的位置超出 Markdown 编辑器的上边框或下边框；只有碰到应用窗口的上下边界时才受约束。

docs/612 的竖直规则是「下方放不下则翻到首行上方，上下都不足则贴底」，docs/641 §4.2 明确「竖直、`hidden`、`scrollBy` 不变」。本条是用户的新要求，覆盖这两处竖直以编辑器窗格为界的规则（同一要求以后者为准）；水平规则、宽度规则与修改要求输入框的行为不变。

## 1. 现状与根因

`src/lib/selection-ai.ts` 的纯函数 `toolbarPlacement(rects, view, size, options)`（:100–122）：

- 竖直方向以 `view`（选区所在编辑器窗格的可见矩形）为界：`fitsBelow = last.bottom + 8 + height <= view.bottom - 8`；放不下就翻到首行上方（`first.top - 8 - height >= view.top`）；上下都放不下则贴 `view` 底（`max(view.top + 8, view.bottom - 8 - height)`）。
- 水平方向自 docs/641 起：卡片比窗格窄时夹在窗格内，比窗格宽时保持宽度、只夹 `options.bounds`（App 视口）。
- 调用点 `src/components/content/selection-ai/useSelectionAiLayer.tsx`：
  - `placeFloat`（工具栏 / 双层卡片 / 单元格文字卡片 / 链接地址行）：`position: fixed`，经 `createPortal` 渲染到 `document.body`，传 `bounds: appBounds()`（`0,0,innerWidth,innerHeight`，:45、:421、:466）。
  - `placeInRoot`（修改要求输入框）：渲染在编辑器根内、根相对坐标，不传 `bounds`，`allowScroll` 首次打开时滚动（:404–412）。
- 宿主：`src/components/editor/live/LiveSelectionAi.tsx`（文本编辑器）与 `src/components/content/ChapterContentPanel.tsx`（章节正文单行工具栏）共用 `useSelectionAiLayer`。

矮编辑器（如角色简介等 `live.grow` 短字段，`view` 只有一百多像素高）里，69px 的双层卡片在选区下方放不下 → 翻到首行上方或贴 `view` 底 → 压在选区上。工具栏已是 `document.body` 上的 `fixed` 浮层，不会被编辑器 `overflow: hidden` 裁切，竖直方向没有理由再受编辑器约束。

## 2. 目标行为（规则）

浮层工具栏（`placeFloat`，传 `bounds`）：

1. 默认位置：选区末行下方 8px（`last.bottom + 8`），不因编辑器的上下边界改变。
2. 竖直方向的参考框是 App 窗口（`bounds`），不是编辑器窗格：
   - 下方在窗口内放得下（`below + height <= bounds.bottom - 8`）→ 放在下方，允许超出编辑器下边框。
   - 下方放不下、上方在窗口内放得下（`first.top - 8 - height >= bounds.top`）→ 翻到首行上方 8px（不遮选区；原设计行为）。
   - 下方与上方在窗口内都放不下（选区几乎占满窗口、窗口很矮或卡片很高）→ 贴窗口边界 `max(bounds.top + 8, bounds.bottom - 8 - height)`。**这是唯一仍可能压住选区的分支**，属「碰到应用窗口上下边界」的例外；验收时向用户确认。
3. `hidden`（选区完全滚出编辑器可见区）仍按编辑器窗格 `view` 判定，不变。
4. 水平规则不变：卡片比窗格窄时夹窗格，比窗格宽时只夹 App 边界。
5. `allowScroll` 与 `bounds` 不同时出现（现无调用点）；若同时给出，竖直一律按 `bounds` 计算（含滚动量），避免两套参考框混用。

不传 `bounds` 的调用点（修改要求输入框）保持现状：竖直仍按 `view`，`allowScroll` 不变。

## 3. 改动

- `src/lib/selection-ai.ts`：`toolbarPlacement` 竖直参考框改为 `const vbox = options.bounds ?? view`，`fitsBelow` / `fitsAbove` / `allowScroll` 分支 / 兜底贴边统一用 `vbox`；`hidden` 与水平计算不动；更新注释。返回值形状不变。
- `src/components/content/selection-ai/useSelectionAiLayer.tsx`：逻辑不改（`placeFloat` 已传 `bounds`），只补注释说明竖直只受 App 边界约束。
- 测试：
  - `tests/unit/selection-ai.test.ts` 新增 STB-U01–U09：`bounds` 下竖直只按 App 边界（下方放得下即放下方并可超出编辑器；下方放不下且上方放得下则翻上；上下都放不下则贴窗口边界；卡片比窗口高时贴顶溢出）；无 `bounds` 时与旧公式等价；`hidden` 仍按窗格；选区末行部分超出编辑器可见区仍放下方；单元格文字卡片（`align`）与 `allowScroll` + `bounds` 的语义。SAU-07/08/09 与 STW-U01–U05 原样保留（STW-U01 的「bounds 不改变结果」仅指水平）。
  - `tests/browser/foreshadow-grow.test.ts` FG-06 改写：删去「卡片在详情列内」这一不再是产品不变量的断言，改为「卡片在选区下方、不遮选区、在 App 视口内」；选区滚出后隐藏、请求框仍在列内的断言不变。
  - `tests/browser/selection-toolbar-width.test.ts` 新增 STB-B01–B04（真实组件 + 真实 CSS，几何固定）：矮编辑器里卡片在选区下方并超出编辑器下边框、完整可见、不遮选区；编辑器贴窗口底部时卡片翻到选区上方且在窗口内；grow 短字段（角色简介）里卡片在选区下方并超出编辑器下边框；长文滚动后仍在选区下方（几何固定在窗口中部，避免近底翻上误判）。
  - 必跑回归：`tests/browser/markdown-live-format.test.ts`（WB-60 竖直断言）、`tests/browser/markdown-live-table.test.ts`（WB-140 单元格文字卡片）、`tests/browser/markdown-live-ai.test.ts`、`tests/browser/selection-ai.test.ts`。
  - `scripts/verify-selection-toolbar-placement.mjs`（STB-E01–E03）：真实 Electron、隔离数据根、真实鼠标拖选、100% / 200% 界面缩放两档，证据写入 `docs/698-selection-toolbar-below-selection-evidence/`。
- 文档：本方案、方案审核、用例与用例审核、code review、验证记录；`docs/implementation-boundaries.md` 与 `docs/requirements-traceability.json` 记一条。

## 4. 不改范围

- 修改要求输入框（`placeInRoot`）、处理面板、撤销条、表格卡片自身的 AI 行。
- 工具栏宽度、格式工具常显、折叠、Escape 归属、浮层归属、隐藏标签页不出工具栏。

## 5. 影响与风险

- 工具栏超出编辑器上下边框后会压住下方或上方的其它字段内容：用户明确要求如此。
- 「App 窗口边界」= `appBounds()`（渲染进程视口），包含窗口拖拽区与标签栏；选区贴近窗口顶部且下方放不下时，卡片翻到上方可能压住窗口控件。
- 选区贴近 App 窗口底部时翻到选区上方（原设计行为，不遮选区）。
- 章节正文单行工具栏、文本编辑器双层卡片、单元格文字卡片共用 `placeFloat`，同一规则生效。

## 6. 验证

- 单元：`tests/unit/selection-ai.test.ts`。
- 浏览器：上述必跑回归 + 新增 STB-B01–B03。
- `npm run typecheck`（= `npx tsc --noEmit`）。
- 全量：`npm test`（单元 + 集成，按仓库有界口径）与浏览器用例全量口径，结果如实记录。
- 真实 Electron：`scripts/verify-selection-toolbar-placement.mjs`。
- 未执行项单独列出，不以模拟或外观切换充抵。
