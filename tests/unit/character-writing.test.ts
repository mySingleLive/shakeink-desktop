import assert from "node:assert/strict"
import { test } from "node:test"
import { z } from "zod"
import { runInDatabaseContext } from "../../desktop/service/context"
import { PROMPT_TEMPLATES } from "../../prisma/seed-templates"
import { generateJSON } from "../../src/lib/ai/generate"
import { toolInputIssueHint } from "../../src/lib/ai/tool-input-repair"
import { createAgentTools } from "../../src/lib/ai/tools"
import { callAgent, playwrightCharacterSchema } from "../../src/lib/sop/agents"

const scope = { userId: "local-author", novelId: "character-writing" }
const tools = createAgentTools(scope)
const create = tools.createCharacter.inputSchema as z.ZodObject
const update = tools.updateCharacter.inputSchema as z.ZodObject
const person = { name: "阮梨", roleType: "SUPPORTING" }
const bio = "掌管潮汐表的渡口抄书人，为找回失踪的师父，冒险替船队测绘新水道。"
const personality = `## 抄写员的旧规矩

阮梨会把每张潮汐表**抄两遍**，第三遍才交给值夜人。师父曾因误写一个时辰，眼看着整船货物沉进浅滩。她从小听着这件事长大，怕的从来不是被人责备，而是把别人送到自己看不见的险地。

## 当潮水越过石阶

- 船队要她提前放行。她先算好绕行的时间，再把自己的名字写在担保人一栏，连同测绳一起交给船长。
- 轮到师父的船失联，她却在未测过的水道旁立起旧路标。天亮时，她向值夜人坦白，带着对方去收回路标，重新测量水深。`
const sheet = { ...person, bio, personality }

for (const [label, schema] of [["创作工具", create], ["剧作家", playwrightCharacterSchema]] as const) {
  test(`CW-01 ${label}主配反均须给出单行纯文本简介，按 Unicode 字符数计`, () => {
    for (const roleType of ["PROTAGONIST", "SUPPORTING", "ANTAGONIST"]) {
      const exact = "𠮷".repeat(79) + "。"
      assert.equal(schema.parse({ ...sheet, roleType, bio: exact }).bio, exact)
      for (const invalid of [undefined, "", "  ", exact + "乙", "## 简介", "**冒险者**", "甲\n乙", "甲是船工。“他是谁？”", "Alpha. Beta.", "- 列表", "[链接](https://example.invalid)"]) {
        assert.equal(schema.safeParse({ ...sheet, roleType, bio: invalid }).success, false)
      }
    }
  })

  test(`CW-02 ${label}人物描述应有实质正文、分节和多种 Markdown 表达`, () => {
    assert.equal(schema.parse(sheet).personality, personality)
    for (const invalid of [undefined, "", "善良", "## 身份\n\n**好人**\n\n## 决定\n\n- 离开", bio.repeat(12),
      "~~~md\n" + personality + "\n~~~", "## 空小节\n\n" + personality, personality.replaceAll("**", ""), personality.replaceAll("- ", "")]) {
      assert.equal(schema.safeParse({ ...sheet, personality: invalid }).success, false)
    }
    const table = personality.split("- ")[0] + "|转折|抉择|\n|---|---|\n|失联|独自探路|\n|天明|找人同行|"
    const exact = table + "\n\n" + "潮".repeat(2000 - table.length - 4) + "🧭"
    assert.equal(schema.parse({ ...sheet, personality: exact }).personality, exact)
    assert.equal(schema.safeParse({ ...sheet, personality: exact + "潮" }).success, false)
  })
}

test("CW-03 局部更新只校验传入字段，错误回报可用于纠正", () => {
  const patch = { characterId: "test", expectedVersion: 1 }
  for (const extra of [{ occupation: "船工" }, { bio }, { personality }]) {
    const change = { ...patch, ...extra }
    assert.deepEqual(update.parse(change), change)
  }
  assert.match(toolInputIssueHint(tools, "updateCharacter", { ...patch, bio: "长".repeat(81) })!, /bio.*80/)
  assert.match(toolInputIssueHint(tools, "updateCharacter", { ...patch, personality: "谨慎" })!, /personality.*Markdown/)
  assert.match(toolInputIssueHint(tools, "createCharacter", person)!, /缺少 bio.*缺少 personality/)
})

test("CW-04 工具实际发送的 schema 和两份内置模板明确区分简介与人物描述", () => {
  for (const schema of [create, update]) {
    const spec = z.toJSONSchema(schema, { io: "input", target: "draft-7" })
    const props = spec.properties as Record<string, { description: string }>
    assert.equal(schema.shape.bio.description, props.bio.description)
    assert.equal(schema.shape.personality.description, props.personality.description)
    assert.match(props.bio.description, /一句话.*80/)
    assert.match(props.personality.description, /Markdown.*600.*1200.*2000/)
  }
  for (const key of ["character.assist", "agent.playwright.character"]) {
    const text = PROMPT_TEMPLATES.find(t => t.key === key)!.content
    assert.match(text, /bio.*一句话.*80/)
    assert.match(text, /personality.*Markdown.*600.*1200.*2000/)
  }
})

test("CW-05 沿用旧模板时，剧作家接收具体纠错要求后再交付", async () => {
  const prompts: string[] = []
  const database = { storyWorkflow: { findUnique: async () => null } } as never
  const { data } = await runInDatabaseContext({ workspaceId: "synthetic", database }, () =>
    callAgent("playwright.character", { ...scope, vars: { characters: "旧设定" } }, {
      render: async () => "旧版自定义角色提示，沿用老人物",
      generate: opts => generateJSON(opts, { generateText: async input => {
        assert.ok("prompt" in input)
        prompts.push(input.prompt)
        const result = prompts.length === 1 ? { ...person, bio: "海".repeat(85), personality: "抄书人" } : sheet
        return { text: JSON.stringify(result), promptTokens: 0, completionTokens: 0, cost: 0 }
      } }),
    }))
  assert.equal(prompts.length, 2)
  assert.match(prompts[0], /旧版自定义角色提示/)
  assert.match(prompts[0], /bio.*80/)
  assert.match(prompts[0], /personality.*Markdown/)
  assert.match(prompts[1], /结构校验.*bio.*80.*personality.*Markdown/)
  assert.equal(data.bio, bio)
  assert.equal(data.personality, personality)
})
