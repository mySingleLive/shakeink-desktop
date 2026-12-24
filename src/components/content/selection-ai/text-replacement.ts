/**
 * docs/630 §4.6: what 替换 writes in a text editor, or null when the result cannot replace the selection.
 * - Cells: the result must parse to the selection's rows and columns (`cellsReplacement`).
 * - A whole table: the result is complete (also for 续写, whose output carries the original rows; code review phase 7
 *   must-fix 4) and must be exactly one table with the same header column count; for 续写 no fewer rows than the
 *   original (re-review suggestion 1: a model answering with only the new rows would otherwise drop the table).
 * - Text in one cell stays one cell (line breaks become spaces, pipes escaped); plain text keeps the document's line
 *   breaks, and only plain 续写 is appended to the original.
 * - docs/701: a diagram is replaced by one piece of Mermaid source (`diagramSource`); 续写 writes the complete source
 *   the model returns, nothing is appended.
 */
import { resultText, withSourceEol, type AnySelectionAiAction, type SelectionAiAction } from "@/lib/selection-ai"
import { diagramBlockRange, diagramFunction, diagramProse } from "@/lib/diagram-ai"
import { cellsReplacement, parseTable, pastedTable, rowCell, type CellRange } from "@/components/editor/live/table/model"

export interface ReplacementTask {
  action: AnySelectionAiAction
  quote: string
  target?: { type: "text"; cell?: boolean } | { type: "table"; from: number; to: number } | { type: "cells"; from: number; to: number; range: CellRange; rows?: string } | { type: "diagram"; from: number; to: number }
}

const FENCE_LINE = /^\s*(`{3,}|~{3,})/
/**
 * docs/701: the Mermaid source a result stands for, or null when it is not one piece of source.
 * - A result wrapped in exactly one code fence (models do this now and then) is unwrapped.
 * - Anything else that holds a fence line (several blocks, a sentence around a block) is refused, as is an empty
 *   result or an empty pair of fences.
 */
export function diagramSource(output: string): string | null {
  const text = output.trim()
  if (!text) return null
  const lines = text.split(/\r?\n/), open = /^\s*(`{3,}|~{3,})\s*[\w-]*\s*$/.exec(lines[0])?.[1]
  if (!open) return lines.some(l => FENCE_LINE.test(l)) ? null : text
  const close = new RegExp(`^\\s*${open[0]}{${open.length},}\\s*$`), last = lines.length - 1
  if (lines.length < 2 || !close.test(lines[last]) || lines.slice(1, last).some(l => FENCE_LINE.test(l))) return null
  return lines.slice(1, last).join("\n").trim() || null
}

export function textReplacement(task: ReplacementTask, output: string, source: string): string | null {
  const t = task.target
  if (t?.type === "diagram") {
    // docs/702: 换成文字 / 添加文字描述 return prose (non-empty, no code fence); every other function returns source.
    if (diagramFunction(task.action).result === "text") { const prose = diagramProse(output); return prose === null ? null : withSourceEol(prose, source) }
    const text = diagramSource(output); return text === null ? null : withSourceEol(text, source)
  }
  if (t?.type === "cells") return cellsReplacement(task.quote, t.range, output)
  if (t?.type === "table") {
    const text = output.trim(), table = pastedTable(text), original = parseTable(task.quote)
    if (!table || text.split(/\r?\n\s*\r?\n/).length > 1) return null
    if (table.header.length !== original.header.length) return null
    if (task.action === "continue" && table.rows.length < original.rows.length) return null
    return withSourceEol(text, source)
  }
  const result = resultText(task.action as SelectionAiAction, task.quote, output)
  if (t?.type === "text" && t.cell) return rowCell(result.replace(/\s*\r?\n\s*/g, " "))
  return withSourceEol(result, source)
}

/**
 * docs/702: where a diagram result is written — the source range to replace and the text — or null when it cannot be
 * written (the tracked range is no longer a mermaid block, or the result is unusable).
 * - Source functions replace the block's whole body as it is now (`bodyFrom`–`bodyTo`), so lines added inside the
 *   block after the tracked range do not stay behind.
 * - 换成文字 replaces the whole block, fences included.
 * - 添加文字描述 inserts a paragraph after the block: an unclosed block gets its closing fence first (the body stays
 *   byte for byte), and a paragraph that directly follows the block gets a blank line after the new text.
 */
export function diagramWrite(task: ReplacementTask, output: string, source: string, range: { start: number; end: number }): { start: number; end: number; text: string } | null {
  if (task.target?.type !== "diagram") return null
  const block = diagramBlockRange(source, range.start, range.end)
  if (!block) return null
  if (diagramFunction(task.action).result === "diagram") {
    const text = textReplacement(task, output, source)
    return text === null ? null : { start: block.bodyFrom, end: block.bodyTo, text }
  }
  const prose = diagramProse(output)
  if (prose === null) return null
  if (task.action === "totext") return { start: block.from, end: block.to, text: withSourceEol(prose, source) }
  // An unclosed block gets one line break before its closing fence: the block's source then ends where it did
  // (the break belongs to the source when it already ended with one, and is the separator otherwise).
  const close = block.closed ? "" : `\n${block.fence}`
  const rest = source.slice(block.to).replace(/^\r?\n/, "")
  const tail = rest && !/^[ \t]*(?:\r?\n|$)/.test(rest) ? "\n" : ""
  return { start: block.to, end: block.to, text: withSourceEol(`${close}\n\n${prose}${tail}`, source) }
}
