// docs/702 follow-up: the real desktop app (built out/ + built dist/) must accept every diagram AI function.
// The browser cases stub /api and the integration cases run the sources, so neither sees a stale service bundle:
// this one launches Electron and posts to the real route, which is where 「未知的选区类型」 came from.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { _electron as electron } from 'playwright-core'

const FLOW = 'flowchart LR\n  A[甲] --> B[乙]'
const DIAGRAM_ACTIONS = ['ask', 'expand', 'shrink', 'polish', 'continue', 'rewrite', 'summary', 'fix', 'retype', 'totext', 'describe'] as const
const TEXT_ACTIONS = ['polish', 'expand', 'shrink', 'continue', 'rewrite', 'summary'] as const
const VALIDATION_CODES = ['INVALID_ACTION', 'INVALID_KIND', 'INVALID_SHAPE', 'EMPTY_SELECTION', 'REQUIREMENT_REQUIRED', 'REQUIREMENT_TOO_LONG', 'SELECTION_TOO_LONG', 'INVALID_REQUEST', 'MODEL_NOT_SELECTED']

interface Reply { status: number; contentType: string | null; text: string; code: string | null }

test('the built desktop service accepts every diagram AI function and keeps the 702 validation', { timeout: 300_000 }, async () => {
  for (const artifact of ['dist/service/index.cjs', 'dist/main/index.cjs', 'out/index.html']) {
    assert.ok(existsSync(resolve(artifact)), `${artifact} is missing: run "npm run build" first (this case tests the built app)`)
  }
  const base = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-diagram-e2e-')))
  const root = join(base, 'data')
  const seeded = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/seed-electron-fixture.ts', base], { encoding: 'utf8' }).trim().split('\n').at(-1)!) as { novelId: string; chapterId: string }
  const app = await electron.launch({ args: [resolve('.')], env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 120_000 })
  try {
    const page = await app.firstWindow({ timeout: 120_000 })
    // The first-run guide may still be up; the workbench sidebar is what says the app is ready.
    for (let i = 0; i < 60; i++) {
      if (await page.locator('.workspace-sidebar').first().isVisible().catch(() => false)) break
      for (const name of ['暂不配置', '跳过']) {
        const button = page.getByRole('button', { name, exact: true })
        if (await button.count().catch(() => 0)) await button.first().click().catch(() => {})
      }
      await page.waitForTimeout(1000)
    }
    await page.locator('.workspace-sidebar').first().waitFor({ timeout: 60_000 })

    const novels = await page.evaluate(async () => (await fetch('/api/novels')).json() as Promise<{ novels: { id: string }[] }>)
    assert.ok(novels.novels.some(novel => novel.id === seeded.novelId), 'the seeded work is listed')
    const novelId = seeded.novelId

    const post = (body: unknown) => page.evaluate(async ([id, payload]) => {
      const res = await fetch(`/api/novels/${id}/selection-ai`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      const text = await res.text()
      let code: string | null = null
      try { code = (JSON.parse(text) as { code?: string }).code ?? null } catch { /* a stream or plain text */ }
      return { status: res.status, contentType: res.headers.get('content-type'), text: text.slice(0, 300), code }
    }, [novelId, body] as const) as Promise<Reply>

    const diagram = (action: string, extra: Record<string, unknown> = {}) => ({
      kind: 'world', shape: 'diagram', action, quote: FLOW, before: '前文一段。', after: '后文一段。',
      modelId: 'e2e-missing-model', ...(action === 'ask' ? { requirement: '把乙改成丙' } : {}), ...(action === 'retype' ? { diagramType: 'sequence' } : {}), ...extra,
    })
    /** The request got past validation and stopped at the model step (no model is configured in this root). */
    const reachesModel = (reply: Reply, label: string) => {
      assert.equal(reply.status, 428, `${label}: must reach model resolution, not be rejected (${reply.status} ${reply.text})`)
      assert.ok(reply.code && !VALIDATION_CODES.includes(reply.code), `${label}: a model error, not a validation error (${reply.code})`)
      assert.equal(reply.text.includes('未知的选区类型'), false, `${label}: the stale-bundle rejection must not appear`)
    }
    const rejects = (reply: Reply, code: string, label: string) => {
      assert.equal(reply.status, 400, `${label}: 400 (${reply.text})`)
      assert.equal(reply.code, code, `${label}: ${code}`)
    }

    // Every diagram function of the toolbar, the ⋯ menu and 修复语法 is accepted by the built service.
    for (const action of DIAGRAM_ACTIONS) reachesModel(await post(diagram(action)), `diagram ${action}`)
    // The text functions keep working for the text shape (no diagram-only key leaks into it).
    for (const action of TEXT_ACTIONS) reachesModel(await post({ ...diagram(action), shape: 'text' }), `text ${action}`)
    // 702's own validation is in the bundle too: the diagram-only keys are refused for text, ask needs a requirement,
    // retype needs a known type, and an unknown shape is still refused.
    rejects(await post({ ...diagram('totext'), shape: 'text' }), 'INVALID_ACTION', 'text + totext')
    rejects(await post({ ...diagram('describe'), shape: 'table', quote: '| 名称 |\n| --- |\n| 甲 |' }), 'INVALID_ACTION', 'table + describe')
    rejects(await post(diagram('ask', { requirement: undefined })), 'REQUIREMENT_REQUIRED', 'diagram ask without a requirement')
    rejects(await post(diagram('ask', { requirement: '   ' })), 'REQUIREMENT_REQUIRED', 'diagram ask with a blank requirement')
    rejects(await post(diagram('retype', { diagramType: 'nope' })), 'INVALID_SHAPE', 'diagram retype with an unknown type')
    rejects(await post(diagram('retype', { diagramType: undefined })), 'INVALID_SHAPE', 'diagram retype without a type')
    rejects(await post({ ...diagram('expand'), shape: 'chart' }), 'INVALID_SHAPE', 'unknown shape')
  } finally {
    await app.close().catch(() => {})
    await rm(base, { recursive: true, force: true }).catch(() => {})
  }
})
