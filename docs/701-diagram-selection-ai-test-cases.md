# 701 测试用例：图表选中 AI（整张图表）

日期：2026-12-24。对应方案 `docs/701-diagram-selection-ai-plan.md`（方案审核 `docs/701-diagram-selection-ai-plan-review.md`；本文件按用例审核 `docs/701-diagram-selection-ai-test-cases-review.md` 的 M1–M14 / S1–S16 与第二轮复审的 M-1–M-5 / S-1–S-9 修订）。

## 0. 口径、样本与辅助

- **单元 / 集成**：Node 测试运行器，纯函数与真实服务层（真实 PGlite、真实提示词渲染、脚本化的模型网关，不调用任何供应商）。
- **浏览器**：真实 Chromium + 真实组件 + 真实 Mermaid + 真实 CSS；只有本地 API（`/api/…`）与 Electron 桥是打桩的。属于浏览器模拟证据，不是 Electron 运行。
- **真实 Electron**：`scripts/verify-diagram-selection-ai.mjs`，隔离数据根、真实鼠标。默认没有模型，脚本不引入 HTTP 监听或打桩传输，所以 **AI 请求、流式输出、替换、撤销不在 Electron 里执行**；验证记录里必须写明「替换与撤销在真实目标系统上未验证」，不得把打桩结果记为真实通过。
- 样本全部是合成占位内容，不含真实作品、对话或 Key：

```ts
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"
const FLOW2 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]"
const SEQ = "sequenceDiagram\n  甲->>乙: 问"
const TABLE = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |"
const block = (s: string) => "```mermaid\n" + s + "\n```"
const DOC = "前文一段。\n\n" + block(FLOW) + "\n\n后文一段。"
const DOC2 = "前文一段。\n\n" + block(FLOW) + "\n\n中间一段。\n\n" + block(SEQ) + "\n\n结尾一段。"
const LONG = DOC + "\n\n" + Array.from({ length: 40 }, (_, i) => `第${i + 1}段` + "文字".repeat(40) + "。").join("\n\n")
const AI = { ai: { novelId: "novel-1", kind: "world" } }
const TARGET = { novelId: "novel-1", targetType: "WORLD", targetId: "w1" }
/* Results used by the cases. */
const INVALID = "flowchart LR\n  A[甲 --> B[乙"
const TWO_BLOCKS = block(FLOW) + "\n\n" + block("flowchart LR\n  C[丙] --> D[丁]")
const FENCED2 = block(FLOW2)
const FENCED_SAME = block(FLOW)
```

浏览器用例用 `tests/helpers/markdown-live-fixture.ts` 的 `HARNESS` + `tests/helpers/markdown-live-ai.ts` 的 `AI_PAGE`（SSE 替身 `f.streams` / `f.answer`），bundle 里另挂两样：

```ts
import { diagramLookupCount } from './src/components/editor/live/diagram-range';
import { mermaidImportForTests } from './src/components/editor/live/diagram';
f.lookups = diagramLookupCount; f.mermaidImport = mermaidImportForTests;
```

本页辅助（操作列里 `clickCard` / `clickPanel` / `clickDiagram` / `clickMore` / `settled` / `toasts` / `bodyFrom` / `selected` / `panel` / `drag` / `until` 一律省略首参 `ctx`，`until` 写作 `until(表达式)`；`clickAt(page, …)` / `clickCell(ctx, …)` / `leftovers(ctx)` 按各自签名带参数）：

```ts
/** In-page: the panel is done and its 替换 button is enabled (the pre-check of docs/701 §3.4 has passed). */
const READY = "(()=>{const b=[...document.querySelectorAll('.selection-ai-panel .selection-ai-foot button')].find(b=>b.textContent.trim()==='替换');return !!b&&!b.disabled})()"
/** Real left-button press on the centre of the i-th diagram card (never the 「编辑××」 button). Waits for the drawing
 *  first (the card grows when the SVG arrives), unless `o.drawn === false`. */
const clickDiagram = async (ctx: Ctx, i = 0, preview = false, o: { drawn?: boolean } = {}) => { /* mouse.click on the card's centre */ }
/** Cards that carry the selected class, in document order: "widget" | "preview". */
const selected = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.cm-md-diagram-card.selected')].map(c=>c.closest('.cm-md-diagram').classList.contains('preview')?'preview':'widget')")
/** The single-row AI toolbar `.selection-ai-float.selection-ai-toolbar`: box, and the visible buttons' labels
 *  (aria-label first, else textContent); null when there is none. */
const toolbarBox = (ctx: Ctx) => ctx.ev<{ box: Box; labels: string[] } | null>(/* … */)
/** Open 「更多 AI 修改」 (the menu lists all six functions) and click the item whose text contains `name`. */
const clickMore = async (ctx: Ctx, name: string) => { await ctx.page.getByRole("button", { name: "更多 AI 修改" }).click(); const items = ctx.page.getByRole("menuitem"); await items.first().waitFor(); await items.filter({ hasText: name }).first().click(); await ctx.frames() }
/** The toolbar's pop animation is 120 ms (translateY(-3px) → none): wait for it before measuring. */
const settled = (ctx: Ctx) => until(ctx, "(()=>{const c=document.querySelector('.selection-ai-float.selection-ai-toolbar');return !c||getComputedStyle(c).transform==='none'})()", "toolbar settled")
const toasts = (ctx: Ctx) => ctx.ev<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent).join('|')")
/** Source offset of the line `flowchart LR` in the visible live view. */
const bodyFrom = (ctx: Ctx) => ctx.ev<number>(/* first line that starts with "flowchart LR" */)
/** Mermaid's own leftovers (WB-177): the two assertions the diagram suite already uses. */
const leftovers = (ctx: Ctx) => ctx.ev<[number, number]>(`[document.querySelectorAll('[id^="dlive-mmd-"],[id^="ilive-mmd-"],body > svg[id^="live-mmd-"]').length,
  [...document.body.children].filter(c=>/^(d|i)?live-mmd-|^d?mermaid/.test(c.id)).length]`)
/** setup: Mermaid's parse takes 600 ms. The real loader is kept and its module's default export wrapped in a proxy
 *  (loadMermaid reads `.default`); a bare `import('mermaid')` cannot be resolved in the page's setup script. */
const SLOW = `window.__realLoad=window.f.mermaidImport.load;window.f.mermaidImport.load=()=>window.__realLoad().then(m=>({default:new Proxy(m.default,{get:(t,k)=>k==='parse'?(...a)=>new Promise(r=>setTimeout(()=>r(t.parse(...a)),600)):Reflect.get(t,k)})}))`
const LOAD_FAIL = `window.f.mermaidImport.load=()=>Promise.reject(new Error('chunk load failed'))`
```

「修复前」一列说明实现前的结果：多数是「点不中，用例进不去」或「前置断言即失败」；实现前也成立的子项如实标注。

## 1. 单元

### 1.1 `tests/unit/markdown-live-diagram-range.test.ts`（新）：`diagramBlock`

| 编号 | 输入（`Text.of(lines)`） | 断言 | 修复前 |
| --- | --- | --- | --- |
| DR-U01 | 闭合块：`前文` / ` ```mermaid ` / `flowchart LR` / `  A[甲] --> B[乙]` / ` ``` ` / `后文` | `from`–`to` 是整个围栏块；`bodyFrom = first.to + 1`；`bodyTo = last.from - 1`；`body === FLOW`；`doc.sliceString(bodyFrom, bodyTo) === body`；`closed === true` | 无此模块 |
| DR-U02 | 块在文档开头 / 文档结尾 | `from === 0` 或 `to === doc.length`；`body` 仍只含源码 | — |
| DR-U03 | 未闭合围栏（` ```mermaid ` 到文末） | `closed === false`；`to === doc.length`；`body` = 首行之后到块末的全部 | — |
| DR-U04 | 单行块 ` ```mermaid``` ` | `body === ""`（宿主据此不选中） | — |
| DR-U05 | `~~~mermaid` 围栏；闭合围栏比开围栏长（` ```` `） | `closed === true`；`body` 正确 | — |
| DR-U06 | 闭合行是另一种字符或更短（开 ` ``` ` 配 `~~~`） | `closed === false` | — |
| DR-U07 | 围栏前有 **2 个空格**缩进 | `body` 从首行之后算起，不含首行 | — |
| DR-U08 | 文档里两张图（DOC2） | 两块各自的 `body` 是 FLOW / SEQ，不串 | — |
| DR-U09 | `caretOutside`（应用自身的 Markdown 语言解析）：两侧空行；块前是段落、块后是空行；两侧都是段落；上一行是另一张图；上一行是表格末行；下一行是另一张图；整篇一个块 | 依次：块前；块后；块前；块后；块后；块前；`null` | 无此函数 |
| DR-U10 | `caretUnfolds`：块首；围栏行末；表格首行行首；表格正文行；段落末；段落行首 | 依次：`true`；`true`；`true`；`true`；`false`；`false` | 无此函数 |

### 1.2 `tests/unit/markdown-live-ai.test.ts`：`diagramSource` / `textReplacement` / 请求体

| 编号 | 输入（写死） | 断言 | 修复前 |
| --- | --- | --- | --- |
| WU-98 | `diagramSource` 的十个输入：`FLOW`；`"\n" + FLOW + "\n\n"`；`"   "`；`" ```mermaid\n" + FLOW + "\n``` "`；`" ```\n" + FLOW + "\n``` "`；`"~~~mermaid\n" + FLOW + "\n~~~"`；`" ```mermaid\n" + FLOW + "\n```\n``` "`（闭合后多一行围栏）；`TWO_BLOCKS`；`"这是改好的图：\n" + block(FLOW)`（围栏外带说明）；`" ```mermaid\n``` "`（空围栏对） | 依次：`FLOW`；`FLOW`；`null`；`FLOW`；`FLOW`；`FLOW`；`null`；`null`；`null`；`null` | 无此函数 |
| WU-99 | `textReplacement(task, output, source)`，`task = { action, quote: FLOW, target: { type: "diagram", from: 0, to: FLOW.length } }`：① `{ action: "polish" }`, `FLOW2`, `DOC`；② `{ action: "continue" }`, `FLOW2`, `DOC`；③ `{ action: "polish" }`, `FLOW2`, `DOC.replace(/\n/g, "\r\n")`；④ `{ action: "polish" }`, `TWO_BLOCKS`, `DOC`；⑤ `{ action: "polish" }`, `"   "`, `DOC` | ① `FLOW2`；② `FLOW2`（不是 `FLOW + "\n\n" + FLOW2`）；③ `FLOW2.replace(/\n/g, "\r\n")`；④ `null`；⑤ `null` | 走文本分支：续写被追加、围栏结果被原样写回 |
| WU-100 | `textRequestBody({ kind: "world", shape: "diagram", action: "polish", quote: FLOW, before: "前", after: "后", requirement: "", modelId: "m1", effort: null }, "")` | 通过 `textSelectionRequestSchema`，`shape` 原样为 `"diagram"`。**判别方式：`npm run typecheck`**（实现前 `shape` 的联合类型不含 `diagram`，`tsc` 报错；`npm test` 不做类型检查） | typecheck 报错 |
| WU-101 | 回归 | 文本、格内文字、整表的替换结果不变 | — |

## 2. 集成 `tests/integration/text-selection-ai.test.ts`

| 编号 | 场景 | 断言 | 修复前 |
| --- | --- | --- | --- |
| WI-13 | `shape: "diagram"`，六个动作各一次 | 提示词含 `SHAPE_GUIDES.diagram` 的输出规则与 `DIAGRAM_INSTRUCTIONS` 里该动作的说明；`【选中的原文】` 是图表源码；事件为 queued → text-delta → done；用量动作仍是 `selection.<action>` | `INVALID_SHAPE` 400 |
| WI-14 | `shape: "diagram"` + 续写 | 提示词要求输出完整源码；不出现「约 300–600 字」「只输出接在选区后的新文字」 | — |
| WI-15 | `shape: "diagram"` + 总结 | 提示词同时含模板规则 2 的「总结时用一段话概括」与 `SHAPE_GUIDES.diagram` 的覆盖句，且覆盖句的位置在模板规则之后（`indexOf` 比较） | — |
| WI-16 | 回归 | 未知 shape 仍 `INVALID_SHAPE` 400（WI-03 已有）；text / table / cells 的提示词不含图表规则（WI-12、WI-12b 仍通过） | — |

## 3. 浏览器 `tests/browser/markdown-live-diagram-ai.test.ts`（新）

默认视口 1280×900，编辑器 900×600，`live: AI`。标「前置」的断言在动作之前执行，保证用例在实现前必然失败。带「替换」的用例一律先 `f.answer(...)` → `until(READY)` → `clickPanel("替换")`（预检通过后「替换」才可点）。

### 3.1 选中、请求、结果

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| DSA-B01 | 点选、工具栏外观与位置 | DOC；`clickDiagram(0)`；`settled` | `selected === ["widget"]`；单行工具栏可见，没有 `.selection-ai-card` / `.selection-ai-fmt`；按钮依次为 输入修改要求 / 润色 / 扩写 / 续写 / 更多 AI 修改；工具栏 `top − 卡片 bottom = 8`（±1）；水平居中（±1）；在视口内；8 点 `elementFromPoint`（四角与四边中点各内缩 10px，避开 8px 圆角；写法同 `tests/browser/selection-toolbar-width.test.ts`）全命中工具栏；文档选区为空、光标不在块内 | 单击无反应 |
| DSA-B02 | 润色：请求体与流式显示 | `clickDiagram`；`clickCard("润色")`；`f.answer(FLOW2)`；`until(READY)` | 一条请求，路径 `/api/novels/novel-1/selection-ai`；`{ kind: "world", shape: "diagram", action: "polish", quote: FLOW, modelId: "m1" }`；`before` 以 ` ```mermaid\n ` 结尾、`after` 以 `\n ``` ` 开头，且都是源码子串；处理框出现，流式区显示结果；完成后状态行含「原文 … 字 → … 字」 | 无请求 |
| DSA-B03 | 六种功能与修改要求 | 各自新场景：工具栏 润色 / 扩写 / 续写；`clickMore` 缩写 / 重写 / 总结；输入修改要求 → 写入「把乙改成丙」→ Enter | `action` 依次 polish / expand / continue / shrink / rewrite / summary / polish，全部 `shape: "diagram"`；最后一条带 `requirement: "把乙改成丙"`；输入框引用区含折叠空白后的 `FLOW`（`FLOW.replace(/\s+/g, " ")`） | 无请求 |
| DSA-B04 | 替换、重绘、撤销条 | `clickDiagram`；润色；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("替换")` | 文档 = `前文一段。\n\n` + block(FLOW2) + `\n\n后文一段。`（围栏与前后文不动）；`f.current` 同步；撤销条含「已替换为润色结果」；处理框消失、`selected === []`；没有预览（光标回到块外，图表仍是卡片）；`until` 图表重绘（SVG 文本含「丙」，无 `.cm-md-diagram-error`）；撤销深度 +1；点撤销条「撤销」→ 文档回到 DOC、SVG 不含「丙」 | 点不中 |
| DSA-B05 | 续写写回完整源码 | 续写；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("替换")` | 块正文 === FLOW2（不是 FLOW + FLOW2） | 点不中 |
| DSA-B06 | 续写的「复制结果」 | 续写；`f.answer(FLOW2)`；`f.setValue(DOC.replace("flowchart LR", "flowchart TD"))`（改动落在选中的源码之内；在末尾追加不算改动）；`until` 状态含「选中原文已改动」；`clickPanel("复制结果")` | `f.clipboardWrites.at(-1) === FLOW2`（不是 FLOW + FLOW2） | 点不中 |
| DSA-B07 | 结构不合格：替换禁用 | 润色；`f.answer(TWO_BLOCKS)` | `panel().replace === false`；状态文字含「结果不是一段完整的图表源码，无法替换」；点「替换」文档不变 | 点不中 |
| DSA-B08 | 语法不合格：预检后替换禁用 | 润色；`f.answer(INVALID)` | `until` 状态文字含「结果不是合法的图表源码，无法替换」；`panel().replace === false`；文档 === DOC；没有 `.cm-md-diagram-error`，`toasts === ""`；点「放弃」→ 处理框消失、`selected === []` | 点不中 |
| DSA-B09 | 模型把结果包了一层围栏 | 润色；`f.answer(FENCED2)`；`until(READY)`；`clickPanel("替换")` | 块正文 === FLOW2；`until` 重绘 | 点不中 |
| DSA-B10 | 归一后与原文相同 | 润色；`f.answer(FENCED_SAME)` | 状态文字含「生成结果与原文相同」；`panel().replace === false`；文档不变 | 点不中 |
| DSA-B37 | ⌘Z 撤销 | `clickDiagram`；润色；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("替换")`；`ctx.key("z", ["Meta"])` | 文档回到 DOC；撤销条消失；`until` SVG 不含「丙」 | 点不中 |

### 3.2 取消选中

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| DSA-B11 | 取消选中的各条路径 | 每次先 `clickDiagram(0)`，**前置**：`selected === ["widget"]` 且工具栏在；再做：a. `ctx.key("Escape")`；b. `clickAt(ctx.page, 2)`（点正文）；c. `ctx.key("ArrowRight")`；d. 在卡片上右键；e. `clickDiagram(1)`（DOC2）；f. 点页面 (5,5)；g. 点 `.md-modes [aria-label="代码"]` 再点 `[aria-label="预览"]`；h. 分屏（`defaultMode: "split"`）下点 `.md-live-code` 的中心；i. 含表格的文档里 `clickCell(ctx, 0, 0)` | a、b、d、f–i：`selected === []`、工具栏不在；c：`until` `selected === []`、工具栏不在（按键发布器有 300 ms 防抖）；e：`selected === ["widget"]` 只在第二张，`settled` 后工具栏在第二张下方 8px，随后润色的 `quote === SEQ` | 前置断言即失败 |
| DSA-B12 | 输入框阶段 Esc | `clickDiagram`；`clickCard("输入修改要求")`；Esc；再 Esc | 输入框可见且 `selected === ["widget"]`；第一次 Esc → 输入框消失、工具栏回来、仍选中；第二次 Esc → 工具栏消失、`selected === []` | 点不中 |
| DSA-B13 | 点同一张图等于重新选中 | `clickDiagram`；输入修改要求并写入草稿；再 `clickDiagram(0)` | 输入框消失、工具栏回来；重新打开输入框时草稿为空 | 点不中 |
| DSA-B14 | 编辑器变为只读 | `clickDiagram`（前置：已选中、工具栏在）；`f.setReadOnly(true)`。三遍：工具栏阶段、输入框阶段、处理中 | 工具栏 / 输入框阶段：工具栏与输入框都消失、`selected === []`；处理中：描边消失（只读切换会重建控件）、处理框仍在，`f.answer` 后正常完成 | 前置断言即失败 |
| DSA-B15 | 评论输入框打开时点图表 | `commentsTarget: TARGET`；把鼠标移到第一段上并点 `[data-testid="text-comment-block-add"]`；`until` 出现 `[data-comment-composer]`；`clickDiagram(0)` | `selected === []`、工具栏不在 | 无选中（本来就无），但用例先证明评论输入框确实打开 |
| DSA-B38 | 未选中时点「编辑××」 | 悬停卡片；点 `.cm-md-diagram-edit` | 出现 `.cm-md-diagram.preview`；`selected === []`、工具栏不在 | 实现前也成立（本来就没有选中与工具栏） |
| DSA-B39 | 销毁另一张图不影响当前选中 | DOC2；`clickDiagram(0)`（前置：已选中、工具栏在）；`f.setValue(DOC)`（删掉第二块） | `selected === ["widget"]`、工具栏仍在 | 前置断言即失败 |
| DSA-B40 | 未聚焦、光标在块内时点卡片 | `f.lv().dispatch({ selection: { anchor: bodyFrom + 5 } })` 后 `document.activeElement.blur()`；**前置**：仍是 `.cm-md-diagram:not(.preview)`（不是预览）；`clickDiagram(0)` | `selected === ["widget"]`、工具栏在；光标落在块外（选区位置 < 块首或 > 块末）；卡片没有变成预览 | 前置之后点卡片会变成预览，选不中 |

### 3.3 控件销毁与视图切换

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| DSA-B16 | 打开源码 | `clickDiagram`（前置：已选中、工具栏在）；双击卡片（另一遍：悬停后点 `.cm-md-diagram-edit`）。三遍：工具栏阶段、输入框阶段、处理中 | 工具栏阶段：出现 `.cm-md-diagram.preview`，工具栏消失、`selected === []`；输入框阶段：输入框也消失；处理中：描边消失、处理框仍在，之后 `f.answer` 仍能完成 | 前置断言即失败 |
| DSA-B17 | 块被删掉 / 图表类型变化 | `clickDiagram`（前置同上）；`f.setValue("前文一段。\n\n后文一段。")`，另一遍 `f.setValue(DOC.replace("```mermaid", "```text"))`。各三遍：工具栏、输入框、处理中 | 工具栏 / 输入框阶段：工具栏与输入框消失、`selected === []`；处理中：描边消失、处理框仍在，`f.answer` 后完成 | 前置断言即失败 |
| DSA-B43 | 滚出再滚回：选中仍在 | LONG；`clickDiagram`（前置：`selected === ["widget"]`）；滚到底；`until` 工具栏 `visibility: hidden`；滚回顶部 | 工具栏重新可见、`selected === ["widget"]`；随后润色的 `shape: "diagram"`、`quote === FLOW` | 前置断言即失败 |
| DSA-B44 | 相邻的块不连带展开 | ① 两张图之间没有空行：点第二张；② 图后紧跟表格：点图 | ① `selected === ["widget"]`、工具栏在、没有预览、仍是两张卡片；② `selected === ["widget"]`、没有预览、表格仍是渲染卡片 | 点不中 |
| DSA-B45 | 按键后 300ms 内点卡片 | `clickDiagram`；`ctx.key("Shift")`；立刻再 `clickDiagram(0, false, { drawn: false })`；等 500ms | `selected === ["widget"]`、工具栏仍在（待发的文本发布没有把它关掉） | 点不中 |
| DSA-B18 | 切换视图（输入框 / 处理中） | `clickDiagram`；输入框阶段：点 `.md-modes [aria-label="代码"]`。处理中：润色后点同一按钮，再 `f.answer` | 输入框阶段：输入框消失、`selected === []`；处理中：描边消失、处理框仍在并完成；切回「预览」后图表未选中 | 点不中 |

### 3.4 处理中

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| DSA-B19 | 处理中：别的图、按键、点正文、停止、继续、放弃 | DOC2；`clickDiagram(0)`（前置：已选中）；润色（不回答）；`clickDiagram(1)`；`ctx.key("ArrowRight")`；`clickAt(ctx.page, 2)`；`clickPanel("停止")`；`clickPanel("继续")`；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("放弃")` | 停止之前始终：工具栏不在、`selected === ["widget"]`（只有第一张）；停止与继续之后仍如此；完成后仍选中；放弃后：`selected === []`、处理框消失 | 前置断言即失败 |

### 3.5 各种编辑器与文档

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| DSA-B20 | 预览控件（光标在块内） | 双击卡片打开源码（光标落在块内第一条源码行末）；`clickDiagram(0, true)`；润色；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("替换")` | `selected === ["preview"]`、工具栏出现；`quote === FLOW`；替换后块正文为新源码，图表回到卡片（没有预览，光标在块外） | 点不中 |
| DSA-B21 | 与文字选区不并存 | `drag` 选中「前文一段」；`clickDiagram`；润色 | 文字卡片消失；编辑器选区为空；单行工具栏；`shape: "diagram"` | 点不中 |
| DSA-B22 | CRLF 文档 | value = DOC 的 CRLF 版；润色；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("替换")` | `quote` 带 `\r\n`；替换后 `f.current` 的块正文用 `\r\n`，围栏行不变 | 点不中 |
| DSA-B23 | 分屏 | `defaultMode: "split"`；点右侧图表；润色；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("替换")`；点撤销条「撤销」 | 工具栏出现；`f.monaco().getModel().getValue()` 的块正文为新源码；`until` 右侧图表重绘；撤销后 Monaco 的值回到原文 | 点不中 |
| DSA-B24 | 只读编辑器（带正向对照） | 同一文档两遍：可写（对照）与 `readOnly: true`；各 `clickDiagram`、双击 | 可写：选中、工具栏在、双击打开源码；只读：无 `selected`、无工具栏、双击不打开源码 | 只读一遍在实现前也成立，对照一遍失败 |
| DSA-B25 | 未启用 `live.ai`（带正向对照） | 同一文档两遍：`live: AI`（对照）与 `live: {}`；各 `clickDiagram`、双击 | 对照：选中、工具栏在；`live: {}`：无 `selected`、无工具栏，双击仍打开源码 | `live: {}` 一遍在实现前也成立，对照一遍失败 |
| DSA-B26 | 选中后文档被外部改动 | ① `clickDiagram`（前置：已选中、工具栏在）；`f.setValue` 在图前插入一段文字；润色。② `clickDiagram`（前置同上）；`f.setValue(DOC.replace(FLOW, FLOW2))`；润色 | ① 工具栏仍在、卡片仍 `selected`；`quote` 是当前正文 FLOW，`before` 含新插入的文字；`toasts === ""`。② 工具栏仍在、卡片仍 `selected`（源码变了，`updateDOM` 复用同一个卡片并重绘）；`quote === FLOW2`；`toasts === ""` | 前置断言即失败 |
| DSA-B27 | 围栏变体与空块 | 未闭合围栏、缩进 **2 个空格**的围栏、`~~~` 围栏各点选后润色；空块（` ```mermaid\n ``` `）点选 | 三种围栏：工具栏出现，`quote` 是各自的正文；空块：无工具栏、`selected === []` | 空块子项在实现前也成立，其余点不中 |
| DSA-B28 | 整篇文档只有一个块 | value = block(FLOW)：`clickDiagram`；再 `clickDiagram(0, true)`；润色。value = block(FLOW) + `"\n"`：`clickDiagram`；润色 | 无末尾换行：第一次出现 `.cm-md-diagram.preview`，无工具栏、`selected === []`；点预览卡片后 `selected === ["preview"]`、工具栏出现、`quote === FLOW`。有末尾换行：直接 `selected === ["widget"]`、`quote === FLOW` | 点不中 |
| DSA-B29 | 有评论目标时也没有「添加评论」 | `commentsTarget: TARGET` + `live: AI`；`clickDiagram` | 工具栏没有「添加评论」，其余五个按钮齐全 | 点不中 |
| DSA-B30 | 主题切换保留选中 | `clickDiagram`（前置：已选中）；`f.setTheme("ink")`；等 `document.documentElement` 有 `ink` 类；`until` 画布按新主题重绘（SVG 仍在） | `selected === ["widget"]`、工具栏仍在 | 前置断言即失败 |
| DSA-B42 | 选中样式（宣纸与玄墨） | 两遍：默认宣纸；`f.setTheme("ink")` 并等 `ink` 类；各 `clickDiagram`（DOC2） | 选中卡片的计算样式：`outline-style: solid`、`outline-width: 2px`、`box-shadow: none`；`border-top-color` 等于 `var(--primary)` 的计算值（用一个临时元素量出）；另一张未选中的卡片边框色与之不同 | 无 `selected` 类 |

### 3.6 预检与校验细节

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| DSA-B31 | 「正在检查结果…」 | `setup: SLOW`；`clickDiagram`；润色；`f.answer(FLOW2)` | `until` 状态文字含「正在检查结果…」且 `panel().replace === false`；随后 `until(READY)`，状态不再含该文字 | 点不中 |
| DSA-B32 | 结论作废 | `clickDiagram`；润色；`f.answer(INVALID)`；`until` 状态含「不是合法的图表源码」；`clickPanel("重试")`；`f.answer(FLOW2)` | 重试后 `until(READY)`，状态不含「不是合法的图表源码」 | 点不中 |
| DSA-B33 | Mermaid 加载失败时放行 | `setup: LOAD_FAIL`；`clickDiagram`（卡片显示「图表组件加载失败」）；润色；`f.answer(FLOW2)`；`until(READY)`；`clickPanel("替换")` | 状态不含「不是合法的图表源码」；替换后块正文 === FLOW2 | 点不中 |
| DSA-B34 | 校验失败不留临时节点 | 同 DSA-B08 到状态含「不是合法的图表源码」 | `leftovers(ctx)` 为 `[0, 0]` | 前置（状态文字）在实现前不出现 |
| DSA-B35 | `snapshot` 缓存 | `clickDiagram`；记 `n0 = f.lookups()`；触发 3 次 `resize` 并等帧；再 `f.setValue` 插入一段文字并等帧 | 3 次 `resize` 后 `f.lookups() === n0`；`setValue` 后 `f.lookups() === n0 + 1`（一次 `setValue` 只产生一次文档对象变化） | 前置断言即失败（无选中） |
| DSA-B41 | 卡片画完后工具栏跟随 | `setup: SLOW`；`clickDiagram(0, false, { drawn: false })`（卡片还在「正在绘制…」）；工具栏出现；`until` 画布出现 `svg`；`settled`；前置（撑高后复测）：`卡片 bottom + 8 + 34 <= innerHeight − 8` | 工具栏在；`until` `top − 卡片 bottom = 8`（±1） | 点不中 |

### 3.7 位置

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| DSA-B36 | 位置随窗口与滚动 | ① `setup` 把 `#app` 固定在视口底部，`harness({ width: 900, height: 300 })`，value = LONG 末尾的图；`clickDiagram`；`settled`。② value = LONG；`clickDiagram`；`f.lv().scrollDOM.scrollTop = f.lv().scrollDOM.scrollHeight` | ①（前置：`卡片 bottom + 8 + 34 > innerHeight − 8` 且 `卡片 top − 8 − 34 >= 8`）：工具栏翻到卡片上方（`bottom ≤ 卡片 top`）且在视口内。② 工具栏仍在 DOM，`getComputedStyle(toolbar).visibility === "hidden"` | 点不中 |

### 3.8 未覆盖的已知限制

- **`snapshot` 回退**（`diagramBlockAt` 返回 `null` 或抛错时保留最近一次有效快照）：无法稳定构造——把选中的控件 DOM 从文档里移除后，CodeMirror 在下一次更新时会重建它；语法树未覆盖的位置在真实文档里也没有出现。实现按方案 §3.3 写（`try/catch` + 保留上次快照），但没有用例。
- **评论输入框在图表选中时打开**：现有界面没有入口（段落评论钮在选区卡片打开时隐藏，图表不显示「添加评论」）。层的关闭条件照常生效，但没有用例。

## 4. 真实 Electron `scripts/verify-diagram-selection-ai.mjs`

窗口 1440×940，隔离数据根（临时目录，结束后删除），真实鼠标，证据写到 `docs/701-diagram-selection-ai-evidence/<label>/`（`report.json` + PNG）。

| 编号 | 场景 | 断言 | 修复前 |
| --- | --- | --- | --- |
| DSA-E01 | 点选与描边 | 点击图表后卡片有 `selected` 类，描边 2px、边框变主题色；截图 | 无描边、无工具栏 |
| DSA-E02 | 工具栏内容与位置 | 单行工具栏五个按钮（没有 添加评论）；`settled` 后 `top − 卡片 bottom = 8`（±1）；在窗口内 | 无工具栏 |
| DSA-E03 | 无模型 | 润色 / 扩写 / 续写 三个按钮 `disabled`，`title` 为「请先在 设置 → 模型 中添加模型」；「输入修改要求」仍可点开，其内功能按钮禁用；点击不发请求 | 无工具栏 |
| DSA-E04 | Esc | 工具栏消失、描边消失 | 实现前也成立（本来就没有工具栏与描边） |
| DSA-E05 | 双击 | 源码 + 实时预览出现，工具栏消失 | 实现前也成立 |
| DSA-E06 | 另一张图 | 选中切换到第二张，工具栏在第二张下方 | 无选中 |
| DSA-E07 | 切换视图 | 切到代码视图后工具栏消失、描边消失 | 实现前也成立 |

Electron 用例不覆盖：AI 请求、流式输出、替换、撤销。

## 5. 回归清单

- 单元：`markdown-live-ai`、`selection-ai`、`markdown-live-packaging`、`markdown-live-formats`、`markdown-live-table`、`markdown-live-commands`。
- 集成：`text-selection-ai`、`selection-ai-service`。
- 浏览器：`markdown-live-diagram`、`markdown-live-ai`、`markdown-live-table`、`markdown-live-comments`、`markdown-live-format`、`markdown-live-typing`、`markdown-live-keys`、`markdown-live-panels`、`markdown-live-split`、`markdown-live-chrome`、`selection-toolbar-width`、`selection-ai`、`foreshadow-grow`、`ai-markdown-rich-chat-diagram`。
- 全量：`npm run typecheck`（WU-100 的判别方式）、`npm test`、`tests/browser` 全量与既有基线对比。
