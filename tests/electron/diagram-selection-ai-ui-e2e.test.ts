// docs/702 follow-up: the real app's diagram toolbar must reach the real service for every function.
// The API-level case (diagram-selection-ai-e2e.test.ts) posts to the route directly; this one drives the built UI:
// select a diagram, click each function (toolbar, ⋯ menu, type submenu, request box, 修复语法) and check the request the
// app sends and the status the built service answers. A placeholder model with an unusable key only enables the buttons,
// so every function must stop at the model step (428) and never come back as a 400 — which is what a stale service
// bundle did with 「未知的选区类型」.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { _electron as electron, type Page } from 'playwright-core'

const FLOW = 'flowchart LR\n  A[甲] --> B[乙]'
const SEQ = 'sequenceDiagram\n  甲->>乙: 问'
const BAD = 'flowchart LR\n  A[甲 --> B[乙'
const TEXT = '前文一段。\n\n```mermaid\n' + FLOW + '\n```\n\n中间一段。\n\n```mermaid\n' + SEQ + '\n```\n\n后文一段。\n\n```mermaid\n' + BAD + '\n```\n\n结尾一段。'
const SOURCES = [FLOW, SEQ, BAD]
const NO_MODEL = '请先在 设置 → 模型 中添加模型'
const VALIDATION_CODES = ['INVALID_ACTION', 'INVALID_KIND', 'INVALID_SHAPE', 'EMPTY_SELECTION', 'REQUIREMENT_REQUIRED', 'REQUIREMENT_TOO_LONG', 'SELECTION_TOO_LONG', 'INVALID_REQUEST', 'MODEL_NOT_SELECTED']

interface Sent { url: string; body: Record<string, unknown>; status: number; code: string | null }
interface Case { action: string; card: number; requirement?: string; diagramType?: string; run: (ui: Ui) => Promise<void> }

class Ui {
  constructor(private page: Page) {}
  /** A real mouse click through CDP (the app's own input path), like scripts/verify-diagram-selection-ai.mjs. */
  async click(x: number, y: number) {
    const cdp = await this.page.context().newCDPSession(this.page)
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
    await cdp.detach().catch(() => {})
    await this.page.waitForTimeout(700)
  }
  async selectCard(index: number) {
    const point = await this.page.evaluate(i => {
      const e = [...document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-card')][i] as HTMLElement | undefined
      if (!e) return null
      const r = e.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }, index)
    assert.ok(point, `diagram card ${index}`)
    await this.click(point.x, point.y)
    await this.page.locator('.selection-ai-float.selection-ai-toolbar').waitFor({ timeout: 15_000 })
  }
  async toolbar(name: string) {
    const point = await this.page.evaluate(label => {
      const b = [...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].find(b => (b.getAttribute('aria-label') || b.textContent || '').trim() === label)
      if (!b) return null
      const r = b.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }, name)
    assert.ok(point, `toolbar button ${name}`)
    await this.click(point.x, point.y)
  }
  async menu(name: string) {
    await this.toolbar('更多图表功能')
    const items = this.page.locator('[role="menuitem"]')
    await items.first().waitFor({ timeout: 10_000 })
    await items.filter({ hasText: name }).first().click()
  }
  async type(name: string) {
    await this.toolbar('更多图表功能')
    const items = this.page.locator('[role="menuitem"]')
    await items.first().waitFor({ timeout: 10_000 })
    await items.filter({ hasText: '换图表类型' }).first().hover()
    const sub = this.page.locator('[data-slot="dropdown-menu-sub-content"] [role="menuitem"]')
    await sub.first().waitFor({ timeout: 10_000 })
    await sub.filter({ hasText: name }).first().click()
  }
  async ask(requirement: string) {
    await this.toolbar('按要求修改')
    const box = this.page.locator('.selection-ai-request')
    await box.waitFor({ timeout: 10_000 })
    await box.locator('[contenteditable="true"], textarea').first().click()
    await this.page.keyboard.insertText(requirement)
    await this.page.keyboard.press('Enter')
  }
  /** Gives up the failed task (the layer ignores a new selection while it holds one) and drops the selection. */
  async reset() {
    const foot = this.page.locator('.selection-ai-panel .selection-ai-foot button')
    if (await foot.count().catch(() => 0)) await foot.last().click().catch(() => {})
    await this.page.waitForTimeout(300)
    for (let i = 0; i < 3; i++) { await this.page.keyboard.press('Escape').catch(() => {}); await this.page.waitForTimeout(250) }
  }
  sent() { return this.page.evaluate(() => (window as unknown as { __sent?: Sent[] }).__sent ?? []) }
}

test('every diagram toolbar function of the built app reaches the real service', { timeout: 600_000 }, async () => {
  for (const artifact of ['dist/service/index.cjs', 'dist/main/index.cjs', 'out/index.html']) {
    assert.ok(existsSync(resolve(artifact)), `${artifact} is missing: run "npm run build" first (this case tests the built app)`)
  }
  const base = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-diagram-ui-e2e-')))
  const root = join(base, 'data')
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/seed-electron-fixture.ts', base, '--with-model'], { encoding: 'utf8' })
  const app = await electron.launch({ args: [resolve('.')], env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 120_000 })
  try {
    const page = await app.firstWindow({ timeout: 120_000 })
    const ui = new Ui(page)
    for (let i = 0; i < 60; i++) {
      if (await page.locator('.workspace-sidebar').first().isVisible().catch(() => false)) break
      for (const name of ['暂不配置', '跳过']) {
        const button = page.getByRole('button', { name, exact: true })
        if (await button.count().catch(() => 0)) await button.first().click().catch(() => {})
      }
      await page.waitForTimeout(1000)
    }
    await page.locator('.workspace-sidebar').first().waitFor({ timeout: 60_000 })

    // The app serves its API from a custom protocol, which Playwright's request events do not see: record the selection-ai
    // calls from inside the page instead. The wrapper only observes; the request and the answer are the app's own.
    await page.evaluate(() => {
      const original = window.fetch.bind(window)
      const sent: Sent[] = []
      ;(window as unknown as { __sent: Sent[] }).__sent = sent
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const response = await original(input as RequestInfo, init)
        if (url.includes('/selection-ai')) {
          let code: string | null = null
          try { code = (JSON.parse(await response.clone().text()) as { code?: string }).code ?? null } catch { /* a stream, not an error */ }
          sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}, status: response.status, code })
        }
        return response
      }
    })

    // A world description with two drawn diagrams and one that cannot be parsed (修复语法).
    await page.getByRole('button', { name: '创建世界', exact: true }).click({ timeout: 30_000 })
    const dialog = page.getByRole('dialog')
    await dialog.locator('input').first().fill('图表 E2E 世界')
    await dialog.getByRole('button', { name: '创建', exact: true }).click({ timeout: 30_000 })
    const live = page.locator('.cm-editor.cm-live')
    await live.first().waitFor({ timeout: 60_000 })
    await live.first().locator('.cm-content').click({ timeout: 30_000 })
    await page.keyboard.insertText(TEXT)
    const drawn = await page.waitForFunction(() => document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg').length >= 2
      && document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-error').length >= 1, null, { timeout: 60_000 }).then(() => true, () => false)
    assert.ok(drawn, 'two diagrams are drawn and the third shows a syntax error')

    const cases: Case[] = [
      { action: 'expand', card: 0, run: ui => ui.toolbar('扩展图表') },
      { action: 'shrink', card: 0, run: ui => ui.toolbar('精简图表') },
      { action: 'polish', card: 0, run: ui => ui.toolbar('润色文字') },
      { action: 'ask', card: 0, requirement: '把乙改成丙', run: ui => ui.ask('把乙改成丙') },
      { action: 'continue', card: 0, run: ui => ui.menu('续画') },
      { action: 'rewrite', card: 0, run: ui => ui.menu('换一种画法') },
      { action: 'summary', card: 0, run: ui => ui.menu('总结为简图') },
      { action: 'totext', card: 0, run: ui => ui.menu('换成文字') },
      { action: 'describe', card: 0, run: ui => ui.menu('添加文字描述') },
      { action: 'retype', card: 0, diagramType: 'sequence', run: ui => ui.type('时序图') },
      { action: 'fix', card: 2, run: ui => ui.toolbar('修复语法') },
    ]
    for (const item of cases) {
      await ui.reset()
      await ui.selectCard(item.card)
      const titles = await page.evaluate(() => [...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].map(button => {
        if (!(button instanceof HTMLButtonElement)) throw Error('Expected a toolbar button')
        return button.title
      }))
      assert.ok(titles.length > 0, `${item.action}: toolbar buttons are present`)
      assert.equal(titles.includes(NO_MODEL), false, `${item.action}: the toolbar is enabled (a model is configured)`)
      const before = (await ui.sent()).length
      await item.run(ui)
      let sent: Sent[] = []
      for (let i = 0; i < 100; i++) { sent = await ui.sent(); if (sent.length > before) break; await page.waitForTimeout(200) }
      assert.equal(sent.length, before + 1, `${item.action}: the app sent exactly one selection-ai request`)
      const { body, status, code } = sent[before]
      assert.equal(body.shape, 'diagram', `${item.action}: shape`)
      assert.equal(body.action, item.action, `${item.action}: action`)
      assert.equal(body.quote, SOURCES[item.card], `${item.action}: the selected diagram's source`)
      assert.equal(typeof body.modelId, 'string', `${item.action}: a model id is sent`)
      if (item.requirement) assert.equal(body.requirement, item.requirement, `${item.action}: requirement`)
      if (item.diagramType) assert.equal(body.diagramType, item.diagramType, `${item.action}: diagramType`)
      assert.equal(status, 428, `${item.action}: the built service accepts it and stops at the model step (got ${status} ${code})`)
      assert.ok(code === null || !VALIDATION_CODES.includes(code), `${item.action}: not a validation rejection (${code})`)
      const state = await page.evaluate(() => document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent ?? '')
      assert.equal(state.includes('未知的选区类型'), false, `${item.action}: the panel must not show the stale-bundle rejection (${state})`)
    }
  } finally {
    await app.close().catch(() => {})
    await rm(base, { recursive: true, force: true }).catch(() => {})
  }
})
