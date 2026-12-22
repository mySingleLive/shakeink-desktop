import { useMemo } from "react"
import { useStagedChangesStore, type StagedBatch } from "@/stores/staged-changes"
import { buildTabId } from "@/stores/tabs"
import { deriveStagedItems, stagedDataFields } from "@/lib/staged-save"
import { normalizeRelationships, type CharacterRecord } from "../types"
import { entriesFor, type Change, type Library } from "./model"

type Batches = Record<string, StagedBatch>
const tabId = (novelId: string, refId: string) => buildTabId("character", novelId, { refId })
export const scopeKey = (accountId: string | null, novelId: string) =>
  "shakeink:relationship-labels:" + JSON.stringify([accountId, novelId])

export function draftCharacters(novelId: string, people: CharacterRecord[], batches: Batches) {
  const updates = new Map<string, Record<string, unknown>>()
  for (const batch of Object.values(batches)) {
    if (batch.novelId !== novelId) continue
    for (const change of batch.changes) {
      if (change.targetKind === "CHARACTER" && change.op === "modify")
        updates.set(change.targetId, stagedDataFields(change.request.body))
    }
  }
  return people.map((p) => (updates.has(p.id) ? { ...p, ...updates.get(p.id) } : p))
}

export function useCharacterDrafts(novelId: string, people?: CharacterRecord[]) {
  const batches = useStagedChangesStore((s) => s.batches)
  return useMemo(() => draftCharacters(novelId, people ?? [], batches), [novelId, people, batches])
}

export function latestRelationships(novelId: string, person: CharacterRecord) {
  return normalizeRelationships(
    draftCharacters(novelId, [person], useStagedChangesStore.getState().batches)[0].relationships
  )
}

export function assertCharacterWritable(novelId: string, id: string, sourceId = id) {
  const batches = useStagedChangesStore.getState().batches
  for (const batch of Object.values(batches)) {
    if (batch.novelId !== novelId) continue
    const related = batch.changes.filter((c) => c.targetKind === "CHARACTER" && c.targetId === id)
    if (related.some((c) => c.op === "delete")) throw new Error("角色已暂存删除，请先撤销删除。")
    if (related.length && batch.batchKey !== tabId(novelId, sourceId))
      throw new Error("请先处理「" + batch.label + "」面板的暂存修改，再编辑这段关系。")
  }
}

/** Use the same batch as the originating panel even when its peer has no open tab.
 * Preflight the entire operation before updating the store. Never replace a peer's
 * existing form patch with a relationships-only body. */
export function stagePlan(
  self: CharacterRecord,
  plan: Change[],
  publish?: (staged: Set<string>) => void,
  restore: ReadonlySet<string> = new Set(),
  manual?: ManualBaseline
) {
  prepareStage(self, plan, restore, manual)(publish)
}

type ManualBaseline = { people: CharacterRecord[]; library: Library }

// Compare the complete draft with the persisted rows, including local-only
// names. The visible before/after must tell chat what a name-only edit means.
function manualDiff(owner: CharacterRecord, change: Change, baseline: ManualBaseline) {
  const saved = baseline.people.find((p) => p.id === owner.id)
  if (!saved || saved.version !== owner.version) throw Error("角色资料已变化，请重新打开。")
  const before = entriesFor(saved, baseline.library)
  const after = entriesFor({ ...owner, relationships: change.items }, { [owner.id]: change.labels })
  const unmatched = [...after]
  const removed = before.filter((e) => {
    const i = unmatched.findIndex((r) => r.name === e.name && r.key === e.key)
    if (i < 0) return true
    unmatched.splice(i, 1)
    return false
  })
  if (!removed.length && !unmatched.length) return null
  function preview(rows: typeof before) {
    if (!rows.length) return "无记录"
    const names = rows.map((e) => e.item.target + " · " + (e.name || "未命名")).join("、")
    return (names + " — " + rows.map((e) => e.item.description).join(" / ")).slice(0, 390)
  }
  return { before: preview(removed), after: preview(unmatched) }
}

export function prepareStage(
  self: CharacterRecord,
  plan: Change[],
  restore: ReadonlySet<string>,
  manual?: ManualBaseline
) {
  const store = useStagedChangesStore.getState()
  const novelId = self.novelId
  const batchKey = tabId(novelId, self.id)
  const batch = store.batches[batchKey]
  if (batch?.phase === "chipped" && (manual || restore.size)) throw Error("请先处理已确认的暂存修改。")
  const staged = new Set<string>()
  const clean = new Set<string>()
  const patches = plan.flatMap(({ owner, items, labels }) => {
    assertCharacterWritable(novelId, owner.id, self.id)
    const prior = batch?.changes.find(
      (c) => c.targetKind === "CHARACTER" && c.targetId === owner.id && c.op === "modify"
    )
    const previous = prior?.request.body as { expectedVersion?: number; relationships?: unknown } | undefined
    const before = normalizeRelationships(owner.relationships)
    if (
      owner.novelId !== novelId ||
      (previous?.expectedVersion != null && previous.expectedVersion !== owner.version) ||
      (previous?.relationships &&
        JSON.stringify(normalizeRelationships(previous.relationships)) !== JSON.stringify(before))
    )
      throw new Error("角色资料已变化，请先处理待保存修改。")
    const difference = manual && manualDiff(owner, { owner, items, labels }, manual)
    if (restore.has(owner.id) || difference === null) {
      if (prior?.items.some((i) => i.field === "relationships")) clean.add(owner.id)
      return []
    }
    if (prior?.items.some((i) => i.field === "relationships")) staged.add(owner.id)
    if (!manual && JSON.stringify(normalizeRelationships(items)) === JSON.stringify(before)) return []
    staged.add(owner.id)
    const body = { ...previous, relationships: items, expectedVersion: owner.version }
    const diff = deriveStagedItems({
      kind: "CHARACTER",
      targetId: owner.id,
      targetLabel: owner.name,
      kindLabel: "角色",
      body: { relationships: items },
      before: { relationships: difference ? difference.before : before },
    })
    if (difference && diff[0]) Object.assign(diff[0], difference)
    return [{ owner, body, diff, prior }]
  })
  if ((batch?.changes.length ?? 0) + patches.filter((p) => !p.prior).length > 40)
    throw new Error("这批修改已达到上限，请先处理暂存修改。")
  return (publish?: (staged: Set<string>) => void) => {
    if (useStagedChangesStore.getState().batches !== store.batches)
      throw Error("暂存修改已变化，请重新核对。")
    publish?.(staged)
    // Undo just the generated relationship field. A batch may also contain
    // hand-written profile changes (or separate edits for another character).
    if (batch && clean.size) {
      const changes = batch.changes.flatMap((change) => {
        if (change.targetKind !== "CHARACTER" || change.op !== "modify" || !clean.has(change.targetId))
          return [change]
        const items = change.items.filter((item) => item.field !== "relationships")
        if (!items.length) return []
        const body = { ...(change.request.body as Record<string, unknown>) }
        delete body.relationships
        return [{ ...change, items, request: { ...change.request, body }, updatedAt: Date.now() }]
      })
      useStagedChangesStore.setState((s) => ({
        batches: { ...s.batches, [batchKey]: { ...batch, changes } },
      }))
    }
    for (const { owner, body, diff } of patches) {
      store.record(batchKey, novelId, self.name, {
        novelId,
        targetId: owner.id,
        targetKind: "CHARACTER",
        targetLabel: owner.name,
        op: "modify",
        request: { url: "/api/novels/" + novelId + "/characters/" + owner.id, method: "PATCH", body },
        items: diff,
        updatedAt: Date.now(),
      })
    }
  }
}
