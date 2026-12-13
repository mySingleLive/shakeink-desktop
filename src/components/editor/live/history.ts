/**
 * docs/630 §4.9 path 2: undo / redo of the live preview. Keyboard (⌘Z / ⇧⌘Z, reaching CodeMirror's keymap in the
 * markdown scope), the native 编辑 menu (live command target), the right-click menu and table cells all call these, so
 * the selection AI replacement undo (phase 7, `setLiveUndoOverride`, same contract as `setMonacoUndoOverride`) can
 * take over in every path.
 */
import type { EditorView } from "@codemirror/view"
import { redo, redoDepth, undo, undoDepth } from "@codemirror/commands"

const overrides = new WeakMap<EditorView, () => (() => void) | null>()
export function setLiveUndoOverride(view: EditorView, override: (() => (() => void) | null) | null) {
  if (override) overrides.set(view, override); else overrides.delete(view)
}

export function liveCanUndo(view: EditorView) { return !view.state.readOnly && (!!overrides.get(view)?.() || undoDepth(view.state) > 0) }
export function liveCanRedo(view: EditorView) { return !view.state.readOnly && redoDepth(view.state) > 0 }

export function liveUndo(view: EditorView): boolean {
  if (view.state.readOnly) return false
  const takeover = overrides.get(view)?.()
  if (takeover) { takeover(); return true }
  return undo(view)
}
export function liveRedo(view: EditorView): boolean {
  if (view.state.readOnly) return false
  return redo(view)
}
