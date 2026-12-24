import test from "node:test"
import assert from "node:assert/strict"
import { Text } from "@codemirror/state"

// docs/702 test cases §1 (DA-U01–DA-U57): the shared pure module of the diagram AI functions.
import { DIAGRAM_KINDS as KINDS_FROM_TEXT, kindName } from "../../src/components/editor/live/diagram-text"
import {
  DIAGRAM_AI_FUNCTIONS, DIAGRAM_KINDS, diagramBlockRange, diagramContract, diagramFunction, diagramGuide, diagramInstruction,
  diagramKindKey, diagramKindName, diagramMetrics, diagramProse, diagramSummary, diagramUsage,
} from "../../src/lib/diagram-ai"
import { isSelectionAiAction, stepPick, type AnySelectionAiAction } from "../../src/lib/selection-ai"
import { textSelectionRequestSchema } from "../../src/lib/selection-ai-request"
import { diagramWrite, textReplacement, type ReplacementTask } from "../../src/components/content/selection-ai/text-replacement"
import { textRequestBody } from "../../src/components/content/selection-ai/use-selection-ai"
import { mermaidBlockEndingAt } from "../../src/components/editor/live/diagram-range"

/* §0 samples */
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"
const FLOW3 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]"
const FLOW4 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]\n  C --> D[丁]"
const FLOW_SAME = "flowchart LR\n  A[甲] --> B[丙]"
const FLOW3_SAME = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丁]"
const FLOW_LINKS_UP = "flowchart LR\n  A[甲] --> B[乙]\n  C[丙]\n  D[丁]"
const FLOW_LINKS_DOWN = "flowchart LR\n  A[甲] --> B[乙]\n  A --> C[丙]"
const SEQ = "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 问\n  乙-->>甲: 答"
const SEQ_ALT = "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 问\n  alt 成功\n    乙-->>甲: 答\n  else 失败\n    乙-->>甲: 错\n  end\n  Note over 甲,乙: 完"
const MIND = "mindmap\n  root((中心))\n    分支一\n    分支二"
const MIND_FRONT = "---\ntitle: t\n---\nmindmap\n root((中心))\n 分支一"
const STATE = "stateDiagram-v2\n  direction LR\n  state X {\n    [*] --> S1\n  }\n  X --> Y"
const DIRECTIVES = "flowchart LR\n  classDef hot fill:#f00\n  class A,B hot\n  style A stroke:#333\n  linkStyle 0 stroke:#f66\n  click A callback\n  subgraph X\n    A --> B\n  end"
const NODE_NAMES = "flowchart LR\n  title[标题] --> style[样式]\n  style --> end2[结束]\n  class[类别] --> B\n  and[并且] --> C"
const CLASS = "classDiagram\n  class A {\n    +int x\n  }\n  A <|-- B\n  A *-- C\n  A o-- D\n  A ..> E\n  A ..|> F\n  A -- G\n  A -- 文本 -- H"
const ER = "erDiagram\n  A ||--o{ B : has\n  B }o--|| C : has\n  C }|..|{ D : has\n  D ||..o{ E : has"
const MOCK_ORIGINAL = "flowchart LR\n  需求[需求] --> 方案[方案]\n  方案 --> 实现\n  实现 --> 交付\n  需求 --> 风险\n  风险 --> 预案"
const MOCK_EXPANDED = "flowchart LR\n  需求[需求] --> 方案[方案]\n  方案 --> 评审\n  评审 --> 实现\n  实现 --> 交付\n  需求 --> 风险\n  风险 --> 预案\n  预案 --> 演练"
const SEQ_EMPTY = "sequenceDiagram"
const PROSE = "示例结果：甲先到乙，乙再把结果交回甲。"
const PROSE2 = PROSE + "\n\n" + PROSE
const PROSE_FENCED = "```mermaid\n" + FLOW + "\n```"
const block = (s: string) => "```mermaid\n" + s + "\n```"
const DOC = "前文一段。\n\n" + block(FLOW) + "\n\n后文一段。"
const DOC_TIGHT = "前文一段。\n\n" + block(FLOW) + "\n后文一段。"
const DOC_OPEN = "前文一段。\n\n```mermaid\n" + FLOW
const DOC_OPEN_NL = "前文一段。\n\n```mermaid\n" + FLOW + "\n"
const DOC_CRLF = DOC.replace(/\n/g, "\r\n")
const CRLF_FLOW = FLOW.replace(/\n/g, "\r\n")
/** The source between a ```mermaid fence line and its closing fence line, line breaks included. */
const bodyIn = (source: string) => source.slice(source.indexOf("```mermaid\n") + "```mermaid\n".length, source.lastIndexOf("\n```"))

const rangeOf = (source: string, body: string) => ({ start: source.indexOf(body), end: source.indexOf(body) + body.length })
const task = (action: AnySelectionAiAction, quote = FLOW): ReplacementTask => ({ action, quote, target: { type: "diagram", from: 0, to: quote.length } })
const apply = (source: string, w: { start: number; end: number; text: string }) => source.slice(0, w.start) + w.text + source.slice(w.end)
const bodyOf = (source: string) => /```mermaid\r?\n([\s\S]*?)\r?\n```/.exec(source)?.[1] ?? null

/* ---------- §1.1 类型识别 ---------- */

test("DA-U01: 十种类型的首行 → key 与中文名", () => {
  const cases = [["flowchart LR", "flowchart", "流程图"], ["graph TD", "flowchart", "流程图"], ["sequenceDiagram", "sequence", "时序图"], ["block", "block", "线框图"],
    ["block-beta", "block", "线框图"], ["mindmap", "mindmap", "思维导图"], ["timeline", "timeline", "时间线"], ["stateDiagram", "state", "状态图"],
    ["stateDiagram-v2", "state", "状态图"], ["classDiagram", "class", "类图"], ["erDiagram", "er", "关系图"], ["gantt", "gantt", "甘特图"], ["pie", "pie", "饼图"]] as const
  for (const [head, key, name] of cases) {
    assert.equal(diagramKindKey(head + "\n  A"), key, head)
    assert.equal(diagramKindName(key), name, head)
  }
  assert.equal(DIAGRAM_KINDS.length, 10)
})

test("DA-U02: 注释行、空行、frontmatter、CRLF 不影响类型识别", () => {
  assert.equal(diagramKindKey("%% 注释\n\n  sequenceDiagram\n  甲->>乙: 问"), "sequence")
  assert.equal(diagramKindKey("---\ntitle: t\n---\nmindmap\n root((中心))"), "mindmap")
  assert.equal(diagramKindKey(SEQ.replace(/\n/g, "\r\n")), "sequence")
  assert.equal(diagramKindKey("  pie title 占比\n  \"甲\" : 1"), "pie")
})

test("DA-U03: textmate flowchart：diagramKindKey 无条件视为流程图，kindName 仍要求能修好", () => {
  const good = 'textmate flowchart LR\n  A["甲"] --> B["乙"]', bad = "textmate flowchart LR\n  A[甲] --> B[乙"
  assert.equal(diagramKindKey(good), "flowchart")
  assert.equal(diagramKindKey(bad), "flowchart")
  assert.equal(kindName(good), "流程图")
  assert.equal(kindName(bad), "图表")
  assert.equal(kindName(FLOW), "流程图")
})

test("DA-U04: 未知类型、空源码、只有注释 → null / 「图表」", () => {
  for (const src of ["journey\n  title 旅程", "", "   ", "%% 只有注释"]) assert.equal(diagramKindKey(src), null, JSON.stringify(src))
  assert.equal(diagramKindName(null), "图表")
  assert.equal(diagramKindName("nope"), "图表")
})

test("DA-U05: diagram-text 再导出的 DIAGRAM_KINDS 就是 lib/diagram-ai 的那一份", () => {
  assert.equal(KINDS_FROM_TEXT, DIAGRAM_KINDS)
  assert.equal(KINDS_FROM_TEXT.length, 10)
})

/* ---------- §1.2 功能表、指令、输出规则 ---------- */

test("DA-U06: 11 项功能表：key、名称、菜单与输入框说明", () => {
  assert.deepEqual(DIAGRAM_AI_FUNCTIONS.map(f => f.key), ["ask", "expand", "shrink", "polish", "continue", "rewrite", "summary", "fix", "retype", "totext", "describe"])
  assert.deepEqual(DIAGRAM_AI_FUNCTIONS.map(f => f.name), ["按要求修改", "扩展图表", "精简图表", "润色文字", "续画", "换一种画法", "总结为简图", "修复语法", "换图表类型", "换成文字", "添加文字描述"])
  const by = Object.fromEntries(DIAGRAM_AI_FUNCTIONS.map(f => [f.key, f]))
  assert.equal(by.ask.boxDesc, "按上面写下的要求修改整张图")
  assert.equal(by.expand.boxDesc, "补充节点或连线，结构与含义不变")
  assert.equal(by.shrink.boxDesc, "合并或删去次要节点，保留主干")
  assert.equal(by.polish.boxDesc, "只优化节点与连线文字，结构不变")
  assert.equal(by.continue.desc, "接着已有内容补后续节点或分支")
  assert.equal(by.continue.boxDesc, by.continue.desc)
  assert.equal(by.rewrite.desc, "保留关系与要点，换布局方向或组织方式")
  assert.equal(by.summary.desc, "只保留最核心的节点与关系")
  assert.equal(by.retype.desc, "改画成另一种图表")
  assert.equal(by.totext.desc, "把图表转成文字描述")
  assert.equal(by.totext.boxDesc, "把图表转成文字描述，替换整段图表")
  assert.equal(by.describe.desc, "保留图表，在下方加一段说明")
  assert.equal(by.describe.boxDesc, "保留图表，在图表下方另起一段说明")
  assert.equal(diagramFunction("totext"), by.totext)
})

test("DA-U07: 入口、结果类型、whenBroken、needsType", () => {
  const keys = (pick: (f: (typeof DIAGRAM_AI_FUNCTIONS)[number]) => boolean) => DIAGRAM_AI_FUNCTIONS.filter(pick).map(f => f.key)
  assert.deepEqual(keys(f => f.toolbar), ["ask", "expand", "shrink", "polish", "fix"])
  assert.deepEqual(keys(f => f.menu), ["continue", "rewrite", "summary", "retype", "totext", "describe"])
  assert.deepEqual(keys(f => f.box), ["ask", "expand", "shrink", "polish", "continue", "rewrite", "summary", "totext", "describe"])
  assert.deepEqual(keys(f => f.result === "text"), ["totext", "describe"])
  assert.deepEqual(keys(f => !!f.whenBroken), ["fix"])
  assert.deepEqual(keys(f => !!f.needsType), ["retype"])
})

test("DA-U08: 六个复用键的指令与 docs/701 的 DIAGRAM_INSTRUCTIONS 逐字相同", () => {
  const six = {
    polish: "只优化节点、连线与说明文字的措辞，使其更准确、易读；节点数量、连线关系与图表结构不变",
    expand: "在不改变原有结构与含义的前提下，补充 2–4 个节点或连线，把图中表达的内容展开得更具体",
    shrink: "精简图表：合并或删去次要节点与连线，保留主干关系，文字更短",
    continue: "承接图表已有的内容，在末尾续写 1–3 个新节点或连线，风格与已有节点一致；输出包含原有全部内容与新增内容的完整 Mermaid 源码",
    rewrite: "保留图表要表达的关系与要点，换一种布局方向或组织方式重新绘制",
    summary: "把图表概括成一张更简单的图：只保留最核心的节点与关系，输出 Mermaid 源码",
  } as const
  for (const [key, text] of Object.entries(six)) assert.equal(diagramInstruction(key as keyof typeof six), text, key)
})

test("DA-U09: ask / fix / totext / describe 的指令", () => {
  assert.equal(diagramInstruction("ask"), "按作者在【作者的修改要求】里写下的要求修改整张图")
  assert.equal(diagramInstruction("fix"), "这段 Mermaid 源码无法解析。把它改成能解析的 Mermaid 源码：只修正语法错误，尽量保留原有的节点、连线与文字，不要增删内容")
  assert.ok(diagramInstruction("totext").includes("写成文字描述"))
  assert.ok(diagramInstruction("describe").includes("写一段说明文字"))
  assert.equal(diagramInstruction("ask").includes("没有写要求时"), false)
})

test("DA-U10: retype 的指令带所选类型名", () => {
  const seq = diagramInstruction("retype", "sequence"), pie = diagramInstruction("retype", "pie")
  assert.ok(seq.includes("时序图") && !seq.includes("饼图"))
  assert.ok(pie.includes("饼图") && !pie.includes("时序图"))
})

test("DA-U11: 图表源码类的输出规则沿用 docs/701，fix / retype 各有追加", () => {
  const base = "7. 选中的是一段 Mermaid 图表源码（不含代码围栏）。只输出修改后的完整 Mermaid 源码，保留原有的开头指令与注释，图表类型与方向不变，节点与连线文字沿用原文语言；不要输出 ``` 代码围栏、解释或任何图表以外的文字。本条优先于上面第 2 条的「总结时用一段话概括」和第 5 条的「输出仍是合法的 Markdown」：总结也要输出图表源码，不要输出散文。"
  for (const key of ["ask", "expand", "shrink", "polish", "continue", "rewrite", "summary"] as const) assert.equal(diagramGuide(key), base, key)
  assert.ok(diagramGuide("fix").startsWith(base) && diagramGuide("fix").includes("能解析"))
  assert.ok(diagramGuide("retype", "sequence").startsWith(base) && diagramGuide("retype", "sequence").includes("时序图"))
})

test("DA-U12: 文字类的输出规则要求只输出文字，并覆盖模板规则", () => {
  for (const key of ["totext", "describe"] as const) {
    const g = diagramGuide(key)
    assert.ok(g.includes("只输出文字本身") && g.includes("不要输出图表源码、代码围栏"), key)
    assert.equal(g.includes("只输出修改后的完整 Mermaid 源码"), false, key)
  }
  assert.ok(diagramGuide("totext").includes("本条优先于上面第 2 条与第 5 条"))
  assert.ok(diagramGuide("describe").includes("本条优先于上面第 1 条、第 2 条与第 5 条"))
})

test("DA-U13: 用量记录名", () => {
  for (const key of ["polish", "expand", "shrink", "continue", "rewrite", "summary"] as const) assert.equal(diagramUsage(key), "selection." + key)
  for (const key of ["ask", "fix", "retype", "totext", "describe"] as const) assert.equal(diagramUsage(key), "selection.diagram-" + key)
})

test("DA-U14: stepPick：默认六个键不变；九项 keys 内循环；未命中回到 keys[0]", () => {
  assert.equal(stepPick("polish", 1), "expand")
  assert.equal(stepPick("polish", -1), "summary")
  assert.equal(stepPick("summary", 1), "polish")
  const box = ["ask", "expand", "shrink", "polish", "continue", "rewrite", "summary", "totext", "describe"] as const
  assert.equal(stepPick("ask", 1, box), "expand")
  assert.equal(stepPick("ask", -1, box), "describe")
  assert.equal(stepPick("describe", 1, box), "ask")
  assert.equal(stepPick("fix", 1, box), "ask")
  assert.equal(stepPick("nope" as never, 1), "polish")
})

test("DA-U15: isSelectionAiAction 仍只认六个文本键", () => {
  for (const key of ["polish", "expand", "shrink", "continue", "rewrite", "summary"]) assert.equal(isSelectionAiAction(key), true, key)
  for (const key of ["ask", "fix", "retype", "totext", "describe", "nope"]) assert.equal(isSelectionAiAction(key), false, key)
})

/* ---------- §1.3 度量 ---------- */

const M = (count: number, links: number, unit: "节点" | "条目" = "节点") => ({ count, links, unit })

test("DA-U16: 样本度量", () => {
  assert.deepEqual(diagramMetrics(FLOW), M(2, 1))
  assert.deepEqual(diagramMetrics(FLOW3), M(3, 2))
  assert.deepEqual(diagramMetrics(FLOW4), M(4, 3))
  assert.deepEqual(diagramMetrics(FLOW_SAME), M(2, 1))
  assert.deepEqual(diagramMetrics(FLOW3_SAME), M(3, 2))
  assert.deepEqual(diagramMetrics(FLOW_LINKS_UP), M(4, 1))
  assert.deepEqual(diagramMetrics(FLOW_LINKS_DOWN), M(3, 2))
  assert.deepEqual(diagramMetrics(SEQ), M(4, 2, "条目"))
  assert.deepEqual(diagramMetrics(MIND), M(3, 0, "条目"))
})

test("DA-U17: 设计稿示例：6 节点 5 连线 → 8 节点 7 连线（标识是中文）", () => {
  assert.deepEqual(diagramMetrics(MOCK_ORIGINAL), M(6, 5))
  assert.deepEqual(diagramMetrics(MOCK_EXPANDED), M(8, 7))
})

test("DA-U18: frontmatter 的两个 --- 行既不算条目也不算连线；类型声明只跳第一行", () => {
  assert.deepEqual(diagramMetrics(MIND_FRONT), M(2, 0, "条目"))
  assert.deepEqual(diagramMetrics("flowchart LR\n  flowchart[流程图] --> B"), M(2, 1))
  assert.deepEqual(diagramMetrics("textmate flowchart LR\n  A[甲] --> B[乙]"), M(2, 1), "textmate 流程图：首行是类型声明，按节点计")
})

test("DA-U19: 结构行不计（alt / else / end / state X { / } / subgraph / direction）", () => {
  assert.deepEqual(diagramMetrics(SEQ_ALT), M(6, 3, "条目"))
  assert.deepEqual(diagramMetrics(STATE), M(2, 2, "条目"))
  assert.deepEqual(diagramMetrics(DIRECTIVES), M(2, 1))
})

test("DA-U20: 指令行精确匹配；类图的 class 声明与成员是内容、单独的 } 不计", () => {
  const directives = ["classDef hot fill:#f00", "class A,B hot", "style A stroke:#333", "linkStyle 0 stroke:#f66", "click A callback", "title 占比", "columns 3", "dateFormat YYYY-MM-DD", "autonumber", "%%{init: {'theme':'base'}}%%", "direction LR"]
  for (const line of directives) assert.deepEqual(diagramMetrics("flowchart LR\n  " + line), M(0, 0), line)
  assert.deepEqual(diagramMetrics(CLASS), M(9, 7, "条目"))
})

test("DA-U21: 名字像指令的节点仍是内容", () => {
  assert.deepEqual(diagramMetrics(NODE_NAMES), M(7, 4))
})

test("DA-U22: 各类箭头各计一条（关系图的 || / }| / |{ 不被当成边标签剥掉）", () => {
  const one = (head: string, line: string) => assert.equal(diagramMetrics(head + "\n  " + line).links, 1, line)
  for (const line of ["A --- B", "B -.-> C", "C ==> D", "D <--> E", "E o--o F", "F x--x G", "G --o H", "H --x I", "I ~~ J", "J ----> K", "K <==> L", "L <-.-> M"]) one("flowchart LR", line)
  for (const line of ["甲->>乙: a", "甲-->>乙: b", "甲->乙: c", "甲-x乙: d", "甲--x乙: e", "甲-)乙: f", "甲--)乙: g"]) one("sequenceDiagram", line)
  for (const line of ["A <|-- B", "A *-- C", "A o-- D", "A ..> E", "A ..|> F", "A -- G", "A -- 文本 -- H"]) one("classDiagram", line)
  for (const line of ["A ||--o{ B : has", "B }o--|| C : has", "C }|..|{ D : has", "D ||..o{ E : has"]) one("erDiagram", line)
  one("stateDiagram-v2", "[*] --> S1")
})

test("DA-U23: 链式、带标签、多点、-- 关系", () => {
  assert.equal(diagramMetrics("flowchart LR\n  A --> B --> C\n  D -->|是| E\n  F & G --> H & I\n  J -- x --> K").links, 6)
  assert.deepEqual(diagramMetrics("flowchart LR\n  F & G --> H & I"), M(4, 1))
})

test("DA-U24: 标签、边标签、消息文本里的箭头不计", () => {
  assert.equal(diagramMetrics("flowchart LR\n  A[输入->输出] --> B\n  B --> C[\"戊 --> 己\"]\n  C -->|是 -> 否| D").links, 3)
  assert.deepEqual(diagramMetrics("sequenceDiagram\n  甲->>乙: 问 -> 答"), M(1, 1, "条目"))
})

test("DA-U25: CRLF 与 LF 结果相同", () => {
  for (const src of [FLOW3, SEQ, SEQ_ALT, CLASS, ER, MOCK_ORIGINAL]) assert.deepEqual(diagramMetrics(src.replace(/\n/g, "\r\n")), diagramMetrics(src), src.slice(0, 20))
})

test("DA-U26: 图表摘要", () => {
  assert.equal(diagramSummary(FLOW), "流程图 · 2 个节点 · 1 条连线")
  assert.equal(diagramSummary(SEQ), "时序图 · 4 个条目 · 2 条连线")
  assert.equal(diagramSummary("journey\n  title 旅程\n  买票: 5"), "图表 · 1 个条目 · 0 条连线")
})

test("DA-U27: 极端输入不回溯", () => {
  for (const src of ["flowchart LR\n  " + "-".repeat(20000), "flowchart LR\n  " + "|".repeat(20000), "flowchart LR\n  " + ">".repeat(20000), "flowchart LR\n  " + "-- a ".repeat(4000), "flowchart LR\n  " + "A -- 文本 -- ".repeat(2000)]) {
    const t0 = performance.now()
    diagramMetrics(src)
    assert.ok(performance.now() - t0 < 200, src.slice(0, 30))
  }
})

/* ---------- §1.4 功能契约 ---------- */

test("DA-U28: expand 达标", () => {
  assert.deepEqual(diagramContract("expand", FLOW, FLOW3), { ok: true, statusReason: null, verdict: "已扩展", before: M(2, 1), after: M(3, 2) })
})

test("DA-U29: expand 未检测到新增", () => {
  const c = diagramContract("expand", FLOW, FLOW_SAME)
  assert.equal(c.ok, false); assert.equal(c.statusReason, "结果没有扩展图表，无法替换"); assert.equal(c.verdict, "未检测到新增")
})

test("DA-U30: expand 原有连线减少了", () => {
  const c = diagramContract("expand", FLOW3, FLOW_LINKS_UP)
  assert.equal(c.ok, false); assert.equal(c.statusReason, "结果没有扩展图表，无法替换"); assert.equal(c.verdict, "原有连线减少了")
  assert.deepEqual([c.before, c.after], [M(3, 2), M(4, 1)])
})

test("DA-U31: continue", () => {
  assert.equal(diagramContract("continue", FLOW, FLOW3).verdict, "已续画")
  const c = diagramContract("continue", FLOW, FLOW_SAME)
  assert.equal(c.statusReason, "结果没有续画内容，无法替换"); assert.equal(c.verdict, "未检测到新增")
})

test("DA-U32: shrink", () => {
  assert.equal(diagramContract("shrink", FLOW3, FLOW).verdict, "已精简")
  const c = diagramContract("shrink", FLOW3, FLOW3_SAME)
  assert.equal(c.ok, false); assert.equal(c.statusReason, "结果没有精简图表，无法替换"); assert.equal(c.verdict, "未检测到精简")
})

test("DA-U33: shrink 连线增加了", () => {
  const c = diagramContract("shrink", FLOW_LINKS_UP, FLOW_LINKS_DOWN)
  assert.equal(c.statusReason, "结果没有精简图表，无法替换"); assert.equal(c.verdict, "连线增加了")
})

test("DA-U34: summary", () => {
  assert.equal(diagramContract("summary", FLOW3, FLOW).verdict, "已简化")
  const c = diagramContract("summary", FLOW3, FLOW3_SAME)
  assert.equal(c.statusReason, "结果没有简化图表，无法替换"); assert.equal(c.verdict, "未检测到精简")
  const d = diagramContract("summary", FLOW_LINKS_UP, FLOW_LINKS_DOWN)
  assert.equal(d.statusReason, "结果没有简化图表，无法替换"); assert.equal(d.verdict, "连线增加了")
})

test("DA-U35: ask / polish / rewrite / fix 无附加条件", () => {
  for (const [key, verdict] of [["ask", "已按要求修改"], ["polish", "已润色"], ["rewrite", "已重画"], ["fix", "已修复"]] as const) {
    const c = diagramContract(key, FLOW, FLOW_SAME)
    assert.equal(c.ok, true, key); assert.equal(c.statusReason, null, key); assert.equal(c.verdict, verdict, key)
  }
})

test("DA-U36: retype 达标", () => {
  const c = diagramContract("retype", FLOW, SEQ, "sequence")
  assert.equal(c.ok, true); assert.equal(c.verdict, "已换成时序图")
})

test("DA-U37: retype 类型不符", () => {
  const c = diagramContract("retype", FLOW, FLOW3, "sequence")
  assert.equal(c.ok, false); assert.equal(c.statusReason, "结果不是所选的时序图，无法替换"); assert.equal(c.verdict, c.statusReason)
})

test("DA-U38: retype 没有任何条目", () => {
  const c = diagramContract("retype", FLOW, SEQ_EMPTY, "sequence")
  assert.equal(c.ok, false); assert.equal(c.statusReason, "结果里没有任何条目，无法替换"); assert.equal(c.verdict, c.statusReason)
})

/* ---------- §1.5 文字结果、块范围、写回、请求 ---------- */

test("DA-U39: diagramProse", () => {
  assert.equal(diagramProse("  文字  "), "文字")
  assert.equal(diagramProse("甲\r\n乙"), "甲\r\n乙")
  for (const bad of ["", "   ", PROSE_FENCED, "文字\n```mermaid\n" + FLOW + "\n```", "~~~\n" + FLOW + "\n~~~"]) assert.equal(diagramProse(bad), null, JSON.stringify(bad.slice(0, 20)))
  assert.equal(diagramProse("用 ``` 分隔的三反引号"), "用 ``` 分隔的三反引号")
})

test("DA-U40: diagramBlockRange：闭合块", () => {
  const { start, end } = rangeOf(DOC, FLOW)
  const b = diagramBlockRange(DOC, start, end)
  assert.ok(b)
  assert.deepEqual(b, { from: DOC.indexOf("```mermaid"), to: DOC.lastIndexOf("```") + 3, bodyFrom: start, bodyTo: end, closed: true, fence: "```" })
  assert.equal(DOC.slice(b.from, b.to), block(FLOW))
})

test("DA-U41: 块在文首 / 文末 / 文档只有一个块", () => {
  for (const src of [block(FLOW) + "\n\n后文一段。", "前文一段。\n\n" + block(FLOW), block(FLOW)]) {
    const { start, end } = rangeOf(src, FLOW), b = diagramBlockRange(src, start, end)
    assert.ok(b, src)
    assert.equal(src.slice(b.from, b.to), block(FLOW), src)
    assert.equal(b.closed, true)
    assert.equal(b.bodyFrom, start); assert.equal(b.bodyTo, end)
  }
})

test("DA-U42: 未闭合围栏（跟踪范围到文末）", () => {
  for (const src of [DOC_OPEN, DOC_OPEN_NL]) {
    const { start } = rangeOf(src, FLOW), b = diagramBlockRange(src, start, src.length)
    assert.ok(b)
    assert.equal(b.closed, false); assert.equal(b.to, src.length); assert.equal(b.bodyTo, src.length); assert.equal(b.from, src.indexOf("```mermaid"))
  }
})

test("DA-U43: ~~~ 围栏、缩进围栏、CRLF", () => {
  const tilde = "前文\n\n~~~mermaid\n" + FLOW + "\n~~~~\n\n后文", { start: s1, end: e1 } = rangeOf(tilde, FLOW)
  const b1 = diagramBlockRange(tilde, s1, e1)
  assert.ok(b1); assert.equal(b1.fence, "~~~"); assert.equal(b1.closed, true); assert.equal(tilde.slice(b1.from, b1.to), "~~~mermaid\n" + FLOW + "\n~~~~")
  const indented = "前文\n\n   ```mermaid\n" + FLOW + "\n   ```\n\n后文", { start: s2, end: e2 } = rangeOf(indented, FLOW)
  const b2 = diagramBlockRange(indented, s2, e2)
  assert.ok(b2); assert.equal(b2.closed, true); assert.equal(indented.slice(b2.from, b2.to), "   ```mermaid\n" + FLOW + "\n   ```")
  const { start: s3, end: e3 } = rangeOf(DOC_CRLF, CRLF_FLOW), b3 = diagramBlockRange(DOC_CRLF, s3, e3)
  assert.ok(b3); assert.equal(b3.closed, true); assert.equal(DOC_CRLF.slice(b3.from, b3.to), block(FLOW).replace(/\n/g, "\r\n"))
})

test("DA-U44: 闭合行是另一种字符或更短 → 未闭合（跟踪范围到文末）；范围不到文末 → null", () => {
  for (const src of ["前文\n\n```mermaid\n" + FLOW + "\n~~~\n\n后文", "前文\n\n~~~~mermaid\n" + FLOW + "\n```\n\n后文"]) {
    // An unclosed block's source runs to the end of the document, and that is what the editor tracks.
    const { start } = rangeOf(src, FLOW), b = diagramBlockRange(src, start, src.length)
    assert.ok(b, src); assert.equal(b.closed, false); assert.equal(b.to, src.length)
    // The same text with a range that stops before the document end (the closing fence changed while the task ran).
    const { start: s2, end: e2 } = rangeOf(src, FLOW)
    assert.equal(diagramBlockRange(src, s2, e2), null, src)
  }
})

test("DA-U45: 开头行不是 mermaid 围栏 / 正文不在围栏行之后 → null", () => {
  const js = "```js\n" + FLOW + "\n```", { start: s1, end: e1 } = rangeOf(js, FLOW)
  assert.equal(diagramBlockRange(js, s1, e1), null)
  const inline = "```mermaid " + FLOW + "\n```"
  assert.equal(diagramBlockRange(inline, inline.indexOf(FLOW), inline.length), null)
})

test("DA-U46: textReplacement 的文字类分支；图表源码类不变", () => {
  assert.equal(textReplacement(task("totext"), PROSE, DOC), PROSE)
  assert.equal(textReplacement(task("describe"), "  " + PROSE + "  ", DOC), PROSE)
  assert.equal(textReplacement(task("totext"), "", DOC), null)
  assert.equal(textReplacement(task("describe"), PROSE_FENCED, DOC), null)
  assert.equal(textReplacement(task("expand"), FLOW3, DOC), FLOW3)
  assert.equal(textReplacement(task("retype"), block(FLOW3), DOC), FLOW3)
  assert.equal(textReplacement(task("fix"), "   ", DOC), null)
  assert.equal(textReplacement(task("fix"), "不是图表", DOC), "不是图表", "结构检查只管围栏，语法由 Mermaid 预检")
  assert.equal(textReplacement(task("totext"), PROSE2, DOC_CRLF), PROSE2.replace(/\n/g, "\r\n"))
})

test("DA-U47: diagramWrite 图表源码类覆盖当前块的全部正文", () => {
  const { start, end } = rangeOf(DOC, FLOW)
  assert.deepEqual(diagramWrite(task("expand"), FLOW3, DOC, { start, end }), { start, end, text: FLOW3 })
  assert.equal(diagramWrite(task("expand"), "", DOC, { start, end }), null)
})

test("DA-U48: diagramWrite totext 替换整段（含围栏），文字按文档换行符", () => {
  const { start, end } = rangeOf(DOC, FLOW), b = diagramBlockRange(DOC, start, end)!
  assert.deepEqual(diagramWrite(task("totext"), PROSE, DOC, { start, end }), { start: b.from, end: b.to, text: PROSE })
  const crlf = rangeOf(DOC_CRLF, CRLF_FLOW)
  assert.equal(diagramWrite(task("totext"), PROSE2, DOC_CRLF, crlf)?.text, PROSE2.replace(/\n/g, "\r\n"))
  assert.equal(diagramWrite(task("totext"), PROSE_FENCED, DOC, { start, end }), null)
})

test("DA-U49: diagramWrite describe 插在块末", () => {
  const { start, end } = rangeOf(DOC, FLOW), b = diagramBlockRange(DOC, start, end)!
  assert.deepEqual(diagramWrite(task("describe"), PROSE, DOC, { start, end }), { start: b.to, end: b.to, text: "\n\n" + PROSE })
  assert.equal(apply(DOC, diagramWrite(task("describe"), PROSE, DOC, { start, end })!), "前文一段。\n\n" + block(FLOW) + "\n\n" + PROSE + "\n\n后文一段。")
})

test("DA-U50: describe 块后紧跟段落 → 文字后补一个空行", () => {
  const { start, end } = rangeOf(DOC_TIGHT, FLOW)
  const w = diagramWrite(task("describe"), PROSE, DOC_TIGHT, { start, end })!
  assert.equal(w.text, "\n\n" + PROSE + "\n")
  assert.equal(apply(DOC_TIGHT, w), "前文一段。\n\n" + block(FLOW) + "\n\n" + PROSE + "\n\n后文一段。")
})

test("DA-U51: describe 未闭合围栏（正文不以换行结尾）→ 先补闭合围栏，正文逐字不变", () => {
  const { start } = rangeOf(DOC_OPEN, FLOW)
  const w = diagramWrite(task("describe"), PROSE, DOC_OPEN, { start, end: DOC_OPEN.length })!
  assert.deepEqual(w, { start: DOC_OPEN.length, end: DOC_OPEN.length, text: "\n```\n\n" + PROSE })
  const out = apply(DOC_OPEN, w)
  assert.equal(out, "前文一段。\n\n```mermaid\n" + FLOW + "\n```\n\n" + PROSE)
  assert.equal(bodyIn(out), FLOW)
})

test("DA-U52: describe 未闭合围栏（正文以换行结尾）→ 同样先补换行与闭合围栏，正文逐字不变", () => {
  const { start } = rangeOf(DOC_OPEN_NL, FLOW)
  const w = diagramWrite(task("describe"), PROSE, DOC_OPEN_NL, { start, end: DOC_OPEN_NL.length })!
  assert.deepEqual(w, { start: DOC_OPEN_NL.length, end: DOC_OPEN_NL.length, text: "\n```\n\n" + PROSE })
  const out = apply(DOC_OPEN_NL, w)
  assert.equal(out, "前文一段。\n\n```mermaid\n" + FLOW + "\n\n```\n\n" + PROSE)
  assert.equal(bodyIn(out), FLOW + "\n")
  assert.equal(bodyIn(out), DOC_OPEN_NL.slice(DOC_OPEN_NL.indexOf(FLOW)))
})

test("DA-U53: describe CRLF", () => {
  const crlf = rangeOf(DOC_CRLF, CRLF_FLOW)
  assert.equal(diagramWrite(task("describe"), PROSE, DOC_CRLF, crlf)?.text, "\r\n\r\n" + PROSE)
  const open = DOC_OPEN.replace(/\n/g, "\r\n"), { start } = rangeOf(open, CRLF_FLOW)
  assert.equal(diagramWrite(task("describe"), PROSE, open, { start, end: open.length })?.text, "\r\n```\r\n\r\n" + PROSE)
})

test("DA-U54: 范围已不在 mermaid 围栏块里 → 三种写回都是 null", () => {
  const js = "前文\n\n```js\n" + FLOW + "\n```\n\n后文", r = rangeOf(js, FLOW)
  for (const key of ["expand", "totext", "describe"] as const) assert.equal(diagramWrite(task(key), key === "expand" ? FLOW3 : PROSE, js, r), null, key)
})

test("DA-U55: mermaidBlockEndingAt（行扫描兜底）", () => {
  const lines = DOC.split("\n"), doc = Text.of(lines), close = doc.line(lines.findIndex(l => l === "```" ) + 1)
  const at = (n: number) => mermaidBlockEndingAt(doc, n)
  assert.deepEqual(at(close.from), { from: doc.line(3).from, to: close.to })
  assert.deepEqual(at(close.to), { from: doc.line(3).from, to: close.to })
  assert.equal(at(doc.line(4).from), null, "not a closing fence line")
  assert.equal(at(doc.line(1).from), null)
  const tilde = Text.of(["前文", "", "~~~mermaid", "flowchart LR", "  A --> B", "~~~~", "后文"])
  assert.deepEqual(mermaidBlockEndingAt(tilde, tilde.line(6).from), { from: tilde.line(3).from, to: tilde.line(6).to })
  const js = Text.of(["```js", "const a = 1", "```"])
  assert.equal(mermaidBlockEndingAt(js, js.line(3).from), null, "the opening fence is not mermaid")
  const indented = Text.of(["  ```mermaid", "flowchart LR", "  ```"])
  assert.deepEqual(mermaidBlockEndingAt(indented, indented.line(3).from), { from: indented.line(1).from, to: indented.line(3).to })
})

test("DA-U56: textRequestBody 过 zod schema；diagramType 只在有值时出现", () => {
  const base = { kind: "world", shape: "diagram" as const, quote: FLOW, before: "前", after: "后", requirement: "", modelId: "m1", effort: null }
  const totext = textRequestBody({ ...base, action: "totext" }, ""), retype = textRequestBody({ ...base, action: "retype", diagramType: "sequence" }, ""), ask = textRequestBody({ ...base, action: "ask", requirement: "把乙改成丙" }, "")
  for (const body of [totext, retype, ask]) assert.equal(textSelectionRequestSchema.safeParse(body).success, true, JSON.stringify(body))
  assert.equal("diagramType" in totext, false)
  assert.equal("diagramType" in ask, false)
  assert.equal((retype as { diagramType?: string }).diagramType, "sequence")
  assert.equal(textSelectionRequestSchema.safeParse({ ...base, action: "bogus" }).success, false)
  assert.equal(textSelectionRequestSchema.safeParse({ ...base, action: "retype", diagramType: "x".repeat(21) }).success, false)
  assert.deepEqual(textRequestBody({ kind: "prose", shape: "text", action: "continue", quote: "原文", before: "", after: "", requirement: "更紧凑", modelId: "m1", effort: "high" }, "已生成"),
    { kind: "prose", shape: "text", action: "continue", quote: "原文", before: "", after: "", requirement: "更紧凑", modelId: "m1", thinkingEffort: "high", continuation: "已生成" })
})

test("DA-U58: diagramBlockRange：范围之后找不到闭合围栏，且范围不到文末 → null", () => {
  // The closing fence was removed while the task ran (the tracked source is intact, the document goes on): nothing is written.
  for (const src of ["前文\n\n```mermaid\n" + FLOW + "\n后文一段。", "前文\n\n```mermaid\n" + FLOW + "```后文一段。"]) {
    const { start, end } = rangeOf(src, FLOW)
    assert.equal(diagramBlockRange(src, start, end), null, src)
  }
  // The same text with the range that reaches the end of the document is an unclosed block.
  const open = "前文\n\n```mermaid\n" + FLOW + "\n后文一段。", { start } = rangeOf(open, FLOW)
  assert.equal(diagramBlockRange(open, start, open.length)?.closed, false)
})

test("DA-U57: diagramBlockRange：正文末尾与闭合围栏之间多出一行", () => {
  const src = "前文\n\n```mermaid\n" + FLOW + "\n  C[丙]\n```\n\n后文", { start, end } = rangeOf(src, FLOW)
  const b = diagramBlockRange(src, start, end)
  assert.ok(b)
  assert.equal(b.closed, true)
  assert.equal(b.bodyTo, src.indexOf("  C[丙]") + "  C[丙]".length)
  assert.equal(b.to, src.lastIndexOf("```") + 3)
  assert.equal(src.slice(b.bodyFrom, b.bodyTo), FLOW + "\n  C[丙]")
})
