# 701 技术方案独立审核

日期：2026-12-24。审核者：独立子代理（verifier，只读，未修改任何文件，未运行构建或测试）。审核对象：`docs/701-diagram-selection-ai-plan.md` 初稿。结论：**有条件通过**（§1 的源码事实经逐条比对基本准确，仅一处行为描述过宽；§2 的规则方向与 docs/612 §2.4、docs/630 §4.6、docs/641、docs/698 不冲突；但 §3/§5/§6 有 8 处必须补齐的分支与自洽性问题，补齐后可进入用例编写）。

本文件由主代理根据子代理的审核报告落盘；「处理」一列是主代理在方案修订稿里的处理，子代理未参与修订。

## 1. 必须修正与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| M1 | 服务端 `CONTINUE_GUIDES` 是全量 `Record`，加 shape 会直接破坏类型；`textPrompt` 的续写组装规则未定义（`src/lib/services/selection-ai.ts:214/231/240/244/272`） | 方案 §3.6：`CONTINUE_GUIDES` 改为 `Partial`（取值 `?? ""`）；`shape === "diagram"` 时整条 `instruction` 由 `DIAGRAM_INSTRUCTIONS[action]` 提供，不再拼接 `CONTINUE_*` |
| M2 | Monaco 发布器与表格控件的 `onSelection` 路径不会 `drop`（`LiveSelectionAi.tsx:252/254/280/283/288/319`），会造成选中描边残留；切换视图不关闭（`live.css:24-30`：视图靠 CSS 切换、实时预览不重挂载；docs/612 §2.4 要求切换视图时工具栏和输入框关闭） | 方案 §3.4 改为由层统一回调 `onRelease`：状态机接收了一个非图表锚点或空选区时、以及所有 `close()` 时；宿主不再在发布器里逐处 `drop`。§3.3 增加 `mode` 变化即 `drop(null, true)` |
| M3 | `validateReplacement` 把文本替换路径变成异步，`replace()` 出现新竞态（等待期间可点「放弃」或编辑文档），复检失败分支未定义（`useSelectionAiLayer.tsx:220-236`） | 方案 §3.4 改为**不在 `replace()` 里 await**：结果完成时由 effect 预先调用 `validateReplacement`，结论按任务与输出记录；检查中或不合格时「替换」禁用并显示原因。`replace()` 保持全同步 |
| M4 | 图表 + 续写时「复制结果」会复制成「原文 + 结果」（`useSelectionAiLayer.tsx:487` → `use-selection-ai.ts:152` → `selection-ai.ts:53-59`） | 方案 §3.5：`replacementText()` 对 `diagram` 目标返回 `diagramSource(output)`，不经过续写拼接。`table` / `cells` 的同类现象是既有行为，本条不改，记入 §5 |
| M5 | 「添加评论」在图表锚点下行为未定义，R1 却保留了该按钮（`useSelectionAiLayer.tsx:471-472`、`LiveComments.tsx:117-124`：评论会锚在实时预览里被控件替换掉的隐藏源码上） | 方案 R1 / §3.4：图表锚点**不显示**「添加评论」；工具栏为 输入修改要求… · 润色 · 扩写 · 续写 · ⋯ |
| M6 | 提示词模板规则 2「总结时用一段话概括」、规则 5「输出仍是合法的 Markdown」与图表指令冲突（`prisma/seed-templates.ts:310/313`），方案只核了规则 1 | 方案 §3.6：`SHAPE_GUIDES.diagram` 写明本条优先于规则 2 的「一段话」与规则 5 的「合法 Markdown」，总结也输出图表源码；集成用例断言六条动作说明与模板规则不打架 |
| M7 | 整篇文档只有一个 mermaid 块时块外没有位置，R1 不可达；方案自己算出的 `anchor: null` 分支没有定义（`decorations.ts:217/427`：块覆盖全文时任何光标位置都算「在块内」） | 方案 §3.3 步骤 3：`anchor` 为空时不选中（点击后打开源码，与现状一致）；这一已知限制写进 §5 与用例。§1「单击不做任何事」改为「光标在块外时单击不做任何事」 |
| M8 | `taken` 只看层渲染期的 `processing`，不等同于状态机是否真的接收（`useSelectionAiLayer.tsx:149/502`、`use-selection-ai.ts:84-90`：状态机用 `stateRef` 实时判定） | 方案 §3.4：`useSelectionAi.onSelection` 返回 boolean（处理中、输入框阶段收到空选区时为 false），层的 `onSelection` 透传；宿主以状态机的实际接收为准 |

## 2. 建议与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| S1 | `mousedown` 优于 `click` 的理由与实际机制不符：按下期间 `revealField` 冻结，`click` 时卡片仍在 DOM 中；真正理由是抢在浏览器默认聚焦之前把选区收到块外 | 方案 §3.2 改写理由，并补主代理的实测：未聚焦且选区在块内时，普通单击之后控件被换成源码 + 预览；在 `mousedown` 里先把光标移到块外，控件保留 |
| S2 | `diagramBlockAt` 的「包含 pos」必须用闭区间：预览控件是零长控件，`posAtDOM` 得到 `last.to === node.to`（`decorations.ts:432`） | 方案 §3.1 写明 `node.from <= pos && pos <= node.to`；主代理实测：预览控件 `posAtDOM` 返回 `node.to`，普通控件返回 `node.from` |
| S3 | `snapshot` getter 的开销被低估：层每次渲染、`run()`、`sameRange` 都各读一次，每次是整篇 `sliceDoc` + `toSource` + `anchorContext` | 方案 §3.3：getter 加缓存——CodeMirror 文档对象与 Monaco 版本号都没变就直接返回上次快照 |
| S4 | getter 的回退条件要覆盖「找不到块」而不只是「抛错」（`posAtDOM` 对已脱离节点可能返回 0；大文档里语法树可能尚未覆盖该位置） | 方案 §3.3 / §5：`diagramBlockAt` 返回 `null` 与抛错都保留最近一次有效快照 |
| S5 | `.selected` 样式必须写在 hover 规则之后（特异度相同，后者靠后会盖住 `border-color`） | 方案 §3.7：规则追加在 `live.css` 图表段落之后 |
| S6 | §5「处理中保留描边」与 §3.3「keyup → drop」自相矛盾 | 方案 R5 / §3.4：处理中不取消描边（层的 `onRelease` 只在状态机接收新锚点或关闭时回调） |
| S7 | `SHAPE_GUIDES.diagram` 的「从图表类型声明行开始」与真实源码不符（允许 `%%{init}%%`、frontmatter、`%%` 注释开头） | 方案 §3.6 改为「保留原有的开头指令与注释，图表类型与方向不变」 |
| S8 | 前后文会把围栏一起送给模型（`selectionContext` 取的是正文区间前后的源码） | 方案 §5 点明；`diagramSource` 的单围栏剥离兜底 |
| S9 | `diagramSyntax` 未走渲染队列，与 `configure` 的全局状态共享 | 方案 §3.5：`diagramSyntax` 与 `renderDiagram` 共用同一个串行队列；浏览器用例核对校验失败后 `body` 无残留节点 |
| S10 | 处理框的「结果与原文相同」用原始输出比较（`SelectionAiPanel.tsx:41`）：模型把同一段源码包一层围栏时会被当成可替换 | 方案 §3.4：图表按 `textReplacement` 归一后的结果与原文比较，相同则「替换」禁用并显示「生成结果与原文相同」 |
| S11 | §6 用例缺口：整篇单块、切换视图、Monaco / 表格路径下的描边残留、异步校验期间点放弃 / 编辑、续写的复制结果、添加评论、`updateDOM` 复用 DOM 时 `selected` 是否保留、控件被销毁时输入框正开着、未闭合 / 缩进 / `~~~` 围栏 | 用例文档 `docs/701-diagram-selection-ai-test-cases.md` 全部补上（校验改为预检后，「校验期间点放弃 / 编辑」不再是可出现的状态，改为断言「替换」在检查中与不合格时的禁用原因） |
| S12 | 同一张卡片重复点击会丢草稿（层的外部按下处理先 `ai.close()`，再 `select()` 时 `sameRange` 为假） | 方案 R5 写明：点同一张图等于重新选中，输入框里未发送的要求会清空（与文本重新框选一致） |

## 3. 审核者已核对无误的点（摘要）

- §1.1 图表控件：两个控件的 DOM 结构、`ignoreEvent()` 返回 true、`openSource` 用 `view.posAtDOM(wrap)` 后把光标放到下一行行末、只读视图无编辑按钮无双击、`renderDiagram` 的 parse + 三段修复链——全部与源码一致。
- §1.2 `FencedCode` 分支：`CodeInfo` / `Document` 判定、`fence` / `close` / `closed`、`body` 的算法与方案逐字相同。
- §1.3–§1.7：宿主三大发布器与 `TextSelectionHost`、层的请求体 `shape`、替换链、Esc 层栈、状态机 `start()`、服务端 shape 与提示词变量、模板变量、`toolbarPlacement`（与 docs/698 一致）、`eol.ts`、`onSelection` 只有一处实现——全部属实。
- §1.4 表格先例：`tableAiRows` / `tableTextTools` 确为 `WeakMap<EditorView, …>`，表格在 `destroy` 里清理——方案照搬的注册 / 清理模式成立。
- CodeMirror 侧前提：`ignoreEvent` 默认 true、控件 DOM 为 `contentEditable="false"`、`updateDOM` 返回 true 时复用 DOM 且不触发 `destroy`——方案依赖的「`mousedown` 触发 / `destroy` 兜底 / 类名跨 `updateDOM` 保留」在运行时成立。
- 接口改动安全性：`SelectionActions` 在 `src` 内只有一处实现、`tests` 内无替身；`onSelection` 的所有调用方都忽略返回值；`snapshot` 做成 getter 与类型兼容；`shape` 请求 schema 无需改。
- 与已批准规则不冲突：R1 的单行工具栏、六个功能可达、处理框 `whole` 语义自动适配图表、分屏右侧只读仍可选中且替换写左侧 Monaco、只读编辑器与无 `live.ai` 不选中。

## 4. 审核者未核对或无法确认的部分（如实记录）

1. 审核者未运行任何构建或测试；所有运行时判断来自源码与既有用例断言。
2. 「单击图表卡片不改变光标」只有间接证据（WB-163b），且 M7 表明整篇单块时不成立；新用例必须显式覆盖。
3. `view.posAtDOM(wrap)` 的确切返回值未实测（推断为 `first.from` / `last.to`）。
4. docs/641 未通读（水平 / 宽度规则通过 `toolbarPlacement` 与 `placeFloat` 的现有实现间接确认）。
5. `diagramSyntax` 与在途渲染并发是否安全、`mermaid.parse` 是否留下临时节点未验证。

主代理在审核期间补做的实测（真实 Chromium + 真实组件 + 真实 Mermaid，临时探针，已删除）：

- 两张图表（流程图、时序图）的 `view.posAtDOM(wrap)` 分别返回各自 `FencedCode` 节点的 `from`；预览控件返回 `to`；按语法树取到的正文与绘制用的正文逐字相同。
- 编辑器聚焦、光标在块外：单击卡片后控件保留、光标不变。
- 编辑器未聚焦、选区在块内：普通单击后控件被换成源码 + 实时预览；在 `mousedown` 里先把光标移到 `block.from - 1`，控件保留。
