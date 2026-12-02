import assert from "node:assert/strict"
import { test } from "node:test"
import { canvasGrid, gridTransform, GRID_INSET, keyTickMarks } from "../../src/lib/planning/timeline-canvas"
import { timelineTicks, timelineTickStep, type Calendar } from "../../src/lib/planning/timeline"
import { ERA_YEAR_HOURS } from "../../src/lib/planning/era-calendar"

/* docs/614 WCU-01 … WCU-08: canvas marks aligned to the ruler ticks, and the key-event ticks on the ruler. */
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) <= e

test("WCU-01: a 120px tick step splits into three 40px cells, anchored on the first tick", () => {
  assert.deepEqual(canvasGrid(120, 100), { cell: 40, originX: 100 })
})

test("WCU-02: the cell is the tick step divided into round(step / 40) equal parts", () => {
  for (const [step, cell] of [[48, 48], [70, 35], [130, 130 / 3], [239, 239 / 6], [600, 40], [21, 21]] as const) {
    const g = canvasGrid(step, 0)
    assert.ok(near(g.cell, cell), `${step} → ${g.cell}`)
    assert.ok(near(step / g.cell, Math.round(step / g.cell)), `${step} is a whole number of cells`)
  }
})

test("WCU-03: a step that is zero, negative or not finite falls back to 40px and keeps the origin", () => {
  for (const step of [0, -50, NaN, Infinity]) {
    const g = canvasGrid(step, 37)
    assert.deepEqual(g, { cell: 40, originX: 37 }, String(step))
  }
})

test("WCU-04: the layer offset puts a dot centre on originX and on viewY", () => {
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let i = 0; i < 200; i++) {
    const g = { cell: 20 + rnd() * 40, originX: -5000 + rnd() * 10000 }, viewY = -9000 + rnd() * 18000
    const { x, y } = gridTransform(g, viewY)
    assert.ok(x >= 0 && x < g.cell && y >= 0 && y < g.cell, `offset in [0, cell): ${x} ${y}`)
    const n = (g.originX - (-GRID_INSET + x + g.cell / 2)) / g.cell, m = (viewY - (-GRID_INSET + y + g.cell / 2)) / g.cell
    assert.ok(near(n, Math.round(n), 1e-6), `column on originX (${n})`)
    assert.ok(near(m, Math.round(m), 1e-6), `row on viewY (${m})`)
  }
  assert.equal(GRID_INSET, 64)
})

test("WCU-05: timelineTickStep is the spacing timelineTicks uses, and its first tick is ceil(start / step) · step", () => {
  const fixed: Calendar = { kind: "fixed", hoursPerDay: 24, daysPerMonth: 30, monthsPerYear: 12 } as Calendar
  const era: Calendar = { kind: "gregorian", epoch: "0001-01-01T00:00:00Z", hoursPerDay: 24, daysPerMonth: 30, monthsPerYear: 12, eras: [{ name: "甲纪", start: 0 }] } as Calendar
  const years: Calendar = { kind: "years" } as Calendar
  const cases: [Calendar, number, number, number][] = [
    [fixed, 0, 30, 1200], [fixed, 13.5, 240, 900], [fixed, -7000, 24 * 30 * 7, 1400], [fixed, 100000, 8640 * 40, 600],
    [era, -1500 * ERA_YEAR_HOURS, 3000 * ERA_YEAR_HOURS, 1200], [era, 5 * ERA_YEAR_HOURS, 40 * ERA_YEAR_HOURS, 800],
    [years, -200, 1300, 1000], [years, 0.3, 2.7, 700],
  ]
  for (const [cal, start, span, width] of cases) {
    const ticks = timelineTicks(start, span, cal, width), step = timelineTickStep(span, cal, width)
    assert.ok(step > 0 && Number.isFinite(step), `step ${step}`)
    assert.ok(ticks.length >= 2, `${cal.kind} ${span}: ${ticks.length} ticks`)
    for (let i = 1; i < ticks.length; i++) assert.ok(near(ticks[i] - ticks[i - 1], step, Math.abs(step) * 1e-9), `${cal.kind}: gap ${ticks[i] - ticks[i - 1]} vs ${step}`)
    assert.ok(near(ticks[0], Math.ceil(start / step) * step, Math.abs(step) * 1e-9), `first tick ${ticks[0]}`)
  }
  // Exact values, so a change in rounding shows (review P3): the fixed calendar rounds to 12 significant digits, the era
  // branch does not (both as before docs/614).
  // Value from HEAD f73f7bc (before docs/614): 0.1 + n·0.05 rounded to 12 digits (no 0.15000000000000002).
  assert.deepEqual(timelineTicks(0.1, 0.5, years, 1200), [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55])
  const eraTicks = timelineTicks(-1500 * ERA_YEAR_HOURS, 3000 * ERA_YEAR_HOURS, era, 1200), eraStep = timelineTickStep(3000 * ERA_YEAR_HOURS, era, 1200)
  assert.deepEqual(eraTicks, eraTicks.map((_, i) => (Math.ceil((-1500 * ERA_YEAR_HOURS) / eraStep) + i) * eraStep))
})

const toX = (t: number) => t
test("WCU-06: only key events inside [start, start + span] get a tick", () => {
  const ev = [{ id: "a", start: 9 }, { id: "b", start: 10 }, { id: "c", start: 50 }, { id: "d", start: 110 }, { id: "e", start: 111 }]
  assert.deepEqual(keyTickMarks(ev, 10, 100, toX, null).map(m => m.id), ["b", "c", "d"])
  assert.deepEqual(keyTickMarks(ev, 10, 100, toX, null).map(m => m.x), [10, 50, 110])
})

test("WCU-07: a tick within 2px of the last drawn tick is left out; the hovered event's tick is always kept", () => {
  const ids = (ev: { id: string; start: number }[], hot: string | null) => keyTickMarks(ev, -100, 1000, toX, hot).map(m => m.id)
  assert.deepEqual(ids([{ id: "a", start: 0 }, { id: "b", start: 1.5 }, { id: "c", start: 3 }], null), ["a", "c"])
  assert.deepEqual(ids([{ id: "a", start: 0 }, { id: "hot", start: 1 }], "hot"), ["a", "hot"])
  assert.deepEqual(ids([{ id: "hot", start: 0 }, { id: "b", start: 1 }], "hot"), ["hot"])
  assert.deepEqual(ids([{ id: "a", start: 5 }, { id: "b", start: 5 }], null), ["a"])
  assert.deepEqual(ids([{ id: "a", start: 0 }, { id: "b", start: 1.5 }, { id: "hot", start: 3 }, { id: "c", start: 4 }], "hot"), ["a", "hot"])
})

test("WCU-08: the window is found by binary search (index reads stay O(log n + k))", () => {
  const raw = Array.from({ length: 5000 }, (_, i) => ({ id: `k${i}`, start: i * 10 }))
  let reads = 0
  const counted = new Proxy(raw, { get(t, p, r) { if (typeof p === "string" && /^\d+$/.test(p)) reads++; return Reflect.get(t, p, r) } })
  const out = keyTickMarks(counted, 20000, 290, t => t * 10, null)
  assert.equal(out.length, 30)
  assert.ok(reads <= 2 * Math.ceil(Math.log2(5000)) + 30 + 4, `reads ${reads}`)
})
