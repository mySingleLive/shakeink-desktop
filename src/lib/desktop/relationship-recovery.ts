import { fingerprint } from "../relationship-fingerprint"
import { stagedChangeSchema, type StagedBatchPayload, type StagedChange } from "../staged-save"

// The renderer can be killed between receipt and IPC checkpoint. Scope the
// short list to this account and include the work, version, edit time and
// complete normalized payload in each digest. Never store draft text here.
const key = (accountId: string) => "shakeink:relationship-receipts:" + accountId

function identity(batch: string, change: StagedChange) {
  return fingerprint(JSON.stringify([batch, stagedChangeSchema.parse(change)]))
}

function recent(accountId: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key(accountId)) ?? "[]")
    if (Array.isArray(saved)) return saved.filter((value) => typeof value === "string").slice(-256)
  } catch {
    // If unavailable, restore the full recovery draft.
  }
  return []
}

export function rememberRelationshipCommits(accountId: string, written: StagedBatchPayload[]) {
  try {
    const ids = written.flatMap((b) => b.changes.map((c) => identity(b.batchKey, c)))
    localStorage.setItem(key(accountId), JSON.stringify([...recent(accountId), ...ids].slice(-256)))
  } catch {
    // The regular recovery checkpoint must still run.
  }
}

export function relationshipCommits(accountId: string) {
  const ids = new Set(recent(accountId))
  return (batch: string, c: StagedChange) =>
    ids.size > 0 && c.targetKind === "CHARACTER" && ids.has(identity(batch, c))
}
