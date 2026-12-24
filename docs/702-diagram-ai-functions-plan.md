# 702 图表 AI 功能：工具栏改为图表专属功能

日期：2026-12-24。调研见 `docs/702-diagram-ai-functions-research.md`；UI 设计稿 `design/diagram-ai-toolbar/` 已由用户审核通过（2026-12-24，「按推荐项进入实现」），十项决策 Q1–Q10 全部取推荐项。本稿按独立审核 `docs/702-diagram-ai-functions-plan-review.md` 的 M1–M5（必须修正）与 S1–S15（建议）修订。推进顺序：方案 → 独立审核 → 用例 → 独立审核 → TDD 实现 → code review → 全量用例与真实目标验证。

## 0. 用户要求与范围

用户要求：点击 Markdown 编辑器里的图表后弹出的 AI 工具栏，改为列出**针对图表**的 AI 修改功能（按要求修改、扩展图表、精简图表等，含用户追加的换图表类型、换成文字、添加文字描述），并确保这些功能**真实有效**。

已批准的设计（推荐项）：

| 编号 | 决策 |
| --- | --- |
| Q1 | 功能集 10 项 + 修复语法（所选图表当前无法解析时出现） |
| Q2 | 工具栏：按要求修改… · 扩展图表 · 精简图表 · 润色文字 · ⋯ |
| Q3 | 结果未达该功能的契约时：禁用替换并说明原因，可重试或复制结果 |
| Q4 | 处理框完成后显示渲染后的结果图表（可切源码）+ 度量摘要 |
| Q5 | 输入框引用区显示图表摘要（类型 · 条目数 · 连线数） |
| Q6 | 真实模型实测：允许在隔离目录用已配置的文本模型实测；**次数与费用由用户定**（测试阶段单独确认） |
| Q7 | 换图表类型：子菜单列产品识别的 10 种类型，当前类型标「当前」并置灰；只在 ⋯ 菜单里选 |
| Q8 | 换成文字：用文字替换整段图表（含围栏），图表不再保留 |
| Q9 | 添加文字描述：图表不动，文字插入到图表下方另起一段；预览显示「图表 + 文字」 |
| Q10 | 添加文字描述的预览：原图表缩成缩略图（高 ≤ 120px），新增文字始终可见；处理框高度不变 |

范围：只改「图表」这一类选区目标的工具栏、输入框、处理框、请求与提示词、写回与撤销。文本、表格、单元格与章节正文的选区 AI 不变；图内单个节点 / 连线的选中不做（docs/701 已定）；一次只处理一张图。

**审核后新增、待用户确认的一条保护**：已批准契约对「换成文字 / 添加文字描述」的结果只要求「非空、不含代码围栏」。模型若原样返回 Mermaid 源码（不带围栏），会被当成文字写回，整段图表变成一段代码。方案建议加一条保护：结果的首个非空行是图表类型声明时，按「结果不是一段文字，无法替换」拦截（§3.5）。用户确认前不实现；确认后作为契约的一部分。

## 1. 现状（已核实的源码事实）

1. **选中与锚点**（docs/701，已实现并验证）：`diagram.ts` 的两个控件在卡片 `mousedown` 时调 `diagramTools.get(view).select()`；宿主 `LiveSelectionAi.tsx` 解析 ```mermaid 块（`diagram-range.ts` 的 `diagramBlockAt`），把光标移到块外，组 `SelectionAnchor`（`target: { type: "diagram", from, to }`，`snapshot` 是按当前文档重算的 getter，范围是块正文 `bodyFrom–bodyTo`），交给层 `useSelectionAiLayer`。选中样式 `.cm-md-diagram-card.selected`。
2. **工具栏行** `SelectionAiRow.tsx`：文本与图表共用——添加评论（图表隐藏）· 输入修改要求… · 润色 / 扩写 / 续写 · ⋯（六项）。名称与说明来自 `src/lib/selection-ai.ts` 的 `SELECTION_AI_ACTIONS`（文本措辞）。「输入修改要求…」只在 `busy` 时禁用，没有模型时仍可点开。
3. **输入框** `SelectionRequestBox.tsx`：引用区显示选中的原文摘录与字数；功能列表列 `SELECTION_AI_ACTIONS`；`pick` 默认 `DEFAULT_PICK`（润色）；⌘↑↓ 用 `stepPick` 切换；Enter 执行 `run(pick)`；提示行用 `SELECTION_AI_ACTIONS.find(a => a.key === pick)!.name`。
4. **处理框** `SelectionAiPanel.tsx`：流式与完成态都把 `state.output` 按段落显示；完成态按钮 放弃 / 重试 / 替换；`replaceBlocked` 非空时显示原因并禁用替换（放弃 / 重试 / 复制结果）。运行中状态行是 `{功能名}中` + 「已生成 N 字」。
5. **层的替换判定** `useSelectionAiLayer.tsx`：`written = textReplacement(task, output, liveText())`；`replaceBlocked` = 原文已改动 → `written === null`（图表：`DIAGRAM_MISMATCH`）→ 与原文相同（`SAME`）→ 宿主异步预检 `validateReplacement`（图表：`diagramSyntax`，不通过为「结果不是合法的图表源码，无法替换」，未出结论时为 `CHECKING`）。`replace()` 里 `if (replacement === null || checkedRef.current) return`，然后 `host.applyReplacement(range, replacement, task.target)`，成功后 `close()`、闪一下、弹撤销条。
6. **写回与撤销** `LiveSelectionAi.tsx`：`applyReplacement` 在可编辑编辑器里做一次源码级替换（预览：CodeMirror 事务；代码 / 分屏：Monaco `executeEdits`），记 `record`；图表替换后 `leaveBlock(start, end)` 把光标移到块外——**只在预览视图调用**（`editor === "live"` / `mode === "preview"`），用行算术算块范围，不依赖语法树。`undoReplacement` 走原生撤销或源码级反向，图表同样 `leaveBlock`。
7. **状态机** `use-selection-ai.ts`：`SelectionTask`（`action: SelectionAiAction`、`start/end/quote`、`target`）；`onSelection(anchor)` 返回是否接收（同一范围重选时保留 `draft` 与 `pick`）；`replacementText()` 图表返回 `diagramSource(output) ?? output`。
8. **替换校验** `text-replacement.ts`：`diagramSource`（结构）、`textReplacement` 的 `diagram` 分支。
9. **服务端** `src/lib/services/selection-ai.ts`：`TextSelectionShape` 含 `"diagram"`；`SHAPE_GUIDES.diagram`；`DIAGRAM_INSTRUCTIONS`（六个动作）；`textPrompt` 在 `shape === "diagram"` 时整条取 `DIAGRAM_INSTRUCTIONS[action]`；`validateText` 用 `isSelectionAiAction` 校验动作；用量 `actionInfo(action).usage`（`selection.<action>`，`streamGeneration` 的 `action` 是自由字符串，写入 `UsageRecord.action`）。请求 schema `src/lib/selection-ai-request.ts`（zod，`action` 为六项枚举）。提示词模板 `selection.rewrite-text` 在数据库里：规则 1「只输出用来替换选中原文的文字本身」、规则 2「总结时用一段话概括」、规则 5「输出仍是合法的 Markdown」在前，变量 `{{shapeGuide}}` 排在全部规则之后。
10. **可复用的渲染**：`src/components/chat/ChatDiagram.tsx`（docs/647）是对话里的只读图表卡片：`streaming` 时先显示源码、源文本静默 `STREAM_QUIET_MS`（400ms）后绘制；`settled` 时直接绘制，不能解析时显示源码与一行提示；「查看源码 / 查看图表」切换；跟随 `<html class>` 主题。它与编辑器图表共用 `diagram.ts` 的渲染队列、缓存与清洗。`chat-diagram.ts` 与 `ChatDiagram.tsx` 只用到 `kindName`。
11. **图表类型表** `src/components/editor/live/diagram-text.ts`（零依赖）：`DIAGRAM_KINDS`（10 种：流程图、时序图、线框图、思维导图、时间线、状态图、类图、关系图、甘特图、饼图）、`kindName`、`diagramErrorText`、`DIAGRAM_TEMPLATES`、修复函数。`DIAGRAM_KINDS` 的引用方只有 `diagram.ts` 与 `scripts/audit-volume-markdown.ts`；测试从该文件导入 `kindName` / `diagramErrorText` / `DIAGRAM_TEMPLATES`（如 `tests/unit/markdown-live-misc.test.ts`、`tests/browser/ai-markdown-rich-chat-diagram.test.ts` 等）。
12. **图表绘制状态** `diagram.ts`：`paint()` 把结果交给 `show()`——有 `svg` 时替换画布内容；出错时非只读视图追加 `.cm-md-diagram-error`，只读视图（`quiet`）改为显示 `.cm-md-diagram-src` 源码（**等待静默期与渲染被跳过时也会先显示源码**）；画布状态记在 `canvas.__diagram`（`token / source / keep / quiet / timer`）。`diagramSyntax(source)` 在同一串行队列里做「解析 → 修复链」，不渲染。
13. **台账**：`docs/reuse-manifest.json` 只对清单内文件（`MarkdownEditor.tsx` 等）校验 `currentSha256`；选区 AI 组件不在清单内。`docs/implementation-boundaries.md` 顶部按 `USER-…` 块记录批准与边界；`docs/requirements-traceability.json` 记需求条目与版本键。

## 2. 目标行为（规则）

- **R1 工具栏**（图表选中后的单行浮层）：按要求修改… · 扩展图表 · 精简图表 · 润色文字 · ⋯；所选图表当前无法解析时多一个「修复语法」（在润色文字之后、⋯ 之前）。没有「添加评论」、没有格式行。位置、尺寸、越界规则不变（卡片下方 8px，只受应用窗口约束）。没有模型时功能按钮禁用，「按要求修改…」仍可点开（与文本一致）。
- **R2 ⋯ 菜单**：续画、换一种画法、总结为简图、换图表类型 ▸（子菜单列 10 种类型，两列，当前类型置灰并标「当前」）、换成文字、添加文字描述。点选即开始，不进输入框。
- **R3 输入框**（点「按要求修改…」打开）：引用区显示图表摘要（类型 · N 个节点/条目 · M 条连线）与「图表」；占位「写下对图表的修改要求…」；功能列表 9 项——按要求修改、扩展图表、精简图表、润色文字、续画、换一种画法、总结为简图、换成文字、添加文字描述，默认选中「按要求修改」；⌘↑↓ 在这 9 项间切换；Enter 执行选中项；选中「按要求修改」而要求为空时不发送，提示「请先写下修改要求」。模型选择、@ 引用、Shift+Enter、Esc 不变。
- **R4 请求**：`shape: "diagram"`，`action` 为 11 个键之一（`ask`、`expand`、`shrink`、`polish`、`continue`、`rewrite`、`summary`、`fix`、`retype`、`totext`、`describe`），`quote` 是图表源码（不含围栏），`requirement` 可选（`ask` 必填），`retype` 另带 `diagramType`（10 种之一）。服务端对非 diagram 的 shape 仍只接受六个文本功能键。
- **R5 处理框·流式**：图表类功能流式期间先显示源码，源码静默 400ms 后绘制（与对话里的图表卡片同一机制）；文字类功能（换成文字、添加文字描述）以正文显示。运行中状态行是「{功能名} · 生成中」（只对图表任务；章节与文本的处理框文案不变）。
- **R6 处理框·完成（图表类）**：显示渲染后的结果图表（「查看源码」可切换；结果不能解析时显示源码与错误提示）+ 度量摘要。摘要格式：`{节点|条目} A → B · 连线 C → D · <b>结论</b>`；「换图表类型」为 `类型 流程图 → 时序图 · 条目 A → B · <b>结论</b>`（没有连线段；单位取结果的单位）。结论通过时用成功色，未达标时用警示色并写原因。状态行显示「{功能名}完成」；「换图表类型」的小字是「流程图 → 时序图」。按钮：放弃 / 重试 / 复制结果 / 替换。
- **R7 处理框·完成（文字类）**：「换成文字」显示文字结果，并注明「替换后整段图表（含代码围栏）由这段文字取代，图表不再保留」；「添加文字描述」显示说明「图表保持不变，这段文字插入到图表下方另起一段」+ 原图表缩略图（高 ≤ 120px）+ 文字。
- **R8 替换可用性**（按顺序判断，命中即禁用「替换」并在状态行显示「{功能名}完成 · {原因}」；结果留在处理框，可重试或复制）：
  1. 选中原文已改动 → 「选中原文已改动，无法直接替换」（现有）。
  2. 结构：图表类结果不是一段完整的图表源码 → 「结果不是一段完整的图表源码，无法替换」（现有）；文字类结果为空或含代码围栏行 → 「结果不是一段文字，无法替换」。
  3. 图表类结果与原文相同 → 「生成结果与原文相同」（现有）。
  4. 图表类结果不能被 Mermaid 解析（现有异步预检；结论出来前显示「正在检查结果…」）→「结果不是合法的图表源码，无法替换」。
  5. 功能契约（§3.5）不满足 → 该功能的原因。
  6. 都通过 → 可替换。文字类不做 3–5。
- **R9 替换写回**：图表类写回 ```mermaid 块的正文，围栏与语言标记不动，光标移到块外、图表保持卡片（现有）；「换成文字」用文字替换整段图表（含围栏），图表不再保留；「添加文字描述」图表源码不变，文字以空行分隔插入到图表下方另起一段——块后紧跟段落时在文字后再补一个空行；所选块是未闭合围栏时，先补上与开围栏同字符、不少于其长度的闭合围栏（正文逐字不变），再空行接文字。成功后关闭处理框、取消选中、弹出撤销条「已替换为{功能名}结果」；⌘Z 与撤销条沿用现有规则。
- **R10 复制结果**：复制将要写入的内容（图表源码或文字）。
- **R11 停止 / 继续 / 重试 / 放弃**：与现有一致；重试沿用同一功能、要求与目标类型。
- **R12 取消选中、视图切换、只读、评论输入框打开、处理中点击别处、控件销毁与重建、滚出视口**：与 docs/701 相同。
- **R13 保持既有行为**：文本、表格、单元格、章节正文的选区 AI 不变；没有模型时的禁用原因不变。
- **R14 不做**：图内节点 / 连线选中；一次多张图；自动把契约不满足的结果写回。

## 3. 设计

### 3.1 共享纯模块 `src/lib/diagram-ai.ts`（新，不加载 Mermaid，不从 `src/components/**` 导入）

前后端共用，全部是纯函数：

```ts
export const DIAGRAM_KINDS: readonly { key: string; name: string; head: RegExp }[]   // 从 live/diagram-text.ts 移入
export function diagramKindKey(source: string): string | null     // 首个非空非注释行（跳过 --- frontmatter）匹配 head；"textmate flowchart …" 一律视为 flowchart
export function diagramKindName(key: string | null): string       // 未知为「图表」

export interface DiagramAiFunction {
  key: AnySelectionAiAction
  name: string
  /** ⋯ 菜单里的一行说明。 */
  desc: string
  /** 输入框功能列表里的一行说明（两处文案不同的只有换成文字、添加文字描述）。 */
  boxDesc: string
  /** 结果是图表源码还是文字。 */
  result: "diagram" | "text"
  /** 入口：工具栏按钮 / ⋯ 菜单 / 输入框列表。 */
  toolbar: boolean; menu: boolean; box: boolean
  /** 修复语法：只在所选图表当前无法解析时出现。 */
  whenBroken?: boolean
  /** 换图表类型：需要目标类型。 */
  needsType?: boolean
}
export const DIAGRAM_AI_FUNCTIONS: readonly DiagramAiFunction[]
export function diagramFunction(key: AnySelectionAiAction): DiagramAiFunction
export function diagramInstruction(key: AnySelectionAiAction, diagramType?: string | null): string   // 提示词的 {{instruction}}
export function diagramGuide(key: AnySelectionAiAction, diagramType?: string | null): string        // 提示词的 {{shapeGuide}}
export function diagramUsage(key: AnySelectionAiAction): string                                      // 用量记录名

export interface DiagramMetrics { count: number; links: number; unit: "节点" | "条目" }
export function diagramMetrics(source: string): DiagramMetrics
export function diagramSummary(source: string): string                     // 「流程图 · 6 个节点 · 5 条连线」

export interface DiagramContract {
  ok: boolean
  /** 状态行里的原因（未达标时），如「结果没有扩展图表，无法替换」。 */
  statusReason: string | null
  /** 度量行末段的结论，如「已扩展」「未检测到新增」。 */
  verdict: string
  before: DiagramMetrics; after: DiagramMetrics
}
export function diagramContract(key: AnySelectionAiAction, before: string, after: string, diagramType?: string | null): DiagramContract

export function diagramProse(output: string): string | null                // 文字结果的正文：非空且不含围栏行，否则 null
export interface DiagramBlockRange { from: number; to: number; bodyFrom: number; bodyTo: number; closed: boolean; fence: string }
export function diagramBlockRange(source: string, start: number, end: number): DiagramBlockRange | null
```

- `diagram-text.ts` 用相对路径 `../../../lib/diagram-ai` 导入并再导出 `DIAGRAM_KINDS`（`diagram.ts`、`scripts/audit-volume-markdown.ts` 与既有测试不改），`kindName` 行为不变：`textmate flowchart` 开头时只有 `repairFlowchartLabels` 能修好才叫「流程图」，否则「图表」——与 `diagramKindKey`（无条件视为 flowchart）的差别写进用例。
- `diagramBlockRange(source, start, end)`：`start`/`end` 是任务跟踪的图表正文范围（源码偏移）。`from` = `start` 之前那一行（围栏行）的行首，且该行必须是 ```mermaid / `~~~mermaid` 围栏（`fence` 记下开围栏字符串），否则 `null`；`bodyFrom` = `start`。从 `end` 起逐行向后找（`end` 之后必须紧跟换行，否则视为找不到）第一行与开围栏同字符、不少于其长度的闭合围栏：找到时 `closed: true`，`to` = 该行行末，`bodyTo` = 它前面那一行的行末（没有多余内容时就是 `end`）；找不到时只有 `end === source.length`（所选块本来就是未闭合围栏）才算未闭合，`closed: false`，`to` = `bodyTo` = `source.length`；否则（闭合围栏在处理期间被删或被改）返回 `null`。这样处理期间插在正文末尾与闭合围栏之间的内容也落在 `bodyFrom–bodyTo` 里。CRLF 文档按源码偏移计算。

### 3.2 动作键与类型

`src/lib/selection-ai.ts`：

```ts
export type SelectionAiAction = "polish" | "expand" | "shrink" | "continue" | "rewrite" | "summary"   // 不变
/** docs/702: functions that exist only for a diagram. */
export type DiagramOnlyAction = "ask" | "fix" | "retype" | "totext" | "describe"
export type AnySelectionAiAction = SelectionAiAction | DiagramOnlyAction
/** keys 缺省为六个文本键；current 不在 keys 里时回到 keys[0]。 */
export function stepPick(current: AnySelectionAiAction, dir: 1 | -1, keys?: readonly AnySelectionAiAction[]): AnySelectionAiAction
```

六个文本键在图表语境下复用：`polish` 润色文字、`expand` 扩展图表、`shrink` 精简图表、`continue` 续画、`rewrite` 换一种画法、`summary` 总结为简图。`isSelectionAiAction`、`actionInfo`、`SELECTION_AI_ACTIONS`、`TOOLBAR_ACTIONS`、`DEFAULT_PICK` 不变（章节与非图表选区仍只用六个键）。

功能表（`DIAGRAM_AI_FUNCTIONS`；说明文字取自设计稿）：

| key | name | ⋯ 菜单说明 | 输入框说明 | 入口 | 结果 |
| --- | --- | --- | --- | --- | --- |
| ask | 按要求修改 | — | 按上面写下的要求修改整张图 | 工具栏首项（打开输入框）、输入框 | diagram |
| expand | 扩展图表 | — | 补充节点或连线，结构与含义不变 | 工具栏、输入框 | diagram |
| shrink | 精简图表 | — | 合并或删去次要节点，保留主干 | 工具栏、输入框 | diagram |
| polish | 润色文字 | — | 只优化节点与连线文字，结构不变 | 工具栏、输入框 | diagram |
| continue | 续画 | 接着已有内容补后续节点或分支 | 同左 | ⋯、输入框 | diagram |
| rewrite | 换一种画法 | 保留关系与要点，换布局方向或组织方式 | 同左 | ⋯、输入框 | diagram |
| summary | 总结为简图 | 只保留最核心的节点与关系 | 同左 | ⋯、输入框 | diagram |
| fix | 修复语法 | — | — | 工具栏（`whenBroken`） | diagram |
| retype | 换图表类型 | 改画成另一种图表 | — | ⋯ 子菜单（`needsType`） | diagram |
| totext | 换成文字 | 把图表转成文字描述 | 把图表转成文字描述，替换整段图表 | ⋯、输入框 | text |
| describe | 添加文字描述 | 保留图表，在下方加一段说明 | 保留图表，在图表下方另起一段说明 | ⋯、输入框 | text |

类型放宽：`SelectionTask.action`、`SelectionAiState.pick`、`ReplacementTask.action`、`SelectionReplacement.action`、层的 `undoable.action`、`start()` / `run()` 的参数改为 `AnySelectionAiAction`；`SelectionTask` 加 `diagramType?: string | null`。处理框与撤销条的功能名由层传入（图表用 `diagramFunction(action).name`，其余用 `actionInfo(action).name`；章节宿主照旧）。

### 3.3 工具栏与菜单 `src/components/content/selection-ai/DiagramAiRow.tsx`（新）

导出 `DiagramToolbar`：`div.selection-ai-float.selection-ai-toolbar`（`role="toolbar"`、`aria-label="图表 AI 助手"`、`data-selection-ai-layer=""`），内容一行：

- `.selection-ai-ask`：PenLine 图标 + 「按要求修改…」（`title` / `aria-label`「按要求修改」）→ `onAsk()`；没有模型时仍可点（与文本一致）。
- 分隔线；扩展图表 / 精简图表 / 润色文字（`.selection-ai-tbtn`，`data-fn`）→ `onRun(key)`。
- 修复语法（`broken` 为真时）→ `onRun("fix")`。
- 分隔线；⋯（`.selection-ai-tbtn.only`，`aria-label="更多图表功能"`）→ `DropdownMenu`：续画、换一种画法、总结为简图（`DropdownMenuItem two`：图标 + 名称 + `ui-menu-desc`）；`DropdownMenuSub`「换图表类型」→ `DropdownMenuSubContent`（加 `.selection-ai-type-menu`，两列网格，`aria-label="图表类型"`，10 项，当前类型 `disabled` 并在右侧标「当前」）→ `onRun("retype", kind.key)`；换成文字、添加文字描述。
- 按钮间 ←/→ 移动焦点（与 `SelectionAiRow` 相同）；`blockedReason` 非空时功能按钮与 ⋯ 禁用并带 `title`。

层在 `state.anchor.target?.type === "diagram"` 时渲染 `DiagramToolbar` 代替 `SelectionToolbar`（文本工具栏组件不改）。`kind` 取 `diagramKindKey(quote)`；`broken` 取宿主 `diagramBroken?.() ?? false`（§3.9）。

### 3.4 输入框

`SelectionRequestBox` 增加可选属性（缺省行为不变）：`actions`（功能列表，默认 `SELECTION_AI_ACTIONS`）、`quoteText`（引用区文字）、`quoteLabel`（引用区右侧文字）、`placeholder`、`ariaLabel`、`funcsLabel`（功能列表的 `aria-label`，默认「AI 修改功能」）。功能列表、⌘↑↓（`stepPick(pick, dir, keys)`）、提示行里的功能名都改用 `actions`（提示行取 `actions.find(a => a.key === pick)?.name ?? actions[0].name`）。选中 `ask` 且草稿为空时 `run` 不发送，提示行显示「请先写下修改要求」（警示色），草稿非空后恢复。

层对图表锚点传 `actions = DIAGRAM_AI_FUNCTIONS.filter(f => f.box).map(f => ({ key: f.key, name: f.name, desc: f.boxDesc }))`、`quoteText = diagramSummary(quote)`、`quoteLabel = "图表"`、`placeholder = "写下对图表的修改要求…"`、`ariaLabel = "图表修改要求"`、`funcsLabel = "图表 AI 功能"`。状态机 `onSelection` 的 `pick`：图表锚点总是 `"ask"`；文本锚点换选区时回到 `DEFAULT_PICK`，同一选区重选时保留。层的 `run` 对 `ask` 且要求为空直接返回（服务端也会拒绝）。`ActionIcon` 接受 `AnySelectionAiAction`（五个新键各一个图标）。

### 3.5 度量与功能契约（纯源码级，近似）

设计稿的示例是「6 个节点 · 5 条连线 → 8 个节点 · 7 条连线」，所以流程图按**去重后的节点标识数**计数（不是行数），其余类型按内容行数计「条目」。

```ts
const HEAD = /^(?:flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|mindmap|timeline|gantt|pie|block(?:-beta)?|journey|quadrantChart|xychart-beta|sankey-beta|architecture-beta|gitGraph|packet-beta|kanban|radar-beta|treemap|requirementDiagram|C4\w+|zenuml)\b/
const DIRECTIVE = /^(?:%%\{.*\}%%|title\s|direction\s+(?:TB|TD|BT|RL|LR)\s*$|classDef\s+\S+|class\s+\w+(?:[ \t]*,[ \t]*\w+)*[ \t]+[\w-]+\s*$|style\s+\S+\s+[\w-]+\s*:|linkStyle\s+\d|click\s+\S+\s+(?:href|call|callback)\b|callback\b|columns\s+\d|space(?::\d+)?\s*$|dateFormat\s|axisFormat\s|tickInterval\s|excludes\s|includes\s|todayMarker\s|weekday\s|weekend\s|showData\b|autonumber\b|themeVariables\b|x-axis\b|y-axis\b|quadrant-\d\b)/
const STRUCTURAL = /^(?:end|else|alt|loop|opt|par|and|rect|critical|break|box)(?:[ \t]|$)|^subgraph(?:[ \t]|$)|^state[ \t]+\S+[ \t]*\{$|^namespace[ \t]+\S+[ \t]*\{$|^\}$/
const LINK = /<-\.{1,8}->|<-{1,8}>|<={1,8}>|[xo]--[xo]|(?:\|\||\}o|\}\|)-{2,}(?:o\{|\|\||o\||\|\{)|(?:\|\||\}o|\}\|)\.{2,}(?:o\{|\|\||o\||\|\{)|<\|\.{1,8}|<\|-{1,8}|\.\.\|>|\*--|o--|--o|x--|-\.{1,8}->|-\.{1,8}-|={1,8}>|={2,}|-{1,8}>>|-{1,8}>|--\|>|-{1,8}x|-{1,8}\)|--[ \t]+[^\s>-][^\n>]{0,200}?[ \t]+--(?!>)(?!-)|-{2,}|\.{1,8}>|\.{2,}|~{2,}/g
```

规则：

1. 源码归一为 LF，每行先去掉首尾空白。首行是 `---` 时，`---` 到下一个 `---` 之间的行（含两行）跳过；没有第二个 `---` 时全部跳过。空行与 `%%` 注释行跳过。第一个非空非注释行若是类型声明（`HEAD`，可带 `textmate ` 前缀，与 `diagramKindKey` 同一判定）则跳过，且只跳这一行。
2. 其余每一行（已去掉首尾空白）先去掉引号内容，再把方括号 / 圆括号 / 花括号里的文字清空（迭代 4 次）；时序图、状态图、类图、关系图再去掉第一个 `:` 之后的内容（消息、转换、关系标签）。
3. 在这个文本上从左到右找 `LINK`（标记按长到短排序、互不重叠）：每找到一个记一条连线，并把紧跟其后的边标签 `|…|` 去掉后继续找；连线标记之前的文本不动（关系图的 `}o--||`、`}|..|{` 因此不会被当成边标签剥掉）。`-- 文本 --`（类图带标签的关系）算一条。
4. 含连线标记的行是内容行；不含标记但匹配 `DIRECTIVE` 或 `STRUCTURAL`（都在去掉首尾空白后的文本上匹配）的行不计；其余是内容行。`links` = 内容行的连线数。
5. `unit` 与 `count`：流程图（`flowchart` / `graph`）→ `"节点"`，`count` = 去重后的节点标识数：把内容行按第 3 步切成若干段（每段是一个节点侧），每段再按 `&` 切开，取每小段开头的标识符 `/^\s*([^\s[\]{}()>|&"'@]+)/`，忽略 `end`（标识可以是中文，如设计稿的 `需求`、`方案`）；其余类型 → `"条目"`，`count` = 内容行数。
6. 近似之处：节点标识是文本级提取，形状、`:::`、`@{` 等写法只影响标识后面的部分；非流程图类型把「一行」当一个条目。已用设计稿示例与 20 余种样例试算（设计稿原图 6 节点 5 连线、扩展后 8 节点 7 连线），并确认 2 万字符的极端行不会回溯（量词有界）。

契约（`diagramContract`，`before` 是原文、`after` 是将要写入的源码；按顺序判断，命中即未达标）：

| 功能 | 判断 | 状态行原因 | 度量行结论 |
| --- | --- | --- | --- |
| expand | ① `after.links < before.links` → 未达标；② 否则 `after.count > before.count || after.links > before.links` 才达标 | 结果没有扩展图表，无法替换 | ① 原有连线减少了；② 未检测到新增；达标：已扩展 |
| continue | `after.count > before.count || after.links > before.links` | 结果没有续画内容，无法替换 | 未检测到新增；达标：已续画 |
| shrink | ① `after.count >= before.count` → 未达标；② `after.links > before.links` → 未达标 | 结果没有精简图表，无法替换 | ① 未检测到精简；② 连线增加了；达标：已精简 |
| summary | 同 shrink | 结果没有简化图表，无法替换 | ① 未检测到精简；② 连线增加了；达标：已简化 |
| retype | ① `diagramKindKey(after) !== diagramType` → 未达标；② `after.count === 0` → 未达标 | ① 结果不是所选的{类型名}，无法替换；② 结果里没有任何条目，无法替换 | 同原因；达标：已换成{类型名} |
| ask / polish / rewrite / fix | 无附加条件（与原文相同、语法由 R8 的 3、4 负责） | — | 已按要求修改 / 已润色 / 已重画 / 已修复 |

文字类结果（totext / describe）：`diagramProse` 为 `null`（空或含围栏行）→ 「结果不是一段文字，无法替换」；**待用户确认的保护**：首个非空行匹配 `HEAD` 时同样按「结果不是一段文字，无法替换」拦截。

### 3.6 处理框

`SelectionAiPanel` 增加属性 `name`（功能名，层总是传入）与可选 `diagram`：

```ts
interface DiagramPanel {
  mode: "diagram" | "totext" | "describe"
  /** 将要写入的内容（结构合格时）；不合格为 null，此时显示原始输出。 */
  written: string | null
  /** 原图表源码（LF）。 */
  original: string
  /** 度量摘要行（完成且结构合格时）。 */
  metrics: { text: string; ok: boolean } | null
  /** 「流程图 → 时序图」（仅换图表类型）。 */
  typeChange?: string
}
```

- 排队 / 运行：`mode === "diagram"` → `<ChatDiagram source={state.output} streaming caret />` + `.selection-ai-note`「流式期间先显示源码，静默后绘制」；文字类沿用现有段落。
- 停止 / 失败：`mode === "diagram"` → `<pre className="selection-ai-diagram-src">{state.output}</pre>`。
- 完成（`done` / `conflict`）：
  - `diagram`：`written` 非空 → `<ChatDiagram source={written} />`，语法预检通过后显示 `.selection-ai-metrics`（`ok` 为假时加 `.warn`；结果不能解析时不显示度量行，与设计稿的「结果 · 语法错误」一致）；为空 → 等宽源码。
  - `totext`：段落 + `.selection-ai-note`「替换后整段图表（含代码围栏）由这段文字取代，图表不再保留。」
  - `describe`：`.selection-ai-note`「图表保持不变，这段文字插入到图表下方另起一段。」+ `.selection-ai-diagram-thumb`（`ChatDiagram source={original}`，SVG 高 ≤ 120px）+ 段落。
- 状态行：图表任务运行中为 `{name} · 生成中`（不带字数小字，设计稿如此），其它宿主（章节、文本、表格）沿用现有的 `{name}中` + 「已生成 N 字」；完成且未受阻 → `{name}完成` + `<small>`（换图表类型：类型变化；添加文字描述：「图表不变 · 新增 N 字」；其余沿用「原文 N 字 → 结果 M 字」）；受阻 → `{name}完成 · {replaceBlocked}`（警示色）。
- 按钮：图表任务完成态为 放弃 / 重试 / 复制结果 / 替换（受阻时替换禁用）；其余阶段不变。

层在 `state.task.target?.type === "diagram"` 时构造 `diagram`；传给 `ChatDiagram` 的源码（结果与原文）先归一为 LF，度量也按 LF 计算；度量行的单位统一取结果的单位。异步语法预检只对 `result === "diagram"` 的功能调用（文字类 `checker` 为空）。

### 3.7 写回与撤销

`text-replacement.ts`：

```ts
export function textReplacement(task, output, source): string | null
// 图表 + 文字类功能：diagramProse(output) 非空 → withSourceEol(prose, source)，否则 null；图表源码类不变
export function diagramWrite(task, output, source, range: { start: number; end: number }): { start: number; end: number; text: string } | null
// 任何图表写回都先确认 range 仍在一个 mermaid 围栏块里（block = diagramBlockRange(source, range.start, range.end)），不是 → null（层据此进入 conflict）
// 源码类：{ start: block.bodyFrom, end: block.bodyTo, text }（覆盖当前块的全部正文；text 为 null 时整体返回 null）
// totext：{ start: block.from, end: block.to, text: withSourceEol(prose, source) }
// describe：close = block.closed ? "" : eol + block.fence（未闭合块先补一个换行再接闭合围栏，闭合后的正文与原文逐字相同）
//   rest = source.slice(block.to) 去掉开头的第一个换行（\n 或 \r\n）；tail = rest 的第一行非空 ? "\n" : ""
//   { start: block.to, end: block.to, text: withSourceEol(close + "\n\n" + prose + tail, source) }
```

层 `replace()`：正文范围与 `task.quote` 不一致 → `conflict`（现有）；`replacement === null` 或 `checkedRef.current`（语法预检未通过）时直接返回（现有守卫保留）；图表任务改用 `diagramWrite` 的范围与文本，`null` → `conflict`；随后 `applyReplacement`、`close()`、闪一下（范围为实际写入范围）、撤销条。`replacementText()`（复制结果）：图表源码类 `diagramSource(output) ?? output`，文字类 `diagramProse(output) ?? output`。

宿主 `LiveSelectionAi.tsx`（只在预览视图处理光标，与现状一致）：

- 正文替换与撤销、换成文字的撤销：沿用现有 `leaveBlock(start, end)`（按记录的行算术，不依赖语法树）。
- 添加文字描述的撤销（`original` 为空串，光标落在闭合围栏行末）：新增 `leaveBlockAt(pos)`——先按位置所在行找顶层 mermaid 围栏块（`diagram-range.ts` 新增 `diagramBlockAround(view, pos)`），找不到时调 `mermaidBlockEndingAt(doc, pos)` 按行扫描兜底（`pos` 所在行是闭合围栏时，向上找最近的围栏行，它必须是同字符、不长于闭合围栏的 mermaid 围栏才返回该块；否则 `null`）；找到才用 `caretOutside` 把光标移出去。

### 3.8 服务端提示词与校验

`src/lib/services/selection-ai.ts`（`prepareTextSelectionRewrite`）：

- `TextSelectionRewriteInput.action: AnySelectionAiAction`，加 `diagramType?: string`。
- `validateText`：动作键在 `shape === "diagram"` 时接受 `AnySelectionAiAction`，其它 shape 仍只接受六个文本键（否则 `INVALID_ACTION`）；`diagram` + `ask` 且 `requirement.trim()` 为空 → `REQUIREMENT_REQUIRED`「请先写下修改要求」（400）；`diagram` + `retype` 且 `diagramType` 不是 `DIAGRAM_KINDS` 的键 → `INVALID_SHAPE`「未知的图表类型」（400）。
- `textPrompt`：`shape === "diagram"` 时 `action`（模板里的功能名）、`instruction`、`shapeGuide` 分别取 `diagramFunction` / `diagramInstruction` / `diagramGuide`，不再调用 `actionInfo`；用量取 `diagramUsage`。六个复用键的指令沿用 docs/701 的 `DIAGRAM_INSTRUCTIONS`；新增：
  - ask：「按作者在【作者的修改要求】里写下的要求修改整张图」。
  - fix：「这段 Mermaid 源码无法解析。把它改成能解析的 Mermaid 源码：只修正语法错误，尽量保留原有的节点、连线与文字，不要增删内容」。
  - retype：「把这张图表达的信息与关系按「{类型名}」重新组织，画成一张{类型名}：保留原有的要点与关系，输出完整的{类型名} Mermaid 源码；信息不足以画成该类型时用最接近的合理方式表达，不要输出别的类型」。
  - totext：「把这张图表达的内容写成文字描述：说明图中的各个部分以及它们之间的关系，让不看图的人也能读懂」。
  - describe：「为这张图写一段说明文字：说明图在讲什么、各部分如何关联，让不看图的人也能读懂」。
  - 输出规则：图表源码类沿用 docs/701 的 `SHAPE_GUIDES.diagram`（`fix` 追加「修正后必须是能解析的 Mermaid 源码」；`retype` 追加「开头指令必须是{类型名}」）；totext 为「选中的是一段 Mermaid 图表源码（不含代码围栏）。只输出文字本身：不要输出图表源码、代码围栏、标题、列表或解释。本条优先于上面第 2 条与第 5 条。」；describe 的覆盖句为「本条优先于上面第 1 条、第 2 条与第 5 条。」（describe 不替换原文，模板规则 1 的「替换选中原文」不适用）。
- `src/lib/selection-ai-request.ts`：`action` 枚举放宽到 11 个键，加 `diagramType: z.string().max(20).optional()`（非图表 shape 的越权键由服务层拒绝）。
- 章节端点 `prepareSelectionRewrite` 不变（仍只接受六个键）。

### 3.9 宿主、图表控件与样式

- **图表状态** `diagram.ts`：`CanvasState` 加 `status: "drawing" | "ok" | "error" | "unavailable"`——`show()` 里：有 `svg` → `"ok"`；出错 → `r.error === LOAD_FAILED ? "unavailable" : "error"`（只读视图显示源码时同样是 `"error"`）；还没出结果 → `"drawing"`；空源码在 `paint()` 提前返回处记为 `"ok"`。`paint(canvas, source, opts)` 增加 `view` 与 `wrap` 两个参数（两个控件的 `toDOM` / `updateDOM` 传入，并记在画布状态里；主题重绘处复用画布状态里的这两个值），`show()` 里状态变化时调 `diagramTools.get(view)?.changed?.(wrap)`。导出 `diagramStatus(card): DiagramStatus | null`（读卡片里画布的 `__diagram.status`）。
- **宿主** `TextSelectionHost` 加可选 `diagramBroken?(): boolean`：`diagram.current` 的卡片 `diagramStatus(card) === "error"`（语法错误；加载失败与绘制中不算）。`changed(wrap)` 回调里，若是自己选中的卡片就 `actionsRef.current.onViewportChange()`，层重渲染时重新读取。
- **预检提速** `diagramSyntax`：入队前与入队后（轮到它执行时）都查一次 `cachedDiagram(source)`——命中 `svg` 或「解析通过、渲染失败」为 `"ok"`，命中解析错误为 `"invalid"`，未命中才解析（结果不变；加载失败不进缓存）。宿主调用时先把源码归一为 LF，与结果卡片绘制的是同一份，所以结果卡片的绘制先入队、轮到预检时缓存已写入，同一份结果源码只解析一次（流式阶段若已画过同一份源码，卡片与预检都直接命中缓存）。
- **样式** `src/app/desktop.css`：`.selection-ai-diagram-src`（等宽源码）、`.selection-ai-metrics`（含 `.warn`）、`.selection-ai-note`、`.selection-ai-diagram-thumb`（`svg { width: auto; max-height: 120px }`）、处理框内 `.chat-diagram` 的间距、输入框提示行的警示色、`[data-slot="dropdown-menu-sub-content"].selection-ai-type-menu`（两列网格）。

### 3.10 真实模型实测（Q6，测试阶段）

在隔离数据根里用桌面已配置的文本模型逐项实测：每个功能若干次，覆盖流程图、时序图、思维导图等类型；记录是否解析成功、契约判定、条目 / 节点与连线变化、耗时、Token 用量与费用，汇总合格率。**次数与费用由用户定**：执行前先向用户确认，不写进自动化用例；模拟接口的结果不算真实通过。

## 4. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/lib/diagram-ai.ts` | 新增：类型表、功能表、指令与输出规则、度量、契约、文字结果、块范围 |
| `src/lib/selection-ai.ts` | `DiagramOnlyAction`、`AnySelectionAiAction`、`stepPick` 的 `keys` 参数 |
| `src/lib/selection-ai-request.ts` | `action` 放宽、`diagramType` |
| `src/lib/services/selection-ai.ts` | 校验、提示词、用量（图表 11 个键） |
| `src/components/content/selection-ai/DiagramAiRow.tsx` | 新增：图表工具栏与 ⋯ 菜单、子菜单 |
| `src/components/content/selection-ai/SelectionRequestBox.tsx` | `actions` / `quoteText` / `quoteLabel` / `placeholder` / `ariaLabel` / `funcsLabel`；空要求提示 |
| `src/components/content/selection-ai/SelectionAiPanel.tsx` | `name` / `diagram`；流式与完成态的结果图表、度量、说明、缩略图、复制结果 |
| `src/components/content/selection-ai/icons.tsx` | 五个新键的图标 |
| `src/components/content/selection-ai/use-selection-ai.ts` | 动作类型、`diagramType`、`pick`、`replacementText`、请求体 |
| `src/components/content/selection-ai/text-replacement.ts` | 动作类型、文字类结果、`diagramWrite` |
| `src/components/content/selection-ai/useSelectionAiLayer.tsx` | 工具栏 / 输入框 / 处理框接线、契约与替换判定、`replace()` 写回计划、撤销条文案、`run(action, requirement, anchor, diagramType)` |
| `src/components/editor/live/LiveSelectionAi.tsx` | `diagramBroken`、`changed`、`leaveBlockAt`（describe 撤销） |
| `src/components/editor/live/diagram.ts` | 画布 `status`、`changed` 回调、`diagramStatus`、`diagramSyntax` 查缓存 |
| `src/components/editor/live/diagram-range.ts` | `diagramBlockAround`、`mermaidBlockEndingAt` |
| `src/components/editor/live/diagram-text.ts` | 从 `lib/diagram-ai` 导入并再导出 `DIAGRAM_KINDS`；`kindName` 行为不变 |
| `src/app/desktop.css` | §3.9 的样式 |
| `tests/browser/markdown-live-diagram-ai.test.ts` | 701 用例里断言图表工具栏文案、菜单项、输入框列表、状态行功能名的部分随本条更新（规则本身不变） |
| `scripts/verify-diagram-selection-ai.mjs` | 同上；并加 §6 第 4 项的 702 用例 |

不改：`src/components/editor/MarkdownEditor.tsx`（`SelectionAnchor` / `SelectionTarget` 不变）、`SelectionToolbar.tsx`、`SelectionAiRow.tsx`、章节选区 AI 的服务端与界面。`docs/reuse-manifest.json` 因此不需要更新。

## 5. 边界与风险

- **度量是近似的**：流程图按去重节点标识计数，其余类型按内容行计「条目」；结构行（`end` / `alt` / `subgraph` / `}` 等）与指令行不计。误判时用户看到的是「未检测到新增」这类客观原因，可重试或复制结果，不会静默写回。
- **契约与语法的先后**：先语法后契约。结果既不能解析又不满足契约时显示语法原因（更根本）；契约不满足时在语法预检通过后显示。
- **换图表类型**：把流程图改成饼图这类需要数值信息的类型，模型可能画不出来或改回别的类型 → 契约拦截并说明「结果不是所选的{类型名}」。子菜单已置灰当前类型；当前类型无法识别（`kind === null`）时十种都可点。
- **修复语法**：只在所选图表的画布状态为 `"error"`（解析与修复链都失败）时出现；Mermaid 加载失败（`"unavailable"`）或还在绘制（`"drawing"`）时不出现；画完 / 报错后工具栏随之更新。结果的语法预检在 Mermaid 不可用时放行（与 docs/701 一致）。
- **换成文字**：整段图表（含围栏）被替换，控件随之销毁，选中标记去掉；撤销恢复整段（含围栏），光标回到块外。替换期间正文被改动 → `conflict`，不写回。**待用户确认**：结果是 Mermaid 源码时是否拦截（§0）。
- **添加文字描述**：写入点在闭合围栏行末；块后紧跟段落时在文字后补一个空行，保证另起一段；未闭合围栏先补一个换行与闭合围栏（闭合后的块正文与原文逐字相同）再接文字；文档是 CRLF 时用 CRLF。撤销后光标回到块外。
- **处理期间的改动**：任务跟踪的正文范围被改或整块被删 → 「选中原文已改动，无法直接替换」（现有，替换禁用）。正文没变但开围栏不再是 mermaid（语言标记被改）、或闭合围栏被删 / 被改成别的字符 → 写回时 `diagramBlockRange` 返回 `null` → `conflict`，文档不变（块后的内容不会被吞掉）。块后（围栏之外）插入文字不影响替换，插入的内容保留。块内、正文范围之后（正文末尾与闭合围栏之间）插入的内容仍在围栏里：源码类写回覆盖 `bodyFrom–bodyTo`，会把它一并替换掉；「添加文字描述」不动它。
- **按要求修改**：要求为空不发送（前端提示 + 服务端 400）。输入框里选了其它功能时要求可为空。
- **输入框高度**：功能列表从 6 项变 9 项，高度约 440px；层的初始估计值同步调大，放不下时沿用现有规则（滚动或翻到上方）。
- **处理框高度不变**（完成态 260px）：结果图表按卡片宽度缩放；「添加文字描述」用缩略图保证文字可见；结果更高时在框内滚动（现有行为）。
- **渲染队列**：完成态的结果卡片、语法预检、文档里的卡片重绘都走 `diagram.ts` 的串行队列；流式期间每次静默会再排一次绘制，`wanted()` 每次扫两遍 DOM。`diagramSyntax` 查缓存后通常不再重复解析。
- **分屏 / 代码视图**：写回与撤销走现有 `write()`（Monaco），偏移是源码偏移，`diagramBlockRange` 在源码字符串上计算，两种换行都覆盖；光标只在预览视图处理。
- **主题**：结果图表用 `ChatDiagram`，跟随 `<html class>` 切换宣纸 / 玄墨。
- **既有行为**：`table` / `cells` 续写时「复制结果」的既有表现不改；文本工具栏、章节处理框不改（章节宿主传入 `name` 后状态行文案不变）。

## 6. 测试与验证口径

1. **单元** `tests/unit/diagram-ai.test.ts`（新）：类型识别、功能表、指令与输出规则、度量、契约、文字结果、块范围、`stepPick`、请求体过 schema、`textReplacement` 文字类分支、`diagramWrite` 三种写回。`tests/unit/markdown-live-misc.test.ts` 的 `kindName` 既有用例保持通过。
2. **集成** `tests/integration/text-selection-ai.test.ts`：图表 11 个键的提示词、`ask` 缺要求 400、`retype` 的 `diagramType` 校验、非 diagram shape 拒绝图表专用键、未知 shape 仍被拒、用量记录、流式输出；章节选区 AI 的既有用例保持通过。
3. **浏览器**（真实 Chromium + 真实组件 + 真实 Mermaid + 真实 CSS；仅本地 API 与 Electron 桥打桩）：新增 `tests/browser/markdown-live-diagram-ai-functions.test.ts`，用例清单见 `docs/702-diagram-ai-functions-test-cases.md`；701 的 `tests/browser/markdown-live-diagram-ai.test.ts` 同步更新并保持通过。
4. **真实 Electron** `scripts/verify-diagram-selection-ai.mjs` 扩展（701 的 DSA-E01–E07 保留，文案断言随本条更新）：工具栏内容、⋯ 菜单与子菜单、输入框摘要与九项列表、无模型时的禁用原因、报错图表出现「修复语法」、Esc 等。默认没有模型，**AI 请求、流式输出、替换、撤销只在浏览器用例里验证（打桩）**，验证记录里分开写。
5. **真实模型实测**：见 §3.10，次数与费用待用户确认后执行。
6. **全量**：`npm run typecheck`、`npm test`（单元 + 集成）、`tests/browser` 全量与既有基线对比（工作区里有与本条无关的未提交改动，结果如实记录，不算到本条头上）。

## 7. 文档与台账

- 本方案、`702-…-plan-review.md`、`702-…-test-cases.md`、`702-…-test-cases-review.md`、`702-…-code-review.md`、`702-…-verification.md`；真实模型实测的证据放在 `docs/702-diagram-ai-functions-evidence/`（不含真实数据与 Key）。
- `docs/implementation-boundaries.md` 顶部加 `USER-2026-12-24-DIAGRAM-AI-FUNCTIONS` 块（设计稿已批准；Q1–Q10 取推荐项；Q6 的次数与费用待定；文字类结果的保护待用户确认）。
- `docs/requirements-traceability.json` 加 `DIA-702` 条目与 `diagramAiFunctions702` 版本键。
- `docs/702-diagram-ai-functions-research.md` 的「后续」更新为已审核通过。
