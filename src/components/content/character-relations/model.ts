import { fingerprint, relationshipKeys } from "../../../lib/relationship-fingerprint"
import { explicitRelationshipLabel, isRelationshipLabel } from "../../../lib/relationship-label"
import { normalizeRelationNetwork, type RelationRow } from "../../../lib/relationship-rules"
import { normalizeAliases, normalizeRelationships, type CharacterRecord, type RelationshipItem } from "../types"

export type Direction = "out" | "in"
export interface Label {
  name: string
  pair?: string
}
export type Labels = Record<string, Label>
export type Library = Record<string, Labels>
export interface Entry extends Label {
  index: number
  owner: CharacterRecord
  item: RelationshipItem
  key: string
}
export interface Sides {
  out?: Entry
  in?: Entry
}
export interface Row extends Sides {
  label: string
  dir: Direction | "both"
}
export interface RelationSet extends Sides {
  rows: Row[]
}
export interface Target {
  name: string
  person?: CharacterRecord
}
export interface Group extends Target {
  key: string
  sets: RelationSet[]
  rows: Row[]
}
export interface Change {
  owner: CharacterRecord
  items: RelationshipItem[]
  labels: Labels
}
export interface Field {
  name: string
  description: string
}
export type Draft = Partial<Record<Direction, Field>>
export const directions = ["out", "in"] as const

export { fingerprint }

export function signature(items: RelationshipItem[]) {
  return fingerprint(JSON.stringify(relationshipKeys(items)))
}

export function labelsFor(rows: Array<Pick<Entry, "name" | "pair" | "item">>): Labels {
  const ids = relationshipKeys(rows.map((row) => row.item))
  const labels: Labels = {}
  rows.forEach(({ name, pair }, i) => {
    labels[ids[i]] = pair ? { name, pair } : { name }
  })
  return labels
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

export function entriesFor(owner: CharacterRecord, library: Library): Entry[] {
  const items = normalizeRelationships(owner.relationships)
  const ids = relationshipKeys(items)
  const extra = isRecord(owner.extra) ? owner.extra : undefined
  const imported = isRecord(extra?.importRelationshipLabels) ? extra.importRelationshipLabels : undefined
  const fromImport = typeof extra?.importArtifactId === "string" && !!extra.importArtifactId.trim()
  const legacy = fromImport && !("importRelationshipLabels" in extra)
  return items.map((item, index) => {
    const key = ids[index]
    const saved = library[owner.id]?.[key]
    const label = imported?.[key]
    const initial = typeof label === "string"
      ? label
      : item.description.match(/^\s*\*\*([^*\n]{1,6})\*\*(?:\s|[：:，。]|$)/u)?.[1].trim()
    const fallback = initial ?? (legacy ? explicitRelationshipLabel(owner.name, item) : "")
    return {
      owner,
      item,
      index,
      key: owner.id + "/" + key,
      name: saved?.name ?? (fromImport && !isRelationshipLabel(fallback, owner.name, item.target) ? "" : fallback),
      pair: saved?.pair,
    }
  })
}

const displayName = (name: string, collegial: boolean) => collegial && name === "同事" ? "同僚" : name

export function tagRows(out?: Entry, incoming?: Entry, collegial = false): Row[] {
  const left = displayName(out?.name ?? "", collegial)
  const right = displayName(incoming?.name ?? "", collegial)
  if (out && incoming && left && left === right)
    return [{ dir: "both", label: left, out, in: incoming }]
  const rows: Row[] = []
  if (out) rows.push({ dir: "out", label: left || "本方记录", out })
  if (incoming) rows.push({ dir: "in", label: right || "对方记录", in: incoming })
  return rows
}

function matchEntries(out: Entry[], incoming: Entry[], collegial: boolean) {
  const used = new Set<Entry>()
  const partners = new Map<Entry, Entry>()
  // Reserve explicit pairs before matching names, including duplicate names on the same line.
  for (const explicit of [true, false])
    for (const a of out) {
      if (partners.has(a)) continue
      const b = incoming.find(
        (b) => !used.has(b) && (explicit ? a.pair && a.pair === b.pair :
          a.name && displayName(a.name, collegial) === displayName(b.name, collegial))
      )
      if (b) {
        used.add(b)
        partners.set(a, b)
      }
    }
  const sets: RelationSet[] = out.map((a) => ({ out: a, in: partners.get(a), rows: tagRows(a, partners.get(a), collegial) }))
  for (const b of incoming) if (!used.has(b)) sets.push({ in: b, rows: tagRows(undefined, b, collegial) })
  for (const dir of directions) {
    const unnamed = sets.flatMap((s) => s.rows).filter((r) => r.dir === dir && !r[dir]?.name)
    if (unnamed.length > 1)
      unnamed.forEach((r, i) => {
        r.label += i + 1
      })
  }
  return sets
}

export function groupsFor(selfId: string, people: CharacterRecord[], library: Library): Group[] {
  const byId = new Map(people.map((p) => [p.id, p]))
  const byName = new Map<string, CharacterRecord | undefined>()
  for (const p of people) {
    const n = p.name.trim()
    if (n) byName.set(n, byName.has(n) ? undefined : p)
  }
  const self = byId.get(selfId)
  if (!self) return []
  const collegial = new Set<string>()
  const groups = new Map<string, Target & { out: Entry[]; in: Entry[] }>()
  function add(key: string, target: Target, dir: Direction, entry: Entry) {
    const g = groups.get(key) ?? { ...target, out: [] as Entry[], in: [] as Entry[] }
    g[dir].push(entry)
    groups.set(key, g)
  }
  const resolve = (r: RelationshipItem) => (r.characterId ? byId.get(r.characterId) : byName.get(r.target.trim()))
  function noteLabel(entry: Entry, other?: CharacterRecord) {
    if (entry.name !== "同僚" || !other) return
    collegial.add(entry.owner.id)
    collegial.add(other.id)
  }
  for (const entry of entriesFor(self, library)) {
    const r = entry.item
    const person = resolve(r)
    noteLabel(entry, person)
    const name = person?.name || r.target.trim()
    const key =
      person?.id ?? (r.characterId ? "missing:" + r.characterId : name ? "text:" + name : "empty:" + entry.index)
    add(key, { name, person: person?.id === selfId ? undefined : person }, "out", entry)
  }
  for (const peer of people) {
    if (peer.id === selfId) continue
    for (const entry of entriesFor(peer, library)) {
      const other = resolve(entry.item)
      noteLabel(entry, other)
      if (other?.id === self.id) add(peer.id, { name: peer.name, person: peer }, "in", entry)
    }
  }
  return Array.from(groups, ([key, { name, person, out, in: incoming }]) => {
    const sets = matchEntries(out, incoming, !!person && (collegial.has(selfId) || collegial.has(person.id)))
    return { key, name, person, sets, rows: sets.flatMap((s) => s.rows) }
  })
}

export const rowStamp = (rows: RelationRow[]) =>
  JSON.stringify(rows.map((r) => [r.item.characterId ?? null, r.item.target, r.item.description, r.name, r.pair]))

// Keep original indexes until all user or AI edits are applied. Group rules
// can touch a third person, so include them in the same transaction and undo.
export function normalizeEdits(
  self: CharacterRecord,
  people: CharacterRecord[],
  library: Library,
  rows: Map<string, RelationRow[]>,
  peers: Set<string>
) {
  if (!peers.size) return rows
  const network = people.filter(p => p.novelId === self.novelId).map(p => ({
    id: p.id,
    name: p.name,
    aliases: normalizeAliases(p.aliases),
    rows: rows.get(p.id) ?? entriesFor(p, library).map(({ item, name, pair }) => ({ item, name, pair })),
  }))
  const normalized = normalizeRelationNetwork(network, new Set([self.id]), peers)
  const result = new Map(rows)
  for (const person of network) {
    const next = normalized.get(person.id)
    if (next && rowStamp(next) !== rowStamp(person.rows)) result.set(person.id, next)
  }
  return result
}

export function planEdit(
  self: CharacterRecord,
  target: Target,
  library: Library,
  draft: Draft,
  old: Sides = {},
  people: CharacterRecord[] = []
): Change[] {
  if (target.person?.id === self.id) throw new Error("请选择其他角色。")
  if (target.person && target.person.novelId !== self.novelId) throw new Error("请选择本作品中的角色。")
  if (draft.in && !target.person) throw new Error("请先选择已建档的角色。")
  const pair =
    draft.out && draft.in
      ? old.out?.pair || old.in?.pair || crypto.randomUUID()
      : !old.in && draft.out
        ? old.out?.pair
        : !old.out && draft.in
          ? old.in?.pair
          : undefined
  const pending = new Map<string, RelationRow[]>()
  for (const dir of directions) {
    const before = old[dir],
      field = draft[dir]
    if (!before && !field) continue
    const owner = dir === "out" ? self : target.person
    const other = dir === "out" ? target : { name: self.name, person: self }
    if (!owner) throw new Error("找不到记录所属的角色。")
    const list = entriesFor(owner, library)
    if (
      before &&
      (before.owner.version !== owner.version ||
        before.key !== list[before.index]?.key ||
        signature(normalizeRelationships(before.owner.relationships)) !== signature(list.map((e) => e.item)))
    )
      throw new Error("关系记录已变化，请重新打开。")
    if (field) {
      if (field.description.length > 500) throw new Error("每份关系介绍最多 500 字。")
      const name = field.name.trim()
      if ([...name].length > 6) throw new Error("关系名称最多 6 字。")
      const index = before?.index ?? list.length
      const link =
        before?.item.target.trim() || before?.item.characterId
          ? before!.item
          : { target: other.name.trim(), characterId: other.person?.id ?? null }
      if (!link.target && !link.characterId) throw new Error("请填写关系对象。")
      const item = { target: link.target, description: field.description, characterId: link.characterId }
      list[index] = { owner, item, index, name, pair, key: "" }
    } else if (before) {
      list.splice(before.index, 1)
    }
    pending.set(owner.id, list.map(({ name, item, pair }) => ({ name, item, pair })))
  }
  const byId = new Map(people.map(p => [p.id, p]))
  byId.set(self.id, self)
  if (target.person) byId.set(target.person.id, target.person)
  const key = target.person?.id ?? (old.out?.item.characterId
    ? "missing:" + old.out.item.characterId
    : "text:" + target.name.trim())
  const final = draft.out || draft.in
    ? normalizeEdits(self, [...byId.values()], library, pending, new Set([key]))
    : pending
  const changes: Change[] = []
  for (const [id, list] of final) {
    const owner = byId.get(id)!
    if (rowStamp(entriesFor(owner, library)) === rowStamp(list)) continue
    if (list.length > 50) throw new Error(owner.name + " 已有 50 条关系，请先移除一条。")
    if (list.some((e) => e.item.target.length > 100 || e.item.description.length > 500))
      throw new Error("关系对象最多 100 字，每份介绍最多 500 字。请先修正超长记录。")
    const items = list.map((e) => e.item)
    changes.push({ owner, items, labels: labelsFor(list) })
  }
  return changes
}
