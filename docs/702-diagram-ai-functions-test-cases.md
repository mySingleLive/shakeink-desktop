# 702 测试用例：图表 AI 功能

日期：2026-12-24。对应方案 `docs/702-diagram-ai-functions-plan.md`（方案审核 `docs/702-diagram-ai-functions-plan-review.md`；本文件已按该审核的 M1–M5 / S1–S15 与用例审核 `docs/702-diagram-ai-functions-test-cases-review.md` 的 M1–M9 / S1–S12 修订）。

## 0. 口径、样本与辅助

- **单元 / 集成**：Node 测试运行器，纯函数与真实服务层（真实 PGlite、真实提示词渲染、脚本化的模型网关，不调用任何供应商）。
- **浏览器**：真实 Chromium + 真实组件 + 真实 Mermaid + 真实 CSS；只有本地 API（`/api/…`）与 Electron 桥是打桩的。属于浏览器模拟证据，不是 Electron 运行。
- **真实 Electron**：`scripts/verify-diagram-selection-ai.mjs`（隔离数据根、真实鼠标）。默认没有模型，脚本不引入 HTTP 监听或打桩传输，所以 **AI 请求、流式输出、替换、撤销不在 Electron 里执行**；验证记录里必须写明「替换与撤销在真实目标系统上未验证」，不得把打桩结果记为真实通过。
- **真实模型实测**：见 §5；次数与费用由用户定，执行前单独确认。模拟接口的结果不算真实通过。
- 样本全部是合成占位内容，不含真实作品、对话或 Key（括号里是 `diagramMetrics` 的结果）。围栏字符是三个反引号或三个波浪号（下面的代码块用四个反引号包住）：

````ts
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"                                   // 2 节点 · 1 连线
const FLOW3 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]"                    // 3 节点 · 2 连线
const FLOW4 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]\n  C --> D[丁]"     // 4 节点 · 3 连线
const FLOW_SAME = "flowchart LR\n  A[甲] --> B[丙]"                             // 2 节点 · 1 连线（与 FLOW 度量相同、文字不同）
const FLOW3_SAME = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丁]"              // 3 节点 · 2 连线（与 FLOW3 度量相同、文字不同）
const FLOW_LINKS_UP = "flowchart LR\n  A[甲] --> B[乙]\n  C[丙]\n  D[丁]"        // 4 节点 · 1 连线
const FLOW_LINKS_DOWN = "flowchart LR\n  A[甲] --> B[乙]\n  A --> C[丙]"         // 3 节点 · 2 连线
const SEQ = "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 问\n  乙-->>甲: 答"   // 4 条目 · 2 连线
const SEQ_ALT = "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 问\n  alt 成功\n    乙-->>甲: 答\n  else 失败\n    乙-->>甲: 错\n  end\n  Note over 甲,乙: 完"   // 6 条目 · 3 连线
const MIND = "mindmap\n  root((中心))\n    分支一\n    分支二"                     // 3 条目 · 0 连线
const MIND_FRONT = "---\ntitle: t\n---\nmindmap\n root((中心))\n 分支一"       // 2 条目 · 0 连线
const STATE = "stateDiagram-v2\n  direction LR\n  state X {\n    [*] --> S1\n  }\n  X --> Y"   // 2 条目 · 2 连线
const DIRECTIVES = "flowchart LR\n  classDef hot fill:#f00\n  class A,B hot\n  style A stroke:#333\n  linkStyle 0 stroke:#f66\n  click A callback\n  subgraph X\n    A --> B\n  end"   // 2 节点 · 1 连线
const NODE_NAMES = "flowchart LR\n  title[标题] --> style[样式]\n  style --> end2[结束]\n  class[类别] --> B\n  and[并且] --> C"   // 7 节点 · 4 连线
const CLASS = "classDiagram\n  class A {\n    +int x\n  }\n  A <|-- B\n  A *-- C\n  A o-- D\n  A ..> E\n  A ..|> F\n  A -- G\n  A -- 文本 -- H"   // 9 条目 · 7 连线
const ER = "erDiagram\n  A ||--o{ B : has\n  B }o--|| C : has\n  C }|..|{ D : has\n  D ||..o{ E : has"   // 4 条目 · 4 连线
/* 设计稿示例（design/diagram-ai-toolbar/index.html 的 ORIGINAL / EXPANDED） */
const MOCK_ORIGINAL = "flowchart LR\n  需求[需求] --> 方案[方案]\n  方案 --> 实现\n  实现 --> 交付\n  需求 --> 风险\n  风险 --> 预案"   // 6 节点 · 5 连线
const MOCK_EXPANDED = "flowchart LR\n  需求[需求] --> 方案[方案]\n  方案 --> 评审\n  评审 --> 实现\n  实现 --> 交付\n  需求 --> 风险\n  风险 --> 预案\n  预案 --> 演练"   // 8 节点 · 7 连线
const SEQ_EMPTY = "sequenceDiagram"
const INVALID = "flowchart LR\n  A[甲 --> B[乙"
const PROSE = "示例结果：甲先到乙，乙再把结果交回甲。"
const PROSE2 = PROSE + "\n\n" + PROSE                                        // 两段文字
const PROSE_FENCED = "```mermaid\n" + FLOW + "\n```"
const block = (s: string) => "```mermaid\n" + s + "\n```"
const DOC = "前文一段。\n\n" + block(FLOW) + "\n\n后文一段。"
const DOC3 = "前文一段。\n\n" + block(FLOW3) + "\n\n后文一段。"
const DOC_SEQ = "前文一段。\n\n" + block(SEQ) + "\n\n后文一段。"
const DOC_BAD = "前文一段。\n\n" + block(INVALID) + "\n\n后文一段。"
const DOC_TIGHT = "前文一段。\n\n" + block(FLOW) + "\n后文一段。"               // 块后紧跟段落（无空行）
const DOC_OPEN = "前文一段。\n\n```mermaid\n" + FLOW                     // 未闭合围栏，块到文末
const DOC_OPEN_NL = "前文一段。\n\n```mermaid\n" + FLOW + "\n"           // 未闭合围栏，正文以换行结尾
const DOC_CRLF = DOC.replace(/\n/g, "\r\n")
const AI = { ai: { novelId: "novel-1", kind: "world" } }
````

浏览器用例用 `tests/helpers/markdown-live-fixture.ts` 的 `HARNESS` + `tests/helpers/markdown-live-ai.ts` 的 `AI_PAGE`（SSE 替身 `f.streams` / `f.answer`；流式分步用 `f.streams.at(-1).push(type, data)` 与 `.end()`），mount 为 `window.f.harness({ width: 900, height: 600, live: AI, value: DOC })`。本页辅助（操作列里一律省略首参 `ctx`）：

```ts
/** 真实左键点第 i 张图表卡片（等绘制完成）；`o.drawn === false` 时只等卡片出现（与 701 相同的第四参）。 */
const clickDiagram = async (ctx: Ctx, i = 0, preview = false, o: { drawn?: boolean } = {}) => { /* … */ }
/** 图表工具栏上可见按钮的 aria-label（没有则取文字）。 */
const toolbarLabels = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].filter(b=>b.getClientRects().length>0).map(b=>(b.getAttribute('aria-label')||b.textContent||'').trim())")
/** 打开「更多图表功能」，点文字含 name 的菜单项。 */
const clickMore = async (ctx: Ctx, name: string) => { await ctx.page.getByRole("button", { name: "更多图表功能" }).click(); const items = ctx.page.getByRole("menuitem"); await items.first().waitFor(); await items.filter({ hasText: name }).first().click(); await ctx.frames() }
/** 打开「更多图表功能」→ 悬停「换图表类型」→ 点子菜单里名为 name 的类型（只用于非当前类型；当前类型的名称后带「当前」）。 */
const clickType = async (ctx: Ctx, name: string) => { await ctx.page.getByRole("button", { name: "更多图表功能" }).click(); await ctx.page.getByRole("menuitem", { name: /换图表类型/ }).hover(); await ctx.page.getByRole("menuitem", { name, exact: true }).click(); await ctx.frames() }
/** 处理框：状态行、度量行（文字与是否警示）、说明、按钮、替换是否可用、结果区形态。 */
const panelInfo = (ctx: Ctx) => ctx.ev<{ status: string; metrics: string | null; metricsWarn: boolean; note: string | null; buttons: string[]; replace: boolean | null;
  img: string | null; svg: boolean; pre: boolean; paragraphs: number; thumbSvgHeight: number | null; scrolls: boolean } | null>(/* … */)
/** 等到处理框完成且「替换」可用（异步语法预检已通过）。 */
const READY = "(()=>{const b=[...document.querySelectorAll('.selection-ai-panel .selection-ai-foot button')].find(b=>b.textContent.trim()==='替换');return !!b&&!b.disabled})()"
/** 文档里第 i 个 mermaid 块的正文。 */
const blockBody = (text: string, i = 0) => { /* … */ }
/** 菜单项是否禁用（Base UI 的菜单项是 div：看 aria-disabled / data-disabled）。 */
const menuDisabled = (el: Element) => el.getAttribute("aria-disabled") === "true" || el.hasAttribute("data-disabled")
```

「修复前」一列说明实现前的结果：多数是「无此元素，断言即失败」或 701 的旧行为。

## 1. 单元 `tests/unit/diagram-ai.test.ts`（新）

### 1.1 类型识别

| 编号 | 输入 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DA-U01 | 十种类型的首行：`flowchart LR`、`graph TD`、`sequenceDiagram`、`block`、`block-beta`、`mindmap`、`timeline`、`stateDiagram`、`stateDiagram-v2`、`classDiagram`、`erDiagram`、`gantt`、`pie` | `diagramKindKey` 返回对应 key（flowchart / sequence / block / mindmap / timeline / state / class / er / gantt / pie）；`diagramKindName(key)` 返回中文名 | 无此模块 |
| DA-U02 | 前面有 `%%` 注释行与空行；带 `---` frontmatter；CRLF 源码 | 仍返回正确 key | — |
| DA-U03 | `textmate flowchart LR` 开头的源码 | `diagramKindKey` = `"flowchart"`（无条件）；`diagram-text` 的 `kindName`：`repairFlowchartLabels` 能修好时返回「流程图」，修不好时返回「图表」（既有用例不变） | — |
| DA-U04 | `journey`、空串、只有注释 | `diagramKindKey` = `null`；`diagramKindName(null)` = 「图表」 | — |
| DA-U05 | 从 `live/diagram-text` 导入 `DIAGRAM_KINDS` | 与 `lib/diagram-ai` 的同一数组（`===`），长度 10 | — |

### 1.2 功能表、指令、输出规则

| 编号 | 输入 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DA-U06 | `DIAGRAM_AI_FUNCTIONS` | 11 项；key 集合 = 六个文本键 + ask / fix / retype / totext / describe；name 依次为 按要求修改、扩展图表、精简图表、润色文字、续画、换一种画法、总结为简图、修复语法、换图表类型、换成文字、添加文字描述；`desc` 与 `boxDesc` 取设计稿文案（换成文字、添加文字描述两处不同） | 无此模块 |
| DA-U07 | 每项的入口与结果 | toolbar = {ask, expand, shrink, polish, fix}；menu = {continue, rewrite, summary, retype, totext, describe}；box = 九项（不含 fix、retype）；`result === "text"` 的只有 totext、describe；`whenBroken` 只有 fix；`needsType` 只有 retype | — |
| DA-U08 | `diagramInstruction` 六个复用键 | 与 docs/701 的 `DIAGRAM_INSTRUCTIONS` 逐字相同（各含「只优化节点」「补充 2–4 个节点」「精简图表」「续写 1–3 个新节点」「换一种布局方向」「输出 Mermaid 源码」） | — |
| DA-U09 | ask / fix / totext / describe 的指令 | 分别含「按作者在【作者的修改要求】里写下的要求修改整张图」「无法解析」「写成文字描述」「写一段说明文字」；ask 的指令不含「没有写要求时」 | — |
| DA-U10 | `diagramInstruction("retype", "sequence")`、`("retype", "pie")` | 含「时序图」/「饼图」，且不含另一种类型的名字 | — |
| DA-U11 | `diagramGuide` 图表源码类（ask、六个复用键、fix、retype） | 含「只输出修改后的完整 Mermaid 源码」「不要输出 ``` 代码围栏」「本条优先于上面第 2 条」；fix 另含「能解析」；retype 另含所选类型名 | — |
| DA-U12 | `diagramGuide` 文字类 | totext 含「只输出文字本身」「不要输出图表源码、代码围栏」「本条优先于上面第 2 条与第 5 条」；describe 的覆盖句含「第 1 条、第 2 条与第 5 条」；两者都不含「只输出修改后的完整 Mermaid 源码」 | — |
| DA-U13 | `diagramUsage` | 六个复用键 = `selection.<key>`；五个新键 = `selection.diagram-<key>` | — |
| DA-U14 | `stepPick` | 默认 keys（六个）行为不变；传入九项 keys 时在九项内循环（ask → expand → … → describe → ask，反向亦然）；current 不在 keys 里时回到 `keys[0]` | — |
| DA-U15 | `isSelectionAiAction` | 仍只认六个键（`"ask"`、`"totext"` 为 false） | — |

### 1.3 度量

| 编号 | 输入 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DA-U16 | `diagramMetrics`：FLOW / FLOW3 / FLOW4 / FLOW_SAME / FLOW3_SAME / FLOW_LINKS_UP / FLOW_LINKS_DOWN / SEQ / MIND | (2,1,节点) / (3,2,节点) / (4,3,节点) / (2,1) / (3,2) / (4,1) / (3,2) / (4,2,条目) / (3,0,条目) | 无此模块 |
| DA-U17 | 设计稿示例：MOCK_ORIGINAL、MOCK_EXPANDED（节点标识是中文） | (6,5) 与 (8,7)，与设计稿「6 个节点 · 5 条连线」「节点 6 → 8 · 连线 5 → 7」一致 | — |
| DA-U18 | MIND_FRONT；`textmate flowchart LR` 开头的流程图 | (2,0)：两个 `---` 行既不算条目也不算连线；类型声明行只跳第一行；textmate 首行是类型声明，按节点计 (2,1) | — |
| DA-U19 | 结构行：SEQ_ALT（`alt` / `else` / `end`）；STATE（`state X {` / `}` / `direction LR`）；DIRECTIVES（`subgraph X` / `end`） | SEQ_ALT (6,3)；STATE (2,2)；DIRECTIVES (2,1) | — |
| DA-U20 | 指令行精确匹配：`classDef hot fill:#f00`、`class A,B hot`、`style A stroke:#333`、`linkStyle 0 stroke:#f66`、`click A callback`、`title 占比`、`columns 3`、`dateFormat YYYY-MM-DD`、`autonumber`、`%%{init: …}%%`；CLASS | 指令行都不计入条目；CLASS (9,7)：`class A {` 与成员各计 1、单独的 `}` 不计、`A -- 文本 -- H` 算一条连线 | — |
| DA-U21 | NODE_NAMES（名字像指令的节点） | (7,4)：这些行是内容 | — |
| DA-U22 | 各类箭头各出现一次（整行）：流程图 `A --- B`、`B -.-> C`、`C ==> D`、`D <--> E`、`E o--o F`、`F x--x G`、`G --o H`、`H --x I`、`I ~~ J`、`J ----> K`、`K <==> L`、`L <-.-> M`；时序图 `甲->>乙: a`、`甲-->>乙: b`、`甲->乙: c`、`甲-x乙: d`、`甲--x乙: e`、`甲-)乙: f`、`甲--)乙: g`；类图 `A <\|-- B`、`A *-- C`、`A o-- D`、`A ..> E`、`A ..\|> F`、`A -- G`、`A -- 文本 -- H`；关系图 ER 的四行（`A \|\|--o{ B : has`、`B }o--\|\| C : has`、`C }\|..\|{ D : has`、`D \|\|..o{ E : has`）；状态图 `[*] --> S1` | 每行连线数恰为 1（关系图的 `\|\|` / `}\|` / `\|{` 不被当成边标签剥掉） | — |
| DA-U23 | 链式 `A --> B --> C`、带标签 `D -->\|是\| E`、多点 `F & G --> H & I`、`J -- x --> K` | 连线数 2 / 1 / 1 / 2；`F & G --> H & I` 一行 4 个节点 | — |
| DA-U24 | 标签与消息里的箭头：`A[输入->输出] --> B`、`B --> C["戊 --> 己"]`、`C -->\|是 -> 否\| D`、时序图 `甲->>乙: 问 -> 答` | 每行连线数 1（标签、边标签、消息文本里的箭头不计） | — |
| DA-U25 | CRLF 源码 | 与 LF 结果相同 | — |
| DA-U26 | `diagramSummary` | FLOW → 「流程图 · 2 个节点 · 1 条连线」；SEQ → 「时序图 · 4 个条目 · 2 条连线」；未知类型 → 「图表 · N 个条目 · M 条连线」 | — |
| DA-U27 | 2 万字符的 `---` / `\|\|\|` / `>>>` 单行；4000 个 `-- a `；`A -- 文本 -- ` 重复 2000 次 | `diagramMetrics` 在 200ms 内返回，不抛错（量词有界、无回溯） | — |

### 1.4 功能契约

| 编号 | 输入 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DA-U28 | expand：FLOW → FLOW3 | `ok`；`statusReason === null`；`verdict` = 「已扩展」；before (2,1)、after (3,2) | 无此模块 |
| DA-U29 | expand：FLOW → FLOW_SAME | `ok === false`；`statusReason` = 「结果没有扩展图表，无法替换」；`verdict` = 「未检测到新增」 | — |
| DA-U30 | expand：FLOW3 → FLOW_LINKS_UP（节点 3→4、连线 2→1） | `statusReason` = 「结果没有扩展图表，无法替换」；`verdict` = 「原有连线减少了」 | — |
| DA-U31 | continue：FLOW → FLOW3；FLOW → FLOW_SAME | `verdict` = 「已续画」；未达标时 `statusReason` = 「结果没有续画内容，无法替换」、`verdict` = 「未检测到新增」 | — |
| DA-U32 | shrink：FLOW3 → FLOW；FLOW3 → FLOW3_SAME | `verdict` = 「已精简」；未达标时 `statusReason` = 「结果没有精简图表，无法替换」、`verdict` = 「未检测到精简」 | — |
| DA-U33 | shrink：FLOW_LINKS_UP → FLOW_LINKS_DOWN（节点 4→3、连线 1→2） | `statusReason` = 「结果没有精简图表，无法替换」；`verdict` = 「连线增加了」 | — |
| DA-U34 | summary：FLOW3 → FLOW；FLOW3 → FLOW3_SAME；FLOW_LINKS_UP → FLOW_LINKS_DOWN | `verdict` = 「已简化」；未达标时 `statusReason` = 「结果没有简化图表，无法替换」，`verdict` 同 shrink | — |
| DA-U35 | ask / polish / rewrite / fix：任意 before / after | `ok`；`verdict` 依次为 已按要求修改 / 已润色 / 已重画 / 已修复 | — |
| DA-U36 | retype：FLOW → SEQ，`diagramType: "sequence"` | `ok`；`verdict` = 「已换成时序图」 | — |
| DA-U37 | retype：FLOW → FLOW3，`diagramType: "sequence"` | `statusReason` = `verdict` = 「结果不是所选的时序图，无法替换」 | — |
| DA-U38 | retype：结果为 `SEQ_EMPTY`，`diagramType: "sequence"` | `statusReason` = `verdict` = 「结果里没有任何条目，无法替换」 | — |

### 1.5 文字结果、块范围、写回、请求

| 编号 | 输入 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DA-U39 | `diagramProse` | 普通文字 → 去首尾空白后的原文；空 / 纯空白 → `null`；含围栏行（开头、中间、结尾）→ `null`；CRLF 保留 | 无此模块 |
| DA-U40 | `diagramBlockRange(DOC, start, end)`（start/end 为正文源码偏移） | `from` = 「```mermaid」行首，`to` = 闭合「```」行末，`closed === true`，`fence === "```"`；`DOC.slice(from, to) === block(FLOW)` | — |
| DA-U41 | 块在文首 / 文末 / 文档只有一个块 | 范围正确（文末时 `to` 不含尾随换行） | — |
| DA-U42 | 未闭合围栏（DOC_OPEN、DOC_OPEN_NL；跟踪范围到文末） | `closed === false`；`to === bodyTo === source.length` | — |
| DA-U43 | `~~~mermaid` 配 `~~~~` 闭合；缩进 1–3 空格的围栏；CRLF 文档 | 范围正确，`fence` 为开围栏字符串 | — |
| DA-U44 | 闭合行是另一种字符或更短 | 跟踪范围到文末时视为未闭合：`closed === false`，`to === source.length`；范围不到文末（闭合围栏在处理期间被改）→ `null` | — |
| DA-U45 | 开头行不是 mermaid 围栏（```js）；正文不在围栏行之后 | `null` | — |
| DA-U46 | `textReplacement`：diagram + totext / describe | PROSE → 文本；空 → `null`；PROSE_FENCED → `null`；六个复用键与 retype / fix 仍走 `diagramSource`（701 的既有用例不变） | 701 行为 |
| DA-U47 | `diagramWrite` 图表源码类（FLOW3） | `{ start, end, text }` = `bodyFrom`–`bodyTo`（当前块的全部正文）与 `withSourceEol` 文本；结果不可用 → `null` | 无此函数 |
| DA-U48 | `diagramWrite` totext（PROSE） | `start` / `end` = 整段块（含围栏），`text` = `withSourceEol(PROSE, source)`；CRLF 文档 + 两段文字 PROSE2 → 写入文本里的换行全是 CRLF | — |
| DA-U49 | `diagramWrite` describe（DOC，PROSE） | `start === end === 块末`（闭合围栏行末），`text` = `"\n\n" + PROSE` | — |
| DA-U50 | describe：DOC_TIGHT（块后紧跟段落） | `text` = `"\n\n" + PROSE + "\n"`（文字后补一个空行） | — |
| DA-U51 | describe：DOC_OPEN（未闭合，正文不以换行结尾） | `start === end === source.length`；`text` = `"\n```\n\n" + PROSE`；写入后正文与原文逐字相同 | — |
| DA-U52 | describe：DOC_OPEN_NL（未闭合，正文以换行结尾） | `text` = `"\n```\n\n" + PROSE`（与 DA-U51 相同）；写入后闭合块的正文与原文逐字相同（`FLOW + "\n"`） | — |
| DA-U53 | describe：CRLF 文档 | `text` 用 CRLF | — |
| DA-U54 | `diagramWrite`：range 指向的位置已不是 mermaid 围栏（开头行是 ```js），三种写回方式都试 | 全部 `null` | — |
| DA-U55 | `mermaidBlockEndingAt(doc, pos)`（`diagram-range.ts` 的行扫描兜底） | `pos` 在闭合围栏行上 → 返回该块（开围栏行首到闭合围栏行末）；`pos` 所在行不是闭合围栏 → `null`；上方没有 mermaid 围栏 / 最近的开围栏是别的语言 → `null`；`~~~` 与缩进围栏可用 | 无此函数 |
| DA-U57 | `diagramBlockRange`：正文末尾与闭合围栏之间多出一行（处理期间插入 `\n  C[丙]`） | `closed: true`；`bodyTo` = 多出的那一行的行末；`to` = 闭合围栏行末 |
| DA-U58 | `diagramBlockRange`：范围之后找不到闭合围栏，且范围不到文末（处理期间闭合围栏被删，或正文末尾与闭合围栏之间的换行被删） | `null`（层据此进入冲突态，文档不变） |
| DA-U56 | `textRequestBody`：action: totext；retype + `diagramType: "sequence"`；ask + requirement | 都通过 `textSelectionRequestSchema`；retype 的请求体含 `diagramType: "sequence"`，其余请求体不含 `diagramType` 键（701 既有的 `deepEqual` 不受影响）；`action: "bogus"` 被 schema 拒绝；`diagramType` 超过 20 字符被拒 | — |

## 2. 集成 `tests/integration/text-selection-ai.test.ts`（扩展）

| 编号 | 输入 | 断言 | 修复前 |
| --- | --- | --- | --- |
| WI-17 | `shape: "diagram"`，action ∈ {ask + requirement, fix, totext, describe} | 事件 `queued / text-delta / done`；提示词首句含图表功能名（按要求修改 / 修复语法 / 换成文字 / 添加文字描述）；【本次任务】含各自指令；【选中的原文】是图表源码 | 400 INVALID_ACTION |
| WI-18 | retype + `diagramType: "sequence"` / `"pie"` | 指令与输出规则含「时序图」/「饼图」，不含另一种类型的名字 | 400 |
| WI-19 | totext / describe | 提示词含「只输出文字本身」；totext 的覆盖句「本条优先于上面第 2 条与第 5 条」、describe 的「第 1 条、第 2 条与第 5 条」排在模板规则之后；不含「只输出修改后的完整 Mermaid 源码」 | 400 |
| WI-20 | ask 且 requirement 缺省 / 只有空白 | `REQUIREMENT_REQUIRED` 400「请先写下修改要求」；带要求时通过 | 400 |
| WI-21 | retype 且 `diagramType` 缺省 / 为 `"chart"` | `INVALID_SHAPE` 400「未知的图表类型」 | 400 |
| WI-22 | 非 diagram shape + 图表专用键（text + totext、table + ask、cells + fix） | `INVALID_ACTION` 400；diagram shape 接受全部 11 个键；未知 shape 仍 `INVALID_SHAPE` | — |
| WI-23 | 路由层 `POST /api/novels/novel-t/selection-ai`，body `{ action: "totext", shape: "text", … }` | 400；响应体不含提示词与原文 | — |
| WI-24 | diagram + totext 成功一次；diagram + expand 成功一次 | `prisma.usageRecord` 的 `action` 依次为 `selection.diagram-totext`、`selection.expand` | — |
| WI-25 | 回归 | WI-01–WI-16 与章节选区 AI 的既有用例全部保持通过 | — |

## 3. 浏览器 `tests/browser/markdown-live-diagram-ai-functions.test.ts`（新）

### 3.1 工具栏与菜单

| 编号 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DAF-B01 | 点选 DOC 的图表 | 工具栏可见；`role="toolbar"`、`aria-label="图表 AI 助手"`；可见按钮依次为 按要求修改、扩展图表、精简图表、润色文字、更多图表功能；单行高 34px；在卡片下方 8px、水平居中、整个在视口内；没有「添加评论」、没有格式行 | 701 文本工具栏（输入修改要求 / 润色 / 扩写 / 续写） |
| DAF-B02 | `f.models = []` 后点选 | 扩展图表 / 精简图表 / 润色文字 / 更多图表功能 禁用，`title` = 「请先在 设置 → 模型 中添加模型」；「按要求修改…」可点开输入框 | — |
| DAF-B03 | 点选 DOC_BAD（语法错误）的图表 | 工具栏多出「修复语法」（在润色文字之后、更多图表功能之前）；点选 DOC 没有 | — |
| DAF-B04 | 光标在块内、预览控件显示语法错误时点选；分屏（`defaultMode: "split"`）右侧只读预览里无法解析的图表（以源码显示）点选 | 都有「修复语法」 | — |
| DAF-B05 | Mermaid 加载失败（`mermaidImport.load` 抛错）的卡片 | 没有「修复语法」（加载失败不是语法错误） | — |
| DAF-B06 | 打开 ⋯ | 菜单项依次为 续画、换一种画法、总结为简图、换图表类型、换成文字、添加文字描述，各带设计稿里的说明文字 | 文本六项 |
| DAF-B07 | 悬停「换图表类型」 | 子菜单（`aria-label="图表类型"`）十项：流程图、时序图、线框图、思维导图、时间线、状态图、类图、关系图、甘特图、饼图；两列；「流程图」禁用（`aria-disabled="true"` 或 `data-disabled`）并标「当前」；其余可点 | 无子菜单 |
| DAF-B08 | 选「时序图」 | 请求体 `shape: "diagram"`、`action: "retype"`、`diagramType: "sequence"`、`quote: FLOW`、`modelId: "m1"`、`kind: "world"`；工具栏收起、处理框出现 | — |
| DAF-B09 | DOC_SEQ 的时序图点选后打开子菜单 | 「时序图」为当前并禁用；选「流程图」→ `diagramType: "flowchart"` | — |
| DAF-B10 | 未知类型（`journey`）的图表 | 子菜单十项都可点 | — |
| DAF-B11 | 工具栏获得焦点后按 → / ← | 焦点在可见按钮间移动（与文本工具栏一致） | — |

### 3.2 各功能的请求、流式与完成态

| 编号 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DAF-B12 | 点「扩展图表」；先推 `queued` + `text-delta`（FLOW3），不推 `done` | 请求 `action: "expand"`；结果区先是等宽源码（`pre`，等宽字体），状态行「扩展图表 · 生成中」，说明行包含「流式期间先显示源码，静默后绘制」；约 1 秒内（静默 400ms 后）出现 `[role="img"]` 且内含 `svg`（真实 Mermaid 绘制），此时仍在运行中；再推 `done` 后处理框进入完成态，度量行「节点 2 → 3 · 连线 1 → 2 · 已扩展」且非警示，状态行「扩展图表完成」，按钮 放弃 / 重试 / 复制结果 / 替换，`READY` | — |
| DAF-B13 | 精简图表（DOC3 → FLOW）、润色文字、续画、换一种画法、总结为简图、修复语法（DOC_BAD）、按要求修改（经输入框） | 各自的 `action`、状态行功能名、度量结论词（已精简 / 已润色 / 已续画 / 已重画 / 已简化 / 已修复 / 已按要求修改） | — |
| DAF-B14 | 换图表类型（FLOW → SEQ） | 结果区 `[role="img"][aria-label="时序图"]` 存在且内含 `svg`；度量行「类型 流程图 → 时序图 · 条目 2 → 4 · 已换成时序图」（没有连线段）；状态行小字「流程图 → 时序图」；点「查看源码」后该 `role="img"` 消失、显示源码 | — |
| DAF-B15 | 换成文字，`f.answer(PROSE)` | 流式与完成态都是正文段落（没有 `svg`）；说明「替换后整段图表（含代码围栏）由这段文字取代，图表不再保留。」 | — |
| DAF-B16 | 添加文字描述，`f.answer(PROSE)` | 完成态有说明「图表保持不变，这段文字插入到图表下方另起一段。」、原图表缩略图（`svg` 高度 ≤ 120px）与文字段落；状态行小字「图表不变 · 新增 N 字」；结果区不出现滚动（`scrollHeight <= clientHeight`） | — |
| DAF-B17 | 完成态点「查看源码」再点「查看图表」 | 结果卡片在源码与图形之间切换 | — |
| DAF-B18 | 结果不能解析（`f.answer(INVALID)`） | 结果卡片显示源码与「图表源码第 N 行有语法错误」；替换禁用；状态行「扩展图表完成 · 结果不是合法的图表源码，无法替换」；没有度量行 | 701 行为（无结果卡片） |
| DAF-B19 | 玄墨主题下完成一次扩展 | 结果卡片随 `<html class>` 重绘 | — |
| DAF-B20 | 运行中点「停止」，再点「继续」 | 停止后结果区显示等宽源码、状态行「已停止」；继续后发出带 `continuation` 的同一请求（同一 action） | — |
| DAF-B21 | 完成态点「重试」 | 第 2 次请求的 `action`、`requirement`、`diagramType` 与第 1 次相同（换图表类型 / 按要求修改各测一次） | — |

### 3.3 输入框

| 编号 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DAF-B22 | 点「按要求修改…」 | 根框 `.selection-ai-request[aria-label="图表修改要求"]` 可见；引用区 `.selection-ai-quote-text` 文字「流程图 · 2 个节点 · 1 条连线」、`title` 仍是「选中的原文」，右侧 `.selection-ai-quote-count` 为「图表」；可编辑区 `[aria-label="修改要求"]` 的 `data-placeholder` 为「写下对图表的修改要求…」；功能列表 `.selection-ai-funcs[aria-label="图表 AI 功能"]` 九项依次为 按要求修改、扩展图表、精简图表、润色文字、续画、换一种画法、总结为简图、换成文字、添加文字描述；「按要求修改」为选中项（`aria-pressed="true"`） | 文本六项、引用区为源码摘录 |
| DAF-B23 | 不写要求直接按 Enter | 没有请求发出；提示行显示「请先写下修改要求」；输入框仍在 | — |
| DAF-B24 | 写下「把乙改成丙」后按 Enter | 请求 `action: "ask"`、`requirement: "把乙改成丙"` | — |
| DAF-B25 | ⌘↑ / ⌘↓ | 选中项在九项间移动（两端循环）；选中「续画」后按 Enter（不写要求）→ `action: "continue"`，请求体没有 `requirement` | — |
| DAF-B26 | 按 Esc | 回到图表工具栏，图表保持选中；再按 Esc 关闭并取消选中 | 701 行为 |
| DAF-B27 | 写下要求后选「换成文字」执行 | `action: "totext"`，`requirement` 一并发出 | — |
| DAF-B28 | 九项列表的输入框在 900×600 的编辑器里打开 | 输入框可见（`visibility: visible`）且完整落在编辑器根内或编辑器已滚动到能看全（现有放置规则） | — |

### 3.4 契约与替换可用性

| 编号 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DAF-B29 | 扩展图表，结果 FLOW_SAME | 替换禁用；状态行「扩展图表完成 · 结果没有扩展图表，无法替换」；度量行「节点 2 → 2 · 连线 1 → 1 · 未检测到新增」为警示样式；「重试」发出第 2 次请求；「复制结果」可用 | 替换可用 |
| DAF-B30 | 扩展图表（DOC3），结果 FLOW_LINKS_UP | 状态行同上；度量行「节点 3 → 4 · 连线 2 → 1 · 原有连线减少了」 | — |
| DAF-B31 | 精简图表（DOC3），结果 FLOW3_SAME | 「精简图表完成 · 结果没有精简图表，无法替换」；度量行「节点 3 → 3 · 连线 2 → 2 · 未检测到精简」 | — |
| DAF-B32 | 精简图表（文档为 block(FLOW_LINKS_UP)），结果 FLOW_LINKS_DOWN | 「精简图表完成 · 结果没有精简图表，无法替换」；度量行「节点 4 → 3 · 连线 1 → 2 · 连线增加了」 | — |
| DAF-B33 | 续画，结果 FLOW_SAME | 「续画完成 · 结果没有续画内容，无法替换」；「未检测到新增」 | — |
| DAF-B34 | 总结为简图（DOC3），结果 FLOW3_SAME | 「总结为简图完成 · 结果没有简化图表，无法替换」；「未检测到精简」 | — |
| DAF-B35 | 换图表类型（选时序图），结果 FLOW3 | 「换图表类型完成 · 结果不是所选的时序图，无法替换」 | — |
| DAF-B36 | 换图表类型（选时序图），结果 SEQ_EMPTY | 「换图表类型完成 · 结果里没有任何条目，无法替换」 | — |
| DAF-B37 | 扩展图表，结果被单层干净围栏包住 / 嵌套围栏 / 两个块 | 单层干净围栏：解包后可替换（701 DSA-B09 既有行为，复制与写入的都是去围栏源码）；嵌套围栏或两个块：「结果不是一段完整的图表源码，无法替换」 | 701 行为 |
| DAF-B38 | 润色文字，结果与原文相同 | 「生成结果与原文相同」 | 701 行为 |
| DAF-B39 | 换成文字，结果为空 / PROSE_FENCED | 结果为空：既有 612 规则进入失败态「换成文字失败：没有收到生成内容」，按钮 继续 / 放弃，没有替换按钮；PROSE_FENCED：「换成文字完成 · 结果不是一段文字，无法替换」 | 无此功能 |
| DAF-B40 | 添加文字描述，结果 PROSE_FENCED | 「添加文字描述完成 · 结果不是一段文字，无法替换」 | 无此功能 |
| DAF-B41 | 结果既不能解析又不满足契约（扩展图表，结果 INVALID） | 状态行显示语法原因「结果不是合法的图表源码，无法替换」（不是契约原因） | — |
| DAF-B42 | 换成文字 / 添加文字描述完成 | 不出现「正在检查结果…」（文字类没有语法预检），完成后替换立即可用 | — |
| DAF-B43 | 复制结果 | 图表类复制的是将要写入的源码（去围栏）；文字类复制的是文字（`f.clipboardWrites`） | 701 行为 |

### 3.5 写回与撤销

| 编号 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DAF-B44 | 扩展图表 → 替换 | 正文变为 FLOW3，围栏与语言标记不变；光标在块外；图表仍是已绘制的卡片；选中类去掉；处理框关闭；撤销条「已替换为扩展图表结果」 | 701 行为 |
| DAF-B45 | 上一步后点「撤销」 | 文档回到 DOC；卡片重绘；撤销条消失 | 701 行为 |
| DAF-B46 | 换成文字 → 替换 | 整段图表（含围栏）变成 PROSE 段落；没有图表卡片；没有选中类；撤销条「已替换为换成文字结果」；前后文段落不变 | 无此功能 |
| DAF-B47 | 上一步后点「撤销」 | 整段图表（含围栏）恢复，卡片重绘，光标在块外 | — |
| DAF-B48 | 添加文字描述 → 替换 | 图表源码不变；PROSE 段落出现在闭合围栏之后、与后文之间隔一个空行；卡片仍在且已绘制；撤销条「已替换为添加文字描述结果」 | 无此功能 |
| DAF-B49 | 上一步后点「撤销」 | 段落移除，文档回到 DOC；光标在块外，图表仍是卡片 | — |
| DAF-B50 | 添加文字描述 → 替换后按 ⌘Z（预览视图） | 段落移除（原生撤销）；光标在块外 | — |
| DAF-B51 | 修复语法（DOC_BAD）→ 替换 | 正文变为可解析源码；卡片不再显示错误 | 无此功能 |
| DAF-B52 | CRLF 文档（预览视图）：添加文字描述 → 替换；换成文字 → 替换 | 插入的段落用 CRLF；整段替换包含原围栏的 CRLF | — |
| DAF-B53 | 处理期间在块正文中间（不在首尾）插入文字；处理期间在正文开头插入一行；处理期间在块后（围栏之外）插入文字 | 第一种：替换禁用「选中原文已改动，无法直接替换」（701 行为）；第二种：点「替换」进入冲突态，文档不变；第三种：替换仍可用，替换后插入的文字保留 | 701 行为 |
| DAF-B54 | 处理期间删掉整个图表块 | 替换禁用「选中原文已改动，无法直接替换」；文档不变 | — |
| DAF-B55 | 处理期间把开围栏的 `mermaid` 改成 `js`（正文不动），再点「替换」（添加文字描述、扩展图表各一次） | 处理框进入冲突态（「正文在处理期间已改动，无法替换…」），文档不变 | — |
| DAF-B56 | 分屏（`defaultMode: "split"`）在右侧预览点选图表 → 扩展图表 → 替换 | 左侧 Monaco 的值含新源码；撤销条出现 | 701 行为（分屏） |
| DAF-B57 | 分屏：换成文字 → 替换 → 撤销；添加文字描述 → 替换 → 撤销 | Monaco 的值依次为「整段换成文字」「图表后多一段」「恢复原样」；右侧预览同步 | — |
| DAF-B58 | 分屏 + CRLF 文档：添加文字描述 → 替换 | Monaco 的值里段落用 CRLF | — |
| DAF-B59 | DOC_TIGHT（块后紧跟段落）：添加文字描述 → 替换 | 文档为 `…```\n\nPROSE\n\n后文一段。`（文字前后各一个空行，与后文另起一段） | — |
| DAF-B60 | DOC_OPEN（未闭合围栏）：添加文字描述 → 替换 | 文档末尾补出 ```` 闭合围栏，随后空行与 PROSE；块正文与原文逐字相同；卡片仍可绘制（无错误提示） | — |
| DAF-B61 | DOC_OPEN_NL（未闭合、正文以换行结尾）：添加文字描述 → 替换 | 文档为 `…FLOW\n\n```\n\nPROSE`；闭合块的正文与原文逐字相同；卡片仍可绘制 | — |

### 3.6 状态变化与回归

| 编号 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DAF-B62 | 分屏右侧只读预览里，语法正确的图表还在等待静默 / 尚未绘制时点选（`clickDiagram(..., { drawn: false })`），随后画完 | 选中时工具栏没有「修复语法」；画完后仍没有；全程不出现 | — |
| DAF-B63 | 图表在点选之后才画完并报错（解析放慢 600ms 的页面里先点选） | 点选时没有「修复语法」；报错出现后工具栏出现「修复语法」 | — |
| DAF-B64 | LF 文档，`f.answer` 一次性给出结果；结果卡片画完后 `READY` | 同一份结果源码只解析一次（包一层 `parse` 计数：原图卡片 1 次 + 结果卡片 1 次，没有第 3 次） | — |
| DAF-B65 | 框选文本 | 文本工具栏仍为 输入修改要求 / 润色 / 扩写 / 续写 / 更多 AI 修改；请求 `shape: "text"`；输入框功能列表六项、`aria-label="AI 修改功能"` | — |
| DAF-B66 | 选中表格 | 表格卡片的 AI 行与 `shape: "table"` 不变 | — |
| DAF-B67 | 回归 | 701 的 `tests/browser/markdown-live-diagram-ai.test.ts`（断言旧文案与旧功能名的用例已随本条更新）、章节正文选区 AI 的 `tests/browser/selection-ai.test.ts`（含 `/润色中[\s\S]*已生成 4 字/`）等既有浏览器用例全部通过 | — |

| DAF-B69 | 处理期间在块内、正文末尾之后插入 `"\n  C[丙]"`（先换行），再点「替换」（扩展图表） | 块正文整体变成结果（插入的那一行不残留），围栏与块外内容不变 | — |
| DAF-B70 | 处理期间删掉闭合围栏那一行，再点「替换」（扩展图表、添加文字描述各一次） | 处理框进入冲突态（「正文在处理期间已改动…」），文档不变，块后的文字仍在 | — |
| DAF-B71 | 块在文末且文档末尾没有换行：扩展图表 → 替换 | 正文变为 FLOW3；光标在块外（落在块前的空行）；图表仍是已绘制的卡片，没有展开成源码 + 预览 | 代码评审 M2 后新增 |
| DAF-B72 | 块后紧跟另一段代码块 / 另一张图（中间没有空行）：扩展图表 → 替换 | 正文变为 FLOW3；光标在块外；图表仍是已绘制的卡片；相邻的代码块 / 另一张图不连带展开 | 代码评审 M2 后新增 |

（待用户确认后加入）DAF-B68：换成文字 / 添加文字描述的结果首个非空行是图表类型声明（如 `flowchart LR`）→ 「结果不是一段文字，无法替换」，文档不变。

## 4. 真实 Electron `scripts/verify-diagram-selection-ai.mjs`

在 701 的 DSA-E01–E07 之上（文案断言随本条更新：工具栏五个按钮、输入框九项、无模型禁用），新增：

| 编号 | 操作 | 断言 |
| --- | --- | --- |
| DAF-E01 | 点选第一张图 | 工具栏按钮依次为 按要求修改、扩展图表、精简图表、润色文字、更多图表功能；位置与 701 相同 |
| DAF-E02 | 无模型 | 三个功能按钮与 ⋯ 禁用且提示「请先在 设置 → 模型 中添加模型」；点「按要求修改…」后输入框九项全部禁用；点击不发起请求 |
| DAF-E03 | 打开 ⋯ 并悬停「换图表类型」 | 菜单六项；子菜单十项，「流程图」禁用（`aria-disabled` / `data-disabled`）并标「当前」 |
| DAF-E04 | 输入框 | 引用区「流程图 · 2 个节点 · 1 条连线」；功能列表九项，「按要求修改」选中 |
| DAF-E05 | 插入一张语法错误的图并点选 | 工具栏出现「修复语法」；无 pageerror |
| DAF-E06 | Esc | 输入框 → 工具栏 → 关闭并取消选中（701 行为） |

## 5. 真实模型实测（Q6）

- 环境：隔离数据根（临时目录）、桌面已配置的文本模型；不写入源码、日志与证据；执行前向用户确认**次数与费用**。
- 范围：11 个功能各 N 次，覆盖流程图、时序图、思维导图等类型（每种至少一张）。
- 记录：每次的请求功能、图表类型、是否解析成功、契约判定与原因、节点 / 条目与连线前后变化、耗时、Token 用量与费用；汇总各功能的合格率。
- 结果写入 `docs/702-diagram-ai-functions-verification.md`，脱敏证据放 `docs/702-diagram-ai-functions-evidence/`。浏览器打桩结果不得记为真实通过。
