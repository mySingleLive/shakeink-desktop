import { readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { chromium } from "playwright-core"

// 设计稿自检：离线打开 index.html，采集预览图并把各方案的关键左边界写入 preview-checks.json。
// 只验证设计产物本身，不代表产品实现、Electron 真实渲染或验收。
const here = dirname(fileURLToPath(import.meta.url))
const url = pathToFileURL(resolve(here, "index.html")).href
const browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) })
const errors = []
const external = []

async function run(name, setup) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  page.on("pageerror", e => errors.push(`${name}: ${e.message}`))
  page.on("request", r => { if (!r.url().startsWith("file:") && !r.url().startsWith("data:")) external.push(`${name}: ${r.url()}`) })
  await page.goto(url)
  if (setup) await setup(page)
  await page.waitForTimeout(150)
  await page.screenshot({ path: resolve(here, name), fullPage: true })
  const geometry = await page.evaluate(() => {
    const round = v => Math.round(v * 100) / 100
    const out = {}
    document.querySelectorAll(".card").forEach(card => {
      const win = card.querySelector(".win").getBoundingClientRect()
      const q = s => card.querySelector(s)
      const left = el => el ? round(el.getBoundingClientRect().left - win.left) : null
      const top = el => el ? round(el.getBoundingClientRect().top - win.top) : null
      const logo = [...card.querySelectorAll(".logo svg")].find(s => s.getBoundingClientRect().width > 0)
      const logoBox = logo.getBoundingClientRect()
      const bb = logo.getBBox()
      const scale = logoBox.width / logo.viewBox.baseVal.width
      const tabs = q(".row-tabs")
      const firstTab = q(".tab")
      out[card.dataset.variant] = {
        lightsLeft: left(q(".lights")),
        lightsTop: top(q(".lights")),
        backBoxLeft: left(q(".ctl")),
        backBoxTop: top(q(".ctl")),
        logoBoxLeft: left(q(".logo")),
        logoInkLeft: round(logoBox.left - win.left + bb.x * scale),
        logoInkCenter: round(logoBox.left - win.left + (bb.x + bb.width / 2) * scale),
        lightsCenter: round(q(".lights").getBoundingClientRect().left - win.left + 7),
        createIconCenter: round(q(".create svg").getBoundingClientRect().left - win.left + q(".create svg").getBoundingClientRect().width / 2),
        logoSize: round(logoBox.width),
        createIconLeft: left(q(".create svg")),
        createIconSize: round(q(".create svg").getBoundingClientRect().width),
        createButtonLeft: left(q(".create")),
        tabsLeft: left(tabs),
        tabsTop: top(tabs),
        tabsHeight: round(tabs.getBoundingClientRect().height),
        firstTabLeft: left(firstTab),
        firstTabWidth: round(firstTab.getBoundingClientRect().width),
        selectedTabLeft: left(card.querySelector('.tab[aria-selected="true"]')),
        treeRowLeft: left(q(".trow")),
        treeContentLeft: (() => { const row = q(".trow"); return round(row.getBoundingClientRect().left - win.left + parseFloat(getComputedStyle(row).paddingLeft)); })(),
        headerHeight: top(q(".tree")),
      }
    })
    return out
  })
  await page.close()
  return geometry
}

const ink = await run("preview-ink.png")
const paper = await run("preview-paper.png", page => page.click('.seg[data-group="theme"] button[data-theme="paper"]'))
const wide = await run("preview-ink-260.png", page => page.click('.seg[data-group="width"] button[data-width="260"]'))
const win32 = await run("preview-win32.png", page => page.click('.seg[data-group="platform"] button[data-platform="win32"]'))
const logoModes = {}
for (const mode of ["24", "28", "32"]) {
  logoModes[mode] = await run(`preview-logo-${mode}.png`, page => page.click(`.seg[data-group="logo"] button[data-logo="${mode}"]`))
}
const tabsModes = {}
for (const mode of ["16", "12", "10"]) {
  tabsModes[mode] = await run(`preview-tabs-${mode}.png`, page => page.click(`.seg[data-group="tabs"] button[data-tabs="${mode}"]`))
}
const tabsGapModes = {}
for (const mode of ["12", "16", "20"]) {
  tabsGapModes[mode] = await run(`preview-tabsgap-${mode}.png`, page => page.click(`.seg[data-group="tabsgap"] button[data-tabsgap="${mode}"]`))
}
const states = await run("preview-ink-260-sync-hover.png", async page => {
  await page.click('.seg[data-group="width"] button[data-width="260"]')
  await page.click('.seg[data-group="tree"] button[data-tree="sync"]')
  await page.click('.seg[data-group="hover"] button[data-hover="on"]')
  await page.click('.seg[data-group="tab"] button[data-tab="1"]')
})

await browser.close()

const aligned = ["a", "b", "c"].map(v => {
  const g = ink[v]
  const rail = [g.lightsLeft, g.createIconLeft]
  return { variant: v, rail, tabsLeft: g.tabsLeft, firstTabWidth: g.firstTabWidth, aligned: rail.every(x => Math.abs(x - 16) <= 0.5) }
})

const report = {
  generatedBy: "design/sidebar-header-alignment/capture-preview.mjs",
  note: "只验证设计稿本身，不代表产品实现或验收。",
  pageErrors: errors,
  externalRequests: external,
  railCheck: aligned,
  geometry: { ink, paper, wide, win32, states, logoModes, tabsModes, tabsGapModes },
  tabsGapCheck: Object.fromEntries(Object.entries(tabsGapModes).map(([mode, g]) => [mode, { tabsTop: g.a.tabsTop, headerHeight: g.a.headerHeight, firstRowTop: g.a.treeRowLeft }])),
  tabsInsetCheck: Object.fromEntries(Object.entries(tabsModes).map(([mode, g]) => [mode, { tabsLeft: g.a.tabsLeft, firstTabWidth: g.a.firstTabWidth, tabsRightInset: Math.round((200 - g.a.tabsLeft - g.a.firstTabWidth * 5 - 8) * 100) / 100 }])),
  logoCenterCheck: Object.fromEntries(Object.entries(logoModes).map(([mode, g]) => {
    const v = g.a
    return [mode, {
      logoSize: v.logoSize,
      logoBoxLeft: v.logoBoxLeft,
      logoInkLeft: v.logoInkLeft,
      logoInkCenter: v.logoInkCenter,
      createIconCenter: v.createIconCenter,
      lightsCenter: v.lightsCenter,
      tabsLeft: v.tabsLeft,
      centersAligned: Math.abs(v.logoInkCenter - v.createIconCenter) <= 0.5,
      leftAligned: [v.createIconLeft, v.lightsLeft].every(x => Math.abs(x - 16) <= 0.5),
      tabsLeft: v.tabsLeft,
      firstTabWidth: v.firstTabWidth,
      centerOnAxis: Math.abs(v.logoInkCenter - 24) <= 0.5,
    }]
  })),
}
writeFileSync(resolve(here, "preview-checks.json"), JSON.stringify(report, null, 2) + "\n")
console.log(JSON.stringify({ errors, external, aligned }, null, 2))
