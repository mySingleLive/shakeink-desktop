import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { z } from "zod"
import { ModelGateway } from "../../desktop/core/model-authorization"
import { POST as assist } from "../../desktop/handlers/novels/[id]/characters/assist/route"
import { DirectoryAuthority } from "../../desktop/main/directory-authority"
import { ModelRepository, type ModelDraft } from "../../desktop/main/model-repository"
import { ModelService } from "../../desktop/main/model-service"
import { configureModelTransport } from "../../desktop/service/models"
import { runWithNewTaskDefaults } from "../../desktop/service/task-defaults"
import { Workspaces } from "../../desktop/service/workspaces"
import { createAgentTools } from "../../src/lib/ai/tools"
import { prisma } from "../../src/lib/db"
import { summonPlaywright } from "../../src/lib/sop/runner"

const first = {
  name: "方桐", roleType: "PROTAGONIST", bio: "替人修琴的木匠，追查一架无声旧琴失窃的真相。",
  personality: `## 修补与隐瞒

每回接下修琴的活，他都先摸一遍琴身的裂痕，听主人说清前因后果，才取出漆刀。他不肯替人**掩盖旧伤**，却在弟弟摔裂师父的琴时，偷偷用一层新漆盖住了缝隙。

## 旧琴的去向

- 琴被盗后，他日夜待在作坊里削木头，好让徒弟以为他急着赶工，自己则借着刨花落地的声音辨认门外的脚步。
- 弟弟拒绝交代去向，他第一次把师父留下的账本交给徒弟。那页被涂去的收据连着两人的秘密。`,
}
const revision = { ...first, bio: "为替弟弟解围，修琴师决定公开账本。", personality: first.personality + "\n\n> 别把琴送回去了，把账本拿来。" }

// Use a scripted provider response, real generation/validation, and an isolated local work.
test("CW-06 角色辅助草稿纠正、剧作家同名修订及局部更新，重开后逐项核对", async t => {
  const root = await mkdtemp(join(tmpdir(), "character-writing-"))
  const manager = () => new Workspaces(join(root, "data"), join(process.cwd(), "prisma/migrations"))
  let works = manager()
  const judge = { score: 90, comments: [] }
  const answers: unknown[] = [{ ...first, bio: "旧".repeat(81) }, first, first, judge, revision, judge]
  const prompts: string[] = []
  const efforts: unknown[] = []
  const requests: { url: string; model: string }[] = []
  let repository!: ModelRepository
  const gateway = new ModelGateway({ keyFor: (id, rev) => repository.keyFor(id, rev), fetch: async (url, init) => {
    const { messages, model, reasoning_effort } = JSON.parse(String(init?.body))
    requests.push({ url: String(url), model })
    if (String(url).endsWith("/api/show")) return new Response(null, { status: 404 })
    prompts.push(messages.at(-1).content)
    efforts.push(reasoning_effort)
    const content = JSON.stringify(answers.shift())
    const chunks = [
      { id: "test", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] },
      { id: "test", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } },
    ]
    return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } })
  } })
  repository = new ModelRepository(join(root, "state.json"), {
    isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => b.toString(),
  }, gateway)
  const service = new ModelService(repository, gateway)
  configureModelTransport(async (method, input) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") return service.resolve(input) as never
    if (method === "model.start") return service.start(input) as never
    if (method === "model.read") return service.read(input) as never
    if (method === "model.cancel") return service.cancel(input) as never
    if (method === "model.assert") return service.assertAuthorization(input) as never
    throw Error("unexpected transport")
  })
  try {
    await works.initialize()
    const fixture: ModelDraft = { name: "fixture", provider: "deepseek", protocol: "openai", modelId: "fixture", endpoint: "https://fixture.invalid/v1", kind: "TEXT", contextWindow: 128000, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "fixture-only" }
    const state = await repository.saveModel(0, fixture)
    state.settings.agent.textModelId = state.settings.agent.reviewModelId = state.models[0].id
    await repository.updateSettings(state.revision, state.settings)
    const dir = join(root, "work")
    await mkdir(dir)
    const authority = new DirectoryAuthority()
    const grant = await authority.issue(dir, "create-work", "fixture")
    const work = await works.create(await authority.consume(grant.id, "create-work", "fixture"), { title: "合成作品", requestId: "character-writing" })
    const scope = { userId: "local-author", novelId: work.novelId }
    const changedBio = "琴坊匠人因一页收据陷入兄弟间的两难。"
    await works.runWithGlobal(work.id, () => runWithNewTaskDefaults(async () => {
      const response = await assist(new Request("https://local.invalid", { method: "POST", body: JSON.stringify({ roleType: first.roleType }) }), { params: Promise.resolve({ id: work.novelId }) })
      assert.equal(response.status, 200)
      assert.deepEqual(JSON.parse((await response.json()).text), first)
      assert.match(prompts[1], /结构校验.*bio.*80/)
      assert.equal(await prisma.character.count(), 0)
      for (const sheet of [first, revision]) {
        const result = await summonPlaywright({ ...scope, kind: "character", name: sheet.name, brief: "设计修琴师" })
        assert.equal(result.converged, true)
        const rows = await prisma.character.findMany()
        assert.equal(rows.length, 1)
        assert.equal(rows[0].bio, sheet.bio)
        assert.equal(rows[0].personality, sheet.personality)
      }
      assert.equal(answers.length, 0)
      await t.test("同步关系标签只调用确认的文本模型，缺省、无效、图像、配置变化、禁用或已删除时均不回退", async () => {
        const selected = { ...fixture, name: "labels", modelId: "fixture-labels", endpoint: "https://labels.invalid/v1" }
        const added = await repository.saveModel((await repository.read()).revision, selected)
        const { id, authRevision } = added.models.find(model => model.modelId === selected.modelId)!
        const withImage = await repository.saveModel(added.revision, { ...fixture, name: "image", modelId: "fixture-image", kind: "IMAGE" })
        const image = withImage.models.find(model => model.kind === "IMAGE")!
        const entries = [
          { source: "阿川", target: "白叔", description: "拜入白叔门下学习木工。" },
          { source: "白叔", target: "阿川", description: "传授阿川木工手艺。" },
        ]
        const nameRequest = (modelId: string | undefined, authRevision?: number, rows = entries) => assist(new Request("https://local.invalid", {
          method: "POST", body: JSON.stringify({ kind: "relationshipLabels", modelId, authRevision, entries: rows }),
        }), { params: Promise.resolve({ id: work.novelId }) })
        const before = requests.length
        assert.equal((await nameRequest(id)).status, 400)
        assert.equal((await nameRequest(undefined, authRevision)).status, 400)
        assert.equal((await nameRequest(selected.modelId, authRevision)).status, 400)
        assert.equal((await nameRequest(id, authRevision, [])).status, 400)
        assert.equal((await nameRequest(image.id, image.authRevision)).status, 503)
        assert.equal((await nameRequest(id, authRevision + 1)).status, 503)
        assert.equal(requests.length, before)
        const named = { labels: [{ id: 2, relation: "师父" }, { id: 1, relation: "徒弟" }] }
        answers.push(named)
        const names = await nameRequest(id, authRevision)
        assert.equal(names.status, 200)
        assert.deepEqual(await names.json(), named)
        assert.deepEqual(requests.slice(before), [{ url: selected.endpoint + "/chat/completions", model: selected.modelId }])
        assert.match(prompts.at(-1)!, /拜入白叔门下/)
        assert.match(prompts.at(-1)!, /记录方/)
        assert.ok(!prompts.at(-1)!.includes(revision.bio))
        const replacement = { ...selected, id, provider: "custom", endpoint: "https://changed.invalid/v1", modelId: "fixture-local", apiKey: "" }
        const changed = await repository.saveModel(withImage.revision, replacement)
        assert.notEqual(changed.models.find(model => model.id === id)!.authRevision, authRevision)
        assert.equal((await nameRequest(id, authRevision)).status, 503)
        assert.equal(requests.length, before + 1, "配置变化后不允许向新端点发送运行时探测请求或生成请求")
        const disabled = await repository.saveModel(changed.revision, { ...replacement, enabled: false })
        assert.equal((await nameRequest(id, disabled.models.find(model => model.id === id)!.authRevision)).status, 503)
        await repository.removeModel(disabled.revision, id)
        assert.equal((await nameRequest(id, authRevision)).status, 503)
        assert.equal(requests.length, before + 1)
        assert.equal((await repository.read()).settings.agent.textModelId, state.models[0].id)
      })
      const role = await prisma.character.findFirstOrThrow()
      await t.test("675 按作品和方向查证、按明确模型与档位生成，局部错误隔离，无证据不连线", async t => {
        t.after(async () => {
          await prisma.volume.deleteMany({ where: { novelId: work.novelId, index: 2 } })
          await prisma.character.deleteMany({ where: { novelId: work.novelId, id: { not: role.id } } })
        })
        const selected = { ...fixture, name: "关系", modelId: "fixture-sync", thinkingLevels: ["high"] }
        const added = await repository.saveModel((await repository.read()).revision, selected)
        const { id: modelId, authRevision } = added.models.find(model => model.modelId === selected.modelId)!
        const make = (name: string, bio = "") => prisma.character.create({
          data: { novelId: work.novelId, name, roleType: "SUPPORTING", bio, age: "", occupation: "", personality: "",
            appearance: "", clothing: "", habits: "", catchphrase: "", growthArc: "", relationships: [], extra: {} },
          select: { id: true, name: true },
        })
        const line = "方桐和顾雨从对手变为盟友，一同守城。"
        const bio = "收方桐为徒，传授他琴艺。"
        const ally = await make("顾雨"), mentor = await make("黄师父", bio), observer = await make("叶西")
        const newLink = await make("周见")
        const newSource = "周见是方桐的线人，常给他送信。"
        const volume = await prisma.volume.create({ data: { novelId: work.novelId, title: "琴", summary: "", index: 2 } })
        await prisma.chapter.create({ data: { volumeId: volume.id, title: "联手", index: 1, outline: "",
          content: "无关文字不要外发。方桐在路边，叶西忽然离开。" + line + newSource } })
        const post = (peers: unknown[], patch = {}) => assist(new Request("https://local.invalid", {
          method: "POST", body: JSON.stringify({ kind: "relationshipSync", modelId, authRevision, effort: "high", selfId: role.id, peers, ...patch }),
        }), { params: Promise.resolve({ id: work.novelId }) })
        const missing = { id: null, name: "旧友", sets: [{ out: { name: "", description: "  曾是同窗。 " } }] }
        const before = requests.length
        assert.equal((await post([{ ...missing, id: "other-novel" }])).status, 400)
        assert.equal((await post([missing], { selfId: "other-work" })).status, 400)
        assert.equal((await post([missing], { authRevision: authRevision + 1 })).status, 503)
        assert.equal((await post([missing], { effort: "low" })).status, 503)
        assert.equal(requests.length, before)
        const changes = (name: string, description: string, quote: string) =>
          ({ changes: [{ slot: 0, side: "in", name, description, evidence: 0, quote }] })
        answers.push({ labels: [{ id: 1, relation: "同学" }] }, changes("师父", bio, bio),
          changes("线人", newSource, newSource), changes("盟友", "伪造回答", "从未发生的引文"))
        const response = await post([missing, { ...mentor, sets: [{ out: { name: "徒弟", description: "拜师。" } }] },
          { ...newLink, sets: [] }, { ...ally, sets: [] }])
        assert.equal(response.status, 200)
        const result = await response.json()
        assert.deepEqual(result.failed, [3])
        assert.deepEqual(result.changes.map((c: { peer: number; name: string; side: string; description: string }) =>
          [c.peer, c.side, c.name, c.description]), [[0, "out", "同学", missing.sets[0].out.description], [1, "in", "师父", bio], [2, "in", "线人", newSource]])
        assert.match(result.changes[1].source, /黄师父.*简介/)
        assert.match(result.changes[2].source, /联手/)
        assert.equal(requests.length, before + 4)
        assert.ok(requests.slice(before).every(r => r.model === selected.modelId))
        assert.deepEqual(efforts.slice(-4), Array(4).fill("high"))
        assert.ok(prompts.slice(-4).every(p => !p.includes("无关文字") && !p.includes(revision.bio)))
        const old = { name: "对手", description: "两人从前是对手。" }
        answers.push({ changes: [{ slot: 0, side: "out", name: "盟友", description: line, evidence: 0, quote: line }] })
        const revised = await (await post([{ ...ally, sets: [{ out: old }] }, { ...observer, sets: [] }])).json()
        assert.equal(revised.changes.length, 1)
        assert.equal(revised.changes[0].name, "盟友")
        assert.equal(revised.changes[0].description, line)
        await make(newLink.name)
        const skip = await post([{ ...newLink, sets: [] }, { ...observer, sets: [] }])
        assert.deepEqual(await skip.json(), { changes: [], failed: [] })
        assert.equal(requests.length, before + 5)
        assert.deepEqual((await prisma.character.findUniqueOrThrow({ where: { id: role.id } })).relationships, role.relationships)
        const source = "叶西收方桐为徒，传授他修琴技艺。"
        const both = { ...observer, sets: [{ out: { name: "朋友", description: "二人相识。" } },
          { out: { name: "徒弟", description: source } }] }
        const reverse = changes("师父", "收方桐为徒，传授他修琴技艺。", source)
        answers.push(reverse)
        assert.deepEqual(await (await post([both])).json(), { changes: [], failed: [0] }, "不能借用另一段的介绍生成反向")
        reverse.changes[0].slot = 1
        answers.push(reverse)
        const fromRecord = await (await post([both])).json()
        assert.deepEqual(fromRecord.changes, [{ peer: 0, slot: 1, side: "in", name: "师父",
          description: reverse.changes[0].description, source: "方桐 · 关系介绍" }])
        const oldIntro = "  拜入门下，学习琴艺。\n"
        const incomplete = { ...mentor, sets: [{ out: { name: "", description: oldIntro } }] }
        answers.push({ invalid: true }, { labels: [{ id: 1, relation: "徒弟" }] }, { changes: [] })
        const partial = await (await post([incomplete, { ...ally, sets: [] }])).json()
        assert.deepEqual(partial, { changes: [{ peer: 0, slot: 0, side: "out", name: "徒弟",
          description: oldIntro, source: "方桐 · 关系介绍" }], failed: [], partial: [0] })
        assert.ok(!prompts.at(-2)!.includes(bio), "独立补名不带外部资料")
        answers.push({ changes: [] }, { labels: [{ id: 1, relation: "" }] })
        assert.deepEqual(await (await post([incomplete])).json(), { changes: [], failed: [] }, "无依据不算失败")
        const explicit = { ...observer, sets: [{ out: { name: "师父", description: "收对方为徒，传授他修琴技艺。" } }] }
        answers.push(changes("徒儿", "拜师后学习修琴技艺。", explicit.sets[0].out.description))
        const opposite = await (await post([explicit])).json()
        assert.equal(opposite.changes[0]?.name, "徒儿")
        assert.equal(opposite.changes[0]?.side, "in")
        answers.push({ labels: [{ id: 1, relation: "配偶" }] })
        const conflict = { id: null, name: "老白", sets: [{ out: { name: "", description: "老白是方桐的师父。" } }] }
        assert.deepEqual(await (await post([conflict])).json(), { changes: [], failed: [0] }, "独立补名同样不能和明确记录冲突")
        assert.equal(answers.length, 0)
      })
      const tools = createAgentTools(scope)
      const input = (tools.updateCharacter.inputSchema as z.ZodObject).parse({ characterId: role.id, bio: changedBio })
      const result = await tools.updateCharacter.execute!(input, { toolCallId: "patch", messages: [], context: {} })
      assert.equal((result as { ok: boolean }).ok, true)
    }))
    await works.close()
    works = manager()
    await works.initialize()
    const saved = await works.run(work.id, async () => prisma.character.findFirstOrThrow())
    assert.equal(saved.bio, changedBio)
    assert.equal(saved.personality, revision.personality)
  } finally {
    await service.close()
    await works.close()
    await rm(root, { recursive: true, force: true })
  }
})
