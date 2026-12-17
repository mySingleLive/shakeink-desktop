// docs/649 真实 Electron 验证：连接已启动应用（--remote-debugging-port=9333），打开候选稿页面逐项核对并截图。
// 用法：先 `npx electron . --remote-debugging-port=9333`，再 `node scripts/verify-candidate-reader-649.mjs`。
import { mkdir } from "node:fs/promises"
import { chromium } from "playwright-core"

const out = "docs/evidence/candidate-reader-layout"
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333")
const pages = browser.contexts().flatMap(context => context.pages())
const page = pages.find(candidate => !candidate.url().startsWith("devtools://")) ?? pages[0]
const report = {}
const shot = async name => { await page.screenshot({ path: `${out}/${name}.png` }) }

// 关闭可能打开的对话框，切到已存在的候选稿 tab（本机数据里第 01 章已有候选稿）
await page.keyboard.press("Escape")
await page.waitForTimeout(400)
const candidateTab = page.locator('[data-tab-type="chapter-candidate"]').first()
report.candidateTabFound = await candidateTab.count()
await candidateTab.click()
await page.waitForTimeout(1500)

const panel = page.locator('[data-testid="candidate-panel"]:visible').first()
report.panelVisible = await panel.isVisible()
report.topbar = await panel.evaluate(root => {
  const style = el => { const c = getComputedStyle(el); return { color: c.color, size: c.fontSize, weight: c.fontWeight, bg: c.backgroundColor, radius: c.borderRadius } }
  const labels = [...root.querySelectorAll('[data-testid="candidate-top-label"]')].map(el => ({ text: el.textContent, ...style(el) }))
  const info = root.querySelector('[data-testid="candidate-top-info"]')
  const tags = [...root.querySelectorAll('[data-testid="candidate-head-tag"]')].map(el => ({ tag: el.getAttribute("data-tag"), text: el.textContent, cls: el.className, ...style(el) }))
  return {
    crumb: root.querySelector('[data-testid="candidate-topbar"] .chapter-crumb')?.textContent ?? null,
    labels,
    info: info ? { text: info.textContent, ...style(info) } : null,
    tags,
    end: root.querySelector(".chapter-reader-end > span")?.textContent ?? null,
    reader: root.querySelectorAll(".chapter-reader").length,
    settings: root.querySelectorAll(".chapter-reader-trigger").length,
    score: document.querySelectorAll(".score-float").length,
    acceptCount: root.querySelectorAll('[data-testid="candidate-accept"]').length,
    acceptInTopbar: !!root.querySelector('[data-testid="candidate-topbar"] [data-testid="candidate-accept"], [data-testid="candidate-topbar"] [data-testid="candidate-continue"]'),
  }
})
await shot("electron-04-candidate-panel")

// 改进浮层
await panel.locator('[data-testid="candidate-improve"]').click()
await page.waitForTimeout(600)
report.improve = await page.evaluate(() => {
  const pop = document.querySelector('[data-testid="candidate-improve-popover"]')
  if (!pop) return null
  const c = getComputedStyle(pop)
  return {
    width: c.width, padding: c.padding, radius: c.borderRadius,
    textarea: pop.querySelector("textarea")?.getAttribute("placeholder") ?? null,
    submit: pop.querySelector('[data-testid="candidate-improve-submit"]')?.textContent ?? null,
    notice: pop.querySelector('[data-testid="candidate-improve-notice"]')?.textContent ?? null,
  }
})
await shot("electron-05-improve-popover")

// 抽卡设置浮层（悬停主按钮）
await page.locator('[data-testid="candidate-improve-submit"]').first().hover()
await page.waitForTimeout(500)
report.drawSettings = await page.evaluate(() => {
  const pop = document.querySelector('[data-testid="candidate-draw-settings"]')
  if (!pop) return null
  const c = getComputedStyle(pop)
  return {
    width: c.width,
    title: pop.querySelector(".title")?.textContent ?? null,
    counts: [...pop.querySelectorAll(".counts button")].map(b => b.textContent),
    min: pop.querySelector('[data-testid="candidate-draw-word-min"]')?.value ?? null,
    max: pop.querySelector('[data-testid="candidate-draw-word-max"]')?.value ?? null,
    error: pop.querySelector('[data-testid="candidate-draw-word-error"]')?.textContent ?? null,
    hint: pop.querySelector(".hint")?.textContent ?? null,
    submit: pop.querySelector('[data-testid="candidate-draw-submit"]')?.textContent ?? null,
    submitDisabled: pop.querySelector('[data-testid="candidate-draw-submit"]')?.hasAttribute("disabled") ?? null,
  }
})
await shot("electron-06-draw-settings")

// 阅读设置共用：所有已挂载 reader（正文 + 候选）读同一套 store 值
report.sharedReaderSettings = await page.evaluate(() => [...document.querySelectorAll(".chapter-reader")].map(el => ({
  size: el.getAttribute("data-reader-size"),
  width: getComputedStyle(el).getPropertyValue("--reader-width").trim(),
  inkBg: el.getAttribute("data-reader-ink-bg"),
})))

console.log(JSON.stringify(report, null, 1))
await browser.close()
