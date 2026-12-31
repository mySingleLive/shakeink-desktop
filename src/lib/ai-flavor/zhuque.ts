import type { ZhuqueAction, ZhuqueReply, ZhuqueSegment } from "@desktop/shared/zhuque"
import { waitWithAbort } from "../abortable-stream"

export const zhuqueChanged = "desktop:zhuque-changed"

export async function zhuqueRequest(action: ZhuqueAction) {
  if (!window.desktop?.zhuque) throw new Error("请在桌面应用中配置朱雀检测。")
  let reply: ZhuqueReply
  try { reply = await window.desktop.zhuque(action) }
  catch { throw new Error("无法连接本机朱雀检测服务，请稍后重试。") }
  finally {
    // All mounted panels and Settings re-read the sanitized local status.
    if (action.type !== "status") window.dispatchEvent(new Event(zhuqueChanged))
  }
  if (!reply.ok) throw new Error(reply.error)
  return reply
}

export async function detectZhuque(text: string, revision: string, signal: AbortSignal): Promise<ZhuqueSegment[]> {
  signal.throwIfAborted()
  const id = crypto.randomUUID()
  const stop = () => { void window.desktop?.cancelZhuque(id).catch(() => {}) }
  signal.addEventListener("abort", stop, { once: true })
  try {
    const reply = await waitWithAbort(zhuqueRequest({ type: "detect", id, text, revision }), signal)
    signal.throwIfAborted()
    if (!reply.segments?.length || reply.status.revision !== revision || reply.status.state !== "available") {
      throw new Error("朱雀配置已变更或检测结果不完整，请重新确认。")
    }
    return reply.segments
  } catch (error) {
    signal.throwIfAborted()
    throw error
  } finally {
    signal.removeEventListener("abort", stop)
  }
}
