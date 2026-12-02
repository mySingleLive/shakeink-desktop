/** docs/614: the timeline canvas marks and the key-event ticks on the ruler. Pure, so the alignment is unit-tested. */

/** About this many px per mark cell. */
export const GRID_TARGET = 40;
/** The mark layer reaches this far past the lane on every side, so shifting it by up to one cell leaves no gap. */
export const GRID_INSET = 64;

/** The mark grid: the ruler's tick spacing `stepPx` split into round(stepPx / 40) equal square cells, anchored on a tick
 * x (`originX`, which may lie outside the window), so a column of marks sits on every tick line. A spacing that is not
 * a positive finite number falls back to a 40px cell. */
export function canvasGrid(stepPx: number, originX: number): { cell: number; originX: number } {
  if (!(stepPx > 0) || !Number.isFinite(stepPx)) return { cell: GRID_TARGET, originX };
  return { cell: stepPx / Math.max(1, Math.round(stepPx / GRID_TARGET)), originX };
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

/** The translate of the mark layer (placed at −GRID_INSET px on every side, one mark in the centre of each cell) that
 * puts a mark centre on `originX` horizontally and on `viewY` (the plane's vertical offset) vertically. */
export function gridTransform(g: { cell: number; originX: number }, viewY: number): { x: number; y: number } {
  return { x: mod(g.originX - g.cell / 2 + GRID_INSET, g.cell), y: mod(viewY - g.cell / 2 + GRID_INSET, g.cell) };
}

/** First index whose start is ≥ t (binary search over events sorted by start). */
function lowerBound(sorted: readonly { start: number }[], t: number) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].start < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Ruler ticks of the key events inside [start, start + span]. `sorted` is ordered by start. A tick closer than 2px to
 * the last drawn one is left out (one per pixel pair on a dense stretch); the hovered event's tick is always drawn. */
export function keyTickMarks<T extends { id: string; start: number }>(
  sorted: readonly T[],
  start: number,
  span: number,
  toX: (t: number) => number,
  hot: string | null,
): (T & { x: number })[] {
  const out: (T & { x: number })[] = [];
  let last = -Infinity;
  for (let i = lowerBound(sorted, start); i < sorted.length; i++) {
    const e = sorted[i];
    if (e.start > start + span) break;
    const x = toX(e.start);
    if (e.id !== hot && x - last < 2) continue;
    out.push({ ...e, x });
    last = x;
  }
  return out;
}
