import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { DirectoryAuthority } from "../../desktop/main/directory-authority"
import { LOCAL_AUTHOR_ID } from "../../desktop/service/context"
import { Workspaces } from "../../desktop/service/workspaces"
import { publishLabels, resolveLabels } from "../../src/components/content/character-relations/labels"
import { groupsFor, planEdit, type Change } from "../../src/components/content/character-relations/model"
import { draftCharacters, stagePlan } from "../../src/components/content/character-relations/staging"
import { planBatch, planSync, syncTargets } from "../../src/components/content/character-relations/sync-plan"
import type { CharacterRecord } from "../../src/components/content/types"
import { relationshipSyncResponse } from "../../src/lib/ai/relationship-sync"
import { prisma } from "../../src/lib/db"
import { listCharacters, updateCharacter } from "../../src/lib/services/character"
import { commitStagedChanges } from "../../src/lib/services/staged-commit"
import { deriveStagedItems, stagedBatchPayloadSchema } from "../../src/lib/staged-save"
import { useStagedChangesStore as store } from "../../src/stores/staged-changes"
import { buildTabId } from "../../src/stores/tabs"

// The normal chat transport is omitted. Submit its validated batch directly to the
// existing commit service, with real per-work storage and independent version checks.
test("R2 角色关系实库重开，双方成功与一侧版本冲突分别恢复正文和标签", async () => {
  const root = await mkdtemp(join(tmpdir(), "shakeink-relation-"))
  const directory = join(root, "work")
  const newManager = () => new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  let works = newManager()
  try {
    await works.initialize()
    await mkdir(directory)
    const grants = new DirectoryAuthority()
    const grant = await grants.issue(directory, "create-work", "character-test")
    const work = await works.create(await grants.consume(grant.id, "create-work", "character-test"), {
      title: "角色关系测试", requestId: "character-relations-work",
    })
    const { novelId } = work
    const scope = { novelId, userId: LOCAL_AUTHOR_ID }
    let settings: ReturnType<typeof publishLabels> = {}
    const first = {
      out: { name: "徒弟", description: "## 初识\n\n- 学习**剑法**" },
      in: { name: "师父", description: "> " + "传".repeat(498) },
    }
    const second = {
      out: { name: "同盟", description: "并肩而行。" },
      in: { name: "故交", description: "只在未确认的草稿中。" },
    }
    const [a, b] = await works.run(work.id, async () => {
      const defaults = {
        novelId, age: "", occupation: "", personality: "", appearance: "", clothing: "",
        catchphrase: "", growthArc: "", relationships: [], extra: {},
      }
      const a = await prisma.character.create({ data: { ...defaults, name: "甲", roleType: "PROTAGONIST" } })
      const b = await prisma.character.create({ data: { ...defaults, name: "乙", roleType: "SUPPORTING", occupation: "剑客" } })
      return [a, b] as const
    })
    const batchKey = buildTabId("character", novelId, {refId:a.id})
    function stage(self: CharacterRecord, plan: Change[]) {
      stagePlan(self, plan, staged => { settings = publishLabels(settings, plan, staged) })
      assert.equal(JSON.stringify(settings).includes("剑法"), false)
      store.getState().confirm(batchKey)
      const payload = store.getState().takeForSend(novelId)
      assert.equal(payload.length, 1)
      const batch = stagedBatchPayloadSchema.parse(payload[0])
      assert.equal(batch.changes.length, 2)
      return batch
    }
    async function reopen() {
      await works.close()
      works = newManager()
      await works.initialize()
      settings = JSON.parse(JSON.stringify(settings))
      const people = await works.run(work.id, () => listCharacters(novelId))
      const labels = resolveLabels(settings, people, new Set())
      const g = groupsFor(a.id, people, labels)[0]
      return { self: people.find(p => p.id === a.id)!, peer: people.find(p => p.id === b.id)!, g, labels }
    }

    // The owner's earlier field survives the shared batch. No reverse character tab is open.
    const body = { bio: "**此前暂存的简介**", expectedVersion: a.version, relationships: a.relationships }
    store.getState().record(batchKey, novelId, a.name, {
      novelId, targetKind:"CHARACTER", targetId:a.id, targetLabel:a.name, op:"modify", updatedAt:Date.now(),
      request: { method:"PATCH", url:`/api/novels/${novelId}/characters/${a.id}`, body },
      items: deriveStagedItems({kind:"CHARACTER", targetId:a.id, targetLabel:a.name, kindLabel:"角色", body, before:a}),
    })
    const [self, peer] = draftCharacters(novelId, [a,b], store.getState().batches)
    const batch = stage(self, planEdit(self, {name:peer.name, person:peer}, {}, first))
    const receipt = await works.run(work.id, () => commitStagedChanges(scope, batch.changes))
    assert.deepEqual(receipt.errors, [])
    assert.deepEqual(receipt.conflicts, [])
    assert.deepEqual(receipt.committed.map(c => c.targetId).sort(), [a.id, b.id].sort())
    store.getState().markSent([batchKey], [batch])

    const current = await reopen()
    const originalPeer = [{target:a.name, characterId:a.id, description:first.in.description}]
    assert.equal(current.self.bio, body.bio)
    assert.equal(current.peer.occupation, "剑客")
    assert.deepEqual(current.self.relationships, [{target:b.name, characterId:b.id, description:first.out.description}])
    assert.deepEqual(current.peer.relationships, originalPeer)
    assert.equal(current.g.sets.length, 1)
    assert.deepEqual(current.g.rows.map(r => r.label), ["徒弟", "师父"])
    const next = stage(current.self, planEdit(current.self, current.g, current.labels, second, current.g.sets[0]))

    // Advance only the other person's version after the edit. Their previous
    // description still matches the earlier label, never the rejected one.
    const partial = await works.run(work.id, async () => {
      await updateCharacter(b.id, {bio:"独立修订"}, current.peer.version, {cascade:false})
      return commitStagedChanges(scope, next.changes)
    })
    assert.deepEqual(partial.errors, [])
    assert.deepEqual(partial.committed.map(c=>c.targetId), [a.id])
    assert.deepEqual(partial.conflicts.map(c=>[c.targetId, c.code]), [[b.id, "VERSION_CONFLICT"]])
    store.getState().markSent([batchKey], [next])
    const actual = await reopen()
    assert.deepEqual(actual.self.relationships, [{target:b.name, characterId:b.id, description:second.out.description}])
    assert.deepEqual(actual.peer.relationships, originalPeer)
    assert.equal(actual.self.bio, body.bio)
    assert.equal(actual.peer.bio, "独立修订")
    assert.equal(actual.peer.occupation, "剑客")
    assert.deepEqual(actual.g.rows.map(r=>[r.label, r.dir]), [["同盟","out"], ["师父","in"]])
  } finally {
    store.setState({ batches:{}, chips:[] })
    await works.close()
    await rm(root, { recursive:true, force:true })
  }
})

// Supply the proposals at the model boundary. Use the actual planner, staging,
// commit and workspace reopen paths. The separate label layer is JSON like localStorage.
test("675 关系同步实库保存重开，保留手写字段、改名、配对和新连线的记录方向", async () => {
  const root = await mkdtemp(join(tmpdir(), "shakeink-relation-sync-"))
  const directory = join(root, "work")
  const newManager = () => new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  let works = newManager()
  try {
    await works.initialize()
    await mkdir(directory)
    const grants = new DirectoryAuthority()
    const grant = await grants.issue(directory, "create-work", "relationship-sync-test")
    const work = await works.create(await grants.consume(grant.id, "create-work", "relationship-sync-test"), {
      title: "关系同步重开测试",
      requestId: "relationship-sync-work",
    })
    const { novelId } = work
    const previous = "**对手** 曾争夺名额。"
    const [self, peer, mentor] = await works.run(work.id, async () => {
      const defaults = {
        novelId, age: "", occupation: "", personality: "", appearance: "", clothing: "",
        catchphrase: "", growthArc: "", relationships: [], extra: {},
      }
      const peer = await prisma.character.create({
        data: { ...defaults, name: "沈青", roleType: "SUPPORTING", occupation: "药师" },
      })
      const self = await prisma.character.create({
        data: {
          ...defaults, name: "林晚", roleType: "PROTAGONIST",
          relationships: [{ target: peer.name, characterId: peer.id, description: previous }],
        },
      })
      const mentor = await prisma.character.create({
        data: {
          ...defaults, name: "谢安", roleType: "SUPPORTING",
          relationships: [{ target: peer.name, characterId: peer.id, description: "**旧邻** 曾在同一条街上住过。" }],
        },
      })
      return [self, peer, mentor] as const
    })

    const batchKey = buildTabId("character", novelId, { refId: self.id })
    const body = { bio: "**手写简介**\n\n独自远行。", expectedVersion: self.version }
    store.getState().record(batchKey, novelId, self.name, {
      novelId, targetKind: "CHARACTER", targetId: self.id, targetLabel: self.name, op: "modify", updatedAt: Date.now(),
      request: { method: "PATCH", url: `/api/novels/${novelId}/characters/${self.id}`, body },
      items: deriveStagedItems({
        kind: "CHARACTER", targetId: self.id, targetLabel: self.name, kindLabel: "角色", body, before: self,
      }),
    })
    let settings: ReturnType<typeof publishLabels> = {}
    function draft() {
      const { batches } = store.getState()
      const people = draftCharacters(novelId, [self, peer, mentor], batches)
      const staged = new Set(batches[batchKey].changes
        .filter(c => c.items.some(i => i.field === "relationships")).map(c => c.targetId))
      return { people, labels: resolveLabels(settings, people, staged) }
    }
    function apply({ plan, restore, journal }: ReturnType<typeof planSync>) {
      stagePlan(self, plan, staged => { settings = publishLabels(settings, plan, staged, true) }, restore)
      return journal
    }
    const initial = draft()
    const groups = groupsFor(self.id, initial.people, initial.labels)
    const { jobs } = syncTargets(initial.people[0], initial.people, groups)
    assert.deepEqual(jobs.map(j => [j.peer.id, j.peer.sets.length]), [[peer.id, 1], [mentor.id, 0]])
    assert.equal(jobs[0].peer.sets[0].out?.name, "对手")
    const outgoing = previous + "\n林晚和沈青如今是盟友。"
    const incoming = "沈青与林晚并肩作战。"
    const discovered = "谢安是林晚的师父。"
    const { changes } = relationshipSyncResponse.parse({
      failed: [],
      changes: [
        { peer: 0, slot: 0, side: "out", name: "盟友", description: outgoing, source: "角色简介" },
        { peer: 0, slot: 0, side: "in", name: "战友", description: incoming, source: "第一章" },
        { peer: 1, slot: 0, side: "in", name: "师父", description: discovered, source: "人物描述" },
      ],
    })
    const pending = planBatch(initial.people, initial.labels, undefined, jobs, changes)
    assert.deepEqual(pending.issues, [])
    assert.ok(pending.result)
    let journal = apply(pending.result)
    // Exercise replay against the staged draft before committing the restored link.
    const updated = draft()
    const index = journal.changes.findIndex(c => c.ownerId === mentor.id)
    assert.notEqual(index, -1)
    journal = apply(planSync(updated.people, updated.labels, journal, [], [], { index }))
    const undone = draft()
    assert.deepEqual(undone.people[2].relationships, mentor.relationships)
    assert.equal(undone.people[0].bio, body.bio)
    apply(planSync(undone.people, undone.labels, journal, [], [], { index }))

    store.getState().confirm(batchKey)
    const payload = store.getState().takeForSend(novelId)
    assert.equal(payload.length, 1)
    const batch = stagedBatchPayloadSchema.parse(payload[0])
    assert.equal(batch.changes.length, 3)
    const receipt = await works.run(work.id, () =>
      commitStagedChanges({ novelId, userId: LOCAL_AUTHOR_ID }, batch.changes)
    )
    assert.deepEqual(receipt.errors, [])
    assert.deepEqual(receipt.conflicts, [])
    assert.deepEqual(receipt.committed.map(c => c.targetId).sort(), [self.id, peer.id, mentor.id].sort())
    store.getState().markSent([batchKey], [batch])
    const serialized = JSON.stringify(settings)
    assert.ok(!serialized.includes(discovered))
    store.setState({ batches: {}, chips: [] })
    await works.close()
    works = newManager()
    await works.initialize()
    const people = await works.run(work.id, () => listCharacters(novelId))
    const labels = resolveLabels(JSON.parse(serialized), people, new Set())
    const owner = people.find(p => p.id === self.id)!
    const ally = people.find(p => p.id === peer.id)!
    const teacher = people.find(p => p.id === mentor.id)!
    assert.equal(owner.bio, body.bio)
    assert.equal(ally.occupation, "药师")
    assert.deepEqual(owner.relationships, [{ target: peer.name, characterId: peer.id, description: outgoing }])
    assert.deepEqual(ally.relationships, [{ target: self.name, characterId: self.id, description: incoming }])
    assert.ok(Array.isArray(mentor.relationships))
    assert.deepEqual(teacher.relationships, [
      ...mentor.relationships,
      { target: self.name, characterId: self.id, description: discovered },
    ])
    function rows(from: string, to: string) {
      const group = groupsFor(from, people, labels).find(g => g.person?.id === to)
      assert.equal(group?.sets.length, 1)
      return group?.rows.map(row => [row.label, row.dir])
    }
    assert.deepEqual(rows(self.id, peer.id), [["盟友", "out"], ["战友", "in"]])
    assert.deepEqual(rows(peer.id, self.id), [["战友", "out"], ["盟友", "in"]])
    assert.deepEqual(rows(self.id, mentor.id), [["师父", "in"]])
    assert.deepEqual(rows(mentor.id, self.id), [["师父", "out"]])
    assert.deepEqual(rows(mentor.id, peer.id), [["旧邻", "out"]])
  } finally {
    store.setState({ batches: {}, chips: [] })
    await works.close()
    await rm(root, { recursive: true, force: true })
  }
})
