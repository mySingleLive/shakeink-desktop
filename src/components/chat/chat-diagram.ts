/**
 * docs/647 §3.2: the read-only diagram canvas of a chat reply.
 * Reuses diagram.ts (renderer, queue, cache, sanitizer); the chat card owns the notice and the source toggle.
 * The canvas carries __chatDiagram so wanted() in diagram.ts keeps a render alive while this canvas wants it.
 */
import { cachedDiagram, diagramSvgNodes, renderDiagram, STREAM_QUIET_MS } from "@/components/editor/live/diagram"
import { kindName } from "@/components/editor/live/diagram-text"

export type ChatDiagramState = "src" | "drawing" | "svg" | "error"

type Canvas = HTMLElement & { __chatDiagram?: { token: number; source: string; timer: ReturnType<typeof setTimeout> | 0 } }

/**
 * Draws source into a chat canvas.
 * - settled: the reply is complete — a cached drawing paints at once, otherwise the canvas waits and then shows the
 *   drawing; a source that does not parse, or a Mermaid load failure, shows the source with a one-line notice.
 * - not settled (streaming): the source always shows first, even when the same source is already cached, and the
 *   drawing is only requested once the source has been quiet for STREAM_QUIET_MS; a failure never shows a notice.
 * - a null result (no canvas wants the source any more) ends the wait with the source and no notice.
 * Returns a cleanup that cancels this call's timer and voids its results still in flight.
 */
export function paintChatDiagram(
  canvas: HTMLElement,
  source: string,
  options: { settled: boolean; onState?: (state: ChatDiagramState, detail?: { error?: string }) => void },
): () => void {
  const el = canvas as Canvas
  const state = (el.__chatDiagram ??= { token: 0, source, timer: 0 })
  const token = ++state.token
  state.source = source
  if (state.timer) { clearTimeout(state.timer); state.timer = 0 }

  const emit = (next: ChatDiagramState, detail?: { error?: string }) => {
    if (state.token !== token) return
    el.setAttribute("data-state", next)
    options.onState?.(next, detail)
  }
  const showSource = () => {
    const pre = document.createElement("pre")
    pre.className = "chat-diagram-src"
    pre.textContent = source
    el.replaceChildren(pre)
  }
  const showWait = () => {
    const span = document.createElement("span")
    span.className = "chat-diagram-wait"
    span.textContent = `正在绘制${kindName(source)}…`
    el.replaceChildren(span)
  }
  const apply = (result: { svg: string } | { error: string } | null) => {
    if (state.token !== token) return
    if (!result) { showSource(); emit("src"); return }
    if ("svg" in result) { el.replaceChildren(diagramSvgNodes(result.svg)); emit("svg"); return }
    if (!options.settled) { showSource(); emit("src"); return }
    showSource(); emit("error", { error: result.error })
  }
  const cleanup = () => {
    if (state.token !== token) return
    state.token++
    if (state.timer) { clearTimeout(state.timer); state.timer = 0 }
  }

  if (!source.trim()) { showSource(); emit("src"); return cleanup }
  if (!options.settled) {
    showSource(); emit("src")
    state.timer = setTimeout(() => {
      state.timer = 0
      if (state.token === token) void renderDiagram(source).then(apply)
    }, STREAM_QUIET_MS)
    return cleanup
  }
  const hit = cachedDiagram(source)
  if (hit) { apply(hit); return cleanup }
  showWait(); emit("drawing")
  void renderDiagram(source).then(apply)
  return cleanup
}
