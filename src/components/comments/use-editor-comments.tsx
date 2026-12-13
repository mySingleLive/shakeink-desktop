"use client"
/**
 * docs/630 §4.5: the comment data layer of a MarkdownEditor, for the live branch. Same calls as the classic chrome in
 * MarkdownEditor.tsx (kept unchanged there, WYS-26): `useTextComments` for the threads and mutations, `resolveAnchor`
 * on the current value (memoized: the hosts key their decorations on the array identity), and the same
 * `CommentBubble` binding (reply / reject / apply / apply to paragraph / delete), so the requests are identical.
 */
import { useCallback, useMemo } from "react"
import { resolveAnchor } from "@/lib/comment-anchor"
import { CommentBubble } from "./CommentBubble"
import type { CommentsTarget, ResolvedThread } from "./types"
import { useTextComments } from "./use-text-comments"

export function useEditorComments(target: ({ novelId: string } & CommentsTarget) | undefined, value: string, readOnly?: boolean) {
  const { threads, showAll, expandedIds, toggleExpanded, createComment, reply, setStatus, apply, applyingId, remove } = useTextComments(target?.novelId, target)
  const resolvedThreads = useMemo<ResolvedThread[]>(() => threads.map(t => ({ thread: t, anchor: resolveAnchor(value, t) })), [threads, value])
  const isExpanded = useCallback((id: string) => expandedIds.has(id), [expandedIds])
  /** Applying is committed by the server; the data layer keeps the draft and reports failures. */
  const applyThread = useCallback(async (rt: ResolvedThread) => { try { await apply(rt.thread.id) } catch { /* reported by the data layer */ } }, [apply])
  const renderBubble = useCallback((rt: ResolvedThread) => (
    <CommentBubble
      thread={rt.thread}
      /* A whole-text comment (quote null) is not an orphan: no 「原文已改动」 badge. */
      orphaned={rt.anchor === null && !!rt.thread.quote}
      applying={applyingId === rt.thread.id}
      readOnly={readOnly}
      onReply={async content => { await reply(rt.thread.id, content) }}
      onToggleReject={() => { void setStatus(rt.thread.id, rt.thread.status === "REJECTED" ? "OPEN" : "REJECTED") }}
      onApply={() => { void applyThread(rt) }}
      onApplyParagraph={() => { void apply(rt.thread.id, { range: "paragraph" }).catch(() => {}) }}
      onDelete={() => { void remove(rt.thread.id) }}
    />
  ), [applyingId, readOnly, reply, setStatus, applyThread, apply, remove])
  return { threads: resolvedThreads, showAll, isExpanded, toggleExpanded, createComment, renderBubble }
}
