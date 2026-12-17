import assert from "node:assert/strict"
import { test } from "node:test"
import { readFileSync } from "node:fs"
import { CHAT_SYSTEM_CURRENT } from "../../src/lib/prompts/chat-system"
import { CHAT_SYSTEM_COMPACT_CURRENT } from "../../src/lib/prompts/chat-system-compact"
import { PROMPT_TEMPLATES } from "../../prisma/seed-templates"
import { estimateTokens } from "../../src/lib/ai/context-budget"
import { createAgentTools } from "../../src/lib/ai/tools"

// 647 单测：AI 回复/设定内容的 Markdown 丰富元素（表达元素）提示词与写工具字段描述。
// 说明：tools 直接构造（先例 tests/unit/creation-context.test.ts:65，不触达数据库）；
// 字段描述从 zod inputSchema.shape 读取（先例 tests/unit/tool-input-repair.test.ts:30-31）。

const coverage = JSON.parse(readFileSync("docs/prompt-library-expansion/coverage.json", "utf8")) as {
  expected: { servicePrompts: number }
}

const DIAGRAM_TYPES = ["flowchart", "sequenceDiagram", "block", "mindmap", "timeline", "stateDiagram", "classDiagram", "erDiagram", "gantt", "pie"]
const MD_NOTE = "（markdown，可用多级标题、表格与 ```mermaid 图表）"
const PLAIN_NOTE = "（纯文本字段，不渲染 Markdown，不要写图表）"

type DescribedTool = {
  description?: string
  inputSchema?: { shape?: Record<string, { description?: string }> }
}

function template(key: string) {
  const found = PROMPT_TEMPLATES.find(row => row.key === key)
  assert.ok(found, `missing template ${key}`)
  return found
}

test("TC-U-08 chat.system contains expression-element section, mermaid constraints and protocol clauses", () => {
  assert.ok(CHAT_SYSTEM_CURRENT.includes("## 三点一、回复与设定内容的表达元素（Markdown）"))
  assert.ok(CHAT_SYSTEM_CURRENT.includes("```mermaid"))
  assert.ok(CHAT_SYSTEM_CURRENT.includes("最多 2 张"))
  assert.ok(CHAT_SYSTEM_CURRENT.includes("一律写成 ```mermaid 围栏，首行声明图种；只用这 10 类："))
  for (const kind of DIAGRAM_TYPES) assert.ok(CHAT_SYSTEM_CURRENT.includes(kind), `diagram type ${kind}`)
  assert.ok(CHAT_SYSTEM_CURRENT.includes("内容本身需要结构时按「三点一」用标题、表格或图表"))
  assert.ok(!CHAT_SYSTEM_CURRENT.includes("不用固定小标题和执行前后重复清单。"), "old sentence replaced")
  // 等级体系的「体系介绍 / 等级规则」现为 Markdown 编辑器（2026-12-17），势力仍是纯文本字段
  assert.ok(CHAT_SYSTEM_CURRENT.includes("等级体系的「体系介绍 / 等级规则」"), "chat.system lists the level-system Markdown fields")
  assert.ok(!CHAT_SYSTEM_CURRENT.includes("等级体系与势力的文本字段不渲染 Markdown"), "chat.system no longer marks level-system fields as plain text")
  assert.ok(CHAT_SYSTEM_CURRENT.includes("势力的文本字段不渲染 Markdown，不要写图表。"), "chat.system keeps faction fields plain text")
  // 协议条款与三点十正文抽卡协议逐字保留
  for (const protocol of ["## 三点十、正文生成（先检查叙事卡，再抽卡）", "drawChapterCandidates", "baseCandidateId", "revertChapterReplacement"]) {
    assert.ok(CHAT_SYSTEM_CURRENT.includes(protocol), `protocol clause ${protocol}`)
  }
})

test("TC-U-08/TC-U-11 seeded chat.system templates match current constants, variables and template count", () => {
  const full = template("chat.system")
  const compact = template("chat.system.compact")
  assert.equal(full.content, CHAT_SYSTEM_CURRENT)
  assert.equal(compact.content, CHAT_SYSTEM_COMPACT_CURRENT)
  assert.deepEqual(full.variables, ["novelContext"])
  assert.deepEqual(compact.variables, ["novelContext"])
  assert.equal(PROMPT_TEMPLATES.length, coverage.expected.servicePrompts)
})

test("TC-U-09 chat.system.compact keeps item 11 rewrite, mermaid syntax, 8 retained clauses and token budget", () => {
  const compact = CHAT_SYSTEM_COMPACT_CURRENT
  assert.ok(compact.includes("11. 回复由作者可理解的意图、必要进展、结论和选择组成；不用固定小标题，不重复罗列清单；内容本身需要结构时可用标题、表格或 ```mermaid 图表（每条回复最多 2 张）。"))
  assert.ok(compact.includes("## 一点五、表达元素"))
  assert.ok(compact.includes("最多 2 张"))
  assert.ok(compact.includes("```mermaid"))
  assert.ok(!compact.includes("\\`\\`\\`"), "template literal escaping must not leak into runtime text")
  // 头部注释列出的 8 项必留条款：逐条映射到正文中的实际子串
  const retainedClauses: { clause: string; snippets: string[] }[] = [
    { clause: "回执为准", snippets: ["必须真实调用对应工具；没有工具成功返回"] },
    { clause: "不得谎称已保存", snippets: ["绝不能写\"已保存/已完成/已入库\"", "候选稿未采用前不得说正文已保存"] },
    { clause: "只做本轮要求", snippets: ["只做作者本轮要求的事，不抢跑"] },
    { clause: "破坏性操作先确认", snippets: ["破坏性操作（整本重建大纲、删除资料、替换已定稿正文）先讲清后果并取得作者同意"] },
    { clause: "作者认可边界", snippets: ["认可与批准只能由作者的真实回答触发", "不得代替作者确认"] },
    { clause: "FINAL 保护", snippets: ["已定稿（FINAL）章节先征得作者同意再动"] },
    { clause: "工具按需加载", snippets: ["先调用 listCreationTools 查看目录，再调用 loadCreationTools"] },
    { clause: "世界线→叙事线→卷章大纲→正文抽卡", snippets: ["先世界线", "后叙事线", "proposeNovelPlanning 提案分卷分章", "checkChapterNarrative 确认本章叙事卡 ready", "drawChapterCandidates 抽卡请作者选稿"] },
  ]
  for (const { clause, snippets } of retainedClauses) {
    for (const snippet of snippets) assert.ok(compact.includes(snippet), `retained clause ${clause}: ${snippet}`)
  }
  assert.ok(estimateTokens(compact) <= 2200, `compact prompt estimate ${estimateTokens(compact)} must stay <= 2200`)
})

test("TC-U-10 playwright world/setting templates describe rich markdown and mermaid constraints", () => {
  const world = template("agent.playwright.world").content
  assert.ok(world.includes("```mermaid"))
  assert.ok(!world.includes("800字以内"), "旧的字数上限已移除")
  for (const keyword of ["统揽全局", "设定总览", "全局小结", "1800~3000", "block", "timeline", "mindmap", "%%{init}%%", "原始 HTML", "外链与图片"]) assert.ok(world.includes(keyword), `world keyword ${keyword}`)
  const setting = template("agent.playwright.setting").content
  assert.ok(setting.includes("```mermaid"))
  assert.ok(setting.includes("最多 2 张"))
  for (const keyword of ["flowchart", "block", "mindmap", "timeline", "%%{init}%%", "原始 HTML", "外链与图片"]) assert.ok(setting.includes(keyword), `setting keyword ${keyword}`)
  // 等级体系的 description / rules 可写 Markdown 与图表；势力仍是纯文本框
  assert.ok(setting.includes('"description": "体系介绍（markdown；'), "setting template marks LEVEL_SYSTEM description as Markdown")
  assert.ok(setting.includes('"rules": "等级规则（markdown；同上）"'), "setting template marks LEVEL_SYSTEM rules as Markdown")
  assert.ok(setting.includes("description / relation 是纯文本框，不渲染 Markdown，不要写图表"), "setting template keeps FACTION plain text")
})

test("TC-U-12 write tool descriptions document markdown fields while plain-text setting fields forbid diagrams", () => {
  const tools = createAgentTools({ userId: "local-author", novelId: "isolated-markdown-prompts" }) as unknown as Record<string, DescribedTool>
  const toolByName = (name: string) => { const found = tools[name]; assert.ok(found, `missing tool ${name}`); return found }
  const fieldDescription = (name: string, field: string) => {
    const value = toolByName(name).inputSchema?.shape?.[field]?.description
    assert.ok(value, `missing description for ${name}.${field}`)
    return value
  }

  assert.equal(fieldDescription("createWorld", "description"), "世界观总览（Markdown，1800~3000 字，起到统揽全局的作用：分节 + 设定总览表 + 2~3 张 ```mermaid 图表 + 全局小结）")
  assert.equal(fieldDescription("updateWorld", "description"), "新的世界观介绍（Markdown 总览：分节 + 设定总览表 + ```mermaid 图表 + 全局小结；小修小补只改对应段落，不要重写整篇）")
  for (const name of ["createWorld", "updateWorld"]) {
    const described = fieldDescription(name, "description")
    assert.ok(described.includes("Markdown"), `${name}.description mentions Markdown`)
    assert.ok(described.includes("```mermaid"), `${name}.description mentions mermaid fence`)
  }

  const settingDescription = toolByName("upsertSetting").description ?? ""
  assert.equal(fieldDescription("upsertSetting", "content"), "设定内容 JSON，结构见工具描述")
  for (const snippet of [
    `- POWER_SYSTEM/MAP/SOCIETY/CULTURE/GEOGRAPHY/WORLD_HISTORY（纯文本）：{ "text": "正文${MD_NOTE}" }`,
    `- CONCEPT：{ "concepts": [{ "term": "术语", "explanation": "解释${MD_NOTE}" }] }`,
    `"style": "文风描述${MD_NOTE}", "referenceCases": "参考案例${MD_NOTE}",`,
    `- GOLD_FINGER：{ "trigger": "触发条件${MD_NOTE}", "ability": "能力${MD_NOTE}", "limitation": "限制${MD_NOTE}" }`,
    `"description": "体系介绍${MD_NOTE}", "rules": "等级规则${MD_NOTE}"`,
    `"name": "势力名", "description": "描述${PLAIN_NOTE}", "relations": "与其他势力关系${PLAIN_NOTE}"`,
  ]) {
    assert.ok(settingDescription.includes(snippet), `upsertSetting description: ${snippet}`)
  }
  assert.ok(settingDescription.includes("结构按类型固定"), "original structure documentation preserved")

  const foreshadowContent = "伏笔内容：谜面/真相/兑现计划（Markdown，可用多级标题、表格与 ```mermaid 图表）"
  const foreshadowNote = "写作备忘（Markdown；不进 AI 上下文）"
  assert.equal(fieldDescription("createForeshadow", "content"), foreshadowContent)
  assert.equal(fieldDescription("createForeshadow", "note"), foreshadowNote)
  assert.equal(fieldDescription("updateForeshadow", "content"), foreshadowContent)
  assert.equal(fieldDescription("updateForeshadow", "note"), foreshadowNote)
  assert.ok(fieldDescription("createForeshadow", "note").includes("不进 AI 上下文"))
  assert.ok(fieldDescription("updateForeshadow", "note").includes("不进 AI 上下文"))
})

test("TC-U-08b: 「例外」条款仍属第三节，顺序在新「三点一」之前", () => {
  assert.ok(CHAT_SYSTEM_CURRENT.indexOf("例外：①") < CHAT_SYSTEM_CURRENT.indexOf("## 三点一"), "例外条款不得被新章节隔开")
})
