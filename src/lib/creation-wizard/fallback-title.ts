import { isDeferredNovelTitle } from "@/lib/novel-title"

/** 书名留空时的兜底命名：未命名作品 / 未命名作品 2 / 未命名作品 3 … */
export function fallbackTitle(novels: { id: string; title: string }[]): string {
  let max = 0
  for (const n of novels) {
    const m = /^未命名作品(?: (\d+))?$/.exec(n.title.trim())
    if (m) max = Math.max(max, m[1] ? Number(m[1]) : 1)
  }
  return max === 0 ? "未命名作品" : `未命名作品 ${max + 1}`
}

/**
 * docs/627 R-B6: a placeholder title (暂不起名, or a blank wizard title) is numbered against the works that exist when the
 * work is really created, not when the prompt was prepared. The numbered title is stored with the draft (persisted
 * `pendingNovelTitleResolved`) so a retry of the same request, also after a restart, sends the same body: the request id
 * is idempotent only for an identical title.
 */
export function creationTitle(pending: string, resolved: boolean, novels: { id: string; title: string }[]) {
  return resolved || !isDeferredNovelTitle(pending) ? pending : fallbackTitle(novels)
}
