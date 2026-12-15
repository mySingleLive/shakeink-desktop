import assert from "node:assert/strict"
import { test } from "node:test"
import type { Browser, Page } from "playwright-core"
import { expect } from "@playwright/test"
import sharp from "sharp"
import { launch, withWorldline } from "../helpers/worldline-browser-fixture"
import { f60 } from "../helpers/worldline-f60"
import { zoomView } from "../helpers/worldline-zoom"

/* docs/614 WCB-*: timeline canvas marks, tick guide lines and their hover, key-event ticks on the ruler, card and family
 * frame shadows. In-memory fixture (not a real-target proof). Expected values are the approved standard values from
 * docs/614-worldline-canvas-polish-cases.md, written out here, never read from the page's tokens. */
let browser: Browser
test.before(async () => { browser = await launch() })
test.after(async () => { await browser?.close() })

type Theme = "ink" | "paper"
const S0: Record<Theme, string> = {
  ink: "0 1px 2px rgba(0,0,0,.7), 0 4px 10px -2px rgba(0,0,0,.75), 0 16px 32px -8px rgba(0,0,0,.95)",
  paper: "0 1px 2px rgba(96,74,38,.2), 0 4px 8px -2px rgba(96,74,38,.18), 0 14px 28px -8px rgba(96,74,38,.38)",
}
const S1: Record<Theme, string> = {
  ink: "0 2px 4px rgba(0,0,0,.75), 0 8px 16px -4px rgba(0,0,0,.8), 0 26px 48px -10px rgba(0,0,0,1)",
  paper: "0 2px 4px rgba(96,74,38,.22), 0 8px 16px -4px rgba(96,74,38,.22), 0 24px 44px -10px rgba(96,74,38,.48)",
}
const ST: Record<Theme, string> = { ink: "0 2px 4px rgba(0,0,0,.6)", paper: "0 1px 3px rgba(96,74,38,.28)" }
const SX: Record<Theme, string> = {
  ink: "0 2px 3px rgba(0,0,0,.75), 0 6px 14px -2px rgba(0,0,0,.85), 0 24px 46px -8px rgba(0,0,0,1)",
  paper: "0 2px 3px rgba(96,74,38,.24), 0 6px 12px -2px rgba(96,74,38,.22), 0 20px 40px -8px rgba(96,74,38,.5)",
}
const SH2: Record<Theme, string> = { ink: "0 8px 24px -8px rgba(0,0,0,.6)", paper: "0 8px 24px -8px rgba(96,74,38,.14)" }
const MARK: Record<Theme, string> = { ink: "rgba(255,248,240,.11)", paper: "rgba(43,37,27,.14)" }
const GUIDE: Record<Theme, string> = { ink: "rgba(255,248,240,.13)", paper: "rgba(43,37,27,.17)" }
const THEMES: Theme[] = ["ink", "paper"]

const W = (view: Parameters<typeof withWorldline>[1], body: (page: Page) => Promise<void>, options?: Parameters<typeof withWorldline>[3]) =>
  withWorldline(browser, view, async page => { await page.evaluate("globalThis.__name = f => f"); await body(page) }, options)
const frames = (page: Page, n = 3) => page.evaluate(n => new Promise<void>(r => { const f = (k: number) => k ? requestAnimationFrame(() => f(k - 1)) : r(); f(n) }), n)
const openTimeline = async (page: Page) => { await page.getByRole("tab", { name: "时间线" }).click(); await page.locator("[data-timeline-plane]").waitFor(); await frames(page, 4) }
/** Chromium's normalised form of a CSS value, from a probe element (so literals compare with computed styles). */
const norm = (page: Page, prop: "boxShadow" | "backgroundColor" | "color", value: string) => page.evaluate(([p, v]) => {
  const e = document.createElement("i"); (e.style as any)[p] = v; document.body.appendChild(e)
  const out = (getComputedStyle(e) as any)[p] as string; e.remove(); return out
}, [prop, value] as const)
/** `<ring>, <rest>` → the normalised ring part and the rest. */
const cs = (page: Page, sel: string, prop: string, pseudo?: string) => page.locator(sel).first().evaluate((e, [p, ps]) => (getComputedStyle(e, ps || null) as any)[p] as string, [prop, pseudo ?? ""] as const)
const splitLayers = (v: string) => v.split(/,(?![^(]*\))/).map(s => s.trim())
const view = (page: Page) => page.locator("[data-timeline]").evaluate(e => ({ start: Number(e.getAttribute("data-view-start")), span: Number(e.getAttribute("data-view-span")), y: Number(e.getAttribute("data-view-y")) }))
const ticks = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-ruler] [data-tick]")].map(e => { const r = e.getBoundingClientRect(); return { t: Number(e.dataset.tick), x: r.left + r.width / 2 } }))
const guides = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-tick-guide]")].map(e => { const r = e.getBoundingClientRect(); return { t: Number(e.dataset.tickGuide), x: r.left + r.width / 2, top: r.top, bottom: r.bottom, w: r.width } }))
async function emptyPoint(page: Page) {
  return (await page.evaluate(() => {
    const l = document.querySelector("[data-timeline-lane]")!.getBoundingClientRect()
    for (let y = l.top + 40; y < l.bottom - 140; y += 10) for (let x = l.left + 40; x < l.right - 460; x += 16) {
      const el = document.elementFromPoint(x, y)
      if (el && !el.closest("[data-event-card],[data-event-point],[data-family-frame],button,[data-minimap]") && el.closest("[data-timeline-lane]")) return { x, y }
    }
    return null
  }))!
}
async function pan(page: Page, dx: number, dy: number) {
  const p = await emptyPoint(page)
  await page.mouse.move(p.x, p.y); await page.mouse.down({ button: "middle" })
  await page.mouse.move(p.x + dx, p.y + dy, { steps: 6 }); await page.mouse.up({ button: "middle" }); await frames(page)
}
async function wheel(page: Page, steps: number) {
  const p = await emptyPoint(page); await page.mouse.move(p.x, p.y)
  for (let i = 0; i < Math.abs(steps); i++) { await page.mouse.wheel(0, steps > 0 ? 100 : -100); await frames(page, 2) }
  await frames(page, 4)
}
/** Mark column centres measured from pixels: a 1px-high screenshot of the lane through a row of marks, peaks of the
 * difference from the row's median colour. Returns page x of each peak and the row's y. */
async function markColumns(page: Page) {
  const g = await page.evaluate(() => {
    const lane = document.querySelector("[data-timeline-lane]")!.getBoundingClientRect(), grid = document.querySelector<HTMLElement>("[data-canvas-grid]")!
    const cell = parseFloat(getComputedStyle(grid).backgroundSize), gr = grid.getBoundingClientRect()
    return { lane: { x: lane.left, y: lane.top, w: lane.width, h: lane.height }, cell, gx: gr.left, gy: gr.top }
  })
  // Only the marks are measured: cards, frames, guide lines and the minimap are hidden for the screenshot.
  await page.addStyleTag({ content: "[data-timeline-plane],[data-tick-guides],[data-minimap],[data-hover-guide]{visibility:hidden!important}" }).then(h => h.evaluate(e => (e as Element).setAttribute("data-wcb-hide", "")))
  await frames(page, 2)
  // Rows of mark centres are at gy + cell/2 + m·cell; take the first one 30px under the lane top.
  let best: { y: number; peaks: number[] } | null = null
  for (let m = 0; m < 40 && !best; m++) {
    const y = g.gy + g.cell / 2 + m * g.cell
    if (y < g.lane.y + 30 || y > g.lane.y + g.lane.h - 140) continue
    const clip = { x: Math.ceil(g.lane.x), y: Math.round(y), width: Math.floor(g.lane.w - 460), height: 1 }
    const { data, info } = await sharp(await page.screenshot({ clip })).raw().toBuffer({ resolveWithObject: true })
    const lum = Array.from({ length: info.width }, (_, i) => data[i * info.channels] + data[i * info.channels + 1] + data[i * info.channels + 2])
    const sorted = [...lum].sort((a, b) => a - b), base = sorted[Math.floor(sorted.length / 2)]
    const peaks: number[] = []
    for (let i = 1; i < lum.length - 1; i++) {
      const d = Math.abs(lum[i] - base)
      if (d >= 6 && d >= Math.abs(lum[i - 1] - base) && d > Math.abs(lum[i + 1] - base)) peaks.push(clip.x + i + 0.5)
    }
    if (peaks.length >= 6) best = { y, peaks }
  }
  await page.evaluate(() => document.querySelector("[data-wcb-hide]")?.remove()); await frames(page, 2)
  assert.ok(best, "a row of marks was found")
  return { ...g, ...best! }
}
// ---------- background marks ----------
for (const theme of THEMES) test(`WCB-01 (${theme}): the canvas has a dot mark layer under the plane, in the approved colour, no cross`, () => W(f60(), async page => {
  await openTimeline(page)
  const g = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>("[data-timeline-lane] > [data-canvas-grid]")!, c = getComputedStyle(el)
    const plane = document.querySelector("[data-timeline-plane]")!
    return { image: c.backgroundImage, pe: c.pointerEvents, wc: c.willChange, before: !!(el.compareDocumentPosition(plane) & Node.DOCUMENT_POSITION_FOLLOWING) }
  })
  assert.ok(g.before, "the mark layer comes before the plane")
  assert.equal(g.pe, "none"); assert.equal(g.wc, "transform")
  assert.match(g.image, /^radial-gradient\(/); assert.doesNotMatch(g.image, /url\(/)
  assert.ok(g.image.includes(await norm(page, "color", MARK[theme])), `${g.image} has ${MARK[theme]}`)
}, { theme }))

test("WCB-02: a mark column sits on every tick line, cells divide the tick step, rows follow the plane (first view, pan, zoom)", () => W(f60(), async page => {
  await openTimeline(page)
  const verify = async (when: string) => {
    const m = await markColumns(page), gl = (await guides(page)).filter(g => g.x > Math.ceil(m.lane.x) + 2 && g.x < Math.ceil(m.lane.x) + Math.floor(m.lane.w - 460) - 2)
    assert.ok(gl.length >= 2, `${when}: two guide lines in the measured strip`)
    const stepPx = gl[1].x - gl[0].x, k = Math.max(1, Math.round(stepPx / 40))
    assert.ok(Math.abs(m.cell - stepPx / k) <= 0.5, `${when}: cell ${m.cell} = ${stepPx} / ${k}`)
    for (const l of gl) {
      const d = Math.min(...m.peaks.map(p => Math.abs(p - l.x)))
      assert.ok(d <= 1, `${when}: guide ${l.x.toFixed(1)} is ${d.toFixed(2)}px from a mark column; peaks ${m.peaks.map(p => p.toFixed(1)).join(" ")} y ${m.y}`)
    }
    for (let i = 1; i < m.peaks.length; i++) { const gap = m.peaks[i] - m.peaks[i - 1]; assert.ok(Math.abs(gap - m.cell) <= 1.01, `${when}: column gap ${gap} vs cell ${m.cell}`) }
    const y = (await view(page)).y, rowFromPlane = (m.y - (m.lane.y + y)) / m.cell
    assert.ok(Math.abs(rowFromPlane - Math.round(rowFromPlane)) * m.cell <= 1, `${when}: row ${m.y} on lane.top + y + m·cell (y ${y})`)
  }
  await verify("first view")
  await pan(page, -87, -59); await verify("pan")
  await wheel(page, 1); await verify("zoom 1")
  await wheel(page, 3); await verify("zoom 4")
}))

test("WCB-02b: on a narrow panel with at most one tick in view, panning keeps the cell and the columns on the tick sequence", () => W(f60(), async page => {
  await openTimeline(page)
  await page.locator("[data-timeline]").focus()
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); await frames(page)
  const state = () => page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>("[data-canvas-grid]")!, cell = parseFloat(getComputedStyle(grid).backgroundSize)
    const lane = document.querySelector("[data-timeline-lane]")!.getBoundingClientRect(), gr = grid.getBoundingClientRect()
    return { cell, gx: gr.left, lane: lane.width, ticks: document.querySelectorAll("[data-ruler] [data-tick]").length, step: Number(grid.dataset.tickStep), origin: Number(grid.dataset.tickOrigin) }
  })
  const lane = (await page.locator("[data-timeline-lane]").boundingBox())!
  await page.locator("[data-timeline]").focus()
  const s0 = await state()
  assert.ok(s0.lane >= 240, `lane ${s0.lane} ≥ 240`)
  assert.ok(s0.ticks <= 1, `at most one tick in view (${s0.ticks})`)
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("ArrowRight"); await frames(page)
    const s = await state(), v = await view(page)
    assert.ok(Math.abs(s.cell - s0.cell) < 1e-6, `cell ${s.cell} kept`)
    // The anchor tick ceil(start / step) · step, possibly outside the window, is on a mark column.
    const t0 = Math.ceil(v.start / s.step) * s.step, x0 = lane.x + 14 + (t0 - v.start) * ((lane.width - 28) / v.span)
    const off = (((x0 - s.gx - s.cell / 2) % s.cell) + s.cell) % s.cell
    assert.ok(Math.min(off, s.cell - off) <= 0.5, `anchor tick ${t0} at ${x0.toFixed(1)} is on a column (${off})`)
  }
}, { width: 380 }))

test("WCB-03: the marks are not a hit target; clicks on cards and on empty canvas behave as before", () => W(f60(), async page => {
  await openTimeline(page)
  const c = page.locator("[data-timeline-plane] [data-event-card]").first(), b = (await c.boundingBox())!
  assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-event-card]"), [b.x + b.width / 2, b.y + b.height / 2]))
  const p = await emptyPoint(page)
  assert.ok(await page.evaluate(([x, y]) => !document.elementFromPoint(x, y)?.closest("[data-canvas-grid]"), [p.x, p.y]), "empty canvas does not hit the marks")
  await c.locator("h3").click(); await expect(c).toHaveAttribute("data-selected", "")
  await page.mouse.click(p.x, p.y); await expect(page.locator("[data-timeline-plane] [data-event-card][data-selected]")).toHaveCount(0)
}))

test("WCB-04: family frames keep a see-through fill, so the marks show inside them", () => W(f60(), async page => {
  await openTimeline(page)
  const frame = page.locator("[data-timeline-plane] [data-family-frame]").first()
  await frame.waitFor()
  const image = await frame.evaluate(e => getComputedStyle(e).backgroundImage)
  const alphas = [...image.matchAll(/rgba?\(([^)]*)\)|color\(srgb ([^)]*)\)/g)].map(m => { const p = (m[1] ?? m[2]).split(/[ ,/]+/).filter(Boolean); return p.length >= 4 ? Number(p[3]) : 1 })
  assert.ok(alphas.length >= 2 && alphas.every(a => a <= 0.1), `stops ${image}`)
}))

// ---------- tick guide lines ----------
test("WCB-05 / WCB-10: every ruler tick has one guide line at the same x (first view, after pan, after zoom)", () => W(f60(), async page => {
  await openTimeline(page)
  const verify = async (when: string) => {
    const t = await ticks(page), g = await guides(page)
    assert.ok(t.length >= 3, `${when}: ticks ${t.length}`)
    assert.deepEqual(g.map(x => x.t), t.map(x => x.t), `${when}: same values`)
    for (let i = 0; i < t.length; i++) assert.ok(Math.abs(t[i].x - g[i].x) <= 0.5, `${when}: tick ${t[i].x} guide ${g[i].x}`)
  }
  await verify("first view"); await pan(page, -140, 30); await verify("pan"); await wheel(page, 2); await verify("zoom")
}))

test("WCB-06 / WCB-06b: guide lines run from the ruler's bottom edge to the timeline's bottom, follow the vertical pan, never enter the ruler", () => W(f60(), async page => {
  await openTimeline(page)
  const geo = () => page.evaluate(() => {
    const layer = document.querySelector<HTMLElement>("[data-tick-guides]")!, c = getComputedStyle(layer)
    const inner = layer.firstElementChild as HTMLElement, m = new DOMMatrix(getComputedStyle(inner).transform)
    return { ruler: document.querySelector("[data-ruler]")!.getBoundingClientRect().bottom, tl: document.querySelector("[data-timeline]")!.getBoundingClientRect().bottom,
      layer: layer.getBoundingClientRect(), overflow: c.overflow, pe: c.pointerEvents, ty: m.m42 }
  })
  const check = async (when: string) => {
    const g = await geo(), y = (await view(page)).y
    assert.ok(Math.abs(g.layer.top - g.ruler) <= 1, `${when}: top ${g.layer.top} vs ruler ${g.ruler}`)
    assert.ok(Math.abs(g.layer.bottom - g.tl) <= 1, `${when}: bottom ${g.layer.bottom} vs ${g.tl}`)
    assert.equal(g.overflow, "hidden"); assert.equal(g.pe, "none")
    assert.ok(Math.abs(g.ty - (((y % 8) + 8) % 8)) <= 0.1, `${when}: dash phase ${g.ty} for y ${y}`)
  }
  await check("first view")
  await page.locator("[data-timeline]").focus()
  const y0 = (await view(page)).y
  for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowDown")
  await frames(page)
  assert.equal((await view(page)).y, y0 - 2000, "the canvas moved 2000px")
  await check("after 2000px")
  const t = (await ticks(page))[1], r = (await page.locator("[data-ruler]").boundingBox())!
  assert.ok(await page.evaluate(([x, y]) => !document.elementFromPoint(x, y)?.closest("[data-tick-guides]"), [t.x, r.y + r.height - 3]), "no line inside the ruler")
}))

for (const theme of THEMES) test(`WCB-07 (${theme}): a guide line is a 1px dashed line (3 on, 5 off) in the approved colour`, () => W(f60(), async page => {
  await openTimeline(page)
  const g = (await guides(page))[0]
  assert.ok(Math.abs(g.w - 1) < 0.01, `width ${g.w}`)
  const image = await cs(page, "[data-tick-guide]", "backgroundImage"), col = await norm(page, "color", GUIDE[theme])
  assert.match(image, /^repeating-linear-gradient\(/)
  assert.ok(image.includes(`${col} 0px, ${col} 3px, rgba(0, 0, 0, 0) 3px, rgba(0, 0, 0, 0) 8px`), image)
}, { theme }))

test("WCB-08 / WCB-09: lines pass under the period bands (opaque) and under the cards", () => W(f60(), async page => {
  await openTimeline(page)
  const r = await page.evaluate(() => {
    const gl = [...document.querySelectorAll("[data-tick-guide]")].map(i => { const b = i.getBoundingClientRect(); return b.left + b.width / 2 })
    let band: unknown = null, card: unknown = null
    for (const b of document.querySelectorAll<HTMLElement>("[data-period]")) {
      const r = b.getBoundingClientRect(), x = gl.find(x => x > r.left + 4 && x < r.right - 4)
      if (x !== undefined) { const under = b.previousElementSibling as HTMLElement | null; band = { hit: !!document.elementFromPoint(x, r.top + r.height / 2)?.closest("[data-period]"), bg: under?.matches("[data-period-under]") ? getComputedStyle(under).backgroundColor : "missing" }; break }
    }
    for (const c of document.querySelectorAll("[data-timeline-plane] [data-event-card]")) {
      const r = c.getBoundingClientRect(), x = gl.find(x => x > r.left + 30 && x < r.right - 30)
      if (x !== undefined && r.top > 100) { card = !!document.elementFromPoint(x, r.top + r.height / 2)?.closest("[data-event-card]"); break }
    }
    return { band, card }
  }) as { band: { hit: boolean; bg: string } | null; card: boolean | null }
  assert.ok(r.band, "a guide line crosses a period band"); assert.ok(r.band!.hit, "the band is on top")
  assert.doesNotMatch(r.band!.bg, /missing|\/ 0\.|, 0\.\d+\)$/, `opaque underlay under the band: ${r.band!.bg}`)
  assert.equal(r.card, true, "the card is on top")
}))
// ---------- tick hover ----------
const hotState = (page: Page) => page.evaluate(() => ({
  labels: [...document.querySelectorAll<HTMLElement>("[data-tick][data-tick-hot]")].map(e => e.dataset.tick),
  lines: [...document.querySelectorAll<HTMLElement>("[data-tick-guide][data-tick-hot]")].map(e => e.dataset.tickGuide),
}))
const EVENT_VARS = ["--event-conflict", "--event-scheme", "--event-reveal", "--event-relation", "--event-growth", "--event-change", "--event-other"]
for (const theme of THEMES) test(`WCB-11 / WCB-11b (${theme}): hovering a tick date lights the date and its line together, in the neutral foreground`, () => W(f60(), async page => {
  await openTimeline(page)
  const vars = await page.evaluate(names => { const s = getComputedStyle(document.documentElement); return Object.fromEntries(names.map(n => [n, s.getPropertyValue(n).trim()])) }, ["--foreground", "--muted-foreground", ...EVENT_VARS])
  const fg = await norm(page, "color", vars["--foreground"])
  const idle = await page.locator("[data-ruler] [data-tick]").nth(1).evaluate(e => { const a = getComputedStyle(e, "::after"); return { h: a.height, bg: a.backgroundColor } })
  assert.equal(idle.h, "5px"); assert.equal(idle.bg, await norm(page, "backgroundColor", `color-mix(in srgb, ${vars["--muted-foreground"]} 40%, transparent)`))
  const label = page.locator("[data-ruler] [data-tick]").nth(2), v = await label.getAttribute("data-tick")
  await label.hover(); await frames(page); await page.waitForTimeout(250)
  assert.deepEqual(await hotState(page), { labels: [v], lines: [v] })
  const s = await label.evaluate(e => { const c = getComputedStyle(e), a = getComputedStyle(e, "::after"); return { color: c.color, bg: c.backgroundColor, ah: a.height, abg: a.backgroundColor } })
  assert.equal(s.color, fg)
  assert.equal(s.bg, await norm(page, "backgroundColor", `color-mix(in srgb, ${vars["--foreground"]} 10%, transparent)`))
  for (const n of EVENT_VARS) assert.notEqual(s.bg, await norm(page, "backgroundColor", vars[n]), `not ${n}`)
  assert.equal(s.ah, "6px"); assert.equal(s.abg, fg)
  const line = await page.locator(`[data-tick-guide="${v}"]`).evaluate(e => getComputedStyle(e).backgroundImage)
  const c55 = await norm(page, "color", `color-mix(in srgb, ${vars["--foreground"]} 55%, transparent)`)
  assert.ok(line.includes(`${c55} 0px, ${c55} 5px, rgba(0, 0, 0, 0) 5px, rgba(0, 0, 0, 0) 8px`), line)
}, { theme }))

test("WCB-12 / WCB-12b: the highlight follows the pointer, clears on leave and when the tick leaves the window", () => W(f60(), async page => {
  await openTimeline(page)
  const a = page.locator("[data-ruler] [data-tick]").nth(1), b = page.locator("[data-ruler] [data-tick]").nth(3)
  await a.hover(); await frames(page); const va = await a.getAttribute("data-tick")
  assert.deepEqual((await hotState(page)).labels, [va])
  await b.hover(); await frames(page); const vb = await b.getAttribute("data-tick")
  assert.deepEqual(await hotState(page), { labels: [vb], lines: [vb] })
  await page.mouse.move(5, 5); await frames(page)
  assert.deepEqual(await hotState(page), { labels: [], lines: [] })
  // Hover the first tick, then move the window with the keyboard until that value is gone.
  const first = page.locator("[data-ruler] [data-tick]").first(), fb = (await first.boundingBox())!
  const px = fb.x + fb.width / 2, py = fb.y + fb.height / 2
  await page.mouse.move(px, py); await frames(page)
  const vf = await first.getAttribute("data-tick")
  await page.locator("[data-timeline]").focus()
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight")
  await frames(page, 4)
  assert.equal(await page.locator(`[data-tick="${vf}"]`).count(), 0, "the hovered tick left the window")
  // The stale tick is never lit. Whether a label that slid under the resting pointer lights depends on Chromium sending
  // it pointerenter after a layout move (it may or may not); if one is lit, it is the label under the pointer.
  const under = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y)?.closest("[data-tick]") as HTMLElement | null)?.dataset.tick ?? null, [px, py])
  const hs = await hotState(page)
  assert.ok(!hs.labels.includes(vf!) && !hs.lines.includes(vf!), "the stale tick is not lit")
  assert.ok(hs.labels.length === 0 || (hs.labels.length === 1 && hs.labels[0] === under), `lit ${hs.labels} under ${under}`)
  assert.deepEqual(hs.lines, hs.labels)
  const again = page.locator("[data-ruler] [data-tick]").nth(2); await again.hover(); await frames(page)
  assert.deepEqual((await hotState(page)).labels, [await again.getAttribute("data-tick")])
}))

test("WCB-13: hovering tick dates renders the ruler only", () => W(f60(), async page => {
  await openTimeline(page)
  const renders = () => page.evaluate(() => ({ ...(globalThis as any).renders })) as Promise<Record<string, number>>
  const reset = () => page.evaluate(() => { (globalThis as any).renders = {} })
  await reset(); await page.locator("[data-timeline-plane] [data-event-card] h3").first().click()
  await expect.poll(async () => (await renders()).PlanningWorkspace ?? 0).toBeGreaterThan(0)
  assert.ok(((await renders()).EventCard ?? 0) > 0, "the card counter works")
  await page.mouse.move(5, 5); await page.waitForTimeout(300); await reset()
  for (let i = 0; i < 5; i++) { await page.locator("[data-ruler] [data-tick]").nth(i).hover(); await frames(page, 2) }
  const r = await renders()
  assert.ok((r.Ruler ?? 0) > 0, "ruler renders"); assert.equal(r.PlanningWorkspace ?? 0, 0); assert.equal(r.EventCard ?? 0, 0)
}, { profiling: true }))

test("WCB-14: sweeping over the ruler during a pan, a box selection or a period drag lights no tick", () => W(f60(), async page => {
  await openTimeline(page)
  const r = (await page.locator("[data-ruler]").boundingBox())!, rulerY = r.y + r.height / 2
  const sweep = async (down: () => Promise<void>, up: () => Promise<void>, from: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y); await down()
    let lit = 0
    for (let x = from.x; x < from.x + 300; x += 30) { await page.mouse.move(x, rulerY); lit += (await hotState(page)).labels.length }
    await up(); await frames(page)
    return lit
  }
  const p = await emptyPoint(page)
  assert.equal(await sweep(() => page.mouse.down({ button: "middle" }), () => page.mouse.up({ button: "middle" }), p), 0, "pan")
  const q = await emptyPoint(page)
  assert.equal(await sweep(() => page.mouse.down(), () => page.mouse.up(), q), 0, "box selection")
  const band = (await page.locator("[data-period]").first().boundingBox())!
  await page.keyboard.press("Escape")
  assert.equal(await sweep(() => page.mouse.down(), async () => { await page.keyboard.press("Escape"); await page.mouse.up() }, { x: band.x + band.width / 2, y: band.y + band.height / 2 }), 0, "period drag")
}))

test("WCB-15 / WCB-16: tick hover and event hover are told apart; the ruler text is the tick labels only", () => W(f60(), async page => {
  await openTimeline(page)
  const c = page.locator("[data-timeline-plane] [data-event-card]").first()
  await c.hover(); await frames(page)
  await expect(page.locator("[data-ruler-hot]")).toHaveCount(1)
  assert.deepEqual((await hotState(page)).labels, [])
  await page.locator("[data-ruler] [data-tick]").nth(2).hover(); await frames(page)
  await expect(page.locator("[data-ruler-hot]")).toHaveCount(0)
  await page.mouse.move(5, 5); await frames(page)
  const text = await page.locator("[data-ruler]").innerText(), labels = await page.locator("[data-ruler] [data-tick]").allInnerTexts()
  assert.equal(text.replace(/\s+/g, ""), labels.join("").replace(/\s+/g, ""))
}))
// ---------- key-event ticks ----------
/** Placed events from the mounted fixture data (id, start, importance, category, title). */
const fixtureEvents = (v: ReturnType<typeof f60>) => ((v.data as any).events as any[]).filter(e => e.time.kind !== "unknown").map(e => ({ id: e.id as string, start: e.time.value as number, importance: (e.importance ?? 1) as number, category: (e.category ?? "其他") as string, title: e.title as string }))
/** Ruler x of time t, interpolated from two tick labels (independent of the page's own toX). */
async function rulerX(page: Page) {
  const t = await ticks(page)
  return (time: number) => t[0].x + ((time - t[0].t) * (t[1].x - t[0].x)) / (t[1].t - t[0].t)
}
const keyTicks = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-key-tick]")].map(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return { id: e.dataset.keyTick!, x: r.left + r.width / 2, w: r.width, h: r.height, bottom: r.bottom, bg: c.backgroundColor, opacity: Number(c.opacity), pe: c.pointerEvents } }))

test("WCB-17 / WCB-18 / WCB-22: every key event in the window has a tick at its time in its type colour; 一般 and 重要 have none", () => W(f60(), async page => {
  await openTimeline(page)
  for (let i = 0; i < 3; i++) await wheel(page, 1)
  const v = await view(page), ev = fixtureEvents(f60()), x = await rulerX(page), kt = await keyTicks(page)
  const inWin = ev.filter(e => e.start >= v.start && e.start <= v.start + v.span)
  const keys = inWin.filter(e => e.importance === 3)
  assert.ok(keys.length >= 2, `key events in view: ${keys.length}`)
  for (const k of keys) {
    const own = kt.find(t => t.id === k.id)
    assert.ok(own || kt.some(t => Math.abs(t.x - x(k.start)) <= 2), `${k.title} has a tick or one within 2px`)
    if (own) assert.ok(Math.abs(own.x - x(k.start)) <= 1, `${k.title}: ${own.x} vs ${x(k.start)}`)
  }
  const ids = new Set(kt.map(t => t.id))
  for (const e of inWin.filter(e => e.importance < 3)) assert.ok(!ids.has(e.id), `${e.title} (importance ${e.importance}) has no tick`)
  const rulerBottom = (await page.locator("[data-ruler]").boundingBox())!
  const cat: Record<string, string> = { 冲突: "--event-conflict", 谋划: "--event-scheme", 揭示: "--event-reveal", 关系: "--event-relation", 成长: "--event-growth", 变故: "--event-change", 其他: "--event-other" }
  for (const t of kt) {
    const e = ev.find(e => e.id === t.id)!
    const want = await page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), cat[e.category])
    assert.equal(t.bg, await norm(page, "backgroundColor", want), `${e.title} colour`)
    assert.ok(Math.abs(t.w - 2) < 0.01 && Math.abs(t.h - 10) < 0.01, `${t.w}×${t.h}`)
    assert.ok(Math.abs(t.bottom - (rulerBottom.y + rulerBottom.height)) <= 1, `bottom ${t.bottom}`)
    assert.equal(t.pe, "none")
  }
  const head = await page.locator("[data-key-tick]").first().evaluate(e => { const b = getComputedStyle(e, "::before"); return { w: b.width, h: b.height, r: b.borderRadius } })
  assert.deepEqual(head, { w: "5px", h: "5px", r: "50%" })
}))

test("WCB-17b: at every zoom level only 关键 events get a tick", () => W(zoomView(), async page => {
  await openTimeline(page)
  const imp = new Map(((zoomView().data as any).events as any[]).map(e => [e.id, e.importance]))
  for (let level = 0; level < 6; level++) {
    for (const t of await keyTicks(page)) assert.equal(imp.get(t.id), 3, `level step ${level}: ${t.id}`)
    await wheel(page, 3)
  }
}, { zoomLevels: true }))

test("WCB-17c: a key event of a hidden type has no tick", () => W(f60(), async page => {
  await openTimeline(page)
  for (let i = 0; i < 3; i++) await wheel(page, 1)
  const kt = await keyTicks(page), ev = fixtureEvents(f60()), first = ev.find(e => e.id === kt[0].id)!
  await page.locator(`[data-legend-type="${first.category}"]`).click(); await frames(page)
  const after = new Set((await keyTicks(page)).map(t => t.id))
  for (const e of ev.filter(e => e.category === first.category)) assert.ok(!after.has(e.id), `${e.title} hidden`)
}))

test("WCB-19: a key event without a card (inside a folded family) keeps its tick", () => {
  // 关键 events are never points or hidden by the zoom levels (docs/593 zoomBars: hide ≤ max importance, points below 3);
  // the case where a key event has no card is a key child inside a folded parent. zoomView's r2 child r2c1 is made key.
  const v = zoomView()
  for (const e of (v.data as any).events) if (e.id === "r2c1") e.importance = 3
  return W(v, async page => {
    await openTimeline(page)
    await expect(page.locator("[data-timeline-plane] [data-event-card][data-event-id='r2c1']")).toHaveCount(1)
    await expect(page.locator("[data-key-tick='r2c1']")).toHaveCount(1)
    await page.locator("[data-timeline-plane] [data-event-card][data-event-id='r2'] [data-fold]").click(); await frames(page, 4)
    await expect(page.locator("[data-timeline-plane] [data-event-card][data-event-id='r2c1']")).toHaveCount(0)
    const x = await rulerX(page), t = ((v.data as any).events as any[]).find(e => e.id === "r2c1").time.value
    const kt = await keyTicks(page)
    assert.ok(kt.some(k => k.id === "r2c1" && Math.abs(k.x - x(t)) <= 1) || kt.some(k => Math.abs(k.x - x(t)) <= 2), `tick of r2c1 kept: ${JSON.stringify(kt)}`)
  }, { zoomLevels: true })
})

test("WCB-20 / WCB-21: searched-away key events dim their tick; hovering a key card lengthens its tick", () => W(f60(), async page => {
  await openTimeline(page)
  for (let i = 0; i < 3; i++) await wheel(page, 1)
  // The search matches titles, text and people (matchEvent). Fact texts of F60 key events: only 学徒在旧书中发现星图 and
  // 学徒通过第一次晋升仪式 contain 学徒 in title or text; every other key event is searched away.
  await page.getByRole("searchbox", { name: "搜索事件" }).fill("学徒"); await frames(page, 6); await page.waitForTimeout(300)
  const ev = fixtureEvents(f60()), facts = new Map(((f60().data as any).events as any[]).map(e => [e.id, `${e.title}${e.fact ?? ""}`]))
  const kt = await keyTicks(page)
  assert.ok(kt.length >= 2, `ticks ${kt.length}`)
  assert.ok(kt.some(t => t.opacity === 1) && kt.some(t => t.opacity === 0.25), `both kinds in view: ${JSON.stringify(kt.map(t => [ev.find(e => e.id === t.id)!.title, t.opacity]))} hits ${await page.locator("[data-event-card][data-hit]").count()}`)
  for (const t of kt) {
    const e = ev.find(e => e.id === t.id)!
    assert.equal(t.opacity, facts.get(t.id)!.includes("学徒") ? 1 : 0.25, `${e.title}: ${t.opacity}`)
  }
  await page.getByRole("searchbox", { name: "搜索事件" }).fill(""); await frames(page, 4)
  const kt2 = await keyTicks(page), card = page.locator(`[data-timeline-plane] [data-event-card][data-event-id="${kt2[0].id}"]`)
  if (await card.count()) { await card.locator("h3").hover(); await frames(page); await page.waitForTimeout(300); assert.equal((await keyTicks(page)).find(t => t.id === kt2[0].id)!.h, 14) }
  else assert.fail("the key card of the first tick is drawn")
}))
// ---------- shadows ----------
const plainCard = (page: Page) => page.locator("[data-timeline-plane] [data-event-card][aria-expanded='false']:not([data-selected]):not([data-hot]):not([data-stacked]):not([data-hit])").first()
const shadowOf = (page: Page, loc: ReturnType<Page["locator"]>, pseudo?: string) => loc.evaluate((e, ps) => getComputedStyle(e, ps || null).boxShadow, pseudo ?? "")
/** `ring, …rest` with the ring's normalised value. */
const ringed = async (page: Page, ring: string, rest: string) => `${await norm(page, "boxShadow", ring)}, ${await norm(page, "boxShadow", rest)}`

for (const theme of THEMES) test(`WCB-23 / WCB-24 / WCB-28 (${theme}): collapsed cards and family frames carry the standard shadow; hover deepens it`, () => W(f60(), async page => {
  await openTimeline(page)
  const c = plainCard(page), got = await shadowOf(page, c)
  assert.equal(got, await norm(page, "boxShadow", S0[theme]))
  assert.notEqual(got, await norm(page, "boxShadow", SX[theme]), "not the rejected 更强")
  assert.doesNotMatch(got, /inset/)
  assert.equal(await shadowOf(page, page.locator("[data-timeline-plane] [data-family-frame]").first()), await norm(page, "boxShadow", S0[theme]), "family frame")
  const id = await c.getAttribute("data-event-id"), card = page.locator(`[data-timeline-plane] [data-event-card][data-event-id="${id}"]`)
  await card.locator("h3").hover(); await expect(card).toHaveAttribute("data-hot", "")
  const ecv = await card.evaluate(e => getComputedStyle(e).getPropertyValue("--ec").trim())
  await page.waitForTimeout(250)
  assert.equal(await shadowOf(page, card), await ringed(page, `0 0 0 2px color-mix(in srgb, ${ecv} 22%, transparent)`, S1[theme]))
}, { theme }))

test("WCB-24b: during a pan the card under the pointer is not deepened", () => W(f60(), async page => {
  await openTimeline(page)
  const p = await emptyPoint(page)
  await page.mouse.move(p.x, p.y); await page.mouse.down({ button: "middle" })
  const c = plainCard(page), b = (await c.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 }); await frames(page)
  const id = await c.getAttribute("data-event-id")
  const card = page.locator(`[data-timeline-plane] [data-event-card][data-event-id="${id}"]`)
  assert.equal(await card.getAttribute("data-hot"), null)
  await page.waitForTimeout(250)
  assert.equal(await shadowOf(page, card), await norm(page, "boxShadow", S0.ink))
  await page.mouse.up({ button: "middle" })
}))

test("WCB-25 / WCB-25b / WCB-26 / WCB-26b: selected, selected + hovered, open and hovered open cards", () => W(f60(), async page => {
  await openTimeline(page)
  const c = plainCard(page), id = await c.getAttribute("data-event-id"), card = page.locator(`[data-timeline-plane] [data-event-card][data-event-id="${id}"]`)
  const ecv = await card.evaluate(e => getComputedStyle(e).getPropertyValue("--ec").trim())
  await card.locator("h3").click(); await expect(card).toHaveAttribute("data-selected", "")
  await page.mouse.move(5, 5); await frames(page); await page.waitForTimeout(250)
  assert.equal(await shadowOf(page, card), await ringed(page, `0 0 0 3px color-mix(in srgb, ${ecv} 14%, transparent)`, S0.ink), "selected")
  await card.locator("h3").hover(); await page.waitForTimeout(250)
  assert.equal(await shadowOf(page, card), await ringed(page, `0 0 0 3px color-mix(in srgb, ${ecv} 14%, transparent)`, S1.ink), "selected + hovered")
  // Open it, then clear the selection with Esc on the canvas: an open card that is not selected.
  await card.locator("[data-card-expand]").click(); await expect(card).toHaveAttribute("aria-expanded", "true")
  const p = await emptyPoint(page); await page.mouse.click(p.x, p.y)
  await expect(card).not.toHaveAttribute("data-selected", ""); await expect(card).toHaveAttribute("aria-expanded", "true")
  await page.mouse.move(5, 5); await frames(page); await page.waitForTimeout(250)
  assert.equal(await shadowOf(page, card), await norm(page, "boxShadow", `${S1.ink}, ${SH2.ink}`), "open")
  await card.locator("h3").hover(); await page.waitForTimeout(250)
  assert.ok((await shadowOf(page, card)).startsWith(await norm(page, "boxShadow", `0 0 0 2px color-mix(in srgb, ${ecv} 22%, transparent)`)), "hovered open card keeps its ring")
}))

for (const theme of THEMES) test(`WCB-26c (${theme}): a card being edited keeps the shadow it had before docs/614`, () => W(f60(), async page => {
  await openTimeline(page)
  await page.locator("[data-timeline-plane] [data-event-card]").first().locator("h3").dblclick()
  const ed = page.locator("[data-timeline-plane] [data-event-card][data-editing]").first(); await ed.waitFor(); await page.waitForTimeout(250)
  // docs/614-worldline-canvas-polish-evidence/pre-change.json (the first F60 card is a 成长 event in both themes).
  const before = { ink: "color(srgb 0.54902 0.768627 0.541176 / 0.12) 0px 0px 0px 3px, rgba(0, 0, 0, 0.6) 0px 8px 24px -8px", paper: "color(srgb 0.247059 0.482353 0.239216 / 0.12) 0px 0px 0px 3px, rgba(96, 74, 38, 0.14) 0px 8px 24px -8px" }
  assert.equal(await shadowOf(page, ed), before[theme])
  // Hovered while editing: the hover ring (as before docs/614) and no new drop shadow.
  await ed.locator("[data-card-title]").hover(); await page.waitForTimeout(250)
  if (await ed.getAttribute("data-hot") !== null) {
    const l = splitLayers(await shadowOf(page, ed))
    // Before docs/614 a hovered editing card showed the editing rule (.card.editing comes later; .hot:not(.selected)
    // is more specific only when not selected, and an editing card is selected): ring + shadow-2, unchanged.
    assert.equal(l.join(", "), before[theme], `editing + hover: ${l.join(" | ")}`)
  }
}, { theme }))

test("WCB-26d: a search hit on the timeline shows the scheme ring over the standard shadow", () => W(f60(), async page => {
  await openTimeline(page)
  await page.getByRole("searchbox", { name: "搜索事件" }).fill("七王盟约"); await frames(page, 6)
  const hit = page.locator("[data-timeline-plane] [data-event-card][data-hit]").first(); await hit.waitFor()
  await page.mouse.move(5, 5); await page.waitForTimeout(250)
  const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--event-scheme").trim())
  const got = splitLayers(await shadowOf(page, hit))
  // .card.hit comes after .card.selected at the same specificity: the scheme ring first, then the standard shadow.
  assert.equal(got[0], await norm(page, "boxShadow", `0 0 0 2px ${scheme}`))
  assert.equal(got.slice(1).join(", "), await norm(page, "boxShadow", S0.ink))
}))

test("WCB-27: a folded parent is a stack: its top sheet has the contact shadow, the bottom sheet the standard one", () => W(zoomView(), async page => {
  await openTimeline(page)
  const parent = page.locator("[data-timeline-plane] [data-event-card][data-event-id='r2']")
  await parent.locator("[data-fold]").click(); await page.mouse.move(5, 5); await frames(page, 4); await page.waitForTimeout(250)
  const stack = page.locator("[data-timeline-plane] [data-event-card][data-stacked][data-event-id='r2']"); await stack.waitFor()
  assert.equal(await shadowOf(page, stack), await norm(page, "boxShadow", ST.ink))
  assert.equal(await shadowOf(page, page.locator("[data-timeline-plane] [data-stack-wrap]").first(), "::after"), await norm(page, "boxShadow", S0.ink))
}, { zoomLevels: true }))

for (const theme of THEMES) test(`WCB-29 (${theme}): event table cards have no visible shadow and no shadow transition`, () => W(f60(), async page => {
  await page.getByRole("tab", { name: "事件表" }).click(); await frames(page, 4)
  const tc = page.locator("[data-event-table] [data-event-card]").first()
  const s = await shadowOf(page, tc)
  assert.ok(s === "none" || splitLayers(s).every(l => /rgba\(0, 0, 0, 0\)|\/ 0\)/.test(l)), `collapsed: ${s}`)
  assert.doesNotMatch(await tc.evaluate(e => getComputedStyle(e).transitionProperty), /box-shadow/)
  await tc.locator("h3").click(); await page.waitForTimeout(500)
  assert.equal(await shadowOf(page, tc), await norm(page, "boxShadow", SH2[theme]), "selected + open, as before docs/614")
}, { theme }))

test("WCB-30 / WCB-31: time points get no shadow; dimmed cards keep opacity 0.3", () => W(zoomView(), async page => {
  await openTimeline(page)
  for (let i = 0; i < 30 && !(await page.locator("[data-timeline-plane] [data-event-point]").count()); i++) await wheel(page, 1)
  const pt = page.locator("[data-timeline-plane] [data-event-point]").first(); await pt.waitFor()
  assert.equal(await shadowOf(page, pt), "none")
  await page.getByRole("searchbox", { name: "搜索事件" }).fill("北塔钟声"); await frames(page, 6)
  const dim = page.locator("[data-timeline-plane] [data-event-card]:not([aria-label*='北塔钟声'])").first()
  await page.waitForTimeout(300)
  assert.equal(await dim.evaluate(e => getComputedStyle(e).opacity), "0.3")
}, { zoomLevels: true }))

test("WCB-32 / WCB-33: the locate flash keeps the standard shadow under its ring; reduced motion drops the shadow transition", async () => {
  for (const reducedMotion of [false, true]) await W(f60(), async page => {
    await openTimeline(page)
    const c = plainCard(page)
    if (reducedMotion) assert.equal(await c.evaluate(e => getComputedStyle(e).transitionProperty), "none", "no card transition at all, as before docs/614")
    else assert.match(await c.evaluate(e => getComputedStyle(e).transitionProperty), /box-shadow/)
    const ecv = await c.evaluate(e => getComputedStyle(e).getPropertyValue("--ec").trim())
    await c.evaluate(e => e.setAttribute("data-flash", ""))
    const at = async (ms: number) => c.evaluate((e, ms) => { const a = e.getAnimations()[0]; if (!a) return getComputedStyle(e).boxShadow; a.pause(); a.currentTime = ms; return getComputedStyle(e).boxShadow }, ms)
    if (reducedMotion) assert.equal(await at(180), await norm(page, "boxShadow", S0.ink))
    else {
      // Mid-animation Chromium interpolates the ring colour (oklab); check its geometry and alpha, then the shadow.
      const mid = splitLayers(await at(180)), s0 = await norm(page, "boxShadow", S0.ink)
      assert.match(mid[0], /\/ 0\.45\) 0px 0px 0px 4px$/, mid[0]); void ecv
      assert.equal(mid.slice(1).join(", "), s0)
      assert.ok((await at(0)).endsWith(await norm(page, "boxShadow", S0.ink)), "0%: the standard shadow is last")
    }
  }, { reducedMotion })
})

// ---------- regression and exclusions ----------
test("WCB-34 / WCB-35: menu, 复位 and minimap stay on top; the table view has no canvas layers", () => W(f60(), async page => {
  await openTimeline(page)
  const c = page.locator("[data-timeline-plane] [data-event-card]").first()
  await c.locator("[data-card-menu]").click()
  const item = page.getByRole("menuitem", { name: "详情", exact: true }); const b = (await item.boundingBox())!
  assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-menu-surface]"), [b.x + b.width / 2, b.y + b.height / 2]), "menu item on top")
  await page.keyboard.press("Escape"); await page.mouse.click(5, 5)
  const mm = (await page.locator("[data-minimap]").boundingBox())!
  assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-minimap]"), [mm.x + mm.width / 2, mm.y + mm.height / 2]), "minimap on top")
  await page.locator("[data-timeline]").focus()
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowUp")
  const reset = page.locator("[data-empty-view] button"); await reset.waitFor()
  const rb = (await reset.boundingBox())!
  assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-empty-view]"), [rb.x + rb.width / 2, rb.y + rb.height / 2]), "复位 on top")
  await page.getByRole("tab", { name: "事件表" }).click(); await frames(page, 4)
  for (const sel of ["[data-canvas-grid]", "[data-tick-guides]", "[data-key-tick]"]) assert.equal(await page.locator(`${sel}:visible`).count(), 0, sel)
}))

test("WCB-12c: a hovered label removed by a pan does not light up again when the pan comes back", () => W(f60(), async page => {
  await openTimeline(page)
  const first = page.locator("[data-ruler] [data-tick]").first(), fb = (await first.boundingBox())!, vf = await first.getAttribute("data-tick")
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2); await frames(page)
  await page.locator("[data-timeline]").focus()
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight")
  await frames(page)
  await page.mouse.move(5, 500); await frames(page)
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowLeft")
  await frames(page)
  assert.equal(await page.locator(`[data-tick="${vf}"]`).count(), 1, "the tick is back")
  assert.deepEqual(await hotState(page), { labels: [], lines: [] })
}))

test("WCB-08b: overlapping period bands still blend; the guide lines stay under every band", () => {
  const v = f60(), d = v.data as any, Y = 8640
  // p5 overlaps the second half of 旧纪 (p1: −200000 y → 0) on the first view.
  d.periods.push({ id: "p5", line: "w", title: "重叠时期", start: -100000 * Y, end: -20000 * Y })
  return W(v, async page => {
    await openTimeline(page)
    const a = page.locator('[data-period="p1"]'), b = page.locator('[data-period="p5"]')
    const ra = (await a.boundingBox())!, rb = (await b.boundingBox())!
    const x0 = Math.max(ra.x, rb.x) + 4, x1 = Math.min(ra.x + ra.width, rb.x + rb.width) - 4
    assert.ok(x1 > x0 + 4, `the bands overlap in view (${x0}–${x1})`)
    // Both tints stay translucent (as before docs/614): the overlap shows a blend of the two, not the later band alone.
    for (const l of [a, b]) assert.match(await l.evaluate(e => getComputedStyle(e).backgroundColor), /\/ 0\.22\)$|, 0\.22\)$/)
    // Pixels as on HEAD f73f7bc with the same data (ink): p1 alone 21,17,16; p1 + p5 overlap 20,17,16 (±2 per channel).
    const px = async (x: number, y: number) => { const { data } = await sharp(await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } })).raw().toBuffer({ resolveWithObject: true }); return [data[0], data[1], data[2]] }
    const close = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 2)
    const alone = await px(ra.x + 6, ra.y + 7), both = await px(rb.x + 30, rb.y + 7)
    assert.ok(close(alone, [21, 17, 16]), `p1 alone ${alone}`)
    assert.ok(close(both, [20, 17, 16]), `overlap ${both}`)
    // A guide line crossing a band is covered there.
    const covered = await page.evaluate(() => {
      const gl = [...document.querySelectorAll("[data-tick-guide]")].map(i => { const r = i.getBoundingClientRect(); return r.left + r.width / 2 })
      const out: boolean[] = []
      for (const band of document.querySelectorAll("[data-period]")) {
        const r = band.getBoundingClientRect()
        for (const x of gl) if (x > r.left + 3 && x < r.right - 3) out.push(!!document.elementFromPoint(x, r.top + r.height / 2)?.closest("[data-period]"))
      }
      return out
    })
    assert.ok(covered.length >= 2 && covered.every(Boolean), JSON.stringify(covered))
  })
})
