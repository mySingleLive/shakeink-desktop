/**
 * docs/630 WYS-13 (design v23): where the table card goes. Above the table by default; right above the selected cell
 * (the top row of a cell range) when it is more than FAR_ROWS body rows below the header, or when the header or the card
 * above it is outside the visible area; below the cell when there is no room above. Always inside the editor.
 * All coordinates are viewport pixels.
 */
export const FAR_ROWS = 3
export const CARD_GAP = 6

export interface PlacementInput {
  /** Table row of the selection (-1 = header), null when nothing in the table is selected. */
  anchorRow: number | null
  header: { top: number; bottom: number }
  /** Top of the card at its default position above the table. */
  cardDefaultTop: number
  cell: { top: number; bottom: number; left: number }
  view: { top: number; bottom: number }
  cardHeight: number
  cardWidth: number
  tableLeft: number
  editor: { left: number; right: number }
}
export interface Placement { mode: "table" | "above-cell" | "below-cell"; top: number; left: number }

export function tablePlacement(p: PlacementInput): Placement {
  const headerShown = p.header.top >= p.view.top - 0.5 && p.header.bottom <= p.view.bottom + 0.5 && p.cardDefaultTop >= p.view.top - 0.5
  let mode: Placement["mode"] = "table", top = p.cardDefaultTop, left = p.tableLeft
  if (p.anchorRow !== null && (p.anchorRow > FAR_ROWS || !headerShown)) {
    mode = "above-cell"; top = p.cell.top - p.cardHeight - CARD_GAP; left = p.cell.left
    if (top < p.view.top + 4) { mode = "below-cell"; top = p.cell.bottom + CARD_GAP }
  }
  if (left + p.cardWidth > p.editor.right - 3) left = p.editor.right - 3 - p.cardWidth
  if (left < p.editor.left + 3) left = p.editor.left + 3
  return { mode, top, left }
}
