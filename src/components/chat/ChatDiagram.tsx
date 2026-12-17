"use client"
/**
 * docs/647 §3.4: the read-only diagram card of a chat reply (design/ai-markdown-rich).
 * - The canvas is painted by paintChatDiagram (diagram.ts's renderer, cache and sanitizer); this component owns the
 *   card chrome, the source toggle and the role=status notice, which sits in the card beside the canvas.
 * - A streaming reply shows the source and draws once it has settled; a complete reply draws at once and shows the
 *   source with a one-line notice when the source does not parse or Mermaid fails to load.
 * - The toggle appears only when there is a drawing (or the author already switched to the source); fallback states
 *   show no button and no card chrome, as the approved design does.
 * - A theme switch is seen on <html class> itself (the same signal diagram.ts uses), so the card repaints without
 *   depending on a theme context; the repaint goes through the same streaming / settled rules.
 */
import { useEffect, useRef, useState } from "react"
import { kindName } from "@/components/editor/live/diagram-text"
import { cn } from "@/lib/utils"
import { paintChatDiagram, type ChatDiagramState } from "./chat-diagram"

export interface ChatDiagramProps {
  source: string
  /** The reply is still streaming: show the source and draw once it has settled. */
  streaming?: boolean
  /** A blinking caret follows the last block of a streaming reply. */
  caret?: boolean
}

export function ChatDiagram({ source, streaming = false, caret = false }: ChatDiagramProps) {
  const canvas = useRef<HTMLDivElement>(null)
  const [themeTick, setThemeTick] = useState(0)
  const [state, setState] = useState<ChatDiagramState>(streaming ? "src" : "drawing")
  const [error, setError] = useState<string | null>(null)
  const [showSource, setShowSource] = useState(false)

  // 宣纸 / 玄墨：只看 <html> 上真正决定图表主题的 class（与 diagram.ts 的 themeName 同一判定）。
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return
    const themeOf = () => (document.documentElement.classList.contains("ink") ? "ink" : "paper")
    let last = themeOf()
    const observer = new MutationObserver(() => {
      const next = themeOf()
      if (next === last) return
      last = next
      setThemeTick(t => t + 1)
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    return paintChatDiagram(el, source, {
      settled: !streaming,
      onState: (next, detail) => { setState(next); setError(next === "error" ? detail?.error ?? null : null) },
    })
  }, [source, streaming, showSource, themeTick])

  const fallback = state === "src" || state === "error"
  const drawing = state === "svg" && !showSource
  return (
    <div className="chat-diagram" data-text-preview>
      <div className={cn("chat-diagram-card", (showSource || fallback) && "is-src")}>
        {(showSource || state === "svg") && (
          <button type="button" className="chat-diagram-btn" onClick={() => setShowSource(v => !v)}>
            {showSource ? "查看图表" : "查看源码"}
          </button>
        )}
        {showSource
          ? <pre className="chat-diagram-src">{source}</pre>
          : <div ref={canvas} className="chat-diagram-canvas" role={drawing ? "img" : undefined} aria-label={drawing ? kindName(source) : undefined} />}
        {state === "error" && error && <div className="chat-diagram-error" role="status">{error}</div>}
      </div>
      {caret && <span className="chat-caret">▍</span>}
    </div>
  )
}
