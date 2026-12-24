# 702 图表 AI 功能：代码评审记录

日期：2026-12-24。评审对象：702 实现（`src/lib/diagram-ai.ts`、`src/lib/selection-ai.ts`、`src/lib/selection-ai-request.ts`、`src/lib/services/selection-ai.ts`、`src/components/content/selection-ai/*`、`src/components/editor/live/{LiveSelectionAi.tsx,diagram.ts,diagram-range.ts,diagram-text.ts}`、`src/app/desktop.css`，以及单元与集成用例）。评审者：独立子代理（verifier，只读，不改文件）。

对应文档：方案 `docs/702-diagram-ai-functions-plan.md`（审核 `-plan-review.md`）、用例 `docs/702-diagram-ai-functions-test-cases.md`（审核 `-test-cases-review.md`）、验证记录 `docs/702-diagram-ai-functions-verification.md`。

## 1. 第一轮评审（结论：不通过）

### 1.1 实际执行的检查与结果

| 检查 | 方式 | 结果 |
| --- | --- | --- |
| 类型检查 | `tsc --noEmit` | 通过（exit 0） |
| 702 单元用例 | `node --import tsx --test tests/unit/diagram-ai.test.ts` | 57/57 通过（当时为 DA-U01–DA-U57） |
| 图表相关回归单元 | `markdown-live-misc` / `markdown-live-ai` / `markdown-live-diagram-range` / `diagram-ai`（Node 24） | 91/91 通过（含 WU-42 diagram kind names、DR-U06–U10） |
| 集成用例 | `tests/integration/text-selection-ai.test.ts` | Node 20.20.2 下 22/25 失败，原因是环境：仓库 `engines` 要求 `>=24 <25`，`desktop/service/models.ts:97` 用了 `Promise.withResolvers`；换 Node 24.18.0 后 **25/25 通过** |
| 运行时验证 | 用 tsx 直接调用 `diagramBlockRange` 复算写回后的块范围 | 见 M1 证据 |
| 全量单元用例 | 后台启动，未跑完即被评审者取消（工作区含与本条无关的未提交改动） | 未完成，不计入结论 |
| 浏览器用例 / 真实 Electron / 真实模型 | 按指示未运行 | — |

### 1.2 必须修正

**M1** `src/components/editor/live/LiveSelectionAi.tsx:164-167` → 预览视图里，图表源码类功能（扩展图表、精简图表、润色文字、续画、换一种画法、总结为简图、换图表类型、修复语法、按要求修改）点「替换」后，只有当新源码与原正文**长度完全相同**时才把光标移出块；长度一变（常见情况），光标留在块内正文末尾，图表被展开成源码行 + 预览。

- 依据：方案 R9「图表类写回 … 光标移到块外、图表保持卡片（现有）」；用例 DAF-B44「光标在块外；图表仍是已绘制的卡片」；701 方案 §3.4「图表替换后宿主据此把光标移出块外」、701 代码评审 S1（`docs/701-diagram-selection-ai-code-review.md:16`）已修过同一问题。702 方案 §3.7/§4 对该文件只列了 `diagramBroken`、`changed`、`leaveBlockAt`，没有要改这个条件——属未记录的实现改动引入的回归。
- 代码原因：写回后用**写回前**的 `range.end` 去比**写回后**的 `b.bodyTo`；`diagramBlockRange` 的 `bodyTo` 从 `end` 起算，只有 `end` 处紧跟换行且下一行就是闭合围栏时才等于 `end`，而写回后新正文末尾在 `range.start + text.length`。
- 运行时证据（真实调用 `diagramBlockRange`，DOC 样本，跟踪范围 18–46）：
  - 扩展图表 FLOW→FLOW3（变长）：找到块，`bodyTo=59 ≠ 46` → 守卫不通过；
  - 精简（变短）：找不到块 → 守卫不通过；
  - 等长（乙→丙）：`bodyTo=46` → 守卫通过。
- 后果链：`write()` 把光标放在 `a + insert.length`（块内）并 `view.focus()`（`LiveSelectionAi.tsx:96-99`）；`decorations.ts:218,427` 的 `editing && reveal.ranges.some(r => r.from <= b.to && r.to >= b.from)` 成立 → 块渲染为源码 + 预览控件，图表不再是卡片。
- 建议改法：与写回后的正文范围比较，例如

  ```ts
  const b = diagramBlockRange(src, range.start, range.start + text.length)
  if (b && b.bodyFrom === range.start && b.bodyTo === range.start + text.length) leaveBlock(range.start, range.start + text.length)
  ```

  换成文字 / 添加文字描述写回后 `diagramBlockRange` 仍返回 `null`，不受影响；也可让 `diagramWrite` 的计划直接带上「是否源码类写回」由宿主判断。

### 1.3 建议

**S1** `src/components/content/selection-ai/use-selection-ai.ts:49,98` → `sameRange` 只比较 `startOffset/endOffset`，不比较 `target.type` / `view`。动作类型放宽后，若图表锚点仍有效时来了偏移完全相同的文本锚点（例如分屏左侧 Monaco 选中同一段源码），`keep` 为真，`pick` 会保留图表专用键：输入框六项没有一项 `aria-pressed`，Enter 发出 `action: "ask"`，服务端回 400「未知的 AI 修改功能」。触发条件很窄，但正是「放宽后未收窄」的点。建议 `sameRange` 一并比较 `target?.type`，或目标类型变化时 `pick` 一律回 `DEFAULT_PICK`。

**S2** `src/components/content/selection-ai/SelectionRequestBox.tsx:103,128,167` → `needRequirement` 只在草稿变非空时清除。触发「请先写下修改要求」后用 ⌘↑↓ 切到别的功能（要求仍为空），提示行继续显示警示色的「请先写下修改要求」，而 Enter 会正常发出请求（DAF-B25 的场景）。建议 `pick` 变化或 `action !== "ask"` 时清除。

**S3** `src/components/editor/live/LiveSelectionAi.tsx:146`（配合 `:127-131`）→「换成文字」撤销时 `leaveBlock(r.at, r.at + r.original.length)` 传的是整段块末尾（闭合围栏行末），而 `leaveBlock` 的 `end + 1` 是按「正文末尾」设计的（应落在闭合围栏行首），于是 `caretOutside` 拿到的块范围多出一行；块前一行不是空行或不可用时，光标会落到比预期低一行的位置（仍在块外，不会展开别的块）。建议传正文末尾，或对 totext 撤销也用 `leaveBlockAt`。

**S4** `docs/requirements-traceability.json:8296` → 台账写 `DA-U01–DA-U58`，但 `tests/unit/diagram-ai.test.ts` 只有 DA-U01–DA-U57；用例文档 §1.5 的 DA-U58（范围之后找不到闭合围栏且范围不到文末 → `null`）没有独立用例，其行为实际由 DA-U42（闭合围栏被删 / 换行被删）与 DA-U44（闭合行字符不同或更短）覆盖。建议补 DA-U58 或把台账改成 DA-U01–DA-U57（台账是验收依据，不宜写不存在的编号）。

**S5** `tests/unit/diagram-ai.test.ts:453` → DA-U52 用例名写「不另加换行」，断言却是 `text: "\n```\n\n" + PROSE`（另加了一个换行）；用例审核 S8 已明确「不另加换行」未采纳。断言与实现、方案一致，名字与断言矛盾。建议改名。

### 1.4 与方案的其它偏差（无行为影响，供记录）

- `replace()` 的守卫用 `blockedRef.current`（任何受阻原因）而非方案写的 `checkedRef.current`（仅语法）——更严的超集，按钮本就禁用，无行为差异。
- 处理框 `DiagramPanel.metrics` 形状是 `{ head, verdict, ok }`，方案 §3.6 写 `{ text, ok }`；渲染出的度量行与方案、设计稿一致。
- 「与原文相同」判断对文字类结果也生效（方案 R8 写文字类不做 3–5）；实际起到部分「结果其实是源码」的拦截作用，无害。
- `diagramHeadLine` 是方案接口清单外的额外导出（`diagram-text.ts` 用它），无副作用。

### 1.5 已核对且无问题的要点

- **功能表与入口**：11 键、名称、`desc`/`boxDesc`、toolbar/menu/box/`whenBroken`/`needsType` 与方案 §3.2、设计稿一致；工具栏「按要求修改… · 扩展图表 · 精简图表 · 润色文字 · ⋯」+ 修复语法（在润色之后、⋯ 之前）；⋯ 六项与「换图表类型」子菜单（10 种、当前置灰并标「当前」）；←/→ 焦点；无模型时功能按钮与 ⋯ 禁用而「按要求修改…」可点。
- **输入框**：引用区摘要（`title` 仍为「选中的原文」、右侧「图表」）、占位、aria-label、九项与默认「按要求修改」、⌘↑↓（`stepPick(pick, dir, keys)`，未命中回 `keys[0]`）、Enter、空要求提示与警示色；@ 引用、Shift+Enter、Esc 未变。
- **请求体与提示词**：`shape: "diagram"`、11 个键、`quote` 为块正文、`requirement` 可选（ask 必填）、retype 带 `diagramType`；服务端对非 diagram shape 只收六个键（400 `INVALID_ACTION`）、ask 缺要求 400 `REQUIREMENT_REQUIRED`、retype 缺/错 `diagramType` 400 `INVALID_SHAPE`、未知 shape 仍 `INVALID_SHAPE`；指令与输出规则逐字符合方案 §3.8（fix/retype 追加句、totext/describe 覆盖句、describe 覆盖第 1 条）；用量 `selection.<key>` / `selection.diagram-<key>`；章节端点仍只收六个键。
- **替换可用性**：判断顺序（原文已改 → 结构 → 与原文相同 → 语法预检 → 功能契约）与各原因文案符合 R8；预检结论按「任务对象 + 输出」记录，未出结论时显示「正在检查结果…」且替换不可点；文字类不出现「正在检查结果…」。
- **三种写回与块范围**：正文 / 整段含围栏 / 图表下方另起一段；闭合、未闭合（先补换行 + 同字符闭合围栏，正文逐字不变）、块后紧跟段落补空行、CRLF、闭合围栏被删或被改 → `null` → 冲突态、开围栏语言被改 → 冲突态、块后插入文字保留、块内正文末尾之后插入的内容被源码类写回覆盖——`diagramWrite` / `diagramBlockRange` 有单元用例覆盖（DA-U40–U54、U57）。
- **撤销**：describe 用 `leaveBlockAt`（语法树 + `mermaidBlockEndingAt` 行扫描兜底），只在预览视图处理；`mermaidBlockEndingAt` 逻辑与方案一致。
- **画布状态与「修复语法」**：`drawing/ok/error/unavailable`、`diagramStatus`、`changed` 回调触发层重渲染；空源码记 ok；只读视图显示源码时同样记 error；`diagramSyntax` 入队前后都查缓存；宿主调用前归一为 LF（与结果卡片同一份）。
- **处理框**：流式先源码后绘制、说明行、结果卡片与「查看源码」、度量行（单位取结果、retype 无连线段、警示色）、totext/describe 说明与缩略图（`max-height: 120px`）、状态行与按钮、复制内容为将写入的内容；说明文案与设计稿逐字一致。
- **样式**：`desktop.css:825-842` 与方案 §3.9 一致。
- **回归**：文本 / 表格 / 单元格 / 章节路径未变（`checker` 只对图表源码类、`contract` 只对图表、请求框缺省属性保持原行为、章节 `taskName` 仍用 `actionInfo`）；既有 `WU-42`、`DR-U06–U10`、`markdown-live-ai` 用例通过。
- **安全与隐私**：新组件无 `dangerouslySetInnerHTML`、无 `console.*`；模型输出只经 React 文本节点、`ChatDiagram`（Mermaid strict + dompurify + `svgNodes` 清洗）或 `<pre>`；服务端不记录提示词与输出（WI-11 断言日志不含选区/前后文/要求）；测试样本全为合成占位，无真实数据与 Key。
- **测试质量**：单元与集成 WI-17–WI-24 均为可执行断言（真实 PGlite、真实提示词渲染、脚本化网关），未见恒真断言；除 S4/S5 的编号/命名问题外与实现一致。

### 1.6 未验证

- 浏览器用例（按指示未运行）；M1 正是 DAF-B44 会暴露的问题，另两个子代理的浏览器结果可交叉印证。
- 全量单元用例（未跑完即取消）；真实 Electron 脚本与真实模型实测（方案 §3.10，次数与费用待用户确认）。

## 2. 第一轮后的修正（主代理）

| 编号 | 修正 | 位置（修正后） |
| --- | --- | --- |
| M1 | 写入前用原源码判断是否源码类写回（`sourceWrite`），写回后用 `range.start + text.length` 作为新正文范围调用 `leaveBlock` | `src/components/editor/live/LiveSelectionAi.tsx:162-173` |
| S1 | `sameRange` 同时比较 `view` 与 `target?.type`（缺省按 `text`） | `src/components/content/selection-ai/use-selection-ai.ts:49-52` |
| S2 | 切换功能（`pickFn`，含 ⌘↑↓ 与列表点击）与成功执行（`run`）时清除「请先写下修改要求」 | `src/components/content/selection-ai/SelectionRequestBox.tsx:124-134` |
| S3 | 撤销统一走 `leaveRestoredBlock`：用 `diagramBlockRange` 判断恢复文本是否为块正文，是则 `leaveBlock`，否则 `leaveBlockAt` | `src/components/editor/live/LiveSelectionAi.tsx:146-152` |
| S4 | 新增独立用例 DA-U58 | `tests/unit/diagram-ai.test.ts:498` |
| S5 | DA-U52 用例名改为「describe 未闭合围栏（正文以换行结尾）→ 同样先补换行与闭合围栏，正文逐字不变」 | `tests/unit/diagram-ai.test.ts:448` |

M1 的交叉印证：701 浏览器用例 DSA-B04、DSA-B20 在修正前失败（同一缺陷：替换后用旧 `range.end` 与新块正文范围比较，结果长度变化时光标未移出块），修正后定向重跑 2/2 通过。

修正后主代理在最终代码上的结果：类型检查无错误输出；五个相关单元文件 93/93（`diagram-ai` 58、`markdown-live-ai`、`markdown-live-misc`、`markdown-live-diagram-range`、`markdown-live-manifest`）；集成 25/25。全量 `npm test` 的结果见验证记录。

## 3. 第一轮修正后的聚焦复审（结论：不通过）

独立子代理只读复审 M1 与 S1–S5 的落地与正确性，并重跑类型检查、相关单元与集成用例。

### 3.1 逐条核实

| 项 | 落地位置 | 判断 |
| --- | --- | --- |
| M1 | `src/components/editor/live/LiveSelectionAi.tsx:161-173`（`sourceWrite` 在 `:165-166`，写回后 `leaveBlock(range.start, range.start + text.length)` 在 `:173`） | 判定正确，落点有缺陷（见 M2） |
| S1 | `src/components/content/selection-ai/use-selection-ai.ts:51-52`（`view` + `target?.type`，`?? "text"` 归一） | 正确，且修掉一个真实隐患：章节 / 预览 / 编辑锚点没有 `target`，归一为 `"text"`，不受影响；图表锚点 → 同偏移文本锚点时旧逻辑会把 `pick: "ask"` 带进文本输入框，现在回 `DEFAULT_PICK` |
| S2 | `SelectionRequestBox.tsx:134`（`pickFn` 清提示）、`:129`（`run` 清提示） | 正确；DAF-B25 不受影响（⌘↓ 走 `pickFn` → 提示消失；Enter 走 `run(pick)`，`action !== "ask"` 不拦；点按钮走 `run` 也会清） |
| S3 | `LiveSelectionAi.tsx:146-152`（`leaveRestoredBlock`），调用点 `:192`、`:199` | else 分支正确，if 分支继承 M2 |
| S4 | `tests/unit/diagram-ai.test.ts:498-507`（DA-U58） | 已落地，断言与用例文档 `:156` 一致 |
| S5 | `tests/unit/diagram-ai.test.ts:448-456` | 已落地，用例名与断言相符 |

M1 的三种写回覆盖（复审方实证，写回前源码上计算）：源码类 `sourceWrite=true`（正文末尾多出一行、未闭合块两种变体也为 `true`）；换成文字 `false`；添加文字描述 `false` → 后两者不调 `leaveBlock`，光标由 `write()` 落在插入文本末尾（块外），正确。文本 / 表格 / 单元格 / 章节：`diagram` 由 `target?.type === "diagram"` 决定，非图表 `block=null` → 不调 `leaveBlock`；章节宿主不走该 `applyReplacement`。**不受影响。**

### 3.2 必须修正

**M2（M1 残留）** `LiveSelectionAi.tsx:127-131` 的 `leaveBlock` 传入的块范围不含开围栏行，光标落在块内。

- **触发条件**：源码类功能点「替换」（或源码类撤销），且 ① 图表块在文末、文档末尾无换行；或 ② 块后紧跟另一段代码块 / 另一张图（中间无空行）。未闭合块（正文到文末）同属 ①。
- **根因**：传给 `caretOutside` 的是「正文首行行首 → 闭合围栏行末」。于是 `before = block.from - 1` 落在**开围栏行末的换行符**上：既不空（`diagram-range.ts:73`），也不 free（`inRendered` 为真，`:86-92`）；`caretOutside` 的兜底 `return before ?? after`（`:81`）就返回这个块内位置。
- **证据**（复审方只读实证：真实 Markdown 语法树 + 与 `leaveBlock` 完全相同的行算术；`full` 列是改传整块范围时 `caretOutside` 的结果）：

  ```
  两侧空行            at=62 块内=false 展开=false   full=4
  块后紧跟段落        at=61 块内=false 展开=false   full=3
  块在文末(末尾有换行) at=62 块内=false 展开=false   full=4
  块在文末(末尾无换行) at=15 块内=true  展开=true    full=4   ← 缺陷
  整篇只有一个块      at=10 块内=true  展开=true    full=null
  块后紧跟另一段代码  at=15 块内=true  展开=true    full=4   ← 缺陷
  块后紧跟另一张图    at=15 块内=true  展开=true    full=4   ← 缺陷
  块前是表格末行      at=78 块内=false 展开=false   full=78
  ```

  `at=15` 是开围栏行（`lineText: "```mermaid"`）。后果：`decorations.ts:427` 的 `inside` 成立（`:218` `editing` 在 `write()` 调 `view.focus()` 后为真）→ 源码行 + 预览，与 M1 同一症状，违反 DAF-B44「光标在块外；图表仍是已绘制的卡片」。`replace()` 之后的 `close()` / `flash()`（`useSelectionAiLayer.tsx:259-261`）不再移动光标，无法掩盖。源码类撤销（`leaveRestoredBlock` 的 if 分支）同一条路径，同样中招。
- **归属**：`leaveBlock` 是 701 代码，缺陷本身非 702 引入；但 M1 的修法把它从「长度相同才触发」扩大到「每次源码类写回都触发」，而 M1 的验收点正是「光标移出块」，故属未修完。
- **建议改法**：`leaveBlock` 内用纯字符串的 `diagramBlockRange(src, start, end)` 取整块，`caretOutside(view.state, { from: fromSource(src, b.from), to: fromSource(src, b.to) })`；整篇只有一个块时返回 `null`（无处可去，701 已接受「展开源码」），此时不要把光标放到开围栏行。同一处修改同时覆盖写回与撤销。现有浏览器夹具只有「两侧空行 / 块后紧跟段落 / 未闭合」等布局，不会暴露此问题，建议补两个布局的用例。

### 3.3 观察（非缺陷）

- **S6**：方案 §4 改动清单（`docs/702-diagram-ai-functions-plan.md:300`）未列 `sourceWrite`、`leaveRestoredBlock`、record 的 `diagram` 字段（评审后新增），文档与实现有出入。
- **S7**：方案 §3.7（`:255`）写「换成文字的撤销：沿用现有 `leaveBlock(start, end)`」，实现走的是 `leaveRestoredBlock` 的 else 分支 `leaveBlockAt`（整块范围，更正确）。行为更好，建议同步方案文字。

### 3.4 复审方实际执行的命令与结果

1. `node node_modules/typescript/bin/tsc --noEmit` → exit 0，无输出。
2. 五个单元文件（`diagram-ai`、`markdown-live-ai`、`markdown-live-misc`、`markdown-live-diagram-range`、`markdown-live-manifest`）→ tests 93 / pass 93 / fail 0。
3. `tests/integration/text-selection-ai.test.ts` → tests 25 / pass 25 / fail 0。
4. 实证脚本（`node --import tsx --input-type=module -`，经 stdin 传入，未落盘）→ §3.2 的落点表、`sourceWrite` 三种写回判定、`leaveBlockAt` 8 种布局结果。

### 3.5 未验证

- 浏览器用例（按要求未跑）：DAF-B44/B45/B47/B49/B50 未在真实浏览器里验证。
- 真实 Electron 未跑。
- M2 在纯函数层复现（真实语法树 + 与 `leaveBlock` 相同的行算术），未在运行中的编辑器里目视；「展开成源码」的后果依据 `decorations.ts:218/427-432` 的代码判定。

## 4. 第二次聚焦复审前的修正（主代理）

| 项 | 修正 | 位置 |
| --- | --- | --- |
| M2 | `leaveBlock` 先用 `diagramBlockRange(src, start, end)` 取整块（含围栏），传 `{ from: fromSource(src, b.from), to: fromSource(src, b.to) }` 给 `caretOutside`；返回 `null` 时退回原来的行算术范围 | `src/components/editor/live/LiveSelectionAi.tsx`（`leaveBlock`） |
| DAF-B12（浏览器用例暴露的产品缺陷） | 桌面样式补回退：`.chat-diagram .chat-diagram-src { font-family: var(--font-mono, ui-monospace, Menlo, monospace); }`。共享规则 `globals.css` 用 `var(--font-mono)` 且无回退，而 `--font-mono` 依赖的 `--font-jbmono` 在桌面构建里从未定义，令牌在计算值时失效、源码继承宋体；`globals.css` 在复用清单里是「已适配的桌面边界」并带当前哈希，因此改在 `desktop.css`（`layout.tsx` 先 globals 后 desktop） | `src/app/desktop.css` |
| 用例文档 | DAF-B37 订正为「单层干净围栏解包后可替换（701 DSA-B09 既有行为）；嵌套围栏或两个块拒绝」；DAF-B39 订正为「结果为空按既有 612 规则进入失败态；PROSE_FENCED 仍为完成 + 无法替换」；新增 DAF-B71（块在文末且末尾无换行）、DAF-B72（块后紧跟另一段代码块 / 另一张图）；原因记入用例审核记录 | `docs/702-diagram-ai-functions-test-cases.md`、`docs/702-diagram-ai-functions-test-cases-review.md` |
| 浏览器用例 | 新增 DAF-B71、DAF-B72 两条用例（其余 69 条未改） | `tests/browser/markdown-live-diagram-ai-functions.test.ts` |

修正后在最终代码上：类型检查 exit 0；五个单元文件 93/93。浏览器用例、回归套件与真实 Electron 由主代理在修正后的代码上重跑（见验证记录）。

## 5. 第二次聚焦复审（结论：通过）

独立子代理只读复审 M2 修正、字体回退、用例订正与两条新用例，并重跑类型检查、相关单元与集成用例。

### 5.1 M2 落点实证

方法：真实 Markdown 语法树 + 与 `leaveBlock` 逐行相同的算术，按真实写回流程走完（锚点正文范围 → `diagramWrite` → 字符串写回 → `leaveBlock`）。`old` 列为修正前算术，`new` 列为现实现。

| 布局 | new 落点 | 块内 | 展开 | old 落点（旧缺陷） |
| --- | --- | --- | --- | --- |
| 两侧空行 | 6（块前空行） | 否 | 否 | 64（块后空行） |
| 块后紧跟段落 | 6 | 否 | 否 | 64 |
| 块在文末（末尾有换行） | 6 | 否 | 否 | 64 |
| **块在文末（末尾无换行）** | **6** | **否** | **否** | **17（开围栏行，块内 + 展开）** |
| **块后紧跟另一段代码块** | **6** | **否** | **否** | **17（块内 + 展开）** |
| **块后紧跟另一张图** | **6** | **否** | **否** | **17（块内 + 展开）** |
| 块前是表格末行 | 96（块后段落行首） | 否 | 否 | 96 |
| 整篇只有一个块 | `null` → 不 dispatch | — | — | 10（块内 + 展开） |
| 未闭合块（文末无换行 / 有换行） | 6 / 6 | 否 | 否 | 17 / 17（块内 + 展开） |
| 上一行是另一张图 + 块后空行 | 99（块后空行） | 否 | 否 | 99 |
| 块前是块 + 块后是段落 | 99 | 否 | 否 | 99 |

- 落点代码：`LiveSelectionAi.tsx:132`（`diagramBlockRange(src, start, end)`）→ `:133`（整块含围栏）→ `:135`（`caretOutside`）→ `:136`（`at !== null` 才 dispatch）。整篇只有一个块时 `caretOutside` 返回 `null`（`diagram-range.ts:71-72`），不 dispatch。
- **写回与撤销走同一处**：`applyReplacement` 在 `:179` 调 `leaveBlock(range.start, range.start + text.length)`；撤销的 `leaveRestoredBlock`（`:152-158`）在 `:155` 预检后于 `:156` 调同一个 `leaveBlock`。14 种布局下撤销落点与写回落点一致，无一块落入块内。
- **其它路径不受影响**（8 布局 × 6 动作实测）：`expand / shrink / polish / continue` → `sourceWrite=true`；`totext`、`describe` → `sourceWrite=false`，`leaveBlock` 不被调用，光标由 `write()` 落在插入文本末尾（块外）。非图表目标在 `:171` 就得到 `block=null`；章节宿主不走该 `applyReplacement`。
- **`null` 退回分支在两条调用路径上都不可达**：写回前 `sourceWrite`（`:171-172`）与撤销前 `:155` 都已预检；写回后再算一次，8 布局 × 4 个源码类动作共 32 例全为非空。
- **`fromSource` 语义**：预览路径全程 LF，`sliceDoc()` 不含 `\r`，`fromSource` 恒为恒等；CRLF 源经 `withSourceEol` 归一后偏移一致，无错配。

### 5.2 字体修正

- `--font-jbmono` 全仓无定义（只有 `globals.css:108` 的引用、`desktop.css` 的注释与 design 夹具）；`src/app/layout.tsx` 无 `next/font`；运行时只设置 `--font-ui`（`DesktopApp.tsx:194`）。
- 因此 `:root` 的 `--font-mono` 在计算值时失效（guaranteed-invalid），`globals.css:680` 无回退的 `font-family: var(--font-mono)` 随之失效 → `font-family` 变为继承 → 宋体。
- `desktop.css` 的 `var(--font-mono, ui-monospace, Menlo, monospace)`：按 CSS Custom Properties L1，引用属性为 guaranteed-invalid 时使用 fallback（复审方抓取了规范页确认章节存在，正文条文未逐字提取，属规范推理；实际计算字体族由浏览器用例 DAF-B12 转绿确认）。
- 层叠：`globals.css:680` 位于 `@layer components`，`desktop.css` 无 `@layer` → 未分层规则优先；两者特异性同为 `(0,2,0)`；修正生效且不依赖导入顺序。

### 5.3 用例订正与新用例

- **DAF-B37** 与 `diagramSource` 实测一致：单层干净围栏（含 / 无语言、前后空行）→ 解包返回正文；嵌套围栏、两个块、围栏 + 解释文字、空结果、空围栏对、开 4 闭 3、裸源码含围栏行 → `null`。
- **DAF-B39** 与实现一致：空输出不满足 `finish === "stop" && output.trim()` → `failed`「没有收到生成内容」，按钮 继续 / 放弃、无替换按钮；`PROSE_FENCED` → `diagramProse` 为 `null` → 「结果不是一段文字，无法替换」，phase 仍为 `done`。
- **DAF-B71 / DAF-B72** 与实现一致，落点为块前空行；`leaveBlock` 与 `write()` 在同一同步任务内 dispatch，断言稳定。

### 5.4 建议与观察

| 编号 | 内容 | 处理 |
| --- | --- | --- |
| S1 | DAF-B72 的「代码块」分支只统计图表的展开态，相邻 ```js 块若被展开不会失败（覆盖不足，非产品缺陷） | **已落实**：新增 `outsideFenceAt`，对相邻代码块断言光标不在其内 |
| S2 | `leaveBlock` 的 `null` 退回分支保留的正是 M2 修正前的行算术；未来若有新调用方使其可达，M2 会静默复现 | **未改产品代码**：两条调用路径都预检（复审实证 32 + 14 组合不可达），此时改动会让已完成的整套验证失效而行为不变；作为后续事项记录——新增调用方时应改为不 dispatch |
| S3 | DAF-B71 文档写「落在块前的空行」，用例只断言「在块外」 | **已落实**：新增 `caretLineText`，断言光标所在行是空行 |
| S4 | 701 既有：块在文首且后面紧跟另一个已渲染块（无空行）时，`before` 为 `null`，兜底落到下一块开围栏行首，**下一块**被展开；701 文档只写「取块前」，未覆盖这一支 | 记入验证记录的已知限制（701 既有，非 702 引入；M2 修正后写回 / 撤销与按压路径的兜底表现一致） |
| S5 | 范围外既有：同类「无回退字体令牌」还有约 40 条（`globals.css` 14 处 `--font-mono`、5 处 `--font-serif`、4 处 `--font-kai`、1 处 `--font-brush`；`live.css` 10 处；`desktop.css` 9 处 `--font-ui`） | 记入验证记录的既有问题；本条只修了结果卡片的流式源码 |

### 5.5 复审方实际执行的命令与结果

1. `node node_modules/typescript/bin/tsc --noEmit` → exit 0，无输出。
2. 五个单元文件 → tests 93 / pass 93 / fail 0。
3. `tests/integration/text-selection-ai.test.ts` → tests 25 / pass 25 / fail 0。
4. 实证脚本 ×3（`node --import tsx --input-type=module -`，经 stdin，未落盘）：14 布局落点表、撤销落点、各动作 `sourceWrite` 与写回后范围、CRLF 归一、`diagramSource` / `diagramProse` 样本。

### 5.6 未验证

- 浏览器用例（71 条）按指示未跑；字体结论是静态推理，实际计算字体族由主代理的 DAF-B12 断言确认。
- 真实 Electron、真实模型未跑。

## 6. 结论

**通过。** 第一轮不通过（M1）→ 修正 M1 与 S1–S5 → 第一次聚焦复审不通过（M2）→ 修正 M2、DAF-B12 字体缺陷、订正用例并新增 DAF-B71 / DAF-B72 → 第二次聚焦复审通过（无必须修正项；S1、S3 已落实，S2 作为后续事项记录，S4、S5 为既有 / 范围外问题）。

主代理在最终代码上的验证结果见 `docs/702-diagram-ai-functions-verification.md`。
