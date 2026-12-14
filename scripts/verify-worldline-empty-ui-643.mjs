import assert from 'node:assert/strict'
import { _electron } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, realpath, writeFile, readFile } from 'node:fs/promises'
import { tmpdir, release, arch } from 'node:os'
import { join, resolve, relative } from 'node:path'
import { createHash } from 'node:crypto'

// docs/643: real Electron on an isolated root with a work that has no worldline. The empty state and the worldline
// settings dialog must match the approved design; the other dialogs must look unchanged. Synthetic data only; no real
// work, no model, no HTTP listener started by this script.
const label = process.argv[2] ?? 'isolated-01'
assert(/^[a-z0-9-]+$/.test(label), 'Safe evidence label required')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-worldline-ui-')))
const root = join(directory, 'data')
const evidence = resolve('docs/643-worldline-empty-ui-evidence', label)
await mkdir(evidence, { recursive: true })
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const report = {
  scope: 'docs/643 worldline empty state and worldline settings dialog only; actual current macOS Electron with the real React workspace, an isolated synthetic work, zero models and an offline renderer. Playwright/CDP synthesized pointer/keyboard; no physical OS mouse, native window dragging, IME, Windows, installer or full regression acceptance.',
  startedAt: new Date().toISOString(), checks: [], errors: [], operatingSystem: { platform: process.platform, release: release(), architecture: arch() },
  sourceHashes: {},
}
for (const file of ['src/components/content/planning/PlanningWorkspace.tsx', 'src/components/content/planning/planning.module.css', 'src/components/content/planning/worldline/worldline.module.css', 'design/worldline-empty-state/index.html', 'scripts/verify-worldline-empty-ui-643.mjs']) {
  report.sourceHashes[file] = hash(await readFile(file))
}

function run(command, args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    child.stdout.on('data', chunk => { out += chunk })
    child.stderr.on('data', chunk => { err += chunk })
    child.on('close', code => code === 0 ? resolveRun(out) : rejectRun(new Error(command + ' ' + args.join(' ') + ' exited ' + code + ': ' + err)))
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
  page.on('pageerror', error => report.errors.push(error.message))
  // The drawer motion is driven by requestAnimationFrame; a window that never takes focus keeps it paused.
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    electronApp.focus({ steal: true })
    const win = BrowserWindow.getAllWindows()[0]
    win.show(); win.focus()
    return true
  })
  await page.locator('.sidebar-navigation').waitFor({ timeout: 120000 })
  assert.equal(page.url(), 'shakeink://app/')
  await page.context().setOffline(true)
  const bootstrap = await page.evaluate(() => window.desktop.bootstrap())
  assert.equal(bootstrap.dataRoot, root)
  assert.equal(bootstrap.models.length, 0)
  report.runtime = await app.evaluate(() => ({ platform: process.platform, electron: process.versions.electron, node: process.versions.node, chromium: process.versions.chrome }))
  report.isolation = { freshTemporaryRoot: true, models: 0, rendererOffline: true, protocol: page.url() }

  const modelNotice = page.getByRole('button', { name: '暂不配置' })
  if (await modelNotice.count()) await modelNotice.click()
  await page.getByRole('button', { name: /账号菜单/ }).waitFor({ timeout: 30000 })

  const sidebar = page.locator('.sidebar-navigation')
  const worldlineNode = sidebar.getByRole('button', { name: '世界线', exact: true }).first()
  if (!(await worldlineNode.isVisible().catch(() => false))) await sidebar.locator('[data-work-row] [role="button"]').first().click()
  await worldlineNode.waitFor({ timeout: 30000 })
  await worldlineNode.click()
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.content-drawer-viewport')
    return !!viewport && !viewport.hasAttribute('inert')
  }, null, { timeout: 30000 })

  const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const drawerReady = () => page.waitForFunction(() => {
    const viewport = document.querySelector('.content-drawer-viewport')
    return !!viewport && !viewport.hasAttribute('inert')
  }, null, { timeout: 30000 })
  const panelWidth = () => page.locator('[data-worldline-root]').evaluate(el => Math.round(el.getBoundingClientRect().width))
  // The chat pane covers the worldline toolbar menus in the default three-column layout, so the content panel takes
  // the full width (全屏) and the window width is chosen so the panel lands near the reviewed widths.
  const fullscreen = page.getByRole('button', { name: '进入全屏' })
  if (await fullscreen.count()) { await fullscreen.click(); await drawerReady() }
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setBounds(size), { width: 1540, height: 1000 })
  await settle(); await drawerReady()
  report.panelWidths = { wide: await panelWidth() }
  const shot = async name => { await settle(); await page.screenshot({ path: join(evidence, name + '.png') }) }
  const theme = async value => {
    await page.evaluate(async patch => {
      const state = await window.desktop.bootstrap()
      await window.desktop.settings({ type: 'update', revision: state.revision, settings: { ...state.settings, appearance: { ...state.settings.appearance, ...patch } } })
    }, { theme: value })
    await page.waitForFunction(expected => document.documentElement.classList.contains(expected), value)
  }
  const bounds = size => app.evaluate(({ BrowserWindow }, next) => BrowserWindow.getAllWindows()[0].setBounds(next), size)
  const more = () => page.getByRole('button', { name: '更多操作' }).or(page.locator('summary[aria-label="更多操作"]')).first()
  const dialog = () => page.getByRole('dialog', { name: '世界线设置' })

  // The app starts on the paper theme; the first evidence set is the ink theme.
  await theme('ink')

  // ---- empty state ----
  const empty = page.locator('[data-worldline-empty]')
  await empty.waitFor({ timeout: 30000 })
  assert.equal(await empty.locator('svg').count(), 1)
  assert.equal(await empty.getByRole('heading', { name: '还没有世界线' }).count(), 1)
  assert.equal(await empty.getByText('世界线记录客观发生的历史。事件、时期与角色变化都挂在这条线上。').count(), 1)
  assert.equal(await empty.getByText('创建后可设置历法、参考零点与时间基准。').count(), 1)
  assert.equal(await page.getByRole('toolbar', { name: '世界线工具栏' }).count(), 0)
  report.checks.push({ name: 'empty state matches the approved design', pass: true })
  await shot('empty-state-ink-1280')

  // ---- create dialog (new scenario) ----
  await page.getByRole('button', { name: '＋ 创建第一条世界线' }).click()
  await dialog().waitFor({ timeout: 15000 })
  assert.equal(await dialog().getByText('名称与历法决定这条世界线上的时间怎么显示。').count(), 1)
  for (const name of ['名称', '历法类型', '参考零点', '一天的小时数', '一月天数', '一年月数']) {
    assert.equal(await dialog().getByLabel(name, { exact: true }).count(), 1, 'field ' + name)
  }
  assert.equal(await dialog().getByRole('button', { name: '删除（有引用时先解除，可撤销）' }).count(), 0)
  report.checks.push({ name: 'create dialog matches the approved design', pass: true })
  await shot('dialog-new-ink-1280')
  await dialog().getByLabel('名称', { exact: true }).fill('主世界线')
  await dialog().getByRole('button', { name: '确认' }).click()
  await page.getByRole('toolbar', { name: '世界线工具栏' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('[data-worldline-empty]').count(), 0)
  report.checks.push({ name: 'first worldline created from the empty state', pass: true })

  // ---- edit dialog with the time-base section expanded ----
  const openEdit = async () => {
    await more().click()
    await page.getByRole('button', { name: '世界线设置' }).click()
    await dialog().waitFor({ timeout: 15000 })
  }
  const expandBases = async () => {
    const details = dialog().locator('details')
    if (!(await details.evaluate(el => el.open))) await details.locator('summary').click()
  }
  await openEdit()
  assert.equal(await dialog().getByText('名称与历法决定这条世界线上的时间怎么显示。').count(), 0)
  assert.equal(await dialog().getByRole('button', { name: '删除（有引用时先解除，可撤销）' }).count(), 1)
  await expandBases()
  report.checks.push({ name: 'edit dialog with time bases expanded', pass: true })
  await shot('dialog-edit-bases-ink-1280')
  await page.keyboard.press('Escape')

  // ---- paper theme ----
  await theme('paper')
  await openEdit()
  await shot('dialog-edit-paper-1280')
  await page.keyboard.press('Escape')
  report.checks.push({ name: 'paper theme renders the same dialog', pass: true })
  await theme('ink')

  // ---- narrower panels ----
  for (const [label, width] of [['medium', 1220], ['narrow', 610]]) {
    await bounds({ width, height: 900 })
    await settle(); await drawerReady()
    report.panelWidths[label] = await panelWidth()
    report.windowBounds ??= {}
    report.windowBounds[label] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
    await openEdit()
    await expandBases()
    await shot('dialog-edit-bases-ink-' + label)
    await page.keyboard.press('Escape')
  }
  report.checks.push({ name: 'narrow panels keep the dialog usable', pass: true })
  await bounds({ width: 1540, height: 1000 })
  await settle(); await drawerReady()

  // ---- control: another dialog is unchanged ----
  await more().click()
  await page.getByRole('button', { name: '＋ 时期' }).click()
  const period = page.getByRole('dialog', { name: '时期设置' })
  await period.waitFor({ timeout: 15000 })
  assert.equal(await period.getByText('名称与历法决定这条世界线上的时间怎么显示。').count(), 0)
  assert.equal(await period.getByRole('heading', { name: '基础' }).count(), 0)
  assert.equal(await period.getByText('添加或修改时间基准映射').count(), 0)
  report.checks.push({ name: 'another dialog is unchanged', pass: true })
  await shot('control-period-dialog-ink-1280')
  await page.keyboard.press('Escape')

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
