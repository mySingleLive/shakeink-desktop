import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import sharp from "sharp"
import { saveWorkImage } from "../../desktop/service/image-assets"
import { getDatabaseContext } from "../../desktop/service/context"
import { DirectoryAuthority } from "../../desktop/main/directory-authority"
import { Workspaces } from "../../desktop/service/workspaces"
import { ModelRepository, type ModelDraft } from "../../desktop/main/model-repository"
import { ModelService } from "../../desktop/main/model-service"
import { ModelGateway } from "../../desktop/core/model-authorization"
import { configureModelTransport, localModelFetch } from "../../desktop/service/models"
import { runWithNewTaskDefaults } from "../../desktop/service/task-defaults"
import { prisma } from "../../src/lib/db"
import { PROMPT_TEMPLATES } from "../../prisma/seed-templates"
import { POST } from "../../desktop/handlers/chat/route"

test("DEFAULT-15/16: retained chat handler uses accepted task model and mode, with keyless accepted-default event", async t => {
  const root = await mkdtemp(join(tmpdir(), "xuanxiang-chat-defaults-"))
  const works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  const draft: ModelDraft = { name: "fixture", provider: "custom", protocol: "openai", modelId: "fixture-text", endpoint: "https://fixture.invalid/v1", kind: "TEXT", contextWindow: 128000, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "private-main-fixture" }
  let repo!: ModelRepository; const sent: { messages:{role:string; content:unknown}[]; tools?: { function: { name: string } }[] }[] = []
  let rejectImage = false
  let promptTokens = 8
  const gateway = new ModelGateway({ keyFor: (id, rev) => repo.keyFor(id, rev), fetch: async (_url, init) => {
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + draft.apiKey)
    // 只统计对话请求：本地端点能力探测（/api/show）不带 messages，不属于模型调用（docs/621 C1）。
    const body = JSON.parse(String(init?.body)); if (Array.isArray(body.messages)) sent.push(body)
    if (rejectImage && Array.isArray(body.messages)) return Response.json({ error:"Image input is not supported" }, { status:400 })
    return new Response(`data: ${JSON.stringify({ id: "fixture", created: 1, model: draft.modelId, choices: [{ index: 0, delta: { role: "assistant", content: "受控回复" }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "fixture", created: 1, model: draft.modelId, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: promptTokens, completion_tokens: 3, total_tokens: promptTokens + 3 } })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } })
  } })
  const protection = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() }
  repo = new ModelRepository(join(root, "state.json"), protection, gateway); const service = new ModelService(repo, gateway)
  configureModelTransport(async (method, value) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") return service.resolve(value) as never
    if (method === "model.start") return service.start(value) as never
    if (method === "model.read") return service.read(value) as never
    if (method === "model.cancel") return service.cancel(value) as never
    throw Error("Unexpected transport method")
  })
  const originalFetch = globalThis.fetch; globalThis.fetch = localModelFetch
  const request = (body: object) => POST(new Request("https://local.invalid/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))
  try {
    await works.initialize(); let state = await repo.saveModel(0, draft); const id = state.models[0].id
    state.settings.agent.textModelId = id; state.settings.agent.mode = "plan"; state = await repo.updateSettings(state.revision, state.settings)
    const attachment = await works.runWithGlobal("inbox", async () => {
      const { filename } = await getDatabaseContext().globalAssets!.importChatImage(
        await sharp({create:{width:95,height:60,channels:3,background:"blue"}}).png().toBuffer())
      return { novelId:null, src:"/_desktop/chat-images/"+filename, title:"外部附件", kind:"image" }
    })
    await works.runWithGlobal("inbox", async () => {
      for (const template of PROMPT_TEMPLATES) await prisma.promptTemplate.create({ data: { ...template, version: 1, enabled: true } })
      await t.test("DEFAULT-15: explicitly unselected accepted conversation produces MODEL_NOT_SELECTED without any HTTP", () => runWithNewTaskDefaults(async () => {
        const before = sent.length
        const response = await request({ clientRequestId: randomUUID(), message: "模型明确未选", modelId: null })
        assert.equal(response.status, 200)
        const sse = await response.text()
        assert.equal(sent.length, before)
        assert.match(sse, /MODEL_NOT_SELECTED/)
        const conversation = await prisma.conversation.findUniqueOrThrow({ where: { id: response.headers.get("x-conversation-id")! } })
        assert.equal(conversation.modelId, null)
      }))
      await t.test("DEFAULT-16: omitted new mode adopts frozen plan default and reports actual accepted choices before model output", () => runWithNewTaskDefaults(async () => {
        const before = sent.length
        const response = await request({ clientRequestId: randomUUID(), message: "使用新会话默认模式" })
        const sse = await response.text()
        assert.equal(sent.length, before + 1)
        const tools = sent[before].tools?.map(tool => tool.function.name) ?? []
        assert.ok(tools.includes("proposePlan")); assert.equal(tools.includes("startNovelFromChat"), false)
        const first = sse.split("\n\n").find(part => part.startsWith("data: {"))!
        const event = JSON.parse(first.slice(6))
        assert.equal(event.type, "data-conversation"); assert.equal(event.data.modelId, id); assert.equal(event.data.thinkingEffort, null)
        assert.equal(event.data.defaultsSnapshot.mode, "plan"); assert.equal(event.data.defaultsSnapshot.textModelId, id)
        assert.equal(JSON.stringify(event).includes(draft.apiKey), false)
      }))
      await t.test("684 未关联作品的图片消息仅存本地引用，确认不重复，失败后从已保存附件重试", () => runWithNewTaskDefaults(async () => {
        const before = sent.length
        promptTokens = 16384
        const input = {clientRequestId:randomUUID(),message:"图片",modelId:id,images:[attachment]}
        const result = await request(input)
        assert.equal(result.status,200)
        const stream = await result.text()
        assert.doesNotMatch(stream,/data-chat-error|base64/)
        assert.equal(sent.length,before+1)
        const userImage = JSON.stringify(sent.at(-1)?.messages.findLast(m => m.role === "user"))
        assert.match(userImage,/data:image\/jpeg;base64,/)
        assert.doesNotMatch(userImage,/外部附件|_desktop/)
        const conversationId = result.headers.get("x-conversation-id")!
        const history = await prisma.message.findMany({where:{conversationId}})
        assert.deepEqual(history.find(m => m.role === "USER")?.parts,[{type:"image-reference",image:attachment}])
        assert.doesNotMatch(JSON.stringify(history),/base64|data:image/)
        assert.equal((await request(input)).status,200)
        assert.equal(sent.length,before+1)
        const bad = await request({...input,clientRequestId:randomUUID(),conversationId,
          images:[{...attachment,src:"/_desktop/chat-images/"+randomUUID()+".png"}]})
        assert.equal(bad.status,422)
        assert.equal(sent.length,before+1)
        rejectImage = true
        let turnId: string
        try {
          const rejected = await request({...input,conversationId,clientRequestId:randomUUID()})
          assert.match(await rejected.text(),/CHAT_IMAGE_REJECTED/)
          turnId = rejected.headers.get("x-turn-id")!
        } finally { rejectImage = false }
        const count = sent.length
        const retry = await request({clientRequestId:randomUUID(),conversationId,retryOfTurnId:turnId})
        assert.equal(retry.status,200)
        assert.doesNotMatch(await retry.text(),/data-chat-error/)
        assert.equal(sent.length,count+1)
        assert.match(JSON.stringify(sent.at(-1)?.messages.findLast(m=>m.role==="user")),/data:image\/jpeg;base64,/)
      }))
    })
    await t.test("680 已保存图片只在手动发送的回合进入真实模型出口，历史记录仅存引用，过期图片受理前拒绝", async t => {
      const directory = join(root, "work")
      await mkdir(directory)
      const grants = new DirectoryAuthority()
      const grant = await grants.issue(directory, "create-work", "image-chat-test")
      const work = await works.create(await grants.consume(grant.id, "create-work", "image-chat-test"), {
        title: "对话引用测试", requestId: "image-chat-work",
      })
      await works.runWithGlobal(work.id, () => runWithNewTaskDefaults(async () => {
        promptTokens = 16384
        const initialCount = sent.length
        const { url } = await saveWorkImage(await sharp({create:{width:30,height:40,channels:3,background:"white"}}).png().toBuffer())
        const reference = { novelId:work.novelId, src:url, title:"图片名", kind:"avatar" }
        const input = { clientRequestId:randomUUID(), novelId:work.novelId, message:"看看图片", modelId:id, images:[reference] }
        const response = await request(input)
        assert.equal(response.status,200)
        const sse = await response.text()
        assert.doesNotMatch(sse, /data-chat-error/)
        assert.equal(sent.length, initialCount + 1)
        const user = sent.at(-1)?.messages.findLast(m => m.role === "user")
        assert.match(JSON.stringify(user),/data:image\/jpeg;base64,/)
        assert.doesNotMatch(JSON.stringify(user),/图片名|_desktop/)
        const conversationId = response.headers.get("x-conversation-id")!
        const history = await prisma.message.findMany({ where: { conversationId } })
        assert.deepEqual(history.find(m => m.role === "USER")?.parts, [{type:"image-reference",image:reference}])
        assert.doesNotMatch(JSON.stringify(history) + sse, /data:image|base64/)
        const repeated = await request(input)
        assert.equal(repeated.status,200)
        assert.equal(sent.length, initialCount + 1)
        const next = await request({ clientRequestId:randomUUID(), conversationId, novelId:work.novelId, message:"继续" })
        await next.text()
        assert.equal(sent.length, initialCount + 2)
        assert.doesNotMatch(JSON.stringify(sent.at(-1)),/data:image|_desktop/)
        const missing = await request({ ...input, clientRequestId:randomUUID(), conversationId, images:[{ ...reference, src:url.replace(/[^/]+[.]png$/, randomUUID()+".png") }] })
        assert.equal(missing.status,422)
        assert.equal(sent.length, initialCount + 2)
        await t.test("684 作品对话混发外部附件和头像，发送画幅及次序正确，禁止伪造未关联会话", async () => {
          const count = sent.length
          const wrongScope = await request({conversationId,clientRequestId:randomUUID(),message:"图片",images:[attachment]})
          assert.equal(wrongScope.status,422)
          assert.equal(sent.length,count)
          const mixed = await request({...input,clientRequestId:randomUUID(),conversationId,images:[attachment,reference]})
          assert.equal(mixed.status,200)
          assert.doesNotMatch(await mixed.text(),/data-chat-error/)
          assert.equal(sent.length,count+1)
          const serialized = JSON.stringify(sent.at(-1)?.messages.findLast(m=>m.role==="user"))
          const jpegs = [...serialized.matchAll(/data:image\/jpeg;base64,([^"]+)/g)]
          assert.deepEqual(await Promise.all(jpegs.map(async ([,base64])=>{
            const {width,height} = await sharp(Buffer.from(base64,"base64")).metadata()
            return [width,height]
          })),[[95,60],[30,30]])
        })
        rejectImage = true
        const rejected = await request({ ...input, conversationId, clientRequestId: randomUUID() })
        assert.match(await rejected.text(),/CHAT_IMAGE_REJECTED/)
      }))
    })
  } finally { globalThis.fetch = originalFetch; await service.close(); await works.close(); await rm(root, { recursive: true, force: true }) }
})
