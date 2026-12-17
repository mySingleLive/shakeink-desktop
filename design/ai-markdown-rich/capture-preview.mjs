/**
 * 自检设计稿本身：打开 index.html（file://），用页面上的审核控制条逐场景 × 主题切换并截图，
 * 记录页面错误与外部请求（必须为 0）。
 * 运行：node design/ai-markdown-rich/capture-preview.mjs
 * 只验证设计产物，不代表产品实现、Electron 真实渲染或验收。
 */
import { writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { chromium } from "playwright-core"

const here = dirname(fileURLToPath(import.meta.url))
const url = pathToFileURL(resolve(here, "index.html")).href
const shots = [
  { name: "chat-paper", scene: "chat", theme: "paper" },
  { name: "chat-ink", scene: "chat", theme: "ink" },
  { name: "chat-narrow-paper", scene: "chat", theme: "paper", width: "narrow" },
  { name: "chat-source-buttons-paper", scene: "chat", theme: "paper", force: true },
  { name: "stream-paper", scene: "stream", theme: "paper" },
  { name: "error-paper", scene: "error", theme: "paper" },
  { name: "setting-paper", scene: "setting", theme: "paper" },
  { name: "world-paper", scene: "world", theme: "paper" },
  { name: "writing-paper", scene: "writing", theme: "paper" },
  { name: "foreshadow-paper", scene: "foreshadow", theme: "paper" },
  { name: "world-source-paper", scene: "world", theme: "paper", source: true },
  { name: "plain-paper", scene: "plain", theme: "paper" },
]

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = [], external = []
page.on("console", m => { if (m.type() === "error") errors.push(m.text()) })
page.on("pageerror", e => errors.push(String(e)))
page.on("request", r => {
  const u = r.url()
  if (!u.startsWith("file:") && !u.startsWith("data:") && !u.startsWith("blob:")) external.push(u)
})
await page.goto(url)

const results = []
for (const shot of shots) {
  // 用真实控件切换（与人工审核同一路径），而不是直接改 DOM 属性
  await page.click(`button[data-scene="${shot.scene}"]`)
  await page.click(`button[data-theme="${shot.theme}"]`)
  await page.click(`button[data-width="${shot.width ?? "wide"}"]`)
  const forced = await page.evaluate(() => document.body.classList.contains("force-buttons"))
  if (forced !== !!shot.force) await page.click('button[data-force="buttons"]')
  const sourced = await page.evaluate(() => document.body.classList.contains("show-source"))
  if (sourced !== !!shot.source) await page.click('button[data-force="source"]')
  await page.waitForTimeout(150)
  const facts = await page.evaluate(() => {
    const scene = document.body.getAttribute("data-scene")
    const root = document.querySelector(`.scene[data-scene="${scene}"]`)
    return {
      svgs: root.querySelectorAll("svg").length,
      tables: root.querySelectorAll("table").length,
      sourceButtons: [...root.querySelectorAll(".chat-diagram-btn")].filter(b => getComputedStyle(b).opacity !== "0").length,
      samples: root.querySelectorAll(".sample").length,
      sourceBlocks: [...root.querySelectorAll(".sample-src")].filter(e => getComputedStyle(e).display !== "none").length,
      activeScene: document.querySelector("button[data-scene].on")?.getAttribute("data-scene") ?? null,
    }
  })
  const file = `preview-${shot.name}.png`
  await page.screenshot({ path: resolve(here, file), fullPage: true })
  results.push({ ...shot, file, ...facts })
}
await browser.close()

const report = { url, pageErrors: errors, externalRequests: external, shots: results }
await writeFile(resolve(here, "preview-checks.json"), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
if (errors.length || external.length) process.exitCode = 1
