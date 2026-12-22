"use client"

import { hasRelationshipChange, stagedChangeCommitted, type StagedBatchPayload } from "@/lib/staged-save"
import { useChatStore } from "@/stores/chat"
import { rememberRelationshipCommits } from "@/lib/desktop/relationship-recovery"
import { clearStagedSnapshot, useStagedChangesStore } from "@/stores/staged-changes"

/** Track only the submitted payload. A later edit, even to the same character,
 * is never acknowledged by the earlier request's tool response. */
export function relationshipSubmission(accountId: string, batches: StagedBatchPayload[]) {
  const sent = batches.filter(hasRelationshipChange)
  const waiting = { state: "sending", message: "AI 正在处理关联修改" } as const
  const pending = { state: "blocked", message: "请先回答 AI 的关系保存风险提示" } as const
  const store = useStagedChangesStore.getState()
  for (const b of sent) store.setDelivery(b.batchKey, waiting)
  function receipt(output: unknown) {
    if (useChatStore.getState().accountId !== accountId) return false
    const recovered = new Map<string, (typeof store.deliveries)[string]>()
    const written = sent.flatMap((b) => {
      const current = useStagedChangesStore.getState()
      const changes = b.changes.filter(
        (c) =>
          stagedChangeCommitted(c, output) &&
          current.batches[b.batchKey]?.changes.some((live) => JSON.stringify(live) === JSON.stringify(c))
      )
      // A recovered tool receipt can arrive after the stream was interrupted.
      // Re-enter delivery only for the original, still matching changes.
      const delivery = current.deliveries[b.batchKey]
      if (changes.length && delivery?.state === "retry") {
        recovered.set(b.batchKey, delivery)
        current.setDelivery(b.batchKey, waiting)
      }
      for (const c of changes) if (c.targetKind === "CHARACTER") clearStagedSnapshot(c.request.url)
      return changes.length ? [{ ...b, changes }] : []
    })
    if (!written.length) return false
    rememberRelationshipCommits(accountId, written)
    store.markSent(
      written.map((b) => b.batchKey),
      written
    )
    // A replay may contain only one side of a pair and no further stream events.
    for (const [key, delivery] of recovered) {
      if (useStagedChangesStore.getState().deliveries[key] === waiting) store.setDelivery(key, delivery)
    }
    return true
  }
  function matches(available: StagedBatchPayload[]) {
    return (
      useChatStore.getState().accountId === accountId &&
      sent.every((b) =>
        available.some((a) => a.batchKey === b.batchKey && JSON.stringify(a) === JSON.stringify(b))
      )
    )
  }
  function finish(accepted: boolean, question = false) {
    if (useChatStore.getState().accountId !== accountId) return
    for (const b of sent) {
      const current = useStagedChangesStore.getState()
      if (current.deliveries[b.batchKey] !== waiting && current.deliveries[b.batchKey] !== pending) continue
      if (question) {
        current.setDelivery(b.batchKey, pending)
        continue
      }
      if (current.deliveries[b.batchKey] === pending) {
        current.setDelivery(b.batchKey, undefined)
        continue
      }
      const message = accepted ? "尚未确认保存，修改已保留" : "发送失败，修改已保留"
      current.setDelivery(b.batchKey, { state: "retry", message })
    }
  }
  return { receipt, finish, sent, matches }
}
