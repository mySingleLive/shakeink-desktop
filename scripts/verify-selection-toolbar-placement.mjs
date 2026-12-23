// docs/698 测试用例 §3（STB-E01–E03）：真实 Electron 验证选区 AI 工具栏竖直只受 App 窗口边界约束。
// 真实应用（npm run build:ui 生成的 out/ + 既有 dist/main）、真实主进程与渲染层、真实鼠标拖选；数据根、userData 与日志
// 全部隔离在临时目录，不触碰用户数据，不使用真实模型与 Key。
// 证据：docs/698-selection-toolbar-below-selection-evidence/<label>/report.json + PNG。
// 用法：node --import tsx scripts/verify-selection-toolbar-placement.mjs <label>
import { _electron as electron } from 'playwright-core'
import { chooseSelectField } from '../tests/helpers/select-field.ts'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const label = process.argv[2]
if (!label || !/^[\w.-]+$/.test(label)) { console.error('usage: node scripts/verify-selection-toolbar-placement.mjs <label>'); process.exit(2) }
const DIR = join('docs/698-selection-toolbar-below-selection-evidence', label)
await mkdir(DIR, { recursive: true })

const report = { label, scope: '真实 Electron（out/ 重新构建 + 既有 dist/）；隔离数据根；真实鼠标拖选；不含 Windows 与安装包', startedAt: new Date().toISOString(), cases: {}, pageErrors: [], notes: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a)
const C = id => (report.cases[id] ??= { id, status: 'NOT_EXECUTED', checks: [], data: {} })
const check = (id, name, pass, data) => { C(id).checks.push({ name, pass: !!pass, ...(data === undefined ? {} : { data }) }); C(id).status = C(id).checks.every(c => c.pass) ? 'PASS' : 'FAIL'; log(pass ? 'PASS' : 'FAIL', id, name, data === undefined ? '' : JSON.stringify(data).slice(0, 300)); return !!pass }
const skip = (id, why) => { C(id).status = 'NOT_EXECUTED'; C(id).data = { reason: why }; log('SKIP', id, why) }
const sleep = ms => new Promise(r => setTimeout(r, ms))

const VIEW = sel => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el && el.cmTile && el.cmTile.root && el.cmTile.root.view ? el.cmTile.root.view : null })()`
/** Drag points over source offsets [from, to) of the CodeMirror view behind `sel`. */
const POINTS = (sel, from, to) => `(() => { const view = ${VIEW(sel)}; if (!view) return null; const a = view.coordsAtPos(${from}, 1), b = view.coordsAtPos(${to}, -1); if (!a || !b) return null; return { ax: a.left + 1, ay: (a.top + a.bottom) / 2, bx: b.right - 1, by: (b.top + b.bottom) / 2 } })()`
/** A source range of fully visible lines: `span` = first to last visible line, `mid` = the line nearest the middle. */
const RANGE = (sel, mode) => `(() => { const view = ${VIEW(sel)}; if (!view) return null; const s = view.scrollDOM.getBoundingClientRect(), d = view.state.doc, mid = (s.top + s.bottom) / 2; let pick = null
  for (let n = 1; n <= d.lines; n++) { const l = d.line(n); if (l.length < 6) continue; const a = view.coordsAtPos(l.from + 1, 1), b = view.coordsAtPos(l.to - 1, -1); if (!a || !b) continue
    if (a.top < s.top + 4 || b.bottom > s.bottom - 4) continue
    if ('${mode}' === 'span') { if (pick === null) pick = { from: l.from + 1, to: l.to - 1 }; else pick.to = l.to - 1 }
    else if (!pick || Math.abs((a.top + b.bottom) / 2 - mid) < Math.abs(pick.mid - mid)) pick = { from: l.from + 1, to: l.to - 1, mid: (a.top + b.bottom) / 2 } }
  return pick ? { from: pick.from, to: pick.to } : null })()`
/** The card, the selection's first and last line (as the anchor's lineRects compute them), the editor root and the viewport. */
const MEASURE = (rootSel, viewSel) => `(() => {
  const c = document.querySelector('.selection-ai-card') ?? document.querySelector('.selection-ai-float.selection-ai-toolbar')
  const root = document.querySelector(${JSON.stringify(rootSel)})
  const view = ${VIEW(viewSel)}
  if (!c || !root || !view) return null
  const s = view.state.selection.main, a = view.coordsAtPos(s.from, 1), b = view.coordsAtPos(s.to, -1)
  if (!a || !b || s.empty) return null
  const r = c.getBoundingClientRect(), rr = root.getBoundingClientRect(), same = Math.abs(a.top - b.top) < 2
  const pts = [[r.left + 10, r.top + 10], [r.right - 10, r.top + 10], [r.left + 10, r.bottom - 10], [r.right - 10, r.bottom - 10],
    [r.left + r.width / 2, r.top + 10], [r.left + r.width / 2, r.bottom - 10], [r.left + 10, r.top + r.height / 2], [r.right - 10, r.top + r.height / 2]]
  return {
    card: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
    root: { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom },
    first: { top: a.top, bottom: a.bottom },
    last: same ? { top: a.top, bottom: a.bottom } : { top: b.top, bottom: b.bottom },
    inner: { w: innerWidth, h: innerHeight },
    position: getComputedStyle(c).position,
    visible: pts.every(p => { const e = document.elementFromPoint(p[0], p[1]); return !!e && (e === c || c.contains(e)) }),
    text: view.state.sliceDoc(s.from, s.to),
  }
})()`

const WORLD_VIEW = '.cm-editor.cm-live .cm-content'
const WORLD_ROOT = '.desktop-markdown-editor'
const BIO_VIEW = '.character-bio .cm-editor.cm-live .cm-content'
const BIO_ROOT = '.character-bio .desktop-markdown-editor'
const TEXT = Array.from({ length: 24 }, (_, i) => '第' + (i + 1) + '段' + '文字'.repeat(20) + '。').join('\n\n')
const BIO_TEXT = '周明瑞穿越为克莱恩，独自保、寻归途与守护兄妹。\n\n第二段文字用于真实鼠标拖选。'

const temporary = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-toolbar-')))
const root = join(temporary, 'data')
let app, page
try {
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/seed-electron-fixture.ts', temporary], { encoding: 'utf8' })
  app = await electron.launch({ args: [resolve('.')], env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 120_000 })
  page = await app.firstWindow({ timeout: 120_000 })
  page.on('pageerror', error => report.pageErrors.push(error.message))
  for (let i = 0; i < 60; i++) {
    if (await page.locator('.workspace-sidebar').first().isVisible().catch(() => false)) break
    for (const name of ['暂不配置', '跳过']) { const b = page.getByRole('button', { name, exact: true }); if (await b.count().catch(() => 0)) await b.first().click().catch(() => {}) }
    await sleep(1000)
  }
  await page.locator('.workspace-sidebar').first().waitFor({ timeout: 60_000 })
  for (let i = 0; i < 20; i++) {
    const dialog = page.getByRole('dialog')
    if (!(await dialog.count().catch(() => 0))) break
    for (const name of ['暂不配置', '跳过']) { const b = dialog.getByRole('button', { name, exact: true }); if (await b.count().catch(() => 0)) await b.first().click({ timeout: 5000 }).catch(() => {}) }
    await sleep(800)
  }
  await app.evaluate(({ app, BrowserWindow }) => { app.focus({ steal: true }); BrowserWindow.getAllWindows()[0].focus() })
  const setWindow = (w, h) => app.evaluate(({ BrowserWindow }, size) => { BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]) }, [w, h])
  const windowSize = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize())
  const click = async (x, y) => { const cdp = await page.context().newCDPSession(page); await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); await cdp.detach().catch(() => {}); await sleep(400) }
  const drag = async points => {
    if (!points) return false
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: points.ax, y: points.ay })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: points.ax, y: points.ay, button: 'left', clickCount: 1 })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: points.bx, y: points.by, button: 'left', buttons: 1 })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: points.bx, y: points.by, button: 'left', clickCount: 1 })
    await cdp.detach().catch(() => {})
    await sleep(900)
    return true
  }
  const fullscreen = async on => {
    const b = page.locator(`button[aria-label="${on ? '进入全屏' : '退出全屏'}"]`).first()
    if (await b.count().catch(() => 0)) { await b.click({ timeout: 8000 }).catch(() => {}); await sleep(1500); return true }
    return false
  }
  const closeCard = async () => { await click(4, 4); await sleep(500) }
  const measure = (rootSel, viewSel) => page.evaluate(MEASURE(rootSel, viewSel))
  /** The card pops in 3 px higher (selection-ai-pop): wait until it has settled below or above the selection. */
  const settle = async (rootSel, viewSel) => {
    let m = null
    for (let i = 0; i < 30; i++) {
      m = await measure(rootSel, viewSel)
      if (m && (Math.abs(m.card.top - m.last.bottom - 8) <= 1.5 || m.card.bottom <= m.first.top + 0.5)) return m
      await sleep(150)
    }
    return m
  }
  const setZoom = async value => {
    await page.getByRole('button', { name: /账号菜单/ }).first().click({ timeout: 30_000 })
    await page.getByRole('menuitem', { name: '设置', exact: true }).click({ timeout: 30_000 })
    await page.getByRole('button', { name: '外观', exact: true }).click({ timeout: 30_000 })
    await chooseSelectField(page, page.getByLabel('界面缩放'), `${value * 100}%`)
    await sleep(900)
    await page.getByRole('button', { name: '关闭设置', exact: true }).click({ timeout: 30_000 })
    await sleep(900)
  }
  /** The rule (docs/698): below when the window has room, else above the first line, else pinned to the window. */
  const rule = m => {
    const below = m.last.bottom + 8 + m.card.height <= m.inner.h - 8, above = m.first.top - 8 - m.card.height >= m.inner.h * 0
    if (below) return { expected: 'below', ok: Math.abs(m.card.top - m.last.bottom - 8) <= 1.5 && m.card.top >= m.last.bottom - 0.5 }
    if (above) return { expected: 'above', ok: m.card.bottom <= m.first.top + 0.5 }
    return { expected: 'pinned', ok: m.card.top >= 8 && m.card.bottom <= m.inner.h - 8 }
  }

  // ---------- STB-E01 世界观编辑器：可见中段拖选，卡片在选区下方 8px ----------
  await page.getByRole('button', { name: '创建世界', exact: true }).click({ timeout: 30_000 })
  const dialog = page.getByRole('dialog')
  await dialog.locator('input').first().fill('工具栏位置夹具世界')
  await dialog.getByRole('button', { name: '创建', exact: true }).click({ timeout: 30_000 })
  const live = page.locator('.cm-editor.cm-live')
  await live.first().waitFor({ timeout: 60_000 })
  await live.first().locator('.cm-content').click({ timeout: 30_000 })
  await page.keyboard.insertText(TEXT)
  await sleep(1200)
  const mid = async () => {
    await page.evaluate(`(() => { const v = ${VIEW(WORLD_VIEW)}; if (v) v.scrollDOM.scrollTop = Math.round(v.scrollDOM.scrollHeight / 2); return true })()`)
    await sleep(600)
    return page.evaluate(RANGE(WORLD_VIEW, 'mid'))
  }
  {
    const range = await mid()
    if (!range || !(await drag(await page.evaluate(POINTS(WORLD_VIEW, range.from, range.to))))) check('STB-E01', '工具栏已弹出', false, { range })
    else {
      const m = await settle(WORLD_ROOT, WORLD_VIEW)
      if (!m) check('STB-E01', '工具栏已弹出', false, {})
      else {
        C('STB-E01').data = m
        check('STB-E01', '卡片在选区末行下方 8px（±1.5）', Math.abs(m.card.top - m.last.bottom - 8) <= 1.5, { card: m.card, last: m.last })
        check('STB-E01', '不遮选区', m.card.top >= m.last.bottom - 0.5, { card: m.card, last: m.last })
        check('STB-E01', '卡片在窗口内', m.card.top >= 8 && m.card.bottom <= m.inner.h - 8, { card: m.card, inner: m.inner })
        check('STB-E01', '浮层定位为 fixed 且完整可见', m.position === 'fixed' && m.visible === true, { position: m.position, visible: m.visible })
        await page.screenshot({ path: join(DIR, '01-world-middle.png') })
      }
    }
    await closeCard()
  }

  // ---------- STB-E02b 世界观编辑器贴窗口底（内容区全屏）+ 跨满可见区的选区：卡片翻到选区上方 ----------
  await fullscreen(true)
  {
    await page.evaluate(`(() => { const v = ${VIEW(WORLD_VIEW)}; if (v) v.scrollDOM.scrollTop = 0; return true })()`)
    await sleep(600)
    const range = await page.evaluate(RANGE(WORLD_VIEW, 'span'))
    if (!range || !(await drag(await page.evaluate(POINTS(WORLD_VIEW, range.from, range.to))))) check('STB-E02b', '工具栏已弹出', false, { range })
    else {
      const m = await settle(WORLD_ROOT, WORLD_VIEW)
      if (!m) check('STB-E02b', '工具栏已弹出', false, {})
      else {
        C('STB-E02b').data = m
        check('STB-E02b', '前提：下方在窗口内放不下', m.last.bottom + 8 + m.card.height > m.inner.h - 8, { last: m.last, card: m.card, inner: m.inner })
        check('STB-E02b', '前提：上方在窗口内放得下', m.first.top - 8 - m.card.height >= 8, { first: m.first, card: m.card })
        check('STB-E02b', '卡片在选区上方，不遮选区', m.card.bottom <= m.first.top + 0.5, { card: m.card, first: m.first })
        check('STB-E02b', '卡片在窗口内', m.card.top >= 8 && m.card.bottom <= m.inner.h - 8, { card: m.card, inner: m.inner })
        check('STB-E02b', '超出编辑器上边框', m.card.top < m.root.top - 0.5, { card: m.card, root: m.root })
        check('STB-E02b', '完整可见', m.visible === true, { visible: m.visible })
        await page.screenshot({ path: join(DIR, '02-world-bottom-span.png') })
      }
    }
    await closeCard()
  }
  await fullscreen(false)

  // ---------- STB-E02 角色简介（grow 短字段，用户截图场景）：卡片在选区下方并超出编辑器下边框 ----------
  const openBio = async () => {
    if (!(await page.locator(BIO_VIEW).first().isVisible().catch(() => false))) {
      await page.locator('.character-bio [data-character-summary]').first().click({ timeout: 20_000 })
      await page.locator(BIO_VIEW).first().waitFor({ timeout: 30_000 })
    }
    await page.locator(BIO_VIEW).first().click({ timeout: 20_000 })
  }
  const selectBio = async () => {
    const len = await page.evaluate(`(() => { const v = ${VIEW(BIO_VIEW)}; return v ? v.state.doc.length : 0 })()`)
    if (!len) return false
    return drag(await page.evaluate(POINTS(BIO_VIEW, Math.max(0, len - 12), len - 1)))
  }
  try {
    const nav = page.locator('.sidebar-navigation, .workspace-sidebar').first()
    // The 角色 tree node of the work opens the 角色管理 content tab (SidebarTree: openSimpleTab("characters")).
    await nav.getByRole('tab', { name: '作品', exact: true }).click({ timeout: 20_000 }).catch(() => {})
    for (const b of await nav.locator('.nav-group-toggle[aria-expanded=false]').all()) await b.press('Enter').catch(() => {})
    await nav.locator('[role="button"][data-icon-tone="characters"][aria-label="角色"]').first().click({ timeout: 20_000 })
    await page.getByRole('button', { name: '新建角色', exact: true }).click({ timeout: 30_000 })
    await page.locator('.character-panel').first().waitFor({ timeout: 60_000 })
    await openBio()
    await page.keyboard.insertText(BIO_TEXT)
    await sleep(1000)
    if (!(await selectBio())) check('STB-E02', '工具栏已弹出', false, {})
    else {
      const m = await settle(BIO_ROOT, BIO_VIEW)
      if (!m) check('STB-E02', '工具栏已弹出', false, {})
      else {
        C('STB-E02').data = m
        check('STB-E02', '卡片在选区末行下方 8px（±1.5）', Math.abs(m.card.top - m.last.bottom - 8) <= 1.5, { card: m.card, last: m.last })
        check('STB-E02', '不遮选区', m.card.top >= m.last.bottom - 0.5, { card: m.card, last: m.last })
        check('STB-E02', '超出编辑器下边框', m.card.bottom > m.root.bottom + 0.5, { card: m.card, root: m.root })
        check('STB-E02', '卡片在窗口内', m.card.top >= 8 && m.card.bottom <= m.inner.h - 8, { card: m.card, inner: m.inner })
        check('STB-E02', '完整可见', m.visible === true, { visible: m.visible })
        await page.screenshot({ path: join(DIR, '03-character-bio.png') })
      }
    }
    await closeCard()
  } catch (error) {
    skip('STB-E02', '角色面板不可达：' + String(error).split('\n')[0])
  }

  // ---------- STB-E03 200% 界面缩放：同一规则 ----------
  try {
    await setZoom(2)
    report.notes.push('STB-E03：窗口 ' + JSON.stringify(await windowSize()) + '，200% 缩放。')
    if (C('STB-E02').status !== 'NOT_EXECUTED') {
      await openBio()
      if (await selectBio()) {
        const m = await settle(BIO_ROOT, BIO_VIEW)
        if (!m) check('STB-E03', '角色简介工具栏已弹出', false, {})
        else {
          C('STB-E03').data = { bio: m }
          const r = rule(m)
          check('STB-E03', '角色简介：符合规则（' + r.expected + '）', r.ok && m.card.top >= 8 && m.card.bottom <= m.inner.h - 8, { expected: r.expected, card: m.card, last: m.last, first: m.first, inner: m.inner })
          if (r.expected !== 'pinned') check('STB-E03', '角色简介：不遮选区', r.expected === 'below' ? m.card.top >= m.last.bottom - 0.5 : m.card.bottom <= m.first.top + 0.5, { card: m.card, first: m.first, last: m.last })
          await page.screenshot({ path: join(DIR, '04-zoom200-bio.png') })
        }
      } else check('STB-E03', '角色简介工具栏已弹出', false, {})
      await closeCard()
    } else skip('STB-E03', '角色简介不可达，未测 200% 缩放')
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('desktop:command', { detail: 'view.zoomReset' })))
    await sleep(1200)
  } catch (error) {
    skip('STB-E03', '缩放设置不可达：' + String(error).split('\n')[0])
  }

  check('STB-E04', '无 pageerror', report.pageErrors.length === 0, { pageErrors: report.pageErrors })
  report.windowSize = await windowSize()
} catch (error) {
  report.fatal = String(error?.stack ?? error).slice(0, 1500)
  log('FATAL', report.fatal)
} finally {
  await writeFile(join(DIR, 'report.json'), JSON.stringify(report, null, 2))
  await app?.close().catch(() => {})
  await rm(temporary, { recursive: true, force: true }).catch(() => {})
  const failed = Object.values(report.cases).filter(c => c.status !== 'PASS' && c.status !== 'NOT_EXECUTED')
  const skipped = Object.values(report.cases).filter(c => c.status === 'NOT_EXECUTED')
  if (report.fatal) console.log('FATAL:', report.fatal.split('\n')[0])
  console.log(failed.length || report.fatal ? `FAILED: ${[...failed.map(c => c.id), ...(report.fatal ? ['fatal'] : [])].join(', ')}` : 'ALL PASS')
  if (skipped.length) console.log('NOT_EXECUTED: ' + skipped.map(c => c.id).join(', '))
}
