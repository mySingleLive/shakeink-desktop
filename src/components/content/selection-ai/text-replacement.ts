/**
 * docs/630 §4.6: what 替换 writes in a text editor, or null when the result cannot replace the selection.
 * - Cells: the result must parse to the selection's rows and columns (`cellsReplacement`).
 * - A whole table: the result is complete (also for 续写, whose output carries the original rows; code review phase 7
 *   must-fix 4) and must be exactly one table with the same header column count; for 续写 no fewer rows than the
 *   original (re-review suggestion 1: a model answering with only the new rows would otherwise drop the table).
 * - Text in one cell stays one cell (line breaks become spaces, pipes escaped); plain text keeps the document's line
 *   breaks, and only plain 续写 is appended to the original.
 */
import { resultText, withSourceEol, type SelectionAiAction } from "@/lib/selection-ai"
import { cellsReplacement, parseTable, pastedTable, rowCell, type CellRange } from "@/components/editor/live/table/model"

export interface ReplacementTask {
  action: SelectionAiAction
  quote: string
  target?: { type: "text"; cell?: boolean } | { type: "table"; from: number; to: number } | { type: "cells"; from: number; to: number; range: CellRange; rows?: string }
}

export function textReplacement(task: ReplacementTask, output: string, source: string): string | null {
  const t = task.target
  if (t?.type === "cells") return cellsReplacement(task.quote, t.range, output)
  if (t?.type === "table") {
    const text = output.trim(), table = pastedTable(text), original = parseTable(task.quote)
    if (!table || text.split(/\r?\n\s*\r?\n/).length > 1) return null
    if (table.header.length !== original.header.length) return null
    if (task.action === "continue" && table.rows.length < original.rows.length) return null
    return withSourceEol(text, source)
  }
  const result = resultText(task.action, task.quote, output)
  if (t?.type === "text" && t.cell) return rowCell(result.replace(/\s*\r?\n\s*/g, " "))
  return withSourceEol(result, source)
}
