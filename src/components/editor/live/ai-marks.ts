/**
 * docs/630 §4.6: the selection AI's marks in the live preview — the processing highlight over the task's tracked
 * range (`selection-ai-range`) and the replacement flash (`selection-ai-flash`), the same classes the chapter
 * preview paints. Ranges are CodeMirror positions, set by the chrome from the layer's source ranges and mapped
 * through edits until the next set.
 */
import { StateEffect, StateField, type Extension } from "@codemirror/state"
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view"

export interface LiveAiMark { from: number; to: number; className: string }
export const setLiveAiMarks = StateEffect.define<LiveAiMark[]>()

const build = (marks: LiveAiMark[], len: number): DecorationSet =>
  Decoration.set(marks.map(m => ({ from: Math.min(m.from, len), to: Math.min(m.to, len), className: m.className })).filter(m => m.to > m.from)
    .map(m => Decoration.mark({ tagName: "mark", class: m.className }).range(m.from, m.to)), true)

export const liveAiMarks: Extension = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setLiveAiMarks)) return build(e.value, tr.state.doc.length)
    return tr.docChanged ? value.map(tr.changes) : value
  },
  provide: f => EditorView.decorations.from(f),
})
