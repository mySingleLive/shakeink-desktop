# 701 图表选中 AI：点击 Markdown 编辑器里的图表弹出 AI 助手工具栏（整张图表）

日期：2026-12-24。本稿按独立审核 `docs/701-diagram-selection-ai-plan-review.md` 的 M1–M8 / S1–S12 修订。

## 0. 用户要求与范围

用户要求（附截图：编辑器里的一张流程图）：鼠标点击选中 Markdown 编辑器中的图表对象时，应和选中文本一样弹出 AI 辅助工具栏；点击工具栏中任意功能，都可让 AI 对选中的图表做各种修改。

范围由用户选择：**整张图表**——点图上任意位置即选中整张图，AI 修改整段图表源码。不做图内单个节点或连线的选中（要把 SVG 元素反查到源码行，只对部分图表类型可靠）。

工具栏的外观与功能、处理框、替换与撤销、定位规则全部沿用现有文本选区 AI（docs/612、docs/630 §4.6、docs/641、docs/698）。本条只新增「图表」这一类可选对象。

## 1. 现状（已核实的源码事实）

1. 图表控件 `src/components/editor/live/diagram.ts`
   - `DiagramWidget`（光标在 ```mermaid 块外）：整块替换为一张卡片（`.cm-md-diagram` → `.cm-md-diagram-card` → `.cm-md-diagram-canvas`）。`ignoreEvent()` 返回 true，CodeMirror 忽略控件内的鼠标事件；**光标在块外时单击不做任何事**。可编辑视图里双击卡片或点右上角「编辑××」→ `openSource()` 把光标放到块内第一条源码行末（卡片随即换成源码 + 实时预览）。只读视图没有编辑按钮，也没有双击。
   - `DiagramPreviewWidget`（光标在块内）：源码行 + 「×× · 实时预览」卡片。
   - 绘制 `paint()` / `renderDiagram()`：Mermaid 本地打包加载，渲染任务走一个串行队列；`mermaid.parse` 失败时依次尝试 `repairFlowchartLabels` / `repairSequenceParticipants` / `repairBlockLabels`，都失败才显示错误。
2. 何时用哪个控件、源码正文怎么取：`src/components/editor/live/decorations.ts` 的 `FencedCode` 分支（`CodeInfo` 为 mermaid 且父节点为 `Document`；`first` / `last` 行、围栏字符、`closed`、`body = first.number === last.number ? "" : doc.sliceString(first.to + 1, closed ? last.from - 1 : to)`）。`editing = !state.readOnly && reveal.focused`；`inside = editing && reveal.ranges.some(r => r.from <= last.to && r.to >= first.from)`：编辑器没聚焦时，即使光标在块内也照常显示卡片。
3. 文本选区 AI（Markdown 文本编辑器）
   - 宿主 `src/components/editor/live/LiveSelectionAi.tsx`：实时预览发布器（鼠标松开 / 双击 / 按键后 300ms）、Monaco 发布器、表格控件的 AI 行与单元格文字卡片；实现 `TextSelectionHost`（`applyReplacement` / `undoNeedsTakeover` / `undoReplacement`）。
   - 层 `src/components/content/selection-ai/useSelectionAiLayer.tsx`：工具栏 / 修改要求输入框 / 处理框 / 撤销条、请求体（`shape: t?.type ?? "text"`）、替换（`textReplacement` → `applyReplacement`，全同步）、Esc 层栈。
   - 状态机 `use-selection-ai.ts`（`SelectionTask.target`；`start()` 用 `anchor.snapshot` 核对 `selectionStillMatches`；`onSelection` 用 `stateRef` 实时判定，处理中直接忽略新锚点）、`text-replacement.ts`（各 shape 的替换校验）。
   - 服务端 `src/lib/services/selection-ai.ts`（`TextSelectionShape = "text" | "table" | "cells"`；`SHAPE_GUIDES`；`CONTINUE_BASES: Partial<Record<…>>`；`CONTINUE_GUIDES: Record<TextSelectionShape, string>`——全量，加 shape 必须同步处理；`textPrompt`）。提示词模板 `selection.rewrite-text` 存在数据库里（种子 `prisma/seed-templates.ts`），`{{shapeGuide}}` 与 `{{instruction}}` 是变量。
4. 非文本目标的先例：表格卡片的 AI 行。控件侧用 `WeakMap<EditorView, …>`（`tableAiRows` / `tableTextTools`）向宿主注册，宿主把目标包成 `SelectionAnchor`（`target: { type: "table" | "cells", from, to }`）。
5. 定位：`toolbarPlacement`（`src/lib/selection-ai.ts`）——工具栏在选区末行下方 8px，竖直只受 App 窗口约束（docs/698），水平规则见 docs/641；选区完全滚出编辑器可见区则隐藏。
6. 偏移：CodeMirror 文档是 LF 形态（`EditorState.lineSeparator` 让 `sliceDoc()` 报告 CRLF，但换行仍只占一个位置），源码可能含 CRLF；`live/eol.ts` 的 `toSource` / `fromSource` 在两者之间换算，锚点一律用源码偏移。
7. `onSelection(anchor)` 在层里只有一处实现（`selectionActions.onSelection`）：宿主禁用或评论输入框打开时不接收；处理中（queued…conflict）状态机直接忽略新锚点。
8. 视图切换只靠 CSS（`live.css`），实时预览不重挂载，所以切到代码视图时控件不会 `destroy`。
9. **已实测**（真实 Chromium + 真实组件 + 真实 Mermaid，临时探针，已删除；审核期间补做）
   - 两张图表的 `view.posAtDOM(wrap)` 分别返回各自 `FencedCode` 节点的 `from`；预览控件返回 `to`。按语法树取到的正文与绘制用的正文逐字相同。
   - 编辑器聚焦、光标在块外：单击卡片后控件保留、光标不变。
   - 编辑器未聚焦、选区在块内：普通单击之后控件被换成源码 + 实时预览；在 `mousedown` 里先把光标移到 `block.from - 1`，控件保留。

## 2. 目标行为（规则）

- **R1 选中**：在启用了选区 AI（`live.ai`）的 Markdown 编辑器里，鼠标左键按在任意一张已绘制的图表卡片上（`DiagramWidget` 与 `DiagramPreviewWidget` 都算，「编辑××」按钮除外）→ 这张卡片进入选中状态（描边），同时在卡片下方 8px 弹出单行 AI 工具栏：输入修改要求… · 润色 · 扩写 · 续写 · ⋯。没有文本的格式行，也没有「添加评论」（评论要锚在隐藏的源码上，没有定义的表现）。定位规则与文本一致。
- **R2 全部功能可用**：六个 AI 功能（润色 / 扩写 / 缩写 / 续写 / 重写 / 总结）与「输入修改要求」都作用于整张图表。请求体 `shape: "diagram"`，`quote` 是这张图的 Mermaid 源码（不含 ``` 围栏），前后文取图表前后的源码（与文本同一规则，所以会带上围栏行）。
- **R3 结果落地**：处理框、停止 / 继续、放弃 / 重试与文本一致；「复制结果」复制的是将要写入的图表源码；「替换」把结果写回这个 ```mermaid 块的正文，围栏与语言标记不动，图表随即重绘；撤销条与 ⌘Z 的规则与文本一致。
- **R4 结果必须是一段可用的图表源码**（「替换」按钮的状态；以下情况文档都不变，结果留在处理框里）
  - 结构不合格（空；含代码围栏且不是整段恰好一个围栏包裹；多个块）→ 禁用，原因「结果不是一段完整的图表源码，无法替换」。
  - 语法不合格（结构合格但 Mermaid 解析失败，修复链也救不回来）→ 禁用，原因「结果不是合法的图表源码，无法替换」。
  - 归一后与原文相同 → 禁用，原因「生成结果与原文相同」。
  - 正在检查 → 禁用，原因「正在检查结果…」。
- **R5 取消选中**
  - Esc（工具栏阶段）→ 关闭并取消选中；Esc（修改要求输入框阶段）→ 回到工具栏，保持选中。
  - 层收到别的选区（点文字、表格、Monaco 里点按或移动光标、单元格文字卡片关闭）→ 取消选中。
  - 点另一张图 → 改为选中那一张；点同一张图 → 重新选中（输入框里未发送的要求会清空，与文本重新框选一致）。
  - 工具栏因编辑器以外的点击而关闭；编辑器被禁用或评论输入框打开。
  - 切换视图（预览 / 分屏 / 代码）→ 关闭并取消选中（docs/612 §2.4）。
  - 处理结束后点「放弃」，或「替换」成功。
  - 选中的控件被销毁（打开源码、块被删掉、图表类型变化、编辑器只读状态变化）：工具栏 / 输入框阶段 → 关闭并取消选中；处理中 → 只去掉描边，任务继续。源码被改写不算销毁（见 §5）。
  - 图表滚出编辑器可见区（CodeMirror 会销毁视口外的控件）：保留选中，工具栏隐藏；滚回来时选中挂到新卡片上。卡片离开期间文档被改动 → 取消选中。
  - 处理中（面板存在时）：按键、点击别处、点另一张图都不改变选中，也不弹新工具栏（与文本一致）；描边保留到面板关闭。
- **R6 保持既有行为**：双击卡片与「编辑××」仍然打开源码（同时取消选中）；没有 `live.ai` 的编辑器、`readOnly` 编辑器不选中、不弹工具栏；文本、表格、单元格选区的行为不变；代码视图（Monaco）与作品正文的选区 AI 不变。
- **R7 不做**：图内单个节点 / 连线的选中；图表以外的对象；图表处理过程中的进度动画；`table` / `cells` 续写时「复制结果」的既有行为。

## 3. 设计

### 3.1 块几何：唯一来源

新文件 `src/components/editor/live/diagram-range.ts`（纯计算，不加载 Mermaid）：

```ts
export interface DiagramBlock {
  /** 整个围栏块（first.from – last.to）。 */
  from: number; to: number
  /** 块内源码的区间；与 decorations 的 body 逐字相同（LF 形态）。 */
  bodyFrom: number; bodyTo: number; body: string
  closed: boolean
  first: Line; last: Line
}
export function diagramBlock(doc: Text, from: number, to: number): DiagramBlock
/** 控件根元素所在的那个块；找不到返回 null。 */
export function diagramBlockAt(view: EditorView, wrap: HTMLElement): DiagramBlock | null
/** `diagramBlockAt` 的调用次数（与 `diagramLoadCount` 同风格，供用例断言 `snapshot` 的缓存）。 */
export const diagramLookupCount = () => lookups
```

- `diagramBlock` 把 decorations `FencedCode` 分支里算 `fence` / `closed` / `body` 的几行原样搬过来；`decorations.ts` 改为调用它，绘制行为逐字不变（由既有图表用例守住）。
- `diagramBlockAt`：`pos = view.posAtDOM(wrap)`（普通控件在块首，预览控件在块末），取 `pos` 所在的行，在 `syntaxTree(view.state)` 里取与这一行相交、父节点为 `Document`、`CodeInfo` 为 mermaid 的 `FencedCode` 节点，再调 `diagramBlock`。按行查找是因为语法节点可能从行内缩进之后才开始（缩进 1–3 个空格的围栏）。绘制与选中用的是同一个语法节点、同一套算法。
- **选中范围是正文 `bodyFrom–bodyTo`**：围栏和语言标记永远不动，AI 只看到、只改写图表源码。
- `caretOutside(state, block)` / `caretUnfolds(state, pos)`（实现阶段补，见 §3.3）：光标要离开块时的落点，以及某个位置是否会让已渲染的块展开。

### 3.2 控件 → 宿主：按下即选中

`diagram.ts`：

```ts
export interface DiagramTools {
  select(ctx: { wrap: HTMLElement; card: HTMLElement; preview: boolean }): void
  /** wrap 给定时只取消那一张（不是它就不动）；close=true 时请宿主连工具栏 / 输入框一起关掉。 */
  drop(wrap: HTMLElement | null, close: boolean): void
  /** 控件的 DOM 被销毁；宿主决定选中是否保留（卡片可能只是滚出了视口）。 */
  gone(wrap: HTMLElement, readOnly: boolean): void
  /** 新卡片建好；宿主把「在等卡片」的选中挂回同一个块的新卡片。 */
  reborn(wrap: HTMLElement, card: HTMLElement, preview: boolean): void
}
export const diagramTools = new WeakMap<EditorView, DiagramTools>()
```

- `DiagramWidget.toDOM` 与 `DiagramPreviewWidget.toDOM`：在卡片上监听 `mousedown`（左键；点在 `.cm-md-diagram-edit` 上不算）→ `diagramTools.get(view)?.select({ wrap, card, preview })`。
  - 用 `mousedown` 而不是 `click`：要抢在浏览器默认行为（把焦点交给编辑器）之前把光标移到块外。编辑器没聚焦时，即使光标在块内卡片也照常显示；一旦聚焦，装饰重算，卡片被换成源码 + 实时预览（已实测）。`mousedown` 里的选区派发在按下期间被 `revealField` 冻结，松开后才重算，那时光标已在块外，卡片保留。
- 控件根元素上记住 `view` 与只读状态（`toDOM`）；`destroy(dom)` 时 `diagramTools.get(view)?.gone(dom, readOnly)`；新卡片建好后（微任务与下一帧各试一次）调 `reborn(wrap, card, preview)`。源码变化走 `updateDOM`（DOM 复用），不经过这里。
- 选中样式由宿主加 `selected` 类（宿主知道状态机有没有接收这个锚点）。

### 3.3 宿主 `LiveSelectionAi.tsx`

注册 `diagramTools`（effect，卸载时注销并清掉选中类）。

`select({ wrap, card, preview })`：

1. `!actionsRef.current.active`（只读编辑器）→ 返回。
2. `block = diagramBlockAt(view, wrap)`；`!block || !block.body.trim()` → 返回（空块没有可改的源码）。
3. 收起文本选区：主选区非空，或（不是预览控件且主选区落在块内或任何已渲染的块里）→ `view.dispatch({ selection: { anchor }, userEvent: "select" })`。
   - `anchor`：普通控件取 `caretOutside`（块两侧的空行优先，其次是不会展开别的块的一侧——代码块与图表在光标所在处都会展开，表格只在末行之后——最后是块前）；预览控件取主选区末尾（落在块外时取 `block.bodyFrom`）。
   - 锚点被接收后清掉文本发布器待发的定时器（按键后 300ms 内的发布否则会把刚选中的图表关掉）。
   - `anchor` 为 `null`（整篇文档就是这一个块，块外没有位置）→ **不选中**，返回；点击后照旧打开源码 + 实时预览，预览卡片可以再点选（已知限制，见 §5）。
4. 组锚点（见下），先读一次 `anchor.snapshot` 确保可用，再 `taken = actionsRef.current.onSelection(anchor)`；`!taken`（状态机在处理中 / 评论输入框打开 / 禁用）→ 返回。
5. 旧卡片去类、新卡片加 `selected`，记下 `{ wrap, card }`。

锚点：

```ts
{
  get snapshot() { /* 按当前文档重算，带缓存，见下 */ },
  view: "live",
  target: { type: "diagram", from, to },        // 选中时的源码偏移（层不使用，仅供调试）
  rects: () => [card.getBoundingClientRect()],
  viewport: () => viewportOf(view.scrollDOM.getBoundingClientRect()),
  scrollBy: scrollByOf(dy => { view.scrollDOM.scrollTop += dy }),
  reselect: () => card.classList.add("selected"),
  collapse: () => drop(null, false),
  // 没有 format：单行工具栏
}
```

- `snapshot` 做成 getter：每次读取都按当前文档重算（`diagramBlockAt` + `toSource` + `selectionSnapshot`，`line` 取 `bodyTo` 所在行）。选中之后文档被外部改动（自动保存回写、其它功能写入）时，工具栏仍然作用于用户眼前的那张图，而不是旧偏移。
- **带缓存**：CodeMirror 文档对象与 Monaco 模型版本号都没变就直接返回上次快照。`diagramBlockAt` 返回 `null` 或抛错（控件已脱离文档、语法树未覆盖）时保留最近一次有效快照。
- `drop(wrap, close)`：`wrap` 给定且不是当前选中的那张 → 返回；否则去类、清记录；`close` 且层不在处理中（`!layer.busy`）时再 `layer.close()`。
- `gone(wrap, readOnly)`（控件被销毁）：按选中时记下的块区间（卡片挂在文档里时由 `snapshot` 保持最新）核对——块还在原处、只读状态没变、光标不在块内（普通控件）→ 卡片只是离开视口：保留选中，去掉旧卡片上的类；否则 `drop(wrap, true)`。
- `reborn(wrap, card, preview)`：选中还在等卡片、且新卡片是同一个块 → 改挂到新卡片并重排工具栏；选中的是普通卡片而回来的是源码下的预览（光标进了块）→ `drop(null, true)`。
- 锚点的 `rects()` / `reselect()` 始终用当前选中的那张卡片（滚出后回来的是新元素）；`reselect()` 还会把焦点还给编辑器——输入框按 Esc 回到工具栏后，再按一次 Esc 才有着落。
- `value` 变化时：卡片不在文档里（滚出期间）→ `drop(null, true)`。

其它：

- `mode` 变化 → `drop(null, true)`（切换视图关闭工具栏 / 输入框，docs/612 §2.4）。
- 选中期间用 `ResizeObserver` 观察卡片尺寸，变化时 `actionsRef.current.onViewportChange()`（图表画完、卡片撑高后工具栏跟着下移）；`drop` 时断开。
- 层的选项加 `onRelease: () => drop(null, false)`。
- 实时预览 / Monaco / 表格发布器**不改**：`onSelection(null)` 与非图表锚点由层统一回调 `onRelease`（§3.4）。
- `TextSelectionHost.validateReplacement`（§3.5）。

### 3.4 层 `useSelectionAiLayer.tsx`、状态机与接口

- **状态机** `use-selection-ai.ts`：`onSelection(anchor)` 返回 `boolean`——处理中返回 `false`；`anchor` 为空时只在工具栏阶段复位并返回 `true`，其它阶段返回 `false`；否则接收并返回 `true`。
- `SelectionActions.onSelection(anchor): boolean`（`MarkdownEditor.tsx`）：宿主禁用或评论输入框打开时不接收（空选区仍照旧复位）并返回 `false`；否则透传状态机的返回值。其他调用方忽略返回值。
- `SelectionLayerOptions.onRelease?(): void`——层不再显示当前锚点时回调宿主：
  - 所有 `ai.close()` 走一个包装 `close()`，先关再回调（外部点击、Esc、评论、禁用、替换成功、放弃）；
  - `selectionActions.onSelection` 被状态机接收、且锚点为空或不是 `diagram` 时回调。
  - 处理中不回调（描边保留）。
- `textAnchor` 判定加上 `diagram`（图表用浮动工具栏；`table` / `cells` 仍然没有）。图表锚点 `hideComment` 为真、`canComment` 为假。
- `escapeLayer`：输入框阶段的 Esc 只对 `table` / `cells` 回到表格卡片；`diagram` 与文本一致（回工具栏 + `reselect()`）。
- `replaceBlocked`（`done` 阶段先算一次 `written = textReplacement(task, output, liveText())`）：
  - `written === null` → `table` 用 `TABLE_MISMATCH`，`diagram` 用 `DIAGRAM_MISMATCH = "结果不是一段完整的图表源码，无法替换"`，其余 `MISMATCH`（不变）；
  - `diagram` 且 `written === task.quote` → `SAME = "生成结果与原文相同"`；
  - 宿主实现了 `validateReplacement` 且 `written` 非空 → 预检结论（见下）；检查中为 `CHECKING = "正在检查结果…"`，不合格为宿主给的原因。
- **预检**（不在 `replace()` 里 await，`replace()` 保持全同步；**只对图表目标**，文本 / 表格 / 单元格的替换路径不变）：`done` 阶段由 effect 调用 `h.validateReplacement(task, written)`，结论按「任务对象 + 输出」记录；任务、输出变化或离开 `done` 阶段时作废。**渲染期派生**：当前「任务 + 输出」还没有结论时 `replaceBlocked` 就是 `CHECKING`（不依赖 effect 是否已写入），所以「替换」在结论出来之前不可点；`replace()` 开头读同一份结论，有原因就返回。
- `TextSelectionHost` 新增可选 `validateReplacement?(task, text): Promise<string | null>`（返回不能写入的原因）。
- `applyReplacement` 多带一个可选的 `target`（图表替换后宿主据此把光标移出块外）；「与原文相同」按 `quote.trim()` 比较。
- 返回值新增 `close: ai.close`。

### 3.5 替换校验与复制（客户端）

`text-replacement.ts`：

```ts
export function diagramSource(output: string): string | null
```

- 去首尾空白；空 → `null`。
- 首行是围栏（``` / `~~~` 加可选信息串）：末行必须是同字符、不少于它的围栏，中间不能有围栏行，取内部（模型偶尔会包一层 ```mermaid）；内部为空 → `null`；否则 `null`。
- 首行不是围栏：任何一行是围栏行 → `null`。
- 其它 → 原样返回。

`textReplacement`：`diagram` → `diagramSource(output)` 为 `null` 则 `null`，否则 `withSourceEol(text, source)`（文档是 CRLF 就写 CRLF；续写同样要求输出完整源码）。

`use-selection-ai.ts` 的 `replacementText()`：`diagram` 目标返回 `diagramSource(output) ?? output`（「复制结果」与将写入的源码一致，不做续写拼接）。

`diagram.ts` 新增 `export function diagramSyntax(source: string): Promise<"ok" | "invalid" | "unavailable">`：

- 与 `renderDiagram` **共用同一个串行队列**和同一段「解析失败 → 修复链」逻辑（抽成 `repairable(mermaid, source, error)`，`renderDiagram` 的行为不变：修复失败仍抛出原错误），不渲染；
- `"unavailable"`（Mermaid 组件加载失败）时放行——那种情况下卡片本来也画不出来。

宿主的 `validateReplacement` 只在 `task.target?.type === "diagram"` 时调用 `diagramSyntax`，`"invalid"` → 「结果不是合法的图表源码，无法替换」。

### 3.6 服务端提示词 `src/lib/services/selection-ai.ts`

- `TextSelectionShape` 与 `TEXT_SHAPES` 加 `"diagram"`；`CONTINUE_GUIDES` 改为 `Partial<Record<TextSelectionShape, string>>`（取值 `?? ""`）。
- `SHAPE_GUIDES.diagram`：「7. 选中的是一段 Mermaid 图表源码（不含代码围栏）。只输出修改后的完整 Mermaid 源码，保留原有的开头指令与注释，图表类型与方向不变，节点与连线文字沿用原文语言；不要输出 ``` 代码围栏、解释或任何图表以外的文字。本条优先于上面第 2 条的「总结时用一段话概括」和第 5 条的「输出仍是合法的 Markdown」：总结也要输出图表源码，不要输出散文。」
- `DIAGRAM_INSTRUCTIONS`：六个动作各一条针对图表的说明，取代文本版的 `instruction`（文本版的「情节」「人称」「描写」对图表没有意义）：

  | 动作 | 说明 |
  | --- | --- |
  | 润色 | 只优化节点、连线与说明文字的措辞，使其更准确、易读；节点数量、连线关系与图表结构不变 |
  | 扩写 | 在不改变原有结构与含义的前提下，补充 2–4 个节点或连线，把图中表达的内容展开得更具体 |
  | 缩写 | 精简图表：合并或删去次要节点与连线，保留主干关系，文字更短 |
  | 续写 | 承接图表已有的内容，在末尾续写 1–3 个新节点或连线，风格与已有节点一致；输出包含原有全部内容与新增内容的完整 Mermaid 源码 |
  | 重写 | 保留图表要表达的关系与要点，换一种布局方向或组织方式重新绘制 |
  | 总结 | 把图表概括成一张更简单的图：只保留最核心的节点与关系，输出 Mermaid 源码 |

- `textPrompt`：`shape === "diagram"` 时 `instruction = DIAGRAM_INSTRUCTIONS[action]`（整条，不拼接 `CONTINUE_*`）；其它 shape 的组装不变。
- 提示词模板本身不改（它在数据库里，改了种子也不会更新已有安装）：`{{shapeGuide}}` 与 `{{instruction}}` 是变量，`{{shapeGuide}}` 排在模板规则之后，可以覆盖规则 2 与规则 5。
- `textRequestBody` 的 `shape` 联合类型加 `"diagram"`；请求 schema 不变（`shape` 是 ≤20 字符的字符串）。

### 3.7 类型与样式

- `SelectionTarget`（`MarkdownEditor.tsx`）与 `ReplacementTask.target`（`text-replacement.ts`）加 `| { type: "diagram"; from: number; to: number }`。
- `live.css`：在图表段落之后（hover 规则之后）追加 `.cm-editor.cm-live .cm-md-diagram-card.selected { border-color: var(--primary); outline: 2px solid var(--primary); outline-offset: 2px; }`。不用 `box-shadow`（玄墨主题禁投影）。

## 4. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/components/editor/live/diagram-range.ts` | 新增：`diagramBlock` / `diagramBlockAt` |
| `src/components/editor/live/decorations.ts` | `FencedCode` 分支改调 `diagramBlock`（行为不变） |
| `src/components/editor/live/diagram.ts` | `diagramTools`、两个控件的 mousedown 与 destroy、`repairable`、`diagramSyntax` |
| `src/components/editor/live/live.css` | 选中样式 |
| `src/components/editor/live/LiveSelectionAi.tsx` | 注册 `diagramTools`、图表锚点、`drop`、`mode` 变化、`onRelease`、`validateReplacement` |
| `src/components/editor/MarkdownEditor.tsx` | `SelectionTarget` 加 `diagram`；`onSelection` 返回 `boolean` |
| `src/components/content/selection-ai/useSelectionAiLayer.tsx` | `onSelection` 返回值、`onRelease` / `close()` 包装、`textAnchor`、评论隐藏、`escapeLayer`、`replaceBlocked`、预检 effect、`close` 返回值 |
| `src/components/content/selection-ai/use-selection-ai.ts` | `onSelection` 返回 `boolean`；`replacementText()` 的 `diagram` 分支；`textRequestBody` 的 shape 类型 |
| `src/components/content/selection-ai/text-replacement.ts` | `diagramSource`、`diagram` 分支、target 类型 |
| `src/lib/services/selection-ai.ts` | shape `diagram`、`CONTINUE_GUIDES` 改 `Partial`、`SHAPE_GUIDES`、`DIAGRAM_INSTRUCTIONS`、`textPrompt` |

## 5. 边界与风险

- **整篇文档只有一个 mermaid 块（且末尾没有换行）**：块外没有位置可放光标，点这张卡片不选中，照旧打开源码 + 实时预览；预览卡片可以点选。字段里只有一张图时通常会多一个换行或前后文字，那时就走正常路径。
- **未闭合的围栏**（```mermaid 一直到文末）：`diagramBlock` 与绘制用同一个语法节点，正文范围到块末为止。
- **单行块 / 空正文**：不选中（`body.trim()` 为空）。
- **CRLF**：几何来自 CodeMirror（换行占一个位置），用 `toSource` 换成源码偏移；写入用 `withSourceEol`。与文本、表格相同。
- **前后文带围栏**：`selectionContext` 取正文前后的源码，`before` 末尾是 ```mermaid，`after` 开头是 ```，可能诱导模型输出围栏；`diagramSource` 的单围栏剥离兜底，语法校验再兜一层。
- **分屏**：右侧只读实时预览里的图表可点选（与文本选区一致），「替换」写进左侧 Monaco。左侧有文字选区时点右侧图表：工具栏改为图表的，左侧选区不动。
- **处理中**：面板存在时点别的图表不出工具栏、不选中（与文本一致）；描边保留到面板关闭；控件被销毁（例如打开源码）只去描边，不中止任务。
- **控件复用与重建**（已实测）：文档别处改动、**源码被改写**时 CodeMirror 走 `DiagramWidget.updateDOM`，主题切换由 `observeTheme()` 就地重绘——三种情况都复用同一个卡片，不触发 `destroy`：描边保留，getter 读到新源码，工具栏作用于眼前那张图。图表滚出视口时 CodeMirror 销毁控件、滚回时重建（已实测）：按 R5 保留选中并挂到新卡片上。块被删掉、图表类型变化、编辑器只读状态变化时控件被销毁，按 R5 取消选中。
- **`onSelection` 返回值**：章节正文与经典 Monaco / 预览宿主只读返回值，行为不变。
- **`snapshot` getter**：带缓存，文档不变时不重算；找不到块或抛错时保留最近一次有效快照，不抛错。
- **处理中的高亮**：处理范围在隐藏的代码块里，实时预览里看不到 `selection-ai-range`；选中描边在处理期间保留，作为「正在改哪张图」的指示。
- **相邻的块**：两张图之间没有空行时，点第二张不会展开第一张（光标落在块后）；上一行是表格末行时同样取块后。两侧都是已渲染的块且都没有空行时（极少见）仍取块前，那一侧会展开。
- **既有行为不动**：`table` / `cells` 续写时「复制结果」会把原文和完整结果拼在一起（`resultText`），这是本条之前就有的现象，本条不改。

## 6. 测试与验证口径

1. **单元**
   - `tests/unit/markdown-live-diagram-range.test.ts`（新）：`diagramBlock`（闭合 / 未闭合 / 单行 / 缩进 / `~~~` 围栏 / 闭合围栏更长或更短 / 多张图）。
   - `tests/unit/markdown-live-ai.test.ts`：`diagramSource`、`textReplacement` 的 `diagram` 分支、`textRequestBody` 的 `shape: "diagram"` 过 schema。
2. **集成** `tests/integration/text-selection-ai.test.ts`：shape `diagram` 的提示词（输出规则、六条动作说明、与模板规则 2 / 5 的覆盖关系）、流式输出、未知 shape 仍被拒。
3. **浏览器**（真实 Chromium + 真实组件 + 真实 Mermaid + 真实 CSS；仅本地 API 与 Electron 桥打桩）：新增 `tests/browser/markdown-live-diagram-ai.test.ts`。用例清单见 `docs/701-diagram-selection-ai-test-cases.md`。
4. **真实 Electron**：`scripts/verify-diagram-selection-ai.mjs`（隔离数据根、真实鼠标点击、无真实模型与 Key）——点选、描边、工具栏内容与位置、无模型时的禁用原因、Esc、双击、另一张图。AI 请求、流式输出、替换、撤销只在浏览器用例里验证（打桩），验证记录里必须分开写，不得把打桩结果记为真实通过。
5. **全量**：`npm test`（单元 + 集成）、`npm run typecheck`、`tests/browser` 全量与既有基线对比（工作区里有与本条无关的未提交改动，结果如实记录，不算到本条头上）。

## 7. 文档与台账

- 本方案、`701-…-plan-review.md`、`701-…-test-cases.md`、`701-…-test-cases-review.md`、`701-…-code-review.md`、`701-…-verification.md`。
- `docs/implementation-boundaries.md` 顶部加 `USER-2026-12-24-DIAGRAM-SELECTION-AI` 块。
- `docs/requirements-traceability.json` 加 `DIA-701` 条目与 `diagramSelectionAi701` 版本键。
