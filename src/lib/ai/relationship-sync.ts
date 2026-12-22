import { z } from "zod"

const id = z.string().trim().min(1).max(200)
const label = z
  .string()
  .trim()
  .refine((value) => Array.from(value).length <= 6)
const field = z.strictObject({ name: label, description: z.string().max(500) })
const pair = z.strictObject({ out: field.optional(), in: field.optional() }).refine((row) => !!(row.out || row.in))
const peer = z
  .strictObject({
    id: id.nullable(),
    name: z.string().trim().min(1).max(100),
    sets: z.array(pair).max(100),
  })
  .refine(({ id, sets }) => {
    const outgoing = sets.filter((set) => set.out).length
    const incoming = sets.filter((set) => set.in).length
    return outgoing <= 50 && incoming <= 50 && (id !== null || (outgoing > 0 && !incoming))
  })

export const relationshipSyncRequest = z
  .strictObject({
    kind: z.literal("relationshipSync"),
    modelId: z.uuid(),
    authRevision: z.number().int().positive(),
    effort: z.string().trim().min(1).max(30).nullable(),
    selfId: id,
    peers: z.array(peer).min(1).max(4),
  })
  .refine(
    ({ selfId, peers }) =>
      !peers.some((p) => p.id === selfId) &&
      new Set(peers.map((p) => (p.id ? "id:" + p.id : "free:" + p.name))).size === peers.length
  )

const index = z.number().int().min(0).max(3)
const proposal = z.strictObject({
  peer: index,
  slot: z.number().int().min(0).max(99),
  side: z.enum(["out", "in"]),
  name: label.refine((value) => !!value && !/^(?:本方记录|对方记录)\d*$/u.test(value)),
  description: z
    .string()
    .max(500)
    .refine((value) => !!value.trim()),
  source: z.string().trim().min(1).max(240),
})
export const relationshipSyncResponse = z
  .strictObject({
    changes: z.array(proposal).max(800),
    failed: z.array(index).max(4),
    partial: z.array(index).max(4).optional(),
  })
  .refine(
    ({ changes, failed, partial = [] }) =>
      new Set(failed).size === failed.length &&
      new Set(partial).size === partial.length &&
      partial.every((i) => changes.some((c) => c.peer === i)) &&
      !changes.some((c) => failed.includes(c.peer)) &&
      new Set(changes.map((c) => [c.peer, c.slot, c.side].join("/"))).size === changes.length
  )

export type SyncRequest = z.infer<typeof relationshipSyncRequest>
export type SyncPeer = z.infer<typeof peer>
export type SyncProposal = z.infer<typeof proposal>
export type SyncResponse = z.infer<typeof relationshipSyncResponse>
