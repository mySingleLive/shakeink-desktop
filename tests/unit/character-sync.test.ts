import test from "node:test"
import assert from "node:assert/strict"
import { entriesFor, groupsFor, type Library } from "../../src/components/content/character-relations/model"
import { planSync, syncTargets, type Journal } from "../../src/components/content/character-relations/sync-plan"
import { draftCharacters, stagePlan } from "../../src/components/content/character-relations/staging"
import { useStagedChangesStore } from "../../src/stores/staged-changes"
import type { CharacterRecord } from "../../src/components/content/types"

const person = (id: string, name: string, relationships: unknown = []): CharacterRecord =>
  ({ id, name, version: 1, novelId: "n", relationships }) as CharacterRecord
const a = person("a", "沈听澜", [
  { target: "顾红绡", characterId: "b", description: "争夺密信" },
  { target: "顾红绡", characterId: "b", description: "在学堂一同读书" },
])
const b = person("b", "顾红绡")
const c = person("c", "温行简")
const people = [a, b, c]
const targets = (p: CharacterRecord[], lib: Library = {}) => syncTargets(p[0], p, groupsFor(p[0].id, p, lib))

test("同步对象包括完整方向、自由目标和未连线角色；不把失效 ID 或重名当成已建档对象", () => {
  const p = person("p", "主角", [
    { target: "旧名", characterId: "gone", description: "往事" },
    { target: "同名", description: "一面之缘" },
    { target: "商贩", description: "**邻居**" },
  ])
  const roster = [
    p,
    person("q", "旧名"),
    person("r", "同名"),
    person("s", "同名"),
    person("t", "护卫", [{ target: "主角", characterId: "p", description: "保护主角" }]),
  ]
  const { jobs, missing } = targets(roster)
  assert.equal(missing, 3)
  assert.equal(jobs.find((j) => j.peer.name === "商贩")?.peer.id, null)
  assert.equal(jobs.find((j) => j.peer.id === "t")?.peer.sets[0].in?.description, "保护主角")
  assert.equal(
    jobs.some((j) => j.peer.id && j.peer.name === "同名" && j.peer.sets.length),
    false
  )
  assert.equal(
    jobs.some((j) => j.peer.id === "q" && j.peer.sets.length),
    false
  )
})
test("跨批改称谓与介绍、补反向和新建，按条撤销不误删别段，全部撤销清理空暂存，恢复配对", () => {
  useStagedChangesStore.setState({ batches: {}, chips: [] })
  let journal: Journal | undefined
  let lib: Library = {}
  let roster = people
  function apply(next: ReturnType<typeof planSync>) {
    stagePlan(roster[0], next.plan, undefined, next.restore)
    journal = next.journal
    for (const change of next.plan) lib[change.owner.id] = change.labels
    roster = draftCharacters("n", people, useStagedChangesStore.getState().batches)
  }
  const jobs = targets(people).jobs
  apply(
    planSync(
      roster,
      lib,
      undefined,
      [jobs[0]],
      [
        { peer: 0, slot: 0, side: "out", name: "盟友", description: "为查信而结盟", source: "第六章" },
        { peer: 0, slot: 0, side: "in", name: "同伴", description: "向沈听澜求助", source: "顾红绡的简介" },
        { peer: 0, slot: 1, side: "out", name: "同窗", description: "在学堂一同读书", source: "原介绍" },
      ]
    )
  )
  apply(
    planSync(
      roster,
      lib,
      journal,
      [jobs[1]],
      [{ peer: 0, slot: 0, side: "out", name: "线人", description: "提供情报", source: "第七章" }]
    )
  )
  assert.equal(journal!.changes.length, 4)
  assert.equal(groupsFor("a", roster, lib)[0].sets[0].in?.name, "同伴")
  assert.equal(entriesFor(roster[0], lib)[2].name, "线人")
  const undo = (i?: number) => apply(planSync(roster, lib, journal, [], [], { index: i }))
  undo(0)
  assert.deepEqual(
    entriesFor(roster[0], lib).map((e) => e.name),
    ["", "同窗", "线人"]
  )
  assert.equal(entriesFor(roster[0], lib)[0].item.description, "争夺密信")
  undo()
  assert.equal(useStagedChangesStore.getState().batches["character:a"]?.changes.length ?? 0, 0)
  assert.deepEqual(roster, people)
  undo()
  assert.equal(groupsFor("a", roster, lib)[0].sets[0].in?.name, "同伴")
  assert.equal(entriesFor(roster[0], lib).length, 3)
  const newer = roster.map((p) => ({ ...p, version: 2 }))
  assert.throws(() => planSync(newer, lib, journal, [], [], {}), /变化|修改/)
})
test("不存在的段号和超限新增均不能改动原记录", () => {
  const full = person(
    "a",
    "甲",
    Array.from({ length: 50 }, (_, i) => ({ target: "邻居" + i, description: "同乡" }))
  )
  const roster = [full, b]
  const one = targets(roster).jobs.find((j) => j.peer.id === "b")!
  const edit = { peer: 0, slot: 0, side: "out" as const, name: "师父", description: "教她习剑", source: "介绍" }
  assert.throws(() => planSync(roster, {}, undefined, [one], [edit]), /50/)
  assert.throws(() => planSync(people, {}, undefined, [one], [{ ...edit, slot: 99 }]), /段|无效|越界/)
})

test("等待回复时其他记录被删除导致下标变化，旧快照必须失效", () => {
  const first = { target: "温行简", characterId: "c", description: "先遇见" }
  const before = person("a", "沈听澜", [first, ...(a.relationships as unknown[])])
  const job = (p: CharacterRecord) => targets([p, b, c]).jobs.find((j) => j.peer.id === "b")!
  assert.notEqual(job(before).stamp, job(a).stamp)
})

test("同批某方关系已满，不丢掉其他人物的有效补名，也不写入失败的一方", async () => {
  useStagedChangesStore.setState({ batches: {}, chips: [] })
  const { planBatch } = await import("../../src/components/content/character-relations/sync-plan")
  const full = person(
    "c",
    "温行简",
    Array.from({ length: 50 }, (_, i) => ({ target: "同门" + i, description: "同门" }))
  )
  const roster = [a, b, full]
  const { result, issues } = planBatch(roster, {}, undefined, targets(roster).jobs, [
    { peer: 0, slot: 0, side: "out", name: "对手", description: "争夺密信", source: "原记录" },
    { peer: 1, slot: 0, side: "in", name: "线人", description: "提供线索", source: "第六章" },
  ])
  assert.match(issues.join(""), /温行简.*50/)
  assert.deepEqual(
    result?.journal.changes.map((c) => c.after.name),
    ["对手"]
  )
  assert.deepEqual(Object.keys(useStagedChangesStore.getState().batches), [])
})
