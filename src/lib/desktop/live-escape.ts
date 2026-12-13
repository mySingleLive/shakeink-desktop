"use client"
import { desktopCommandTarget } from "./command-runtime"
import { floatingOwner } from "./floating-layers"

/**
 * docs/630 §4.9 (review M1): one Escape layer stack per live editor. Esc closes one layer at a time, in this order:
 * link address row → menus (heading / insert diagram) → the selection AI card → cell range → cell
 * editing (leaves the table) → diagram source. The editor is the `.desktop-markdown-editor` holding the focused element;
 * a layer belongs to the editor that contains its element.
 *
 * `liveEditor.escape` is enabled only while the top layer is not the selection AI layer, and `selectionAi.escape` (in a
 * live editor) only while it is, so the two never both run. `ai.stop` yields while any live layer owns the press.
 */
export type LiveLayerKind = "link" | "menu" | "selection-ai" | "cell-range" | "cell-edit" | "diagram"
export const LIVE_LAYER_ORDER: readonly LiveLayerKind[] = ["link", "menu", "selection-ai", "cell-range", "cell-edit", "diagram"]

export interface LiveLayer {
  kind: LiveLayerKind
  /** An element inside the editor the layer belongs to. */
  element(): HTMLElement | null
  /** Whether the layer is open for an Escape press with this focus target. */
  active(target: HTMLElement): boolean
  close(target: HTMLElement): void
}

const layers = new Set<LiveLayer>()
export function registerLiveLayer(layer: LiveLayer) {
  layers.add(layer)
  return () => { layers.delete(layer) }
}

const EDITOR = ".desktop-markdown-editor"
/** docs/641: the editor an element belongs to — the one containing it, or the owner of the floating layer holding it. */
export function liveLayerEditor(el: Element | null | undefined): HTMLElement | null {
  return (el?.closest?.(EDITOR) as HTMLElement | null) ?? floatingOwner(el)
}
function resolve(target: Element | null | undefined): HTMLElement | null {
  const t = (target as HTMLElement | null | undefined) ?? null
  if (t && (t === t.ownerDocument?.body || t === t.ownerDocument?.documentElement)) return desktopCommandTarget()
  return t
}

/** The open layer that an Escape press on `target` closes, or null. */
export function liveEscapeTop(target?: Element | null): LiveLayer | null {
  const t = resolve(target === undefined ? (typeof document === "undefined" ? null : document.activeElement) : target)
  const root = liveLayerEditor(t)
  if (!t || !root) return null
  let top: LiveLayer | null = null
  for (const layer of layers) {
    const el = layer.element()
    if (!el?.isConnected || liveLayerEditor(el) !== root || !layer.active(t)) continue
    if (!top || LIVE_LAYER_ORDER.indexOf(layer.kind) < LIVE_LAYER_ORDER.indexOf(top.kind)) top = layer
  }
  return top
}

/** The layer `liveEditor.escape` closes (any top layer except the selection AI one, which selectionAi.escape owns). */
export function liveEditorEscapeOwner(target?: Element | null): LiveLayer | null {
  const top = liveEscapeTop(target)
  return top && top.kind !== "selection-ai" ? top : null
}

/** False while another live layer is above the selection AI layer (then liveEditor.escape owns the press). */
export function liveSelectionAiEscapeAllowed(target?: Element | null): boolean {
  const top = liveEscapeTop(target)
  return !top || top.kind === "selection-ai"
}

export function runLiveEditorEscape(target?: Element | null): boolean {
  const t = resolve(target === undefined ? (typeof document === "undefined" ? null : document.activeElement) : target)
  const top = t ? liveEditorEscapeOwner(t) : null
  if (!t || !top) return false
  top.close(t)
  return true
}
