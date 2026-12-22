import { z } from "zod"
import type { Character } from "@/generated/prisma/client"
import { ContentError } from "@/lib/content-errors"
import { prisma } from "@/lib/db"
import { groupDescription, isGroupDescription } from "@/lib/relationship-rules"

// Unlinked targets in older works can omit characterId. Refuse unrecognised
// stored rows instead of silently dropping their data when replacing the array.
const storedRows = z.array(
  z.strictObject({
    target: z.string(),
    description: z.string(),
    characterId: z.string().nullish(),
  })
)
type Row = z.infer<typeof storedRows>[number]
type Change = { id: string; expectedVersion: number; relationships: Row[] }

const rowKey = (r: Row) => JSON.stringify([r.characterId || null, r.target, r.description])
function comparable(rows: Row[]) {
  return rows.map(rowKey).join("\n")
}

function invalid(): never {
  throw new ContentError("INVALID_RELATIONSHIP", "请仅更新本作品中与当前人物有关的关系。", 400)
}

function conflict(): never {
  throw new ContentError("VERSION_CONFLICT", "角色资料已变化，请重新核对后再保存。")
}

// Peer-to-peer changes are limited to matching, generated rows on both
// sides. A description alone is never permission to replace an existing row.
type GroupDelta = { owner: string; peer: string; row: Row; added: boolean }
function groupDelta(owner: string, before: Row[], after: Row[]): GroupDelta[] {
  const oldKeys = new Set(before.map(rowKey)), newKeys = new Set(after.map(rowKey))
  const kept = before.filter(r => newKeys.has(rowKey(r)))
  const added = after.filter(r => !oldKeys.has(rowKey(r)))
  // Newly derived rows are appended. Existing protected rows cannot move.
  if (comparable([...kept, ...added]) !== comparable(after)) invalid()
  const removed = before.filter(r => !newKeys.has(rowKey(r)))
  const delta = (row: Row, added: boolean) => ({
    owner, peer: row.characterId || invalid(), row, added,
  })
  return [...removed.map(r => delta(r, false)), ...added.map(r => delta(r, true))]
}

function verifyGroups(selfId: string, names: Map<string, string>, before: Map<string, Row[]>,
  after: Map<string, Row[]>, deltas: GroupDelta[]) {
  if (!deltas.length) return
  const center = names.get(selfId)!
  if (!center.trim()) invalid()
  const descriptions = new Set((["同事", "同僚", "同门"] as const).map(n => groupDescription(center, n)))
  const unique = new Map<string, string | null>()
  for (const [id, name] of names) {
    const key = name.trim()
    if (key) unique.set(key, unique.has(key) ? null : id)
  }
  function linked(rows: Map<string, Row[]>, id: string) {
    const has = (a: string, b: string) => rows.get(a)?.some(r =>
      (r.characterId || unique.get(r.target.trim())) === b && !isGroupDescription(r.description))
    return has(selfId, id) || has(id, selfId)
  }
  const operations = new Map<string, boolean>()
  const sides = new Set<string>()
  for (const { owner, peer, row, added } of deltas) {
    const rows = added ? after : before
    if (owner === peer || peer === selfId || !descriptions.has(row.description) ||
      !linked(rows, owner) || !linked(rows, peer)) invalid()
    // Require both version guards, the same operation, and canonical names
    // even when the owner previously had a historical snapshot of the peer.
    if (row.target !== names.get(peer)) invalid()
    const pair = JSON.stringify([owner, peer].sort())
    const side = JSON.stringify([owner, peer, row.description])
    if ((operations.has(pair) && operations.get(pair) !== added) || sides.has(side)) invalid()
    operations.set(pair, added)
    sides.add(side)
  }
  for (const { owner, peer, row } of deltas) {
    if (!sides.has(JSON.stringify([peer, owner, row.description]))) invalid()
  }
}

/** Commit one approved graph operation. The unchanged centre also guards
 * inverse edits. Only a verified group pair can touch third-party rows. */
export async function commitRelationships(
  novelId: string,
  selfId: string,
  changes: Change[],
  signal: AbortSignal
) {
  const ids = changes.map((c) => c.id)
  if (!ids.includes(selfId) || new Set(ids).size !== ids.length) invalid()

  return prisma.$transaction(
    async (tx) => {
      signal.throwIfAborted()
      const owners = await tx.character.findMany({ where: { novelId, id: { in: ids } } })
      if (owners.length !== ids.length) invalid()
      const byId = new Map(owners.map((p) => [p.id, p]))
      const selfName = byId.get(selfId)!.name.trim()
      const roster = await tx.character.findMany({ where: { novelId }, select: { id: true, name: true } })
      const names = new Map(roster.map((p) => [p.id, p.name]))
      const uniqueSelf = selfName && roster.filter((p) => p.name.trim() === selfName).length === 1
      const beforeRows = new Map<string, Row[]>()
      const afterRows = new Map<string, Row[]>()
      const deltas: GroupDelta[] = []
      for (const { id, expectedVersion, relationships } of changes) {
        const owner = byId.get(id)!
        if (owner.version !== expectedVersion) conflict()
        const old = storedRows.safeParse(owner.relationships)
        if (!old.success) conflict()
        beforeRows.set(id, old.data)
        afterRows.set(id, relationships)
      }
      const writes = changes.filter(({ id, relationships }) => {
        const old = beforeRows.get(id)!
        if (comparable(old) === comparable(relationships)) return false
        // Mirror graph resolution for unlinked names. Preserve unrelated rows,
        // including their order and any old dangling references.
        const protectedRow = (r: Row) => {
          if (id === selfId) {
            return r.characterId
              ? r.characterId === selfId || !names.has(r.characterId)
              : !r.target.trim() || r.target.trim() === selfName
          }
          return r.characterId ? r.characterId !== selfId : !uniqueSelf || r.target.trim() !== selfName
        }
        const prior = old.filter(protectedRow), next = relationships.filter(protectedRow)
        if (comparable(prior) !== comparable(next)) {
          if (id === selfId) invalid()
          deltas.push(...groupDelta(id, prior, next))
        }
        for (const r of relationships) {
          if (!r.characterId || names.get(r.characterId) === r.target) continue
          // A linked name can be a historical snapshot, never a new mismatch.
          if (!old.some((o) => o.characterId === r.characterId && o.target === r.target)) invalid()
        }
        return true
      })
      verifyGroups(selfId, names, beforeRows, afterRows, deltas)

      const history: Character[] = []
      for (const { id, expectedVersion, relationships } of writes) {
        const before = byId.get(id)!
        const updated = await tx.character.updateMany({
          where: { novelId, id, version: expectedVersion },
          data: { relationships, version: { increment: 1 } },
        })
        if (updated.count !== 1) conflict()
        const after = await tx.character.findUniqueOrThrow({ where: { id } })
        byId.set(id, after)
        history.push(before, after)
      }
      if (history.length) {
        const already = await tx.contentVersion.findMany({
          where: {
            targetType: "Character",
            OR: history.map((p) => ({ targetId: p.id, version: p.version })),
          },
          select: { targetId: true, version: true },
        })
        const missing = history.filter(
          (p) => !already.some((v) => v.targetId === p.id && v.version === p.version)
        )
        if (missing.length)
          await tx.contentVersion.createMany({
            data: missing.map((p) => ({
              targetType: "Character",
              targetId: p.id,
              version: p.version,
              snapshot: JSON.parse(JSON.stringify(p)),
              reason: "人物关系同步",
            })),
          })
      }
      signal.throwIfAborted()
      return ids.map((id) => {
        const { version, relationships } = byId.get(id)!
        return { id, version, relationships }
      })
    },
    { isolationLevel: "Serializable" }
  )
}
