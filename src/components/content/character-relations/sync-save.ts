import type { QueryClient } from "@tanstack/react-query"
import { useChatStore } from "@/stores/chat"
import { scopeKey } from "./staging"
import { clearStagedSnapshot, useStagedChangesStore } from "@/stores/staged-changes"
import { apiSend, ApiError } from "../api"
import { normalizeRelationships, type CharacterRecord, type RelationshipItem } from "../types"
import type { useLabels } from "./labels"
import { entriesFor, groupsFor, labelsFor, rowStamp, type Change, type Entry, type Library } from "./model"
import { acknowledge, digest } from "./sync-history"
import type { planSync } from "./sync-plan"

type Labels = ReturnType<typeof useLabels>
type Receipt = Pick<CharacterRecord, "id" | "version" | "relationships">
type Cache = { characters: CharacterRecord[] }
const target = (i: RelationshipItem) => (i.characterId ? "id:" + i.characterId : "name:" + i.target.trim())
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// An owner stores all outgoing edges in one array. For a mixed draft use only
// the changed, non-draft targets, preserving the other rows and their order.
export function persistedPlan(
  change: Change,
  owner: CharacterRecord,
  library: Library,
  baseline: Library
): Change {
  const before = entriesFor(change.owner, library)
  const saved = entriesFor(owner, baseline)
  if (rowStamp(before) === rowStamp(saved)) return { ...change, owner }
  const after = entriesFor({ ...owner, relationships: change.items }, { [owner.id]: change.labels })
  const rows = (entries: Entry[], key: string) =>
    entries.filter((e) => target(e.item) === key).map((e) => [e.item, e.name, e.pair])
  const manual = new Set<string>()
  for (const key of new Set([...before, ...after, ...saved].map((e) => target(e.item)))) {
    const current = rows(before, key)
    if (equal(current, rows(saved, key))) continue
    if (!equal(current, rows(after, key))) throw Error("手动修改尚未发送，已跳过这段关系。")
    manual.add(key)
  }
  // Preserve the normalized plan's order. Replacing all rows for a given
  // target together would pull unrelated layers across intervening peers.
  const merged = after.filter(e => !manual.has(target(e.item)))
  let floor = 0
  for (const [i, entry] of saved.entries()) {
    const key = target(entry.item)
    if (!manual.has(key)) continue
    const count = saved.slice(0, i).filter(e => target(e.item) === key).length
    const slot = after.filter(e => target(e.item) === key)[count]
    // A deleted draft target has no slot. Restore it beside the next
    // surviving original row, keeping saved rows in their relative order.
    const anchor = slot
      ? after.slice(after.indexOf(slot) + 1).find(e => !manual.has(target(e.item)))
      : saved.slice(i + 1).find(e => merged.some(r => r.key === e.key))
    const index = Math.max(floor, anchor ? merged.findIndex(e => e.key === anchor.key) : Math.min(i, merged.length))
    merged.splice(index, 0, entry)
    floor = index + 1
  }
  return { owner, items: merged.map((e) => e.item), labels: labelsFor(merged) }
}

export async function saveSync(
  result: ReturnType<typeof planSync>,
  saved: CharacterRecord[],
  labels: Labels,
  client: QueryClient,
  track?: (version: number) => void,
  valid: () => boolean = () => true
) {
  const { plan, journal } = result
  if (!plan.length) return journal
  const { selfId } = journal
  const byId = new Map(saved.map((p) => [p.id, p]))
  const self = byId.get(selfId)!
  const { novelId } = self
  const key = ["characters", novelId]
  const active = () => scopeKey(useChatStore.getState().accountId, novelId) === labels.key
  if (!active() || !valid()) throw Error("账户或角色已变化，请重新核对。")
  const store = useStagedChangesStore
  const batches = store.getState().batches
  const persisted = plan.map((c) => {
    const owner = byId.get(c.owner.id)
    if (!owner || owner.version !== c.owner.version) throw Error("角色资料已变化。")
    return persistedPlan(c, owner, labels.library, labels.savedLibrary)
  })
  const changes = persisted
    .filter((c) => !equal(normalizeRelationships(c.owner.relationships), normalizeRelationships(c.items)))
    .map((c) => ({
      id: c.owner.id,
      expectedVersion: c.owner.version,
      relationships: normalizeRelationships(c.items),
    }))
  const versions = new Map<string, number>()
  if (changes.length) {
    // Even when only one direction changes, check the other end's version
    // inside the transaction. Read guards use saved rows, not editor drafts.
    const guards = new Set([selfId])
    for (const c of changes) {
      const initial = normalizeRelationships(byId.get(c.id)!.relationships)
      for (const row of [...initial, ...c.relationships]) {
        const id = row.characterId
        if (
          id &&
          byId.has(id) &&
          !equal(
            initial.filter((i) => i.characterId === id),
            c.relationships.filter((i) => i.characterId === id)
          )
        )
          guards.add(id)
      }
    }
    for (const id of guards) {
      if (changes.some((c) => c.id === id)) continue
      const p = byId.get(id)!
      changes.push({ id, expectedVersion: p.version, relationships: normalizeRelationships(p.relationships) })
    }
    if (changes.length > 51) throw Error("一次最多保存 51 位人物，请逐项撤销。")
    try {
      await client.cancelQueries({ queryKey: key, exact: true })
      if (!active() || !valid() || store.getState().batches !== batches)
        throw new ApiError("暂存已变化，请重新核对。", 409)
      const receipt = await apiSend<{ characters: Receipt[] }>(
        `/api/novels/${novelId}/characters/assist`,
        "POST",
        { kind: "relationshipCommit", selfId, changes }
      )
      for (const c of changes) {
        const p = receipt.characters?.find((p) => p.id === c.id)
        if (
          !p ||
          !Number.isInteger(p.version) ||
          p.version < c.expectedVersion ||
          !equal(normalizeRelationships(p.relationships), c.relationships)
        )
          throw Error()
        versions.set(p.id, p.version)
      }
    } catch (e) {
      if (active()) void client.invalidateQueries({ queryKey: key })
      if (e instanceof ApiError) throw e
      throw Error("未收到完整保存回执，请刷新人物关系后核对。")
    }
  }
  if (!active()) throw Error("账户已切换，请返回原作品核对保存结果。")
  for (const id of versions.keys()) clearStagedSnapshot(`/api/novels/${novelId}/characters/${id}`)
  const merged = saved.map((p) => {
    const change = persisted.find((c) => c.owner.id === p.id)
    return change ? { ...p, relationships: change.items, version: versions.get(p.id) ?? p.version } : p
  })
  const library = {
    ...labels.savedLibrary,
    ...Object.fromEntries(persisted.map((c) => [c.owner.id, c.labels])),
  }
  const updated = new Map(plan.map((c) => [c.owner.id, c]))
  const drafts = plan
    .filter((c) => labels.staged.has(c.owner.id))
    .map((c) => ({ ...c, owner: { ...c.owner, version: versions.get(c.owner.id) ?? c.owner.version } }))
  const current = store.getState().batches
  const touches = (b: (typeof batches)[string]) =>
    b.changes.some((c) => c.targetKind === "CHARACTER" && updated.has(c.targetId))
  const newer = client
    .getQueryData<Cache>(key)
    ?.characters.some((p) => p.version > (versions.get(p.id) ?? Infinity))
  if (
    newer ||
    [...Object.values(current), ...Object.values(batches)].some(
      (b) => touches(b) && current[b.batchKey] !== batches[b.batchKey]
    )
  ) {
    void client.invalidateQueries({ queryKey: key })
    throw Error("保存期间手动修改已变化，请核对最新版本。")
  }
  // Rebase only patches that already existed. No new change enters the send queue.
  const next = { ...current }
  for (const batch of Object.values(current)) {
    if (batch.novelId !== novelId || !touches(batch)) continue
    next[batch.batchKey] = {
      ...batch,
      changes: batch.changes.map((c) => {
        const patch = updated.get(c.targetId)
        if (!patch || c.targetKind !== "CHARACTER") return c
        const body = c.request.body as Record<string, unknown>
        return {
          ...c,
          request: {
            ...c.request,
            body: {
              ...body,
              expectedVersion: versions.get(c.targetId) ?? patch.owner.version,
              ...("relationships" in body ? { relationships: patch.items } : {}),
            },
          },
        }
      }),
    }
  }
  const before = new Map(groupsFor(selfId, saved, labels.savedLibrary).map((g) => [g.key, digest(g)]))
  const changed = groupsFor(selfId, merged, library).filter((g) => before.get(g.key) !== digest(g))
  try {
    labels.publishSync(persisted, drafts)
    acknowledge(labels.key, selfId, changed, true)
  } catch (error) {
    if (versions.size) throw Error("关系记录已写入，但本机名称未能保存，请核对并重新同步。")
    throw error
  } finally {
    if (versions.size) {
      const version = versions.get(selfId)
      if (version !== undefined && version !== self.version) track?.(version)
      for (const id of versions.keys()) {
        const base = journal.base.get(id)
        if (base) journal.base.set(id, { ...base, version: versions.get(id)! })
      }
      if (Object.values(next).some((b) => current[b.batchKey] !== b)) store.setState({ batches: next })
      client.setQueryData<Cache>(key, (old) =>
        old
          ? {
              ...old,
              characters: old.characters.map((p) => {
                const version = versions.get(p.id)
                if (version === undefined || p.version > version) return p
                return { ...p, version, relationships: merged.find((c) => c.id === p.id)!.relationships }
              }),
            }
          : old
      )
      void client.invalidateQueries({ queryKey: ["novels", novelId] })
    }
  }
  return journal
}
