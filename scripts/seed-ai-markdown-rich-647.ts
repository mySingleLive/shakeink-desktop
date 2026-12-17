// docs/647 演示用种子：在隔离根 ~/shakeink-test-roots/ai-markdown-647 里建一条会话，
// 其助手消息含多级标题、表格与 ```mermaid 图表，用于在真实应用里演示对话图表卡片。
// 内容为虚构示例；不写入任何 Key、模型或真实数据。
// Usage: node --import tsx scripts/seed-ai-markdown-rich-647.ts
import { randomUUID } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { Workspaces } from "../desktop/service/workspaces"
import { prisma } from "../src/lib/db"

const TR = join(homedir(), "shakeink-test-roots")
const ROOT = join(TR, "ai-markdown-647")
const USER = "local-author"

const FLOW = ["flowchart LR", "  A[报名] --> B{骨龄合格？}", "  B -->|是| C[测灵根]", "  B -->|否| D[落选]", "  C --> E[入门试炼]"].join("\n")
const MIND = ["mindmap", "  root((青冥界))", "    力量", "      灵根", "      境界", "    势力", "      三大宗门"].join("\n")
const ASSISTANT = [
  "## 青冥界的宗门格局",
  "",
  "青冥界以三大宗门为首，另有若干小宗门依附其间。",
  "",
  "### 三大宗门",
  "",
  "| 宗门 | 驻地 | 擅长 |",
  "| --- | --- | --- |",
  "| 太虚剑宗 | 断云山脉 | 剑修 |",
  "| 万象丹阁 | 临渊城 | 丹药 |",
  "",
  "### 入门流程",
  "",
  "```mermaid",
  FLOW,
  "```",
  "",
  "### 概念总览",
  "",
  "```mermaid",
  MIND,
  "```",
  "",
  "### 语法错误的示例",
  "",
  "```mermaid",
  "flowchart LR",
  "  A --> ",
  "```",
  "",
  "以上是骨架；灵根品类与试炼内容可以再往下补。",
].join("\n")

async function main() {
  await mkdir(ROOT, { recursive: true })
  await writeFile(join(ROOT, "shakeink-app.json"), JSON.stringify({ schemaVersion: 1, app: "ShakeInk", id: randomUUID(), phase: "initializing", inboxReady: false }), { mode: 0o600 })
  const works = new Workspaces(ROOT, resolve("prisma/migrations"))
  await works.initialize()
  const result = await works.run("inbox", async () => {
    const conversation = await prisma.conversation.create({ data: { novelId: null, userId: USER, title: "图表演示会话", modelId: null } })
    await prisma.message.createMany({ data: [
      { id: randomUUID(), conversationId: conversation.id, role: "USER", content: "帮我梳理一下宗门格局和入门流程。" },
      { id: randomUUID(), conversationId: conversation.id, role: "ASSISTANT", content: ASSISTANT },
    ] })
    return { conversationId: conversation.id, title: conversation.title, messages: await prisma.message.count({ where: { conversationId: conversation.id } }) }
  })
  console.log(JSON.stringify({ root: ROOT, ...result }, null, 2))
}

main().catch(error => { console.error(error); process.exit(1) })
