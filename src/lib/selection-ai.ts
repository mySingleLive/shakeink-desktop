/** docs/612: shared pure helpers for the manuscript selection AI toolbar (front end and service). */
import { countChineseWords } from "./text"

export type SelectionAiAction = "polish" | "expand" | "shrink" | "continue" | "rewrite" | "summary"
/** docs/702: functions that exist only for a diagram. */
export type DiagramOnlyAction = "ask" | "fix" | "retype" | "totext" | "describe"
/** Every action a selection AI task can carry. */
export type AnySelectionAiAction = SelectionAiAction | DiagramOnlyAction

export interface SelectionAiActionInfo {
  key: SelectionAiAction
  name: string
  /** One-line description shown in menus and the request box list (product §2.3). */
  desc: string
  /** Default requirement sent to the model; the author's requirement is appended. */
  instruction: string
  /** Usage record action name. */
  usage: `selection.${SelectionAiAction}`
}

export const SELECTION_AI_ACTIONS: readonly SelectionAiActionInfo[] = [
  { key: "polish", name: "润色", desc: "优化措辞与节奏，不改情节", instruction: "保留原意、情节、人称和信息量，改善用词、句式和节奏", usage: "selection.polish" },
  { key: "expand", name: "扩写", desc: "补充细节，篇幅约增加一半", instruction: "不改变情节走向，补充动作、神态、环境与心理描写，约为原文 1.5 倍", usage: "selection.expand" },
  { key: "shrink", name: "缩写", desc: "精简冗余，保留关键情节", instruction: "保留关键情节与对白要点，删去冗余，约为原文一半", usage: "selection.shrink" },
  { key: "continue", name: "续写", desc: "接着选中内容往下写", instruction: "承接选中文字的最后一句往下写，风格一致，约 300–600 字", usage: "selection.continue" },
  { key: "rewrite", name: "重写", desc: "换一种写法重新表达", instruction: "保留情节要点，换一种叙述方式与句式重写", usage: "selection.rewrite" },
  { key: "summary", name: "总结", desc: "概括为一段简述", instruction: "用一段话概括选中内容的情节要点", usage: "selection.summary" },
]

export const TOOLBAR_ACTIONS: readonly SelectionAiAction[] = ["polish", "expand", "continue"]
export const DEFAULT_PICK: SelectionAiAction = "polish"
export const SELECTION_LIMIT = 10000
export const REQUIREMENT_LIMIT = 2000
/** Characters of manuscript kept on each side of the selection. */
export const LOCAL_CONTEXT = 1500
/** Per-section prompt limits (characters); see plan §4.2-3. */
export const CONTEXT_LIMITS = { settings: 12000, characters: 8000, narrative: 8000, other: 4000 } as const

const KEYS = SELECTION_AI_ACTIONS.map(a => a.key)
const DIAGRAM_ONLY: readonly string[] = ["ask", "fix", "retype", "totext", "describe"]
/** docs/702: whether a value is one of the functions that exist only for a diagram. */
export function isDiagramOnlyAction(value: unknown): value is DiagramOnlyAction {
  return typeof value === "string" && DIAGRAM_ONLY.includes(value)
}
export function actionInfo(key: SelectionAiAction): SelectionAiActionInfo {
  const info = SELECTION_AI_ACTIONS.find(a => a.key === key)
  if (!info) throw new Error(`未知的 AI 修改功能：${key}`)
  return info
}
export function isSelectionAiAction(value: unknown): value is SelectionAiAction {
  return typeof value === "string" && (KEYS as string[]).includes(value)
}

/** Cmd/Alt+Arrow selection in the request box: one step, wrapping at both ends. docs/702: `keys` is the list to
 *  step through (a diagram's request box lists its own functions); a current pick outside it goes back to the first. */
export function stepPick(current: AnySelectionAiAction, dir: 1 | -1, keys: readonly AnySelectionAiAction[] = KEYS): AnySelectionAiAction {
  const i = keys.indexOf(current)
  if (i < 0) return keys[0] ?? DEFAULT_PICK
  return keys[(i + dir + keys.length) % keys.length]
}

/** Text written back in place of the selection. Continuation keeps the original and appends one blank line. */
export function resultText(action: SelectionAiAction, original: string, output: string): string {
  if (action !== "continue") return output
  const eol = /\r\n/.test(original) ? "\r\n" : "\n"
  const trailing = original.match(/(?:\r?\n)*$/)?.[0] ?? ""
  const breaks = (trailing.match(/\n/g) ?? []).length
  return original + eol.repeat(Math.max(0, 2 - breaks)) + output
}

export function selectionStillMatches(source: string, start: number, end: number, quote: string): boolean {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > source.length) return false
  return source.slice(start, end) === quote
}

export function applyReplacement(source: string, start: number, end: number, text: string): string {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > source.length) throw new Error("替换范围无效")
  return source.slice(0, start) + text + source.slice(end)
}

export type HistoryPhase = "before" | "after" | "undo"
export function historyReason(action: SelectionAiAction, phase: HistoryPhase): string {
  const name = actionInfo(action).name
  return phase === "before" ? `AI ${name}前` : phase === "after" ? `AI ${name}` : `撤销 AI ${name}`
}
const REASONS = new Set(SELECTION_AI_ACTIONS.flatMap(a => (["before", "after", "undo"] as const).map(p => historyReason(a.key, p))))
export function isSelectionAiReason(reason: string | null | undefined): boolean {
  return !!reason && REASONS.has(reason)
}

export function overLimit(text: string): boolean {
  return countChineseWords(text) > SELECTION_LIMIT
}

export function clampSection(text: string, limit: number): string {
  const chars = Array.from(text)
  return chars.length <= limit ? text : chars.slice(0, limit).join("") + "（已截断）"
}

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Placement { top: number; left: number; hidden: boolean; scrollBy: number }

const GAP = 8
/**
 * Where a toolbar or request box goes relative to the selection's client rects (viewport coordinates):
 * 8px below the last line, centred on it; flipped above the first line when it does not fit below;
 * clamped 8px inside the view horizontally; hidden when the selection is out of view.
 * With allowScroll (request box opening), when neither side fits, returns how far to scroll so it fits below.
 * docs/698: vertically the reference is the app window (`bounds`) when one is given, so the editor's own top and
 * bottom edges never move the toolbar — it stays below the selection and may leave the editor, like it already may
 * horizontally (docs/641). Only the window's edges count: below when it fits, above the first line when it does not,
 * pinned to the window when neither does. Without `bounds` (the request box inside the editor root) the pane still
 * rules. `hidden` always follows the pane: a selection scrolled out of the editor shows no toolbar.
 */
export function toolbarPlacement(rects: Box[], view: Box, size: { width: number; height: number }, options: { allowScroll?: boolean; bounds?: Box; align?: number } = {}): Placement {
  const lines = rects.filter(r => r.right > r.left || r.bottom > r.top)
  if (!lines.length) return { top: 0, left: 0, hidden: true, scrollBy: 0 }
  const first = lines[0], last = lines[lines.length - 1]
  const hidden = last.bottom < view.top || first.top > view.bottom
  const wanted = options.align ?? (last.left + last.right) / 2 - size.width / 2
  // docs/641: a toolbar that fits its pane stays inside it; one wider than the pane keeps its width and leaves the pane,
  // clamped by the app bounds only (`bounds`; the pane itself when none is given).
  const box = size.width + GAP * 2 <= view.right - view.left ? view : (options.bounds ?? view)
  const left = Math.max(box.left + GAP, Math.min(wanted, box.right - GAP - size.width))
  // docs/698: the app window when given, else the pane (the request box inside the editor root).
  const vbox = options.bounds ?? view
  const below = last.bottom + GAP
  const fitsBelow = below + size.height <= vbox.bottom - GAP
  const above = first.top - GAP - size.height
  const fitsAbove = above >= vbox.top
  if (fitsBelow) return { top: below, left, hidden, scrollBy: 0 }
  if (fitsAbove) return { top: above, left, hidden, scrollBy: 0 }
  if (options.allowScroll) {
    const need = below + size.height - (vbox.bottom - GAP)
    const room = first.top - vbox.top - GAP
    if (need > 0 && need <= room) return { top: below - need, left, hidden, scrollBy: need }
  }
  return { top: Math.max(vbox.top + GAP, vbox.bottom - GAP - size.height), left, hidden, scrollBy: 0 }
}

/* ---------- docs/630 §4.6: selection AI outside chapters (text editors) ---------- */

export type TextKind = "world" | "setting" | "concept" | "foreshadow-content" | "foreshadow-note" | "planning-intent" | "prose"
export interface TextKindInfo {
  key: TextKind
  /** Content label in the prompt (「这段文字属于…」). */
  label: string
  /** What the text is and how far a rewrite may go; keeps non-manuscript text from being rewritten as story prose. */
  guide: string
}

export const TEXT_KINDS: readonly TextKindInfo[] = [
  { key: "world", label: "世界观介绍", guide: "这是作品的世界观介绍，属于说明文字。保持客观、有条理的说明文体，不要写成小说情节或对白。" },
  { key: "setting", label: "设定内容", guide: "这是一条设定的说明文字。保持清楚的说明文体，不要改写成故事叙述，不得与已有设定矛盾。" },
  { key: "concept", label: "设定概念解释", guide: "这是结构化设定中某个概念的解释。保持简洁、准确的定义式说明，不展开成故事。" },
  { key: "foreshadow-content", label: "伏笔内容", guide: "这是伏笔的内容描述。写清伏笔是什么、在哪里埋下，不要提前编造尚未确定的后续情节。" },
  { key: "foreshadow-note", label: "伏笔备注", guide: "这是作者为伏笔记下的备注。保持笔记式的简短条目，不要扩写成正文。" },
  { key: "planning-intent", label: "叙事规划中的视角讲述意图", guide: "这是叙事规划里一个视角要讲什么、为什么讲的说明。保持规划说明的写法，不要写成正文段落。" },
  { key: "prose", label: "试验场样文", guide: "这是试验场中的样文，即小说正文片段。按作品的文风与叙述方式处理。" },
]

export function textKindInfo(key: TextKind): TextKindInfo {
  const info = TEXT_KINDS.find(k => k.key === key)
  if (!info) throw new Error(`未知的内容类别：${key}`)
  return info
}
export const isTextKind = (value: unknown): value is TextKind => TEXT_KINDS.some(k => k.key === value)

/* ---------- docs/630 §4.6: text editor replacements (front end) ---------- */

/** Neighbouring text sent with a text-editor selection: at most LOCAL_CONTEXT characters each side, cut at a line
 * break (paragraph boundary) like the chapter service's `cutAtParagraph`. Offsets and text are source (CRLF kept). */
export function selectionContext(source: string, start: number, end: number): { before: string; after: string } {
  const before = source.slice(0, start), after = source.slice(end)
  const cut = (text: string, side: "before" | "after") => {
    if (Array.from(text).length <= LOCAL_CONTEXT) return text
    if (side === "before") {
      const slice = Array.from(text).slice(-LOCAL_CONTEXT).join(""), at = slice.indexOf("\n")
      return at >= 0 && at < slice.length - 1 ? slice.slice(at + 1) : slice
    }
    const slice = Array.from(text).slice(0, LOCAL_CONTEXT).join(""), at = slice.lastIndexOf("\n")
    return at > 0 ? slice.slice(0, at).replace(/\r$/, "") : slice
  }
  return { before: cut(before, "before"), after: cut(after, "after") }
}

/** Text written into a document with the document's line breaks (an all-CRLF source gets CRLF). */
export function withSourceEol(text: string, source: string): string {
  const crlf = source.includes("\r\n") && !/(^|[^\r])\n/.test(source)
  return crlf ? text.replace(/\r?\n/g, "\r\n") : text.replace(/\r\n/g, "\n")
}

/**
 * docs/630 §4.6 撤销（第 2 轮 N-M6）: the one undo decision of a text-editor replacement.
 * - `native-live` / `native-monaco`: the editor that made the replacement is still mounted and the replacement is still
 *   the top of its undo stack, so that editor's native undo takes back exactly the replacement. The live preview is
 *   always mounted; in the split view it is read-only, and its native undo still applies (code review phase 7
 *   must-fix 1: a reverse edit there would leave the replacement on its stack, and undoing it later would insert the
 *   original a second time).
 * - `reverse`: otherwise (a later edit on top, Monaco unmounted or replaced) a source-level edit puts the original back.
 */
export type UndoRecord = { editor: "live"; depth: number } | { editor: "monaco"; version: number }
export interface UndoSituation {
  record: UndoRecord | null
  /** CodeMirror's current undo depth. */
  liveDepth: number
  /** The mounted Monaco: whether it is the instance that made the replacement, and its version id; null when none. */
  monaco: { same: boolean; version: number } | null
  mode: "preview" | "split" | "edit"
}
export function replacementUndo(s: UndoSituation): { kind: "native-live" | "native-monaco" | "reverse" } {
  const r = s.record
  if (r?.editor === "live" && s.liveDepth === r.depth) return { kind: "native-live" }
  if (r?.editor === "monaco" && s.monaco?.same && s.monaco.version === r.version) return { kind: "native-monaco" }
  return { kind: "reverse" }
}
/** Whether an undo arriving at `receiver` (its keyboard, the menu) must be handled by the replacement's undo: false
 * only when the receiver's own native undo is exactly that undo (and it can run: the live view only in the preview). */
export function undoTakeover(s: UndoSituation, receiver: "live" | "monaco"): boolean {
  if (!s.record) return false
  const kind = replacementUndo(s).kind
  if (kind === "native-live") return !(receiver === "live" && s.mode === "preview")
  if (kind === "native-monaco") return receiver !== "monaco"
  return true
}
/** The source-level reverse: the tracked range still holds the replacement → the original back; else `changed`
 * (unreachable in the normal flow, any edit ends the undo offer first; kept as the defensive branch). */
export type ReverseUndo = { kind: "reverse"; start: number; end: number; text: string } | { kind: "changed" }
export function reverseUndo(source: string, at: number, replacement: string, original: string): ReverseUndo {
  const end = at + replacement.length
  if (at < 0 || end > source.length || source.slice(at, end) !== replacement) return { kind: "changed" }
  return { kind: "reverse", start: at, end, text: original }
}
