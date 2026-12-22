import type { SyncPeer, SyncProposal } from "@/lib/ai/relationship-sync"
import { relationshipKeys } from "@/lib/relationship-fingerprint"
import { relationshipRule } from "@/lib/relationship-rules"
import { useStagedChangesStore } from "@/stores/staged-changes"
import { buildTabId } from "@/stores/tabs"
import type { CharacterRecord } from "../types"
import { entriesFor, groupsFor, labelsFor, normalizeEdits, rowStamp as stamp, type Change, type Entry, type Field, type Group, type Library } from "./model"
import { prepareStage } from "./staging"

type Job = {
  key: string
  peer: SyncPeer
  group: Group
  stamp: string
  approved: string
}
const field = (entry?: Entry) => entry && { name: entry.name, description: entry.item.description }

// Keep free targets even if no character exists. Never attach a broken ID to a
// different character that happens to have the same display name.
export function syncTargets(self: CharacterRecord, people: CharacterRecord[], groups: Group[]) {
  const linked = new Set(groups.map((g) => g.person?.id))
  const candidates = [...groups]
  for (const person of people) {
    if (person.id !== self.id && person.novelId === self.novelId && !linked.has(person.id)) {
      candidates.push({ key: person.id, name: person.name, person, sets: [], rows: [] })
    }
  }
  const jobs: Job[] = []
  const skipped: string[] = []
  let missing = 0
  for (const group of candidates) {
    const { person, name, key } = group
    const entries = group.sets.flatMap((s) => [s.out, s.in]).filter((e): e is Entry => !!e)
    missing += entries.filter((e) => !e.name.trim()).length
    if (
      !name.trim() ||
      name.length > 100 ||
      group.sets.filter((s) => s.out).length > 50 ||
      group.sets.filter((s) => s.in).length > 50 ||
      entries.some((e) => e.item.description.length > 500 || [...e.name].length > 6)
    ) {
      skipped.push((name || "未填写对象") + "的资料缺失或超出长度限制")
      continue
    }
    const peer: SyncPeer = {
      id: person?.id ?? null,
      name,
      sets: group.sets.map((s) => ({ out: field(s.out), in: field(s.in) })),
    }
    const approved = JSON.stringify([
      self.id,
      self.name,
      peer,
      entries.map((e) => [e.key, e.pair, e.item.target]),
    ])
    const stamp = JSON.stringify([approved, person?.version, entries.map(e => e.index)])
    jobs.push({ key, group, peer, stamp, approved })
  }
  return { jobs, missing, skipped }
}

type Row = Pick<Entry, "item" | "name" | "pair">
type Baseline = { rows: Row[]; staged: boolean; version: number; expected: string }
type Adjustment = {
  groupKey: string
  newLink: boolean
  from: string
  to: string
  peerName: string
  person?: CharacterRecord
  side: "out" | "in"
  kind: string
  source: string
  before?: Field
  after: Field
  undone: boolean
  ownerId: string
  index?: number
  oppositeIndex?: number
  pair: string
}
export type Journal = { selfId: string; base: Map<string, Baseline>; changes: Adjustment[] }

// A successful save can compact the centre's array or advance a pending
// peer's version via a new group link. Reconstruct only those changes using
// the committed plan. Never refresh from live drafts or extend the queue.
export function rebaseSyncQueue(
  queue: Job[],
  stamps: ReadonlyMap<string, string>,
  roster: CharacterRecord[],
  library: Library,
  plan: Change[],
  journal: Journal
) {
  if (!queue.length || !plan.length) return queue
  const changes = new Map(plan.map(c => [c.owner.id, c]))
  const labels = { ...library }
  const people = roster.map(p => {
    const change = changes.get(p.id)
    if (!change) return p
    labels[p.id] = change.labels
    return { ...p, relationships: change.items, version: journal.base.get(p.id)?.version ?? p.version }
  })
  const targets = syncTargets(people[0], people, groupsFor(journal.selfId, people, labels))
  const byKey = new Map(targets.jobs.map(j => [j.key, j]))
  return queue.map(job => {
    const next = byKey.get(job.key)
    return stamps.get(job.key) === job.stamp && next?.approved === job.approved ? next : job
  })
}

function adjustments(self: CharacterRecord, jobs: Job[], proposals: SyncProposal[], base: Map<string, Baseline>) {
  // A previously synced peer may have merged or moved a row, changing later
  // array indexes. The journal replays against the original uncompressed rows.
  function originalIndex(entry?: Entry) {
    if (!entry) return
    const original = base.get(entry.owner.id)
    if (!original) return entry.index
    const keys = relationshipKeys(original.rows.map(r => r.item))
    const index = keys.findIndex(k => entry.owner.id + "/" + k === entry.key)
    if (index < 0) throw Error("关系记录已变化，请重新同步。")
    return index
  }
  const ids = new Map<string, string>()
  const seen = new Set<string>()
  const changes: Adjustment[] = []
  for (const { peer, slot, side, name, description, source } of proposals) {
    const target = jobs[peer]?.group
    if (!target || (side === "in" && !target.person) || slot < 0 || slot >= Math.max(1, target.sets.length))
      throw Error("模型返回了无效的关系段或方向。")
    const key = peer + "/" + slot
    if (seen.has(key + side)) throw Error("模型重复修改同一条关系。")
    seen.add(key + side)
    const set = target.sets[slot]
    // A transaction and membership of the same group describe independent
    // facts. Keep the original slot and let normalization merge like layers.
    const proposed = relationshipRule(name).name
    const otherLayer = (entry?: Entry) => {
      if (!entry) return false
      const current = relationshipRule(entry.name).name
      const collective = (s: string) => ["同事", "同僚", "同门"].includes(s)
      return (collective(current) && proposed === "交易") || (current === "交易" && collective(proposed))
    }
    const additive = otherLayer(set?.[side])
    const old = additive ? undefined : set?.[side]
    if (old?.name === name && old.item.description === description) continue
    const partner = set?.[side === "in" ? "out" : "in"]
    const opposite = otherLayer(partner) ? undefined : partner
    const pairKey = additive || otherLayer(partner) ? key + "/" + (proposed === "交易" ? "trade" : "group") : key
    const pair = ids.get(pairKey) ?? old?.pair ?? opposite?.pair ?? crypto.randomUUID()
    ids.set(pairKey, pair)
    changes.push({
      groupKey: target.key,
      newLink: !set || additive,
      from: side === "out" ? self.name : target.name,
      to: side === "in" ? self.name : target.name,
      peerName: target.name,
      person: target.person,
      ownerId: side === "out" ? self.id : target.person!.id,
      side,
      index: originalIndex(old),
      oppositeIndex: originalIndex(opposite),
      pair,
      kind: !old
        ? set && !additive
          ? side === "in"
            ? "补对方记录"
            : "补本方记录"
          : "新增关系"
        : !old.name && old.item.description === description
          ? "补全名称"
          : "更新关系",
      before: field(old),
      after: { name, description },
      source,
      undone: false,
    })
  }
  return changes
}

export function journalCurrent(journal: Journal, people: CharacterRecord[], library: Library) {
  const byId = new Map(people.map((p) => [p.id, p]))
  return [...journal.base].every(([id, b]) => {
    const owner = byId.get(id)
    return owner && owner.version === b.version && stamp(entriesFor(owner, library)) === b.expected
  })
}

// Rebuild from the pre-sync rows, never by deleting a matching label or by
// reversing array positions after other insertions. A saved or hand-modified
// record invalidates replay. Other staged fields stay owned by their editor.
export function planSync(
  selfFirst: CharacterRecord[],
  library: Library,
  previous: Journal | undefined,
  jobs: Job[],
  proposals: SyncProposal[],
  toggle?: { index?: number }
) {
  const self = selfFirst[0]
  const byId = new Map(selfFirst.map((p) => [p.id, p]))
  if (previous && (self.id !== previous.selfId || !journalCurrent(previous, selfFirst, library)))
    throw Error("人物关系已变化，为保留手工修改，请重新同步。")
  const base = new Map(previous?.base)
  const changes = [...(previous?.changes ?? []), ...adjustments(self, jobs, proposals, base)]
  if (toggle) {
    const undoAll = changes.some((c) => !c.undone)
    changes.forEach((c, i) => {
      if (toggle.index === undefined || toggle.index === i)
        changes[i] = { ...c, undone: toggle.index === undefined ? undoAll : !c.undone }
    })
  }
  const batch =
    useStagedChangesStore.getState().batches[buildTabId("character", self.novelId, { refId: self.id })]
  const rows = new Map<string, Row[]>()
  function edit(id: string) {
    let list = rows.get(id)
    if (list) return list
    const owner = byId.get(id)
    if (!owner) throw Error("记录所属人物不存在。")
    if (!base.has(id)) {
      const values = entriesFor(owner, library).map(({ name, item, pair }) => ({ name, item, pair }))
      const staged = !!batch?.changes.some(
        (c) =>
          c.targetKind === "CHARACTER" &&
          c.targetId === id &&
          c.items.some((it) => it.field === "relationships")
      )
      base.set(id, { rows: values, version: owner.version, staged, expected: stamp(values) })
    }
    list = base.get(id)!.rows.map((r) => ({ ...r }))
    rows.set(id, list)
    return list
  }
  for (const id of base.keys()) edit(id)
  const paired = new Set(changes.filter((c) => !c.undone && c.index === undefined).map((c) => c.pair))
  for (const c of changes) {
    if (c.undone) continue
    const list = edit(c.ownerId)
    const targetId = c.side === "in" ? self.id : c.person?.id
    const old = c.index === undefined ? undefined : list[c.index]
    const item = old?.item ?? { target: c.to, characterId: targetId ?? null }
    const pair = paired.has(c.pair) || c.oppositeIndex !== undefined ? c.pair : old?.pair
    const row = { name: c.after.name, pair, item: { ...item, description: c.after.description } }
    if (c.index === undefined) list.push(row)
    else list[c.index] = row
    if (c.oppositeIndex !== undefined && targetId) edit(targetId)[c.oppositeIndex].pair = c.pair
  }
  // Always derive from the immutable pre-sync lists. Undoing the originating
  // link also undoes its reverse and group effects, including on third parties.
  const peers = new Set(changes.filter(c => !c.undone).map(c => c.groupKey))
  const normalized = normalizeEdits(self, selfFirst, library, rows, peers)
  const restore = new Set<string>()
  const plan: Change[] = []
  for (const [id, list] of normalized) {
    const owner = byId.get(id)!
    if (!base.has(id)) edit(id)
    const old = base.get(id)!
    const expected = stamp(list)
    if (old.expected === expected) continue
    if (list.length > 50) throw Error(owner.name + " 的关系将超过 50 条，未应用。")
    const items = list.map((r) => r.item)
    const original = old.rows.map((r) => r.item)
    if (!old.staged && JSON.stringify(original) === JSON.stringify(items)) restore.add(id)
    if (
      items.some((i) => i.target.length > 100 || i.description.length > 500) &&
      JSON.stringify(original) !== JSON.stringify(items)
    )
      throw Error(owner.name + " 的关系资料超出长度限制，请先修正。")
    plan.push({ owner, items, labels: labelsFor(list) })
    base.set(id, { ...old, expected })
  }
  return { plan, restore, journal: { selfId: self.id, base, changes } }
}

// Preflight a whole peer at a time. Keep one atomic write for the accepted
// proposals even when a peer is at capacity or open in another editor.
export function planBatch(
  roster: CharacterRecord[],
  library: Library,
  journal: Journal | undefined,
  jobs: Job[],
  proposals: SyncProposal[]
) {
  let result: ReturnType<typeof planSync> | undefined
  let kept: SyncProposal[] = []
  const issues: string[] = []
  const failed: string[] = []
  for (const [i, job] of jobs.entries()) {
    const rows = proposals.filter((p) => p.peer === i)
    if (!rows.length) continue
    const next = kept.concat(rows)
    try {
      const candidate = planSync(roster, library, journal, jobs, next)
      prepareStage(roster[0], candidate.plan, candidate.restore)
      result = candidate
      kept = next
    } catch (error) {
      failed.push(job.key)
      issues.push(job.peer.name + " 未应用。" + (error as Error).message)
    }
  }
  return { result, issues, failed }
}
