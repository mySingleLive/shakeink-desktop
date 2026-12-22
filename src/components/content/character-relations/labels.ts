import { useEffect, useMemo, useSyncExternalStore } from "react"
import { z } from "zod"
import { useChatStore } from "@/stores/chat"
import { useStagedChangesStore, type StagedBatch } from "@/stores/staged-changes"
import { normalizeRelationships, type CharacterRecord } from "../types"
import { acknowledge, digest } from "./sync-history"
import { entriesFor, fingerprint, groupsFor, signature, type Change, type Entry, type Library } from "./model"
import { scopeKey } from "./staging"

const labels = z.record(z.string(), z.object({ name: z.string(), pair: z.string().optional() }))
const schema = z.record(
  z.string(),
  z.object({
    saved: labels,
    pending: z
      .object({
        at: z.number(),
        sig: z.string(),
        labels,
        dependsOn: z.string().optional(),
        targets: z.array(z.string()).optional(),
        awaitingReceipt: z.boolean().optional(),
      })
      .optional(),
  })
)
type Settings = z.infer<typeof schema>

// A staged receipt isn't a commit. Resolve each side against its own real content
// on reopen, including when another version won on only one of the characters.
function matches(p: CharacterRecord, pending: Settings[string]["pending"]) {
  return pending && pending.sig === signature(normalizeRelationships(p.relationships))
}
export function resolveLabels(state: Settings, people: CharacterRecord[], staged: Set<string>): Library {
  const result: Library = {}
  const byId = new Map(people.map((p) => [p.id, p]))
  for (const p of people) {
    const data = state[p.id]
    if (!data) continue
    const candidate = data.pending
    const gate = candidate?.dependsOn ?? p.id
    const author = byId.get(gate)
    const transaction = state[gate]?.pending
    result[p.id] =
      candidate &&
      transaction &&
      author &&
      (staged.has(gate) || (!transaction.awaitingReceipt && author.version > transaction.at)) &&
      matches(author, transaction) &&
      matches(p, candidate)
        ? candidate.labels
        : data.saved
  }
  return result
}

// Once a newer server version is visible, keep the matching labels as the
// new baseline. A later change on the peer must not undo this side's name.
export function settleLabels(state: Settings, people: CharacterRecord[], staged: Set<string>): Settings {
  const byId = new Map(people.map((p) => [p.id, p]))
  const resolved = resolveLabels(state, people, staged)
  let next = state
  for (const [id, { pending }] of Object.entries(state)) {
    if (!pending || !byId.has(id) || staged.has(id)) continue
    const gate = pending.dependsOn ?? id
    const transaction = state[gate]?.pending
    const author = byId.get(gate)
    if (!transaction || !author || staged.has(gate) || author.version <= transaction.at) continue
    if (next === state) next = { ...state }
    next[id] = { saved: resolved[id] }
  }
  return next
}

export function publishLabels(
  state: Settings,
  plan: Change[],
  staged: Set<string>,
  independent = false
): Settings {
  const next = { ...state }
  // The manual editor saves both directions as one edit. A sync can touch
  // unrelated people. Undoing one person's new record must not roll back
  // a name-only update on a different person in the same batch.
  const joint = independent ? undefined : plan.find((c) => staged.has(c.owner.id))?.owner.id
  for (const { owner, items, labels } of plan) {
    const anchor = staged.has(owner.id) ? owner.id : joint
    const data = state[owner.id]
    const old = data?.pending
    const saved =
      old && !old.awaitingReceipt && owner.version > old.at && matches(owner, old)
        ? old.labels
        : (data?.saved ?? {})
    next[owner.id] = anchor
      ? {
          saved,
          pending: {
            at: owner.version,
            sig: signature(items),
            labels,
            dependsOn: staged.has(owner.id) ? undefined : anchor,
          },
        }
      : { saved: labels }
  }
  return next
}

// Compare against the real baseline, not the previous keystroke. A deleted
// outgoing side can still leave a visible group via the incoming side.
function manualLabels(
  state: Settings,
  plan: Change[],
  staged: Set<string>,
  people: CharacterRecord[],
  library: Library,
  independent = false
) {
  const next = publishLabels(state, plan, staged, independent)
  for (const {
    owner: { id },
    items,
    labels,
  } of plan) {
    const pending = next[id].pending
    const saved = people.find((p) => p.id === id)
    if (!pending || !saved) continue
    const before = new Map(groupsFor(id, people, library).map((g) => [g.key, digest(g)]))
    const updated = people.map((p) => (p.id === id ? { ...p, relationships: items } : p))
    const after = new Map(groupsFor(id, updated, { ...library, [id]: labels }).map((g) => [g.key, digest(g)]))
    pending.targets = [...new Set([...before.keys(), ...after.keys()])]
      .filter((key) => before.get(key) !== after.get(key))
      .map(fingerprint)
    // An unrelated profile save also increments version. Only the matching
    // commit receipt proves that a name-only draft was actually submitted.
    if (!pending.dependsOn && pending.sig === signature(normalizeRelationships(saved.relationships)))
      pending.awaitingReceipt = true
  }
  return next
}

export type Suggestion = { entry: Entry; name: string }

// Only update the label layer actually displayed. A generated name on a
// staged relationship must disappear with it when that edit is reverted.
export function fillLabels(
  state: Settings,
  people: CharacterRecord[],
  staged: Set<string>,
  names: Suggestion[]
) {
  const library = resolveLabels(state, people, staged)
  const byId = new Map(people.map((p) => [p.id, p]))
  let next = state
  for (const { entry, name } of names) {
    const id = entry.owner.id
    const owner = byId.get(id)
    if (!name || !owner || owner.version !== entry.owner.version) continue
    const current = entriesFor(owner, library)[entry.index]
    if (!current || current.key !== entry.key || current.name.trim()) continue
    const key = current.key.slice(id.length + 1)
    const data = next[id] ?? { saved: {} }
    const updated = { ...library[id], [key]: { ...library[id]?.[key], name } }
    if (next === state) next = { ...state }
    next[id] =
      data.pending && data.pending.labels === library[id]
        ? { ...data, pending: { ...data.pending, labels: updated } }
        : { ...data, saved: updated }
    library[id] = updated
  }
  return next
}

const event = "character-labels-changed"
function subscribe(notify: () => void) {
  window.addEventListener(event, notify)
  window.addEventListener("storage", notify)
  return () => {
    window.removeEventListener(event, notify)
    window.removeEventListener("storage", notify)
  }
}
function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function parse(raw: string | null) {
  if (raw) {
    try {
      return schema.parse(JSON.parse(raw))
    } catch {
      /* Ignore damaged UI preferences. */
    }
  }
  return {}
}

// The panel can be in another tab or closed when the user clicks undo or
// the AI returns. Follow each batch for its lifetime under its original scope.
let watching = false
function watchDrafts() {
  if (watching) return
  watching = true
  const scopes = new WeakMap<StagedBatch, string>()
  useStagedChangesStore.subscribe((s, prev) => {
    if (s.batches === prev.batches) return
    const account = useChatStore.getState().accountId
    for (const [id, batch] of Object.entries(s.batches)) {
      const old = prev.batches[id]
      if (batch !== old)
        scopes.set(batch, (old?.changes.length && scopes.get(old)) || scopeKey(account, batch.novelId))
    }
    for (const [id, batch] of Object.entries(prev.batches)) {
      const current = s.batches[id]
      if (batch === current) continue
      const reverted = current?.revertNonce === batch.revertNonce + 1
      if (!reverted && prev.deliveries[id]?.state !== "sending") continue
      const key = scopes.get(batch) ?? scopeKey(account, batch.novelId)
      if (!reverted && key !== scopeKey(account, batch.novelId)) continue
      const removed = batch.changes.filter(
        (c) =>
          c.targetKind === "CHARACTER" &&
          c.items.some((i) => i.field === "relationships") &&
          !current?.changes.some((n) => n.targetKind === "CHARACTER" && n.targetId === c.targetId)
      )
      if (!removed.length) continue
      const next = parse(read(key))
      let dirty = false
      for (const [owner, value] of Object.entries(next)) {
        const pending = value.pending
        if (!pending) continue
        const change = removed.find((c) => c.targetId === (pending.dependsOn ?? owner))
        if (!change) continue
        if (reverted) delete value.pending
        else {
          const body = change.request.body as { expectedVersion?: number; relationships?: unknown }
          if (
            !pending.awaitingReceipt ||
            pending.at !== body.expectedVersion ||
            pending.sig !== signature(normalizeRelationships(body.relationships))
          )
            continue
          delete pending.awaitingReceipt
        }
        dirty = true
      }
      if (dirty) {
        try {
          localStorage.setItem(key, JSON.stringify(next))
          window.dispatchEvent(new Event(event))
        } catch {
          /* A failed preference write must not interrupt the chat receipt. */
        }
      }
    }
  })
}

export function useLabels(novelId: string, people: CharacterRecord[], saved = people) {
  useEffect(watchDrafts, [])
  const key = scopeKey(
    useChatStore((s) => s.accountId),
    novelId
  )
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null
  )
  const batches = useStagedChangesStore((s) => s.batches)
  const state = useMemo(() => parse(raw), [raw])
  const staged = useMemo(
    () =>
      new Set(
        Object.values(batches)
          .filter((b) => b.novelId === novelId)
          .flatMap((b) =>
            b.changes
              .filter((c) => c.targetKind === "CHARACTER" && c.items.some((i) => i.field === "relationships"))
              .map((c) => c.targetId)
          )
      ),
    [batches, novelId]
  )
  const library = useMemo(() => resolveLabels(state, people, staged), [state, people, staged])
  const savedLibrary = useMemo(() => resolveLabels(state, saved, new Set()), [state, saved])
  const settling = useMemo(() => settleLabels(state, saved, staged), [state, saved, staged])
  useEffect(() => {
    const next = settling
    if (next === state || read(key) !== raw) return
    try {
      // Acknowledging a manual edit must wait for an actual new version.
      for (const [id, value] of Object.entries(next)) {
        const pending = state[id]?.pending
        if (pending && value.saved === pending.labels) {
          const changed = groupsFor(id, saved, savedLibrary).filter((g) =>
            pending.targets?.includes(fingerprint(g.key))
          )
          acknowledge(key, id, changed, true)
        }
      }
      localStorage.setItem(key, JSON.stringify(next))
      window.dispatchEvent(new Event(event))
    } catch {
      /* The original content-addressed settings are still readable. */
    }
  }, [key, raw, saved, state, settling, savedLibrary])
  function write(next: Settings) {
    if (raw !== read(key)) throw new Error("关系名称已变化，请重新打开。")
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      throw new Error("无法保存本机关系名称，请检查本地存储空间。")
    }
    window.dispatchEvent(new Event(event))
  }
  function publish(plan: Change[], staged: Set<string>, independent = false) {
    if (
      key !== scopeKey(useChatStore.getState().accountId, novelId) ||
      batches !== useStagedChangesStore.getState().batches
    )
      throw new Error("账户或暂存内容已变化，请重新核对。")
    write(manualLabels(state, plan, staged, saved, savedLibrary, independent))
  }
  function publishSync(plan: Change[], drafts: Change[]) {
    if (key !== scopeKey(useChatStore.getState().accountId, novelId)) throw Error("账户已变化。")
    const updated = publishLabels(state, plan, new Set(), true)
    const baseline = saved.map((p) => {
      const change = plan.find((c) => c.owner.id === p.id)
      return change ? { ...p, relationships: change.items } : p
    })
    const library = { ...savedLibrary, ...Object.fromEntries(plan.map((c) => [c.owner.id, c.labels])) }
    write(manualLabels(updated, drafts, new Set(drafts.map((c) => c.owner.id)), baseline, library, true))
  }
  return { library, savedLibrary, staged, settling: settling !== state, publish, publishSync, key }
}
