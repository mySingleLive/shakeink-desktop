// Offline HTML review only. The caption buttons are illustrative, not OS controls.
import assert from "node:assert/strict"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, expect } from "@playwright/test"

const directory = fileURLToPath(new URL(".", import.meta.url))
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.SHAKEINK_TEST_CHROMIUM || undefined,
})
const page = await browser.newPage({ deviceScaleFactor: 1, offline: true })
page.setDefaultTimeout(4500)
const errors = []
const observations = []
const app = page.locator("#app")
const edge = page.locator('[data-edge="1"]')
const avatar = page.locator('[data-avatar="1"]')
const relation = page.locator('[data-relation="1"]')
const shot = name => ({ path: join(directory, name + ".png"), scale: "css" })
page.on("pageerror", error => errors.push(error.message))
page.on("request", r => {
  if (!/^(file|data|blob):/.test(r.url())) errors.push("Unexpected external request " + r.url())
})
page.on("requestfailed", r => errors.push("Asset failed " + r.url()))

async function open(options = {}, narrow = false) {
  const url = new URL("index.html", import.meta.url)
  const params = { layout: "focus", os: "mac", scene: "small", theme: "ink", sync: "on", ...options }
  url.search = new URLSearchParams(params).toString()
  await page.setViewportSize(narrow ? { width: 860, height: 765 } : { width: 1440, height: 950 })
  await page.mouse.move(0, 0)
  await page.goto(url.href)
  await expect(app).toHaveAttribute("data-layout", params.layout)
  await expect(page.locator("#plot")).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
}

async function inspect(name) {
  const result = await page.evaluate(() => {
    const bounds = id => document.getElementById(id).getBoundingClientRect()
    const system = bounds("system"), tabs = bounds("tabs"), graph = bounds("graphBar")
    const staged = bounds("staged")
    const people = bounds("population"), pager = bounds("pager"), progress = bounds("progress")
    const controls = bounds("tools"), panel = bounds("plot")
    const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const midX = el => el.x + el.width / 2
    const midY = el => el.y + el.height / 2
    const clusters = [people, pager, progress, controls]
    return {
      plotHeight: Math.round(panel.height),
      portraits: [...document.querySelectorAll("#app .face")].every(el => getComputedStyle(el).backgroundImage !== "none"),
      systemClear: [tabs, graph, controls].every(box => !overlaps(system, box)),
      stagedClear: staged.height > 0 && !overlaps(system, staged) && !overlaps(tabs, staged),
      toolbarClear: clusters.every((box, i) => clusters.slice(i + 1).every(other => !overlaps(box, other))),
      visible: [system, tabs, ...clusters].every(box => box.width > 0 && box.height > 0),
      pagerGap: pager.left - people.right,
      pagerOffsetY: midY(pager) - midY(people),
      progressOffsetX: midX(progress) - midX(graph),
      progressOffsetY: midY(progress) - midY(people),
      wide: graph.width >= 1150,
    }
  })
  observations.push({ name, ...result })
  if (!result.portraits) errors.push(name + " 缺少头像图像")
  if (name.startsWith("staged-") && !result.stagedClear) errors.push(name + " 暂存栏缺失或与标题栏重叠")
  if (!result.visible || !result.systemClear || !result.toolbarClear) errors.push(name + " 控件缺失或重叠")
  if (result.pagerGap < 0 || result.pagerGap > 34 || Math.abs(result.pagerOffsetY) > 2)
    errors.push(name + " 分页与人数没有紧邻对齐")
  if (result.wide && (Math.abs(result.progressOffsetX) > 2 || Math.abs(result.progressOffsetY) > 2))
    errors.push(name + " 宽画布的进度组没有居中对齐")
}

async function capture(name, options) {
  await open(options, name === "narrow")
  await expect(page.locator('[data-avatar="0"] .face.center')).not.toHaveCSS("background-image", "none")
  await inspect(name)
  if (name === "focus" || name === "full") {
    await avatar.hover()
    await expect(edge).toHaveAttribute("data-active", "true")
    await page.waitForTimeout(300) // Capture the illuminated line after hover-in.
  }
  await app.screenshot(shot(name))
  if (name === "focus") await page.screenshot(shot("review"))
}

async function checkInteractions() {
  await open()
  const plot = page.locator("#plot")
  const corner = { position: { x: 9, y: 9 } }
  for (const target of [avatar, relation]) {
    await target.hover()
    await expect(edge).toHaveAttribute("data-active", "true")
    await target.click()
    await plot.hover(corner)
    await expect(edge).toHaveAttribute("data-active", "true")
    await plot.click(corner)
    await expect(edge).not.toHaveAttribute("data-active", "true")
  }
  await page.locator("#next").click()
  await expect(avatar).not.toBeVisible()
  await page.locator("#prev").click()
  await expect(avatar).toBeVisible()
  for (const layout of ["normal", "focus"]) {
    await page.locator("#expand").click()
    await expect(app).toHaveAttribute("data-layout", layout)
    await expect(page.locator("#tabs")).toBeVisible()
  }
  await avatar.hover()
  const ray = edge.locator(".ray").first()
  await expect(ray).toHaveCSS("animation-name", "carry")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await expect(edge).toHaveAttribute("data-active", "true")
  await expect(ray).toHaveCSS("opacity", "0")
  for (const animated of [ray, page.locator("#web .running .wire").first(), page.locator("#progress .spin").first()]) {
    await expect(animated).toHaveCSS("animation-name", "none")
  }
}

try {
  await capture("focus")
  await capture("full", { layout: "full" })
  await capture("normal", { layout: "normal" })
  await capture("dense", { scene: "dense" })
  await capture("windows", { scene: "dense", os: "win" })
  await capture("staged-mac", { scene: "dense", stage: "on" })
  await capture("staged-win", { scene: "dense", os: "win", stage: "on" })
  await capture("paper", { theme: "paper" })
  await capture("narrow")
  await checkInteractions()
  assert.deepEqual(errors, [])
} finally {
  console.table(observations)
  await browser.close()
}
