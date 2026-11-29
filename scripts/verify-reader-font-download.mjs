// docs/613 §4 (RFR) real-target check: built app in Electron on a seeded synthetic root (zero models).
// Downloads 思源黑体 from GitHub for real, restarts offline, fails an offline download, relocates the data root.
// Offline is simulated for the main process with an unreachable proxy on the reader-fonts partition only
// (the machine's network is not touched). Screenshots stay outside the repo; the repo report holds results only.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { _electron, chromium } from 'playwright-core'
import { createServer } from 'node:net'

const SANS = { id: 'source-han-sans', file: 'SourceHanSansCN-Regular.otf', sha256: 'e2bc8a2e7f37474b774fff8db758681ece40bb6947a90d571bce9dd60671a8e4', bytes: 8429224 }
const shots = join(homedir(), 'shakeink-test-roots', 'reader-font-613-evidence', new Date().toISOString().replace(/[:.]/g, '-'))
const reportPath = resolve('docs/613-reader-font-evidence/real-target-report.json')
await mkdir(shots, { recursive: true }); await mkdir(resolve('docs/613-reader-font-evidence'), { recursive: true })
const base = await mkdtemp(join(tmpdir(), 'shakeink-chapter-reader-'))
const seeded = spawnSync(process.execPath, ['--import', 'tsx', resolve('scripts/seed-chapter-reader.ts'), base], { encoding: 'utf8' })
assert.equal(seeded.status, 0, seeded.stderr)
const fixture = JSON.parse(await readFile(join(base, 'fixture.json'), 'utf8'))
const hash = value => createHash('sha256').update(value).digest('hex')
const report = { status: 'running', checks: [], errors: [], screenshots: [], isolation: { syntheticWorks: 1, zeroModels: true, userDataAccessed: false }, limitations: [] }
const env = { ...process.env, SHAKEINK_TEST_ROOT: fixture.root }; delete env.ELECTRON_RUN_AS_NODE
let app, page, cdpPort, browser
const check = (id, detail = {}) => { report.checks.push({ id, result: 'pass', ...detail }); console.log('pass', id) }
const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })

async function launch({ offline = false } = {}) {
  app = await _electron.launch({ args: [resolve('.')], env, timeout: 90000 })
  page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
  page.on('pageerror', error => report.errors.push(error.message))
  if (offline) await goOffline()
  const later = page.getByRole('button', { name: '暂不配置', exact: true })
  await Promise.race([later.waitFor({ timeout: 90000 }), page.getByRole('button', { name: /^账号菜单：/ }).waitFor({ timeout: 90000 })])
  if (await later.isVisible().catch(() => false)) { await later.click(); await later.waitFor({ state: 'hidden' }) }
  await page.getByRole('button', { name: /^账号菜单：/ }).waitFor({ timeout: 30000 })
  report.runtime ??= await app.evaluate(() => ({ platform: process.platform, arch: process.arch, electron: process.versions.electron }))
}
/** The download partition loses its route to the internet (unreachable proxy); nothing else changes. */
const goOffline = () => app.evaluate(async ({ session }) => { await session.fromPartition('reader-fonts', { cache: false }).setProxy({ proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '' }) })
async function quit() {
  const closed = app.waitForEvent('close', { timeout: 45000 })
  await page.evaluate(() => { void window.desktop.command('app.quit') }); await closed; app = undefined
}
async function shot(name) {
  const path = join(shots, name + '.png'); await page.screenshot({ path })
  report.screenshots.push({ name: name + '.png', sha256: hash(await readFile(path)) })
}
const root = () => page.evaluate(() => window.desktop.bootstrap()).then(b => b.dataRoot)
async function openChapter() {
  const row = text => page.getByText(text, { exact: true }).first()
  if (!(await row(fixture.work.chapterTitle).isVisible().catch(() => false))) {
    await row(fixture.work.title).click()
    if (!(await row(fixture.work.volumeTitle).isVisible().catch(() => false))) await row('正文').click().catch(() => {})
    if (!(await row(fixture.work.chapterTitle).isVisible().catch(() => false))) await row(fixture.work.volumeTitle).click()
  }
  await row(fixture.work.chapterTitle).click()
  await page.getByRole('group', { name: '章节信息', exact: true }).waitFor()
}
const popup = () => page.getByRole('dialog', { name: '阅读设置' })
const trigger = () => popup().getByRole('button', { name: '正文字体', exact: true })
const list = () => popup().getByRole('listbox', { name: '正文字体', exact: true })
const option = name => list().getByRole('option').filter({ has: page.locator('.reader-font-name', { hasText: new RegExp(`^${name}$`) }) })
async function openFonts() {
  if (!(await popup().isVisible())) await page.getByRole('button', { name: '阅读设置', exact: true }).click()
  await popup().waitFor(); if (!(await list().isVisible())) await trigger().click(); await list().waitFor()
}
const rowText = async name => (await option(name).textContent()).replace(/\s+/g, ' ')
const fontOf = () => page.locator('[data-block] p').first().evaluate(el => getComputedStyle(el).fontFamily)
const faceLoaded = id => page.evaluate(id => [...document.fonts].some(f => f.family.replace(/"/g, '') === `ShakeInk Reader ${id}` && f.status === 'loaded'), id)
const widths = id => page.evaluate(id => [`"ShakeInk Reader ${id}"`, '"Songti SC", serif'].map(f => { const c = document.createElement('canvas').getContext('2d'); c.font = `40px ${f}`; return Math.round(c.measureText('雨下到第三天的时候 Ink 123').width) }), id)
async function noListeners() {
  const pids = await app.evaluate(({ app }) => app.getAppMetrics().map(m => m.pid)), listening = []
  for (const pid of pids) { try { const out = execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-p', String(pid)], { encoding: 'utf8' }); if (out.trim()) listening.push(pid) } catch { /* none */ } }
  return { pids: pids.length, listening }
}

try {
  // ---------- RFR-01: real download ----------
  await launch(); await openChapter(); await openFonts()
  assert.match(await rowText('思源黑体'), /未安装.*8 MB/)
  await shot('rfr-00-list')
  const started = Date.now()
  await option('思源黑体').click()
  await option('思源黑体').locator('.reader-font-ring').waitFor()
  // sample the ring while it downloads
  const samples = []
  for (let i = 0; i < 200 && await option('思源黑体').locator('.reader-font-ring:not(.done)').count(); i++) {
    samples.push(await option('思源黑体').evaluate(el => ({ o: Number(el.querySelector('.arc')?.style.strokeDashoffset || 31.4), pct: el.querySelector('[data-part="pct"]')?.textContent })).catch(() => null))
    if (i === 3) await shot('rfr-01a-installing')
    await page.waitForTimeout(150)
  }
  await list().locator('.just-installed').waitFor({ timeout: 180000 })
  const seconds = Math.round((Date.now() - started) / 100) / 10
  await shot('rfr-01b-installed')
  assert.match(await rowText('思源黑体'), /已安装/)
  assert.ok(await list().isVisible(), 'the list stays open after success')
  assert.equal(await trigger().textContent(), '思源黑体')
  assert.match(await fontOf(), /^"ShakeInk Reader source-han-sans"/)
  assert.equal(await faceLoaded(SANS.id), true)
  const w = await widths(SANS.id); assert.notEqual(w[0], w[1], 'renders with the downloaded face')
  const dataRoot = await root(), dir = join(dataRoot, 'reader-fonts')
  const file = await readFile(join(dir, SANS.file)), names = (await readdir(dir)).sort()
  assert.equal(hash(file), SANS.sha256); assert.equal(file.length, SANS.bytes)
  assert.deepEqual(names, ['SourceHanSansCN-Regular.otf', 'index.json'])
  const modes = { dir: ((await stat(dir)).mode & 0o777).toString(8), file: ((await stat(join(dir, SANS.file))).mode & 0o777).toString(8) }
  assert.deepEqual(modes, { dir: '700', file: '600' })
  const offsets = samples.filter(Boolean).map(s => s.o)
  assert.ok(offsets.every((o, i) => i === 0 || o <= offsets[i - 1] + 1e-6), 'ring end only advances')
  await page.locator('[data-block] p').nth(2).click(); await popup().waitFor({ state: 'hidden' })
  await shot('rfr-01c-body-source-han-sans')
  check('RF613-R01', { seconds, sha256: SANS.sha256, bytes: file.length, files: names, modes, ringSamples: offsets.length, widths: w })

  // ---------- RFR-04 / RFR-05 ----------
  const renderer = await page.evaluate(async () => { try { await fetch('https://github.com', { mode: 'no-cors' }); return 'reached' } catch (e) { return String(e.name) } })
  assert.notEqual(renderer, 'reached')
  const fontUrl = await page.evaluate(async () => { const r = await fetch('/reader-fonts/source-han-sans', { method: 'HEAD' }); return { status: r.status, type: r.headers.get('content-type'), nosniff: r.headers.get('x-content-type-options') } })
  assert.deepEqual(fontUrl, { status: 200, type: 'font/otf', nosniff: 'nosniff' })
  const bad = await page.evaluate(async () => Promise.all(['/reader-fonts/source-han-serif', '/reader-fonts/..%2Fstate.json', '/reader-fonts/index.json'].map(p => fetch(p).then(r => r.status))))
  assert.deepEqual(bad, [404, 404, 404])
  check('RF613-R04', { rendererExternalFetch: renderer, fontUrl, refused: bad })
  const listeners = await noListeners(); assert.deepEqual(listeners.listening, []); check('RF613-R05', listeners)

  // ---------- RFR-02: restart offline, font still used ----------
  await quit(); await launch({ offline: true }); await openChapter()
  await page.waitForFunction(() => [...document.fonts].some(f => f.family.replace(/"/g, '') === 'ShakeInk Reader source-han-sans' && f.status === 'loaded'), null, { timeout: 30000 })
  assert.match(await fontOf(), /^"ShakeInk Reader source-han-sans"/)
  await shot('rfr-02-offline-restart'); check('RF613-R02', { font: (await fontOf()).split(',')[0] })

  // ---------- RFR-03: offline download fails with the dialog ----------
  await openFonts(); await option('思源宋体').click()
  const dialog = page.getByRole('alertdialog'); await dialog.waitFor({ timeout: 90000 })
  const message = (await dialog.textContent()).replace(/\s+/g, ' ')
  assert.match(message, /字体安装失败.*思源宋体.*网络连接失败/)
  await shot('rfr-03-offline-failure')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click(); await dialog.waitFor({ state: 'detached' })
  await openFonts(); assert.match(await rowText('思源宋体'), /安装失败，点击重试/)
  assert.deepEqual((await readdir(dir)).sort(), ['SourceHanSansCN-Regular.otf', 'index.json'], 'no leftovers')
  check('RF613-R03', { message })

  // ---------- RFR-01b: relocate the data root; the font moves with it ----------
  await page.keyboard.press('Escape').catch(() => {})
  const target = join(base, 'moved-data'); await mkdir(target)
  await app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); dialog.showMessageBox = async () => { throw Error('must use the React prompt') } }, target)
  await page.getByRole('button', { name: /^账号菜单：/ }).click(); await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  const port = await freePort()
  // relaunch goes through the maintenance process; reconnect over CDP like smoke-runtime-migration.mjs
  await app.evaluate(({ app }, port) => { const relaunch = app.relaunch.bind(app); app.relaunch = (o = {}) => relaunch({ ...o, args: [...(o.args ?? process.argv.slice(1)), `--remote-debugging-port=${port}`] }) }, port)
  const old = app.process(), exited = new Promise(r => old.once('exit', r))
  await page.getByRole('button', { name: '迁移', exact: true }).click()
  await page.getByRole('dialog', { name: '迁移应用数据', exact: true }).getByRole('button', { name: '迁移并重新启动', exact: true }).click()
  await exited; app = undefined
  const connect = async () => {
    for (const until = Date.now() + 90000; Date.now() < until;) {
      try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 2000 }); const p = browser.contexts()[0]?.pages().find(x => x.url().startsWith('shakeink://app')); if (p) return p; await browser.close() } catch { /* not yet */ }
      await new Promise(r => setTimeout(r, 300))
    }
    throw Error('relaunched app unavailable')
  }
  page = await connect()
  await page.getByRole('heading', { name: '迁移应用数据', exact: true }).waitFor({ timeout: 45000 })
  for (const until = Date.now() + 120000; Date.now() < until;) { if ((await page.evaluate(() => window.desktopMaintenance.state())).canContinue) break; await new Promise(r => setTimeout(r, 500)) }
  const migration = await page.evaluate(() => window.desktopMaintenance.state()); assert.equal(migration.phase, 'complete')
  await page.getByRole('button', { name: '返回工作台', exact: true }).click(); await browser.close().catch(() => {})
  // the final relaunch does not carry the debugging port (the patched relaunch lived in the old process); start it ourselves
  await new Promise(r => setTimeout(r, 3000))
  const running = execFileSync('pgrep', ['-f', resolve('.')], { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
  for (const pid of running) { try { process.kill(Number(pid), 'SIGTERM') } catch { /* gone */ } }
  await new Promise(r => setTimeout(r, 3000))
  await launch({ offline: true })
  assert.equal(await root(), target)
  await openChapter()
  await page.waitForFunction(() => [...document.fonts].some(f => f.family.replace(/"/g, '') === 'ShakeInk Reader source-han-sans' && f.status === 'loaded'), null, { timeout: 30000 })
  const moved = await readFile(join(target, 'reader-fonts', SANS.file))
  assert.equal(hash(moved), SANS.sha256)
  await openFonts(); assert.equal(await trigger().textContent(), '思源黑体'); assert.doesNotMatch(await rowText('思源黑体'), /未安装/)
  await shot('rfr-01d-after-relocation')
  check('RF613-R01b', { migration: { phase: migration.phase, copiedFiles: migration.copiedFiles, totalFiles: migration.totalFiles }, sha256: hash(moved) })
  assert.deepEqual(report.errors, [])
  await quit(); report.status = 'passed'
} catch (error) {
  report.status = 'failed'; report.failure = String(error?.stack ?? error).slice(0, 2000)
  if (page) await shot('failure').catch(() => {})
  if (app) await app.close().catch(() => {})
  await browser?.close().catch(() => {})
} finally {
  report.screenshotDirectory = shots.replace(homedir(), '~')
  report.limitations.push('Offline is simulated for the main-process download with an unreachable proxy on the reader-fonts partition; the OS network was not switched off.', 'The native folder picker returns a controlled path (as in smoke-runtime-migration.mjs); the confirmation is the real React prompt.', 'The return from maintenance is restarted by the script instead of the app\'s own relaunch, so the driver can attach.', 'Mouse/keyboard are Playwright synthetic input.')
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n')
  console.log(report.status, reportPath)
  if (report.status !== 'passed') process.exitCode = 1
}
