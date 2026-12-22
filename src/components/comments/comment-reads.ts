import type { CommentTargetType, TextCommentThread } from "./types"

/** 错误文案读取:422 锚点定位失败等响应体用 message 字段,其余多为 error,两者都认 */
export async function readCommentError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; message?: string }
    return data.message ?? data.error ?? fallback
  } catch {
    return fallback
  }
}

// Both observers share one queue. A Set keeps FIFO order and lets a
// cancelled query leave immediately, even while every slot is busy.
const MAX_READS = 6
const waiting = new Set<() => void>()
let active = 0

function reserve(signal: AbortSignal) {
  signal.throwIfAborted()
  if (active < MAX_READS) {
    active++
    return
  }
  return new Promise<void>((resolve, reject) => {
    const start = () => {
      signal.removeEventListener("abort", cancel)
      resolve()
    }
    const cancel = () => {
      waiting.delete(start)
      reject(signal.reason)
    }
    waiting.add(start)
    signal.addEventListener("abort", cancel, { once: true })
  })
}

function release() {
  const next = waiting.values().next().value
  if (next) {
    waiting.delete(next)
    next() // Transfer this slot directly to the oldest waiting reader.
  } else {
    active--
  }
}

export async function readCommentThreads(
  novelId: string, targetType: CommentTargetType, targetId: string, signal: AbortSignal,
): Promise<{ threads: TextCommentThread[] }> {
  await reserve(signal)
  try {
    signal.throwIfAborted()
    const url = `/api/novels/${novelId}/comments?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`
    const res = await fetch(url, { signal })
    if (!res.ok) {
      const message = await readCommentError(res, "加载评论失败")
      signal.throwIfAborted()
      throw Object.assign(new Error(message), { status: res.status })
    }
    const data = await res.json()
    signal.throwIfAborted()
    return data
  } finally {
    // Desktop transport counts requests until their response body closes.
    release()
  }
}
