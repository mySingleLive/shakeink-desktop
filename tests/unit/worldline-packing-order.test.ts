import assert from "node:assert/strict"
import { test } from "node:test"
import {
  FAMILY_V_GAP, PLANE_TOP, POINT_CARD_GAP, POINT_GAP, POINT_HEIGHT,
  packFamilies, type FamilyBox, type PackedFamily, type PackedLayout, type PackOptions,
} from "../../src/lib/planning/worldline-layout"

function box(id: string, start: number, left: number, width: number, h: number, point = false): FamilyBox {
  return {id, start, left, right: left + width, h: point ? POINT_HEIGHT : h, point, pieces: []}
}

// An independent first-fit oracle. Try every possible bottom in order, checking all obstacles each time.
function checkLayout(input: FamilyBox[], prev: PackedLayout | null, options: PackOptions) {
  const actual = packFamilies(input, prev, options)
  const full = !prev || prev.scale !== options.scale || prev.width !== options.width
  const old = full ? new Map<string, PackedFamily>() : prev!.families
  const expected = new Map<string, PackedFamily>()
  for (const [id, f] of old) if (!input.some(b => b.id === id)) expected.set(id, {...f, built: false})
  const known = input.filter(b => old.has(b.id)).sort((a,b) =>
    Number(b.id === options.pinned) - Number(a.id === options.pinned) ||
    old.get(a.id)!.home - old.get(b.id)!.home || a.left - b.left)
  const fresh = input.filter(b => !old.has(b.id)).sort((a,b) => a.start - b.start || a.id.localeCompare(b.id))
  for (const f of [...known, ...fresh]) {
    const home = old.get(f.id)?.home
    const obstacles = [...expected.values()].filter(o => o.box.left < f.right && f.left < o.box.right)
      .map(o => {
        const gap = f.point && o.box.point ? POINT_GAP : f.point || o.box.point ? POINT_CARD_GAP : FAMILY_V_GAP
        return {top: o.y, bottom: o.y + o.box.h + gap, gap}
      })
    const from = home ?? PLANE_TOP
    const y = home !== undefined && options.pinned === f.id ? home :
      [from, ...obstacles.map(o => o.bottom)].sort((a,b) => a-b)
        .find(y => y >= from && obstacles.every(o => y >= o.bottom || y + f.h + o.gap <= o.top))
    assert.notEqual(y, undefined)
    expected.set(f.id, {box: f, built: true, y: y!, home: home ?? y!})
  }
  assert.deepEqual([...actual.families], [...expected])
  assert.equal(actual.mode, full ? "full" : "incremental")
  assert.equal(actual.bottom, Math.max(PLANE_TOP, ...[...expected.values()].filter(p => p.built).map(p => p.y + p.box.h)))
  return actual
}

test("timeline packing preserves first-fit and output order for touching, mixed and retained families", () => {
  const opt = {scale: 1, width: 960}
  const input = Array.from({length: 72}, (_, i) =>
    box("e"+i, i%17, (i*17%21)*12, (1+i%7)*12, 34+(i%5)*9.5, i%3===0))
  const first = checkLayout(input, null, opt)
  const kept = input.filter((_,i) => i%7!==0).map((f,i) => i%5 || f.point ? f : {...f,h:152})
  const next = checkLayout([...kept, box("fresh",17,24,24,42)], first, {...opt,pinned:"e10"})
  const restored = checkLayout(input, next, opt)
  checkLayout(input, restored, {...opt,scale:1.25})
  checkLayout(input, restored, {...opt,width:640})
})

test("timeline packing stops examining X extents below the last possible collision", () => {
  let deepReads = 0
  const stack = Array.from({length:128}, (_,i) => {
    const f = box("s"+i, i, 0, 30, 34)
    return {...f, get left() { if (i > 2) deepReads++; return f.left }}
  })
  // The probes all fit alongside the top row. No deep obstacle can affect their position.
  const probes = Array.from({length:128}, (_,i) => box("p"+i, i+128, 30+i*20, 20, 34))
  const first = packFamilies(stack, null, {scale:1,width:960})
  deepReads = 0
  const next = packFamilies(probes, first, {scale:1,width:960})
  for (const f of probes) assert.equal(next.families.get(f.id)?.y, PLANE_TOP)
  assert.ok(deepReads <= stack.length, "unnecessary deep extent reads: "+deepReads)
})
