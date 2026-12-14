import assert from 'node:assert/strict'
import { _electron } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, realpath, writeFile, readFile } from 'node:fs/promises'
import { tmpdir, release, arch } from 'node:os'
import { join, resolve, relative } from 'node:path'
import { createHash } from 'node:crypto'

// docs/639: real Electron on an isolated root with a work that has no worldline. The worldline panel must open with the
// guided empty state, the first worldline must be creatable from it, and no page error may occur. Synthetic data only;
// no real work, no model, no HTTP listener started by this script.
const label = process.argv[2] ?? 'isolated-01'
assert(/^[a-z0-9-]+$/.test(label), 'Safe evidence label required')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-worldline-empty-')))
const root = join(directory, 'data')
const evidence = resolve('docs/639-worldline-empty-freeze-evidence', label)
await mkdir(evidence, { recursive: true })
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const report = {
  scope: 'docs/639 worldline empty state only; actual current macOS Electron with the real React workspace, an isolated synthetic work with zero worldlines, zero models and an offline renderer. Playwright/CDP synthesized pointer/keyboard; no physical OS mouse, native window dragging, IME, Windows, installer or full regression acceptance.',
  startedAt: new Date().toISOString(), checks: [], errors: [], operatingSystem: { platform: process.platform, release: release(), architecture: arch() },
  sourceHashes: {},
}
for (const file of ['src/components/content/planning/PlanningWorkspace.tsx', 'src/components/layout/PanelErrorBoundary.tsx', 'src/components/layout/RootErrorBoundary.tsx', 'src/components/layout/ContentTabs.tsx', 'src/app/layout.tsx', 'src/lib/planning/domain.ts', 'scripts/seed-worldline-empty-639.ts', 'scripts/verify-worldline-empty-639.mjs']) {
  report.sourceHashes[file] = hash(await readFile(file))
}

function run(command, args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    child.stdout.on('data', chunk => { out += chunk })
    child.stderr.on('data', chunk => { err += chunk })
    child.on('close', code => code === 0 ? resolveRun(out) : rejectRun(new Error(`${command} ${args.join(' ')} exited ${code}: ${err}`)))
  })
}

let app, page
try {
  const seeded = await run(process.execPath, ['--import', 'tsx', 'scripts/seed-worldline-empty-639.ts', directory])
  const work = JSON.parse(seeded.trim().split('\n').at(-1))
  report.work = { title: work.title, novelId: work.novelId }

  const env = { ...process.env, SHAKEINK_TEST_ROOT: root }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch({ args: [resolve('.')], env, timeout: 120000 })
  page = await app.firstWindow({ timeout: 120000 })
  // The drawer motion is driven by requestAnimationFrame; a window that never takes focus keeps it paused.
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    electronApp.focus({ steal: true })
    const win = BrowserWindow.getAllWindows()[0]
    win.show(); win.focus()
    return true
  })
  page.on('pageerror', error => report.errors.push(error.message))
  await page.locator('.sidebar-navigation').waitFor({ timeout: 120000 })
  assert.equal(page.url(), 'shakeink://app/')
  // This fixture has no model, so the app opens the required-model dialog and hides the rest of the page from the
  // accessibility tree. Dismiss it before driving the sidebar.
  const modelNotice = page.getByRole('button', { name: '暂不配置' })
  if (await modelNotice.count()) await modelNotice.click()
  await page.getByRole('button', { name: /账号菜单/ }).waitFor({ timeout: 30000 })
  await page.context().setOffline(true)
  const bootstrap = await page.evaluate(() => window.desktop.bootstrap())
  assert.equal(bootstrap.dataRoot, root)
  assert.equal(bootstrap.models.length, 0)
  report.runtime = await app.evaluate(() => ({ platform: process.platform, electron: process.versions.electron, node: process.versions.node, chromium: process.versions.chrome }))
  report.isolation = { freshTemporaryRoot: true, models: 0, rendererOffline: true, protocol: page.url() }

  const sidebar = page.locator('.sidebar-navigation')
  report.sidebar = await page.evaluate(() => ({
    workGroups: [...document.querySelectorAll('.nav-work-group')].map(el => el.getAttribute('data-work-id')),
    workRows: [...document.querySelectorAll('[data-work-row]')].map(el => el.getAttribute('data-work-row')),
    rowLabels: [...document.querySelectorAll('[data-work-row] [role="button"]')].map(el => el.getAttribute('aria-label')),
  })).catch(() => null)
  const worldlineNode = sidebar.getByRole('button', { name: '世界线', exact: true }).first()
  if (!(await worldlineNode.isVisible().catch(() => false))) {
    // The work row is collapsed in this layout; open it first.
    await sidebar.locator('[data-work-row] [role="button"]').first().click()
  }
  await worldlineNode.waitFor({ timeout: 30000 })
  await worldlineNode.click()

  // Wait for the content drawer to finish opening; while it is animating the panel is inert.
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.content-drawer-viewport')
    return !!viewport && !viewport.hasAttribute('inert')
  }, null, { timeout: 30000 })

  const empty = page.locator('[data-worldline-empty]')
  await empty.waitFor({ timeout: 30000 })
  report.emptyState = await page.evaluate(() => {
    const node = document.querySelector('[data-worldline-empty]')
    const shell = document.querySelector('.dashboard-shell')
    return {
      html: node?.outerHTML ?? null,
      headings: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(el => ({ tag: el.tagName, text: el.textContent })),
      blockedAncestor: node?.closest('[inert],[aria-hidden="true"]')?.className ?? null,
      shell: shell ? { contentPhase: shell.getAttribute('data-content-phase'), sidebarPhase: shell.getAttribute('data-sidebar-phase'), drawerMode: shell.getAttribute('data-drawer-mode') } : null,
    }
  }).catch(() => null)
  report.createButton = await page.evaluate(() => {
    const button = document.querySelector('[data-worldline-empty] button')
    if (!button) return null
    const style = getComputedStyle(button), box = button.getBoundingClientRect()
    return { text: button.textContent, background: style.backgroundColor, color: style.color, border: style.borderColor, width: Math.round(box.width), height: Math.round(box.height), disabled: button.disabled }
  }).catch(() => null)
  await empty.screenshot({ path: join(evidence, 'empty-state-card.png') }).catch(() => {})
  assert.equal(await empty.getByRole('heading', { name: '还没有世界线' }).count(), 1)
  assert.equal(await page.getByRole('toolbar', { name: '世界线工具栏' }).count(), 0)
  assert.equal(await page.locator('[data-worldline-panel]').count(), 0)
  report.checks.push({ name: 'empty state shown without a toolbar or views', pass: true })
  await page.screenshot({ path: join(evidence, 'empty-state.png') })

  await page.getByRole('button', { name: '＋ 创建第一条世界线' }).click()
  const dialog = page.getByRole('dialog', { name: '世界线设置' })
  await dialog.waitFor({ timeout: 15000 })
  await dialog.getByLabel('名称', { exact: true }).fill('主世界线')
  await dialog.getByRole('button', { name: '确认' }).click()
  await page.getByRole('toolbar', { name: '世界线工具栏' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('[data-worldline-empty]').count(), 0)
  const worlds = await page.evaluate(async novelId => (await (await fetch(`/api/novels/${novelId}/planning`)).json()).data.worlds.length, work.novelId)
  assert.equal(worlds, 1)
  report.checks.push({ name: 'first worldline created from the empty state', pass: true })
  await page.screenshot({ path: join(evidence, 'after-create.png') })

  assert.deepEqual(report.errors, [], 'no page errors')
  report.finishedAt = new Date().toISOString()
  report.result = 'pass'
} catch (error) {
  report.result = 'fail'
  report.failure = error instanceof Error ? error.stack ?? error.message : String(error)
  if (page) await page.screenshot({ path: join(evidence, 'failure.png') }).catch(() => {})
  process.exitCode = 1
} finally {
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2))
  await app?.close().catch(() => {})
}
console.log(JSON.stringify({ result: report.result, checks: report.checks.length, errors: report.errors.length, evidence: relative(resolve('.'), evidence), failure: report.failure ?? null }, null, 1))
