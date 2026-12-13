/**
 * docs/630 §4.4 (WYS-18, design v15 `syncScroll`): two-way scroll sync of the split view, Monaco (left, source) and
 * the read-only live preview (right). Both sides speak source line numbers: Monaco's model lines and CodeMirror's
 * document lines split on the same separators (an all-CRLF document uses `lineSeparator: "\r\n"`, LiveMarkdownView),
 * so a line number names the same source line on both sides. The unit is the live view's line block at the leader's
 * top edge (a table, a diagram or a collapsed blank line is one block) united with the other side's block for that
 * line; `syncTarget` (scroll-sync.ts) maps the position, `isEcho` drops the scroll events our own moves cause.
 * Heights measured later (new lines drawn, block widgets resized) are caught by one more alignment a frame later and
 * by `realign()` (called on CodeMirror height changes and Monaco content size changes).
 */
import type { editor } from "monaco-editor"
import type { EditorView } from "@codemirror/view"
import { isEcho, syncTarget, type LineBlock } from "./scroll-sync"

type Side = "monaco" | "live"

export interface SplitScrollSync {
  /** Aligns the follower to the last leader on the next frame (after measurement). */
  realign(): void
  dispose(): void
}

export function bindSplitScroll(monaco: editor.ICodeEditor, view: EditorView): SplitScrollSync {
  const scroller = view.scrollDOM
  let lastLive: number | undefined, lastMonaco: number | undefined, leader: Side = "monaco", frame = 0, disposed = false

  /* ---------- Monaco: lines and their tops (getTopForLineNumber includes wrapped rows and view zones) ---------- */
  const lineCount = () => monaco.getModel()?.getLineCount() ?? 1
  const mTop = (line: number) => monaco.getTopForLineNumber(line)
  const mBottom = (line: number) => line < lineCount() ? mTop(line + 1) : monaco.getBottomForLineNumber(line)
  /** The line whose top is the last one at or above `height` (binary search; lines are in height order). */
  const monacoLineAt = (height: number) => {
    let lo = 1, hi = lineCount()
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (mTop(mid) <= height + 0.5) lo = mid; else hi = mid - 1 }
    return lo
  }
  const monacoMax = () => Math.max(0, monaco.getScrollHeight() - monaco.getLayoutInfo().height)

  /* ---------- live view: line blocks in document coordinates ---------- */
  const doc = () => view.state.doc
  const clampLine = (n: number) => Math.max(1, Math.min(doc().lines, n))
  const lines = (from: number, to: number): LineBlock => ({ from: doc().lineAt(from).number, to: doc().lineAt(to).number })
  const liveBlockOfLine = (n: number) => view.lineBlockAt(doc().line(clampLine(n)).from)
  /** Scroller offset of the document's top (content padding, gaps above the document). */
  const liveInset = () => view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop
  const liveMax = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight)

  const spans = {
    monaco: (from: number, to: number): [number, number] => [mTop(clampLine(from)), mBottom(Math.min(lineCount(), to))],
    live: (from: number, to: number): [number, number] => [liveBlockOfLine(from).top, liveBlockOfLine(to).bottom],
  }
  const blockAtHeight = {
    monaco: (height: number): LineBlock => { const l = monacoLineAt(height); return { from: l, to: l } },
    live: (height: number): LineBlock => { const b = view.lineBlockAtHeight(Math.max(0, height)); return lines(b.from, b.to) },
  }
  const blockOfLine = {
    monaco: (line: number): LineBlock => { const l = Math.min(lineCount(), Math.max(1, line)); return { from: l, to: l } },
    live: (line: number): LineBlock => { const b = liveBlockOfLine(line); return lines(b.from, b.to) },
  }

  const follow = (lead: Side) => {
    if (disposed || !view.dom.isConnected || !monaco.getModel()) return
    const other: Side = lead === "monaco" ? "live" : "monaco"
    const leadTop = lead === "monaco" ? monaco.getScrollTop() : scroller.scrollTop
    const leadMax = lead === "monaco" ? monacoMax() : liveMax(), otherMax = other === "monaco" ? monacoMax() : liveMax()
    // Document coordinates: Monaco's scrollTop is already one; the live scroller has the document's top inset.
    const leadInset = lead === "live" ? liveInset() : 0, otherInset = other === "live" ? liveInset() : 0
    let top: number
    if (leadTop <= 0) top = 0
    else if (leadTop >= leadMax - 1) top = otherMax
    else top = syncTarget({
      leaderTop: leadTop - leadInset, leaderMax: leadMax - leadInset, followerMax: otherMax - otherInset,
      leaderBlockAt: blockAtHeight[lead], followerBlockAt: blockOfLine[other], leaderSpan: spans[lead], followerSpan: spans[other],
    }) + otherInset
    top = Math.max(0, Math.min(otherMax, Math.round(top)))
    if (other === "live") {
      if (Math.abs(scroller.scrollTop - top) < 1) return
      scroller.scrollTop = top; lastLive = scroller.scrollTop
    } else {
      if (Math.abs(monaco.getScrollTop() - top) < 1) return
      lastMonaco = top; monaco.setScrollTop(top) // Monaco reports the scroll synchronously: lastMonaco is set first
    }
  }
  const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { frame = 0; follow(leader) }) }
  const led = (side: Side) => { leader = side; follow(side); later() }

  const onLive = () => {
    if (isEcho(scroller.scrollTop, lastLive)) { lastLive = undefined; return }
    lastLive = undefined; led("live")
  }
  scroller.addEventListener("scroll", onLive, { passive: true })
  const subscriptions = [
    monaco.onDidScrollChange(e => {
      if (!e.scrollTopChanged) return
      if (isEcho(e.scrollTop, lastMonaco)) { lastMonaco = undefined; return }
      lastMonaco = undefined; led("monaco")
    }),
    monaco.onDidContentSizeChange(() => later()),
    monaco.onDidLayoutChange(() => later()),
  ]

  return {
    realign: later,
    dispose() {
      disposed = true; cancelAnimationFrame(frame)
      scroller.removeEventListener("scroll", onLive)
      for (const s of subscriptions) s.dispose()
    },
  }
}
