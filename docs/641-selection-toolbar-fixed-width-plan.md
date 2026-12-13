# 641 选区工具栏固定宽度（窄编辑器不再挤压，可超出编辑器）技术方案 v2

> v2 依据独立审核（`docs/641-selection-toolbar-fixed-width-plan-review.md`）修订：补齐失效用例清单（章节宿主 SA-13）、隐藏标签页浮层残留守卫、`place()` 两套坐标系分离、`command-scope` 精确补丁点、R4 在 200% 缩放下的已知限制与验证口径、浮层归属改为「属性标记 + 登记表」。

## 1. 现象、范围与用户决定

- 用户报告（2026-12-14，附截图）：Markdown 编辑器里框选文字后弹出的工具栏，在编辑器较窄时被挤压（格式工具被收进「更多格式」、「输入修改要求」缩成图标），并且右侧被编辑器边界裁切。
- 用户要求：工具栏**始终维持固定宽度**；编辑器宽度小于工具栏宽度时，工具栏作为弹出浮层**超出编辑器的左侧或右侧**；若某一侧已经是 App 应用边界之外，则向**另一侧仍在 App 界面内**的一侧突出，**工具栏宽度始终恒定**。
- 同轮确认（ask_user，2026-12-14）：
  1. 覆盖范围 = **全部**：文本类双层卡片（格式 + AI）＋作品正文单行工具栏＋表格单元格文字卡片。
  2. 「固定宽度」= **全部格式工具常显**（不再折叠进「更多格式」），「输入修改要求」保持文字，宽度恒定。
- **不在范围（验收时按「未变更」核对）**：表格控件卡片里的 AI 行（`LiveSelectionAi.tsx` 的 `sai-toolbar`，属表格工具卡片，非框选文字弹出的工具栏）、修改要求输入框（`SelectionRequestBox`，仍在编辑器根内、根相对坐标）、处理面板与撤销条、评论气泡。竖直方向规则不变。

## 2. 现状与根因（已核对源码）

1. **宽度随编辑器宽度变化**：
   - `src/components/editor/live/format-fit.ts` 的 `fitFormatRow` 把卡片宽度夹到 `available`（= 编辑器根宽 − 16）并按 `FORMAT_OVERFLOW_ORDER` 把工具折叠进「更多格式」。
   - `useSelectionAiLayer.tsx:411-415`：`compact = rootWidth < compactWidth`（文本 520 / 章节 480），`compact` 让「输入修改要求」变成 28px 图标（`desktop.css:708-709`），并让 `fitFormatRow` 走 `min(aiWidth, available)`。
2. **定位被夹在窗格内**：`src/lib/selection-ai.ts` 的 `toolbarPlacement` 把 left 夹在 `view.left+8 … view.right-8-width`（`view` = 选区所在窗格的 `getBoundingClientRect()`）；窗格比工具栏窄时贴左并向右侧溢出。
3. **溢出部分被裁切**：工具栏渲染在编辑器根内（`useSelectionAiLayer` 的 `layer`），根节点 `.desktop-markdown-editor` 是 `overflow-hidden`（`MarkdownEditor.tsx:487`、`LiveEditorChrome.tsx:357`），实时预览根另有 `container-type: inline-size`（`live.css:8`），外层面板同样有裁切，所以超出部分看不见。

## 3. 目标行为（规则）

R1 工具栏宽度 = 内容自然宽度，**与编辑器宽度无关**：双层卡片显示全部格式工具（文本 14 个 / 单元格 9 个），AI 行「输入修改要求」为文字并占满多余宽度；单行工具栏同样不紧凑。
R2 工具栏**放得进**所在窗格时：水平仍夹在窗格内（现有行为不变）。
R3 工具栏**放不进**窗格（宽度 + 2×8 > 窗格宽）时：以选区为基准定位，水平只夹在 **App 边界**（渲染层视口）内，允许超出编辑器左/右侧；某一侧会出 App 时向另一侧突出；宽度不变。
R4 工具栏比 App 视口还宽时：宽度仍不变，左缘贴 App 左边界 + 8，向右溢出（不缩小）。**已知限制**：主窗口最小宽 760、界面缩放最高 200%（`webContents.setZoomFactor`），此时 CSS 视口约 380 px，文本双层卡片自然宽约 430 px，卡片右端约 50 px 会落在视口外、不可点击。这是「宽度恒定优先」的直接后果，按用户规则不做 `max-width` 收缩；验证时实测并如实记录。
R5 工具栏作为浮层不被任何祖先裁切，可覆盖侧栏 / 对话面板等 App 界面。
R6 浮层仍属于原编辑器：Escape 层级、命令作用域、点击外部关闭、链接行与标题菜单的行为不变；编辑器不可见（隐藏标签页）时浮层不得残留。

## 4. 方案

### 4.1 宽度恒定（删除折叠与紧凑）

- `SelectionFormatRow.tsx`：始终渲染 `FORMAT_ROWS[variant]` 全部工具；删除 `fit` 入参、`useFormatFit`、「更多格式」按钮与 `selection-ai-fmenu` 菜单（标题菜单保留）。
- `SelectionToolbar.tsx`：删除 `compact`、`available` 入参；卡片不再设置行宽，AI 行常驻 `fill`。
- 删除 `src/components/editor/live/format-fit.ts`（`fitFormatRow` / `FORMAT_OVERFLOW_ORDER`）与 `tests/unit/markdown-live-misc.test.ts` 的 WU-11（该行为已被用户指令取代）。
- `useSelectionAiLayer.tsx`：删除 `compact` / `compactWidth` / `available`；`SelectionLayerOptions.compactWidth` 与 `LiveSelectionAi` 的 `compactWidth: 520` 一并删除。
- CSS：删除 `desktop.css` 的 `.selection-ai-toolbar.compact .selection-ai-ask*`；`live.css` 保留 `.selection-ai-card { width: max-content }`、`.selection-ai-card > .selection-ai-toolbar { justify-content: space-between }` 与 `.selection-ai-toolbar.fill .selection-ai-ask { flex: 1 0 148px }`（AI 行在 flex 列里默认拉伸到卡片宽度，`fill` 常开）。

### 4.2 定位：放不下时只夹 App 边界

`src/lib/selection-ai.ts` 的 `toolbarPlacement` 增加两个可选项（竖直、`hidden`、`scrollBy` 不变；`fits` 为真时与现有公式完全等价，SAU-07/08/09 保持通过）：

```ts
options: { allowScroll?: boolean; bounds?: Box; align?: number }
const wanted = options.align ?? centre - size.width / 2
const fits = size.width + GAP * 2 <= view.right - view.left
const box = fits ? view : (options.bounds ?? view)
const left = Math.max(box.left + GAP, Math.min(wanted, box.right - GAP - size.width))
````

- `bounds` = App 视口 `{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }`。
- `align` = 单元格文字卡片的对齐左缘（v13 规则：与格内文字左对齐），同样按上面的 box 夹取；`place()` 里现有的单元格特判改为传 `align`，不再自行夹取。

### 4.3 浮层渲染：portal 到 body + 归属标记

- 工具栏（单行 / 双层 / 链接地址行）改为 `createPortal` 渲染到 `document.body`（**只在 `state.phase === "toolbar"` 分支内取 `document.body`，服务端/预渲染不触碰**），外层包 `<span className="contents" data-floating-owner="" ref={floatRef}>`；浮层样式 `position: fixed; z-index: var(--z-selection-float, 45)`（高于侧栏悬浮卡 `z-40`，低于 Base UI 弹层 `z-50` 与对话框 `69/70`）。
- 新增 `src/lib/desktop/floating-layers.ts`：
  - `registerFloatingLayer(container, owner)` → 登记表 `Map<Element, () => HTMLElement | null>`，返回注销函数。
  - `floatingOwner(target)` = `target?.closest?.("[data-floating-owner]")` 命中容器后查表返回 owner 根；未登记返回 `null`（不影响任何现有判定）。
- **两套坐标系分离**（`place()` 服务两类宿主，审核 M3）：
  - `placeFloat(anchor, size)`：工具栏用，返回视口坐标 + `position: "fixed"`。
  - `placeInRoot(anchor, size, allowScroll)`：修改要求输入框用，**保持现状**（根相对坐标、`position: absolute`），本轮不改 `useSelectionAiLayer.tsx` 中 `SelectionRequestBox` 的调用点。
- **不可见守卫**（审核 M2）：`placeFloat` 在根或窗格不可见时（`!root.getClientRects().length`、`root.closest("[hidden],[inert]")`、`view` 宽高为 0）返回 `{ display: "none" }`，避免切换到隐藏的内容标签页后浮层残留在 `body` 上。

### 4.4 归属解析（Escape / 命令）随之扩展

| 文件 | 改动 |
| --- | --- |
| `live-escape.ts` | 导出 `liveLayerEditor(el) = el.closest(".desktop-markdown-editor") ?? floatingOwner(el)`；`liveEscapeTop` 用它解析焦点目标与每个层的归属编辑器 |
| `selection-ai-escape.ts` | owner 判定：`root.contains(t) || floatingOwner(t) === root` |
| `use-command-target.ts` | `accepts` 增加 `|| floatingOwner(target) === root.current` |
| `command-scope.ts` | **只替换最后一条判定**：`if (target?.closest(".desktop-markdown-editor")) return "preview"` → `if (target?.closest(".desktop-markdown-editor") ?? floatingOwner(target)) return "preview"`；不改 `live` / `.monaco-editor` / `control` 的判定顺序，不新增变量 |
| `LiveEditorChrome.tsx` | escape 命令目标的 `accepts` 改为 `liveLayerEditor(top.element()) === rootRef.current` |

### 4.5 测量与重定位

- 工具栏挂载后用 `useLayoutEffect`（绘制前）读取 `toolbarRef.current.offsetWidth/offsetHeight` 并 `force()` 一次，使首次可见定位使用真实宽度（审核 S1）。
- 工具栏打开期间（`state.phase === "toolbar"`）：监听 `window` 的 `scroll`（capture）与 `resize`，并对编辑器根挂 `ResizeObserver`，统一触发 `onViewportChange()`。

### 4.7 实施期补充（方案外、审核后并入）

实现与回归中发现两处必须一并处理，否则浮层会破坏既有行为（均由真实组件用例暴露）：

1. `src/components/content/planning/PlanningWorkspace.tsx`：叙事规划卡片的「点在编辑卡片外即退出编辑」判定（document 级 `pointerdown` / `click`）把浮层工具栏当成卡片外，导致点击工具栏按钮会先退出编辑（浏览器用例 WB-240e）。改为把 `[data-selection-ai-layer]` 视为卡片内（与 `table/widget.ts` 的既有做法一致）。
2. `src/lib/desktop/command-runtime.ts`：`rememberDesktopCommandTarget` / `desktopEditorTarget` 原本靠 `closest('.desktop-markdown-editor')` 记住编辑器目标；浮层离开根后点击工具栏按钮不再更新 `lastEditorTarget`。两处接入 `floatingOwner` 兜底，语义与改动前一致。

## 5. 风险与对策

1. **Escape / 命令归属回归**（浮层离开编辑器子树后 `closest` / `contains` 失效）→ 4.4 统一经 `floatingOwner` 解析；单元用例覆盖归属命中与未命中，浏览器用例覆盖链接行、标题菜单、`selectionAi.escape`。
2. **隐藏标签页浮层残留** → 4.3 的不可见守卫 + 浏览器用例（打开卡片 → 键盘切标签 → `body` 下无可见卡片）。
3. **卡片遮挡侧栏 / 对话面板** → 这是用户要求的行为；层级取 45，不盖对话框与其上下拉。
4. **卡片随窗口滚动 / 面板拖拽错位** → 4.5 的重定位监听。
5. **窗口比工具栏窄** → R4：保持宽度，向右溢出；已知限制见 R4。
6. **既有折叠 / 紧凑用例失效** → 按新规格改写并登记：`tests/unit/markdown-live-misc.test.ts` WU-11（删除）、`tests/browser/markdown-live-format.test.ts` WB-68、`tests/browser/markdown-live-ai.test.ts` WB-237、**`tests/browser/selection-ai.test.ts` SA-13（章节宿主紧凑 + 「卡片完全在编辑器根内」断言）**；`tests/helpers/markdown-live-ai.ts` 的 `compact` 字段删除。

## 6. 验证计划

- 单元：`toolbarPlacement` 新规则（放得下 / 放不下 / 两侧出界 / 比 App 宽 / `align`）；`floating-layers`；`live-escape` 与 `selection-ai-escape` 的浮层归属；`command-scope` 浮层作用域。
- 浏览器（真实 Chromium + 真实组件）：编辑器宽度 380 / 480 / 500 / 900 下卡片宽度一致、全部工具可见、「输入修改要求」为文字；窄编辑器下卡片超出编辑器但完整可见（`elementFromPoint` 命中卡片四角）且在 App 视口内；链接行、标题菜单、Escape、点击外部关闭仍可用；隐藏标签页不残留；作品正文单行工具栏与表格单元格卡片同规则。
- 真实 Electron：新增 `scripts/verify-selection-toolbar-width.mjs`，隔离数据根、真实鼠标拖选，含 100% / 200% 界面缩放两档，证据写入 `docs/641-selection-toolbar-fixed-width-evidence/`。
- `npm run typecheck`、相关单元 / 浏览器用例全绿；全量 `npm test` 按仓库有界口径运行并如实记录。

## 7. 改动文件清单

- `src/lib/selection-ai.ts`（`toolbarPlacement`）
- `src/lib/desktop/floating-layers.ts`（新增）
- `src/lib/desktop/live-escape.ts`、`selection-ai-escape.ts`、`use-command-target.ts`、`command-scope.ts`
- `src/components/content/selection-ai/useSelectionAiLayer.tsx`、`SelectionToolbar.tsx`、`SelectionFormatRow.tsx`
- `src/components/editor/LiveEditorChrome.tsx`、`live/LiveSelectionAi.tsx`
- `src/components/editor/live/format-fit.ts`（删除）、`live/live.css`、`src/app/desktop.css`
- 测试：`tests/unit/selection-ai.test.ts`、`tests/unit/markdown-live-misc.test.ts`、`tests/unit/markdown-live-commands.test.ts`、`tests/unit/command-scope.test.ts`、`tests/browser/markdown-live-format.test.ts`、`tests/browser/markdown-live-ai.test.ts`、`tests/browser/selection-ai.test.ts`、`tests/helpers/markdown-live-ai.ts`、新增浏览器用例文件
- 文档：`docs/641-*`、`docs/implementation-boundaries.md`、`docs/requirements-traceability.json`，并在 `docs/630-markdown-wysiwyg-plan.md` / `-test-cases.md` / `-code-review.md` 的折叠与 `compactWidth` 条目标注「已被 docs/641 取代」
