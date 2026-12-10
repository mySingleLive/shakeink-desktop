import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { PrismaClient } from "../../src/generated/prisma/client"
import { LocalPGliteAdapter } from "../../desktop/service/database/pglite-adapter"
import { runInDatabaseContext } from "../../desktop/service/context"
import { loadMigrations, migrateDatabase } from "../../desktop/service/database/migrations"
import { prisma } from "../../src/lib/db"
import { applyPlanningProposal, getPlanning, mutatePlanning, proposePlanning } from "../../src/lib/services/planning"
import { createPlanningTools } from "../../src/lib/ai/planning-tools"
import { plotBlockers, plotReviewMaterial } from "../../src/lib/services/story-workflow"
import { planningSchema, resolveTime, PlanningError } from "../../src/lib/planning/domain"
import { readStoryArtifacts, type StoryScope } from "../../src/lib/services/story-artifacts"

// docs/624 AC-21–AC-29. Synthetic data only. Single-file run: node --import tsx --test tests/integration/planning-ai-chronology.test.ts

let root: string, engine: PGlite, client: PrismaClient
before(async () => {
  root = await mkdtemp(join(tmpdir(), "planning-ai-chronology-"))
  engine = await PGlite.create({ dataDir: join(root, "pg") })
  await migrateDatabase(engine, await loadMigrations(join(process.cwd(), "prisma/migrations")))
  client = new PrismaClient({ adapter: new LocalPGliteAdapter(engine) })
})
after(async () => {
  await client?.$disconnect()
  await engine?.close()
  if (root) await rm(root, { recursive: true, force: true })
})
const run = <T>(fn: () => T): T => runInDatabaseContext({ workspaceId: "planning-ai-chronology", database: client }, fn)

async function seed(): Promise<StoryScope> {
  const suffix = randomUUID()
  const user = await prisma.user.create({ data: { email: `author-${suffix}@fixture.invalid`, passwordHash: "fixture-hash", name: "夹具作者" } })
  const novel = await prisma.novel.create({ data: { userId: user.id, title: "时间先后夹具" } })
  await prisma.planningDocument.create({ data: { novelId: novel.id, version: 1, data: { worlds: [{ id: "w", name: "夹具世界线" }], events: [{ id: "start", line: "w", title: "故事开始", time: { kind: "exact", value: 0, precision: "day" } }] } } })
  return { userId: user.id, novelId: novel.id }
}
const put = (value: Record<string, unknown>) => ({ kind: "put", collection: "events", value: { line: "w", ...value } })
const piled = [put({ id: "p1", title: "猎得残玉", time: { kind: "exact", anchor: "start", label: "五年前冬", precision: "year" } }), put({ id: "p2", title: "被灭口", time: { kind: "exact", anchor: "start", label: "五年前", precision: "month" } }), put({ id: "p3", title: "叩问界门" })]
const ordered = [
  put({ id: "o1", title: "猎得残玉", time: { anchor: "start", offset: { years: -5 }, precision: "year", label: "五年前冬" } }),
  put({ id: "o2", title: "被灭口", time: { anchor: "o1", offset: { months: 6 }, precision: "month", label: "半年后" } }),
  put({ id: "o3", title: "跌入古冢", duration: 30, time: { anchor: "start", offset: { days: 1 }, precision: "day" } }),
  put({ id: "o4", title: "逃出古冢", parent: "o3", time: { anchor: "o3", boundary: "end", offset: { hours: -1 }, precision: "hour" } }),
  put({ id: "o5", title: "外门考核", time: { anchor: "o3", boundary: "end", offset: { months: 6 }, precision: "month" } }),
]

test("AC-24: a piled or unpositioned proposal is rejected and nothing is saved", async () => {
  await run(async () => {
    const scope = await seed()
    await assert.rejects(proposePlanning(scope, { expectedVersion: 1, operationId: randomUUID(), operations: piled }), (e: unknown) => e instanceof PlanningError && e.code === "PLANNING_CHRONOLOGY" && /共 \d+ 处/.test(e.message))
    assert.equal(await prisma.contentVersion.count({ where: { targetType: "PlanningProposal", targetId: scope.novelId } }), 0)
  })
})

test("AC-25: an anchor+offset proposal returns a sorted timeline, applies, and stores the same times without offset", async () => {
  await run(async () => {
    const scope = await seed()
    const receipt = await proposePlanning(scope, { expectedVersion: 1, operationId: randomUUID(), operations: ordered })
    assert.deepEqual(receipt.timeline!.map(r => r.id), ["o1", "o2", "o3", "o4", "o5"])
    assert.deepEqual(receipt.timeline!.map(r => r.order), [1, 2, 4, 5, 6])
    assert.ok(receipt.timeline!.every(r => /\d+月\d+日 \d\d:\d\d$/.test(r.time)), JSON.stringify(receipt.timeline))
    await applyPlanningProposal(scope, receipt.id!)
    const saved = await getPlanning(scope)
    const starts = ["o1", "o2", "o3", "o4", "o5"].map(id => resolveTime(saved.data, saved.data.events.find(e => e.id === id)!).start!)
    assert.deepEqual(starts, [-5 * 8640, -5 * 8640 + 6 * 720, 24, 53, 54 + 6 * 720])
    assert.ok(saved.data.events.every(e => !("offset" in e.time)))
  })
})

test("AC-26: an old-style candidate saved before the check is refused on apply (service path shared by the tool and the panel route)", async () => {
  await run(async () => {
    const scope = await seed()
    const row = await prisma.contentVersion.create({ data: { targetType: "PlanningProposal", targetId: scope.novelId, version: 1, reason: `proposal-${randomUUID()}`, snapshot: { expectedVersion: 1, operationId: randomUUID(), operations: piled } } })
    await assert.rejects(applyPlanningProposal(scope, row.id), (e: unknown) => e instanceof PlanningError && e.code === "PLANNING_CHRONOLOGY" && /请让 AI/.test(e.message))
    assert.equal((await getPlanning(scope)).version, 1)
  })
})

test("C2/C6: a repeated proposal has no timeline; applying it twice is idempotent; fork ranks count frozen history", async () => {
  await run(async () => {
    const scope = await seed()
    const input = { expectedVersion: 1, operationId: randomUUID(), operations: ordered }
    const first = await proposePlanning(scope, input), again = await proposePlanning(scope, input)
    assert.ok(first.timeline?.length); assert.equal(again.timeline, undefined); assert.equal(again.id, first.id)
    const a1 = await applyPlanningProposal(scope, first.id!), a2 = await applyPlanningProposal(scope, first.id!)
    assert.deepEqual(a2, a1)
    const v = (await getPlanning(scope)).version
    await mutatePlanning(scope, { expectedVersion: v, operationId: randomUUID(), operations: [{ kind: "fork", id: "fk", source: "w", event: "o3", name: "分支" }] })
    const forked = await proposePlanning(scope, { expectedVersion: v + 1, operationId: randomUUID(), operations: [{ kind: "put", collection: "events", value: { id: "nf", line: "fk", title: "分支新事", time: { kind: "exact", value: 500 } } }] })
    assert.deepEqual(forked.timeline, [{ line: "fk", order: 6, id: "nf", title: "分支新事", time: forked.timeline![0].time }])
  })
})

test("AC-27: manual panel edits still allow unpositioned and same-moment events", async () => {
  await run(async () => {
    const scope = await seed()
    await mutatePlanning(scope, { expectedVersion: 1, operationId: randomUUID(), operations: [put({ id: "m1", title: "手工待定" }), put({ id: "m2", title: "手工同刻", time: { kind: "exact", value: 0 } })] })
    assert.equal((await getPlanning(scope)).data.events.length, 3)
  })
})

test("AC-28: the AI tool returns ok:false with the fix-it text", async () => {
  await run(async () => {
    const scope = await seed()
    const tools = createPlanningTools(scope) as Record<string, { execute: (input: unknown, options: unknown) => Promise<{ ok: boolean; message?: string }> }>
    const result = await tools.proposeNovelPlanning.execute({ expectedVersion: 1, operations: piled }, { toolCallId: randomUUID(), messages: [] })
    assert.equal(result.ok, false)
    assert.match(result.message!, /time\.offset/)
  })
})

test("AC-21/21b: plotBlockers is unchanged; review material sorts by time, lists same-moment pairs, skips frozen pairs", async () => {
  await run(async () => {
    const scope = await seed()
    await mutatePlanning(scope, { expectedVersion: 1, operationId: randomUUID(), operations: [
      put({ id: "late", title: "晚到", time: { kind: "exact", value: 72 } }),
      put({ id: "x", title: "甲", time: { kind: "exact", value: 48 } }),
      put({ id: "y", title: "乙", time: { kind: "exact", value: 48 } }),
      put({ id: "u", title: "待定一件" }),
      put({ id: "f1", title: "分叉点", duration: 1, time: { kind: "exact", value: -10 } }),
      put({ id: "f2", title: "同刻前史", time: { kind: "exact", value: -10 } }),
      { kind: "fork", id: "fk", source: "w", event: "f1", name: "分支线" },
    ] })
    // Move the live f2 away; the frozen f1/f2 copies on the fork line stay at the same moment and cannot be edited.
    await mutatePlanning(scope, { expectedVersion: 2, operationId: randomUUID(), operations: [put({ id: "f2", title: "同刻前史", time: { kind: "exact", value: -12 } })] })
    const graph = await readStoryArtifacts(scope)
    assert.deepEqual(plotBlockers(graph).worldline, [])
    const [main, fork] = plotReviewMaterial("worldline", graph)
    assert.match(main.text, /时间相同的事件（共 1 处）：“甲”与“乙”/)
    assert.doesNotMatch(fork.text, /时间相同/)
    const lines = main.text.split("\n").filter(l => l.startsWith("事件："))
    assert.deepEqual(lines.map(l => l.slice(3, l.indexOf("（"))), ["同刻前史", "分叉点", "故事开始", "甲", "乙", "晚到", "待定一件"])
    assert.match(lines.at(-1)!, /待定位/)
  })
})

test("AC-29: prompts and tool text describe time.offset and distinct times", async () => {
  const { readFile } = await import("node:fs/promises")
  const tools = await readFile("src/lib/ai/planning-tools.ts", "utf8"), flow = await readFile("src/lib/prompts/story-workflow.ts", "utf8"), compact = await readFile("src/lib/prompts/chat-system-compact.ts", "utf8"), workflow = await readFile("src/lib/services/story-workflow.ts", "utf8")
  for (const text of [tools, flow, compact]) assert.match(text, /time\.offset/)
  assert.match(tools, /明确且互不相同/)
  assert.doesNotMatch(workflow, /事件可以有待定时间/)
  assert.match(workflow, /“时间相同的事件”作为 blocking 问题指出/)
  const { z } = await import("zod")
  assert.match(JSON.stringify(z.toJSONSchema(planningSchema)), /time\.offset/)
})
