/**
 * docs/630 WYS-02/03: live-preview keys. Enter on an empty quote line leaves the quote; Enter continues lists and
 * quotes (an empty item ends the list); Backspace right after a block marker removes that marker. History, undo and
 * the default editing keys come from @codemirror/commands.
 * docs/630 §4.9: ⌘Z / ⇧⌘Z / ⌘Y go through `history.ts` (so the selection AI undo override applies to the keyboard too);
 * Escape first closes the top layer of the editor's live layer stack (live-escape.ts) at `Prec.highest`, ahead of
 * `simplifySelection`; with no layer it falls through to the default and the global commands.
 */
import { Prec, Text, type Extension } from "@codemirror/state"
import { keymap, type Command } from "@codemirror/view"
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { liveEscapeTop } from "@/lib/desktop/live-escape"
import { liveRedo, liveUndo } from "./history"
import { insertNewlineContinueMarkupCommand } from "@codemirror/lang-markdown"
import { livePreviewField } from "./decorations"

/** Enter on an empty quote line (`>`, `> >`) leaves the quote; CodeMirror's default keeps adding `>` lines. */
export const exitQuote: Command = view => {
  const { state } = view, sel = state.selection.main
  if (!sel.empty) return false
  const line = state.doc.lineAt(sel.head)
  if (!/^(\s*>)+\s?$/.test(line.text) || sel.head !== line.to) return false
  // Keep a blank line: a line right after a quote would otherwise be lazily continued into it.
  view.dispatch({ changes: { from: line.from, to: line.to, insert: Text.of(["", ""]) }, selection: { anchor: line.from + 1 }, scrollIntoView: true, userEvent: "input" })
  return true
}

/** Lists and quotes continue on Enter; an empty item always ends the list (design v5: 空项回车结束). */
export const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false })

/** Backspace right after a line's hidden markup removes the innermost marker (`## `, `- `, `[ ] `, `> `). */
export const deleteBlockMarker: Command = view => {
  const { state } = view, sel = state.selection.main
  if (!sel.empty) return false
  const field = state.field(livePreviewField, false), line = state.doc.lineAt(sel.head)
  if (!field || field.leads.get(line.from) !== sel.head || sel.head === line.from) return false
  let from = line.from
  field.atomic.between(line.from, sel.head, (a, b) => { if (b === sel.head) from = a })
  view.dispatch({ changes: { from, to: sel.head }, scrollIntoView: true, userEvent: "delete.backward" })
  return true
}

/**
 * Review 2 S5: Home on a line with hidden lead markup (`## `, `> `, `- `) goes to the start of the text, not over the
 * hidden lead to the previous line. Only when the visual line start is the line start (a wrapped line's later rows keep
 * CodeMirror's Home); with Shift the selection extends the same way.
 */
const leadHome = (extend: boolean): Command => view => {
  const { state } = view, sel = state.selection.main, line = state.doc.lineAt(sel.head)
  const end = state.field(livePreviewField, false)?.leads.get(line.from)
  if (end === undefined || end === line.from || sel.head < end) return false
  if (view.moveToLineBoundary(sel, false).head > end) return false
  view.dispatch({ selection: extend ? { anchor: sel.anchor, head: end } : { anchor: end }, scrollIntoView: true, userEvent: "select" })
  return true
}

/** Escape on the live text: closes the top live layer of this editor (link row, menus, card, diagram source). */
export const escapeLayer: Command = view => {
  const top = liveEscapeTop(view.contentDOM)
  if (!top) return false
  top.close(view.contentDOM)
  return true
}

export function liveKeymap(): Extension {
  return [
    history(),
    Prec.highest(keymap.of([
      { key: "Escape", run: escapeLayer },
      { key: "Mod-z", run: liveUndo, preventDefault: true },
      { key: "Mod-Shift-z", run: liveRedo, preventDefault: true },
      { key: "Mod-y", mac: "Mod-Shift-z", run: liveRedo, preventDefault: true },
    ])),
    Prec.high(keymap.of([{ key: "Home", run: leadHome(false), shift: leadHome(true) }, { key: "Enter", run: exitQuote }, { key: "Enter", run: continueMarkup }, { key: "Backspace", run: deleteBlockMarker }])),
    keymap.of([...historyKeymap, ...defaultKeymap]),
  ]
}
