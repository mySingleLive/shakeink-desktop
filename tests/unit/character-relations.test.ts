import test from "node:test"
import assert from "node:assert/strict"
import {
  groupsFor,
  planEdit,
  entriesFor,
  labelsFor,
  type Library,
  type Target,
} from "../../src/components/content/character-relations/model"
import {
  stagePlan,
  draftCharacters,
  latestRelationships,
  scopeKey,
} from "../../src/components/content/character-relations/staging"
import { useStagedChangesStore as store } from "../../src/stores/staged-changes"
import type { CharacterRecord, RelationshipItem } from "../../src/components/content/types"

const person = (id: string, name = id, relationships: RelationshipItem[] = []): CharacterRecord =>
  ({ id, name, relationships, version: 4, novelId: "n" }) as CharacterRecord
const rel = (target: string, description = "原文", characterId: string | null = target) => ({
  target,
  description,
  characterId,
})
const a = person("a"),
  b = person("b")
const target: Target = { name: "b", person: b }
const dual = { out: { name: "徒弟", description: "**一**" }, in: { name: "师父", description: "> 二" } }
const apply = (people: CharacterRecord[], plan: ReturnType<typeof planEdit>) =>
  people.map((p) => {
    const change = plan.find((c) => c.owner.id === p.id)
    return change ? { ...p, relationships: change.items } : p
  })
const library = (plan: ReturnType<typeof planEdit>): Library =>
  Object.fromEntries(plan.map((c) => [c.owner.id, c.labels]))

test("690 导入标签按记录、重复序号和方向独立，保留手动清空和原始介绍", () => {
  const row = rel("乙", "**同窗** 同年入学。", "b")
  const items = [row, { ...row, target: "乙的旧名" }, rel("丙", "二人是同事。", null)]
  const [first, second] = Object.keys(labelsFor(items.map(item => ({ item, name: "" }))))
  const owner = { ...person("a", "甲", items), extra: {
    importArtifactId: "import",
    importRelationshipLabels: { [first]: "同门", [second]: "好友" },
  } }
  const peer = { ...person("b", "乙", [rel("甲", "乙是甲的师父。", "a")]), extra: { importArtifactId: "legacy" } }
  const original = structuredClone(owner)
  assert.deepEqual(entriesFor(owner, {}).map(e => e.name), ["同门", "好友", ""])
  assert.deepEqual(groupsFor("a", [owner, peer], {})[0].rows.map(r => [r.label, r.dir]),
    [["同门", "out"], ["好友", "out"], ["师父", "in"]])
  const saved = { a: { [first]: { name: "" }, [second]: { name: "师弟", pair: "pair" } } }
  assert.deepEqual(entriesFor(owner, saved).map(e => [e.name, e.pair]),
    [["", undefined], ["师弟", "pair"], ["", undefined]])
  assert.deepEqual(owner, original)
  const renamed = { ...owner, relationships: [{ ...row, target: "乙改名" }] }
  assert.equal(entriesFor(renamed, {})[0].name, "同门")
  const changed = { ...owner, relationships: [{ ...row, description: "**同乡** 新介绍" }] }
  assert.equal(entriesFor(changed, {})[0].name, "同乡")
})

test("690 旧导入仅从完整明示关系读取，忽略否定、误称、第三人、转述和方向不明的称谓", () => {
  const clear = ["同僚", "二人是同事。", "两人是朋友", "甲与乙是同窗。", "甲是乙的师父。", "**旧识** 介绍"]
  const uncertain = [
    "二人不是同事。", "两人曾是朋友，现已决裂。", "甲并非乙的师父。", "甲被误称为乙的师父。",
    "乙是甲的师父。", "丙是乙的师父。", "甲是丙的师父。", "据说甲是乙的师父。", "甲是乙的师父？",
    "甲是乙的师父。其实不是。", "同事的女儿", "师父", "同事或同窗", "两人关系密切。", "看起来像同僚。", "**未知关系** 路过。", "**乙** 曾经到访。",
  ]
  const items = [...clear, ...uncertain].map(description => rel("乙", description, "b"))
  const owner = { ...person("a", "甲", items), extra: { importArtifactId: "old" } }
  const names = entriesFor(owner, {}).map(e => e.name)
  assert.deepEqual(names.slice(0, clear.length), ["同僚", "同事", "朋友", "同窗", "师父", "旧识"])
  assert.deepEqual(names.slice(clear.length), uncertain.map(() => ""))
  const [key] = Object.keys(labelsFor([{ item: items[0], name: "" }]))
  assert.equal(entriesFor(owner, { a: { [key]: { name: "" } } })[0].name, "")
})

test("690 初始表的空名不再推断，非导入角色不推断，损坏的标签不覆盖 Markdown 短名", () => {
  const items = [rel("乙", "二人是同事。"), rel("乙", "**同窗** 一同入学。")]
  const owner = person("a", "甲", items)
  const [, key] = Object.keys(labelsFor(items.map(item => ({ item, name: "" }))))
  const names = (extra: unknown) => entriesFor({ ...owner, extra }, {}).map(e => e.name)
  for (const extra of [null, undefined, [], "{}", { importArtifactId: " " }, { importArtifactId: 42 },
    { importArtifactId: "new", importRelationshipLabels: { [key]: { name: "老师" } } }]) {
    assert.deepEqual(names(extra), ["", "同窗"])
  }
  assert.deepEqual(names({ importArtifactId: "new", importRelationshipLabels: { [key]: "" } }), ["", ""])
})

test("R1: independent names and introductions, projection from both ends and single deletion", () => {
  const plan = planEdit(a, target, {}, dual)
  const people = apply([a, b], plan),
    labels = library(plan)
  assert.deepEqual(people[0].relationships, [rel("b", "**一**")])
  assert.deepEqual(people[1].relationships, [rel("a", "> 二")])
  const g = groupsFor("a", people, labels)[0]
  assert.deepEqual(
    g.rows.map((r) => [r.label, r.dir]),
    [
      ["徒弟", "out"],
      ["师父", "in"],
    ]
  )
  assert.equal(g.sets.length, 1)
  assert.deepEqual(
    groupsFor("b", people, labels)[0].rows.map((r) => r.label),
    ["师父", "徒弟"]
  )
  const renamed = planEdit(people[0], g, labels, { ...dual, in: { ...dual.in, name: "徒弟" } }, g.sets[0])
  const merged = groupsFor("a", apply(people, renamed), { ...labels, ...library(renamed) })[0]
  assert.equal(merged.rows.length, 1)
  assert.equal(merged.rows[0].dir, "both")
  assert.equal(merged.rows[0].in?.item.description, "> 二")
  const one = planEdit(people[0], g, labels, {}, { in: g.sets[0].in })
  assert.deepEqual(
    apply(people, one).map((p) => p.relationships),
    [[rel("b", "**一**")], []]
  )
})
test("R1: identical items retain distinct names after deletion, reordering and moving", () => {
  const self = person("a", "a", [rel("b"), rel("b"), rel("c")])
  const g = groupsFor("a", [self, b], {})[0]
  const plan = planEdit(self, g, {}, { out: { name: "同窗", description: "原文" } }, g.sets[1])
  const labels = library(plan)
  const next = planEdit(self, g, labels, {}, g.sets[0])
  const after = apply([self, b], next)
  assert.equal(entriesFor(after[0], library(next))[0].name, "同窗")
  const group = groupsFor("a", after, library(next))[0]
  const moved = planEdit(after[0], group, library(next), { in: { name: "同窗", description: "原文" } }, group.sets[0])
  assert.deepEqual(
    apply(after, moved).map((p) => p.relationships),
    [[rel("c")], [rel("a")]]
  )
})
test("R1: IDs win, ambiguous names and stale links stay free, exact unique reverse, 64 spokes", () => {
  const self = person("a", "主角", [rel("同名", "1", null), rel("同名", "2", "gone"), rel("同名", "3", "p")])
  const group = groupsFor(
    "a",
    [self, person("p", "同名"), person("q", "同名"), person("r", "人", [rel(" 主角 ", "4", null)])],
    {}
  )
  assert.equal(group.length, 4)
  assert.deepEqual(
    group.map((g) => g.person?.id),
    [undefined, undefined, "p", "r"]
  )
  assert.equal(
    groupsFor("a", [a, ...Array.from({ length: 64 }, (_, i) => person("p" + i, "名" + i, [rel("a")]))], {}).length,
    64
  )
  assert.equal(groupsFor("a", [a, b, person("c", "a"), person("d", "d", [rel("a", "1", null)])], {}).length, 0)
})
test("R1: unpaired, unnamed, capacities, free names, bounds and stale input", () => {
  const full = person(
    "a",
    "a",
    Array.from({ length: 50 }, () => rel("b"))
  )
  const g = groupsFor("a", [full, person("b", "b", [rel("a")])], {})[0]
  assert.equal(g.sets.length, 51)
  assert.throws(() => planEdit(full, target, {}, dual), /50/)
  assert.doesNotThrow(() => planEdit(full, target, {}, dual, g.sets[0]))
  assert.doesNotThrow(() => planEdit(full, target, {}, { in: dual.in }))
  assert.throws(() => planEdit(a, { name: "新人物" }, {}, dual), /角色/)
  assert.throws(() => planEdit(a, target, {}, { out: { name: "", description: "文".repeat(501) } }), /500/)
  assert.doesNotThrow(() => planEdit(a, target, {}, { out: { name: "", description: "文".repeat(500) } }))
  assert.throws(() => planEdit(a, target, {}, dual, g.sets[0]), /变化/)
})
test("R2: shared batch, version guard, preservation of staged fields, revert and conflict", () => {
  store.setState({ batches: {}, chips: [] })
  const s = store.getState()
  s.record("character:a", "n", "甲", {
    novelId: "n",
    op: "modify",
    targetKind: "CHARACTER",
    targetId: "a",
    targetLabel: "a",
    updatedAt: 1,
    items: [{ key: "bio", field: "bio", fieldLabel: "简介", summary: "简介" }],
    request: { method: "PATCH", url: "/api/novels/n/characters/a", body: { expectedVersion: 4, bio: "暂存简介" } },
  })
  const plan = planEdit(a, target, {}, dual)
  stagePlan(a, plan)
  const batches = store.getState().batches
  assert.deepEqual(Object.keys(batches), ["character:a"])
  const draft = draftCharacters("n", [a, b], batches)
  assert.equal(draft[0].bio, "暂存简介")
  assert.deepEqual(draft[1].relationships, [rel("a", "> 二")])
  assert.deepEqual(latestRelationships("n", b), draft[1].relationships)
  assert.throws(() => stagePlan(b, planEdit(b, { name: "a", person: a }, {}, dual)), /暂存|变化/)
  assert.throws(() => stagePlan(a, plan), /变化/)
  s.revert("character:a")
  assert.deepEqual(latestRelationships("n", b), [])
  assert.notEqual(scopeKey("u", "n"), scopeKey("v", "n"))
})

import { publishLabels, resolveLabels, settleLabels } from "../../src/components/content/character-relations/labels"
test("R2: main and peer label recovery follows the actual rows, even after partial commit", () => {
  const plan = planEdit(a, target, {}, dual)
  const waiting = publishLabels({}, plan, new Set(["a", "b"]))
  const after = apply([a, b], plan)
  const reopened = JSON.parse(JSON.stringify(waiting))
  assert.equal(groupsFor("a", after, resolveLabels(reopened, after, new Set(["a", "b"])))[0].sets.length, 1)
  const partial = [{ ...after[0], version: 5 }, person("b", "b", [rel("a", "另一段")])]
  const labels = resolveLabels(reopened, partial, new Set())
  const g = groupsFor("a", partial, labels)[0]
  assert.deepEqual(
    g.rows.map((row) => row.label),
    ["徒弟", "对方记录"]
  )
  const reverted = resolveLabels(reopened, [a, b], new Set())
  assert.deepEqual(reverted.a, {})
  const old = [person("a", "a", [rel("b")]), b]
  const rename = planEdit(
    old[0],
    target,
    {},
    { out: { name: "师兄", description: "原文" } },
    groupsFor("a", old, {})[0].sets[0]
  )
  const local = publishLabels({}, rename, new Set())
  assert.equal(groupsFor("a", old, resolveLabels(local, old, new Set()))[0].rows[0].label, "师兄")
  const edited = planEdit(
    old[0],
    target,
    library(rename),
    { out: dual.out },
    groupsFor("a", old, library(rename))[0].sets[0]
  )
  const saved = publishLabels(local, edited, new Set(["a"]))
  assert.equal(groupsFor("a", old, resolveLabels(saved, old, new Set()))[0].rows[0].label, "师兄")
  assert.ok(!JSON.stringify(saved).includes("原文"))
})

test("R2: label-only side follows its partner during a mixed edit, then survives later peer edits", () => {
  const self = person("a", "a", [rel("b", dual.out.description)])
  const first = planEdit(self, target, {}, dual, groupsFor("a", [self, b], {})[0].sets[0])
  const next = publishLabels({}, first, new Set(["b"]))
  const reopened = apply([self, b], first)
  reopened[1].version++
  const settled = settleLabels(next, reopened, new Set())
  const labels = resolveLabels(settled, reopened, new Set())
  const g = groupsFor("a", reopened, labels)[0]
  assert.equal(g.sets.length, 1)
  assert.equal(g.rows[0].label, "徒弟")
  const later = planEdit(self, g, labels, { in: { name: "师父", description: "第二版" } }, { in: g.sets[0].in })
  const saved = publishLabels(settled, later, new Set(["b"]))
  assert.equal(resolveLabels(saved, reopened, new Set()).a[Object.keys(labels.a)[0]].name, "徒弟")
})

import { fillLabels } from "../../src/components/content/character-relations/labels"
test("690 补名保留导入名，手动清空和同步改名在重开后优先于导入名", () => {
  const items = [rel("b", "同年入学。"), rel("b", "同乡。")]
  const [first, second] = Object.keys(labelsFor(items.map(item => ({ item, name: "" }))))
  const owner = { ...a, relationships: items, extra: {
    importArtifactId: "new", importRelationshipLabels: { [first]: "同窗", [second]: "" },
  } }
  const people = [owner, b]
  const [named, missing] = entriesFor(owner, {})
  const filled = fillLabels({}, people, new Set(), [
    { entry: named, name: "不覆盖" }, { entry: missing, name: "同乡" },
  ])
  const labels = resolveLabels(filled, people, new Set())
  assert.deepEqual(entriesFor(owner, labels).map(e => e.name), ["同窗", "同乡"])
  for (const [name, sync] of [["", false], ["好友", true]] as const) {
    const plan = planEdit(owner, target, labels, { out: { name, description: items[0].description } }, { out: named })
    const state = publishLabels(filled, plan, new Set(), sync)
    const reopened = resolveLabels(JSON.parse(JSON.stringify(state)), people, new Set())
    assert.deepEqual(entriesFor(owner, reopened).map(e => e.name), [name, "同乡"])
  }
})

test("自动补名只写对应待提交侧，保留显式配对、原有名称与撤销基线", () => {
  const plan = planEdit(a, target, {}, {
    out: { name: "", description: "甲向乙拜师。" },
    in: { name: "", description: "乙收下了甲。" },
  })
  const staged = new Set(["a", "b"])
  const state = publishLabels({}, plan, staged)
  const people = apply([a, b], plan)
  const library = resolveLabels(state, people, staged)
  const { out, in: peer } = groupsFor("a", people, library)[0].sets[0]
  const names = [{ entry: out!, name: "徒弟" }, { entry: peer!, name: "师父" }]
  const filled = fillLabels(state, people, staged, names)
  assert.deepEqual(resolveLabels(filled, [a, b], new Set()), { a: {}, b: {} })
  const saved = people.map(p => ({ ...p, version: 5 }))
  const group = groupsFor("a", saved, resolveLabels(filled, saved, new Set()))[0]
  assert.equal(group.sets.length, 1)
  assert.equal(group.sets[0].out!.pair, out!.pair)
  assert.deepEqual(group.rows.map(r => r.label), ["徒弟", "师父"])
  assert.equal(fillLabels(filled, people, staged, [{ entry: out!, name: "改写" }]), filled)
  assert.equal(fillLabels(state, [a, b], new Set(), names), state)
  assert.equal(fillLabels(state, saved, new Set(), names), state)
  assert.deepEqual(state.a.saved, {})
  assert.equal(resolveLabels(state, people, staged).a[Object.keys(library.a)[0]].name, "")
})

test("重复介绍按序号独立补名，手动名、已变更介绍不接收旧回复", () => {
  const owner = person("a", "甲", [rel("b"), rel("b")])
  const [first, second] = entriesFor(owner, {})
  const plan = planEdit(owner, target, {}, { out: { name: "手工", description: "原文" } }, { out: first })
  const state = publishLabels({}, plan, new Set())
  const names = [{ entry: first, name: "旧识" }, { entry: second, name: "同乡" }]
  const filled = fillLabels(state, [owner, b], new Set(), names)
  assert.deepEqual(entriesFor(owner, resolveLabels(filled, [owner, b], new Set())).map(e => e.name), ["手工", "同乡"])
  const changed = person("a", "甲", [rel("b", "已改动")])
  assert.equal(fillLabels(state, [changed, b], new Set(), names), state)
})
