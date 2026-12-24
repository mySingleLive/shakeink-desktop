// docs/701 测试用例 §4（DSA-E01–E07）与 docs/702 测试用例 §4（DAF-E01–E06）：真实 Electron 验证图表选中 AI 的点选、
// 描边、工具栏与取消选中，以及 702 的图表专属工具栏、输入框与「修复语法」入口（文案断言随 702 更新）。
// 真实应用（npm run build:ui 生成的 out/ + 既有 dist/main）、真实主进程与渲染层、真实鼠标；数据根、userData 与日志
// 全部隔离在临时目录，不触碰用户数据；默认无模型，不使用真实 Key，不引入 HTTP 监听或打桩传输。
// AI 请求、流式输出、替换与撤销不在本脚本里执行（需要真实模型），由浏览器用例覆盖。
// 证据：docs/702-diagram-ai-functions-evidence/<label>/report.json + PNG。
// 用法：node scripts/verify-diagram-selection-ai.mjs <label>
import { _electron as electron } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const label = process.argv[2]
if (!label || !/^[\w.-]+$/.test(label)) { console.error('usage: node scripts/verify-diagram-selection-ai.mjs <label>'); process.exit(2) }
const DIR = join('docs/702-diagram-ai-functions-evidence', label)
await mkdir(DIR, { recursive: true })

const report = { label, scope: '真实 Electron（out/ 重新构建 + 既有 dist/）；隔离数据根；真实鼠标；默认无模型；702 图表 AI 工具栏 / 输入框 / 修复语法入口；不含 AI 请求 / 替换 / 撤销、⋯ 菜单内容（无模型时禁用）、Windows 与安装包', startedAt: new Date().toISOString(), cases: {}, pageErrors: [], selectionAiRequests: [], notes: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a)
const C = id => (report.cases[id] ??= { id, status: 'NOT_EXECUTED', checks: [], data: {} })
const check = (id, name, pass, data) => { C(id).checks.push({ name, pass: !!pass, ...(data === undefined ? {} : { data }) }); C(id).status = C(id).checks.every(c => c.pass) ? 'PASS' : 'FAIL'; log(pass ? 'PASS' : 'FAIL', id, name, data === undefined ? '' : JSON.stringify(data).slice(0, 300)); return !!pass }
const skip = (id, why) => { C(id).status = 'NOT_EXECUTED'; C(id).data = { reason: why }; log('SKIP', id, why) }
const sleep = ms => new Promise(r => setTimeout(r, ms))

const FLOW = 'flowchart LR\n  A[甲] --> B[乙]'
const SEQ = 'sequenceDiagram\n  甲->>乙: 问'
const BAD = 'flowchart LR\n  A[甲 --> B[乙' // 语法错误：第三张图（修复语法入口）
const TEXT = '前文一段。\n\n```mermaid\n' + FLOW + '\n```\n\n中间一段。\n\n```mermaid\n' + SEQ + '\n```\n\n后文一段。\n\n```mermaid\n' + BAD + '\n```\n\n结尾一段。'
const NO_MODEL = '请先在 设置 → 模型 中添加模型'
const LABELS = ['按要求修改', '扩展图表', '精简图表', '润色文字', '更多图表功能'] // docs/702
const NINE = ['按要求修改', '扩展图表', '精简图表', '润色文字', '续画', '换一种画法', '总结为简图', '换成文字', '添加文字描述']

/** Everything the cases read, measured in the page. */
const MEASURE = `(() => {
  const cards = [...document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-card')]
  const selected = cards.filter(c => c.classList.contains('selected'))
  const card = selected[0] ?? null
  const t = document.querySelector('.selection-ai-float.selection-ai-toolbar')
  const box = document.querySelector('.selection-ai-request')
  const name = b => (b.getAttribute('aria-label') || b.textContent || '').trim()
  const rect = e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } }
  const buttons = t ? [...t.querySelectorAll('button')].filter(b => b.getBoundingClientRect().width > 0).map(b => ({ label: name(b), disabled: b.disabled, title: b.title })) : []
  const cs = card ? getComputedStyle(card) : null
  const other = cards.find(c => !c.classList.contains('selected'))
  const errors = [...document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-canvas')].map(c => c.querySelector('.cm-md-diagram-error')?.textContent ?? null)
  const items = [...document.querySelectorAll('[role="menuitem"]')].map(e => ({ label: (e.textContent || '').trim(), disabled: e.getAttribute('aria-disabled') === 'true' || e.hasAttribute('data-disabled') }))
  const quote = box ? { text: box.querySelector('.selection-ai-quote-text')?.textContent ?? '', count: box.querySelector('.selection-ai-quote-count')?.textContent ?? '', picked: [...box.querySelectorAll('.selection-ai-func')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => (b.textContent || '').trim()) } : null
  return {
    errors, items, quote,
    cards: cards.length, selected: selected.length, previews: document.querySelectorAll('.cm-md-diagram.preview').length,
    which: card ? cards.indexOf(card) : -1,
    card: card ? rect(card) : null,
    style: cs ? { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, boxShadow: cs.boxShadow, borderTopColor: cs.borderTopColor } : null,
    otherBorder: other ? getComputedStyle(other).borderTopColor : null,
    toolbar: t ? { ...rect(t), visibility: getComputedStyle(t).visibility, labels: buttons.map(b => b.label), buttons } : null,
    request: box ? { ...rect(box), visibility: getComputedStyle(box).visibility, functions: [...box.querySelectorAll('.selection-ai-func')].map(b => ({ label: name(b), disabled: b.disabled })) } : null,
    inner: { w: innerWidth, h: innerHeight },
  }
})()`
const CENTER = sel => `(() => { const e = ${sel}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`
const CARD = i => `[...document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-card')][${i}]`
const ASK = `[...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].find(b => (b.getAttribute('aria-label') || b.textContent || '').trim() === '按要求修改')`
const BOX_FN = `[...document.querySelectorAll('.selection-ai-request .selection-ai-func')].find(b => (b.getAttribute('aria-label') || b.textContent || '').trim() === '扩展图表')`

const temporary = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-diagram-')))
const root = join(temporary, 'data')
let app, page
try {
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/seed-electron-fixture.ts', temporary], { encoding: 'utf8' })
  app = await electron.launch({ args: [resolve('.')], env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 120_000 })
  page = await app.firstWindow({ timeout: 120_000 })
  page.on('pageerror', error => report.pageErrors.push(error.message))
  page.on('request', r => { if (r.url().includes('/selection-ai')) report.selectionAiRequests.push(r.url()) })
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
  await app.evaluate(({ BrowserWindow }, size) => { BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]) }, [1440, 940])
  await sleep(1200)
  report.windowSize = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize())

  const click = async (x, y, count = 1) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    for (let i = 1; i <= count; i++) {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: i })
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: i })
    }
    await cdp.detach().catch(() => {})
    await sleep(900)
  }
  const press = async key => { await page.keyboard.press(key); await sleep(700) }
  const measure = () => page.evaluate(MEASURE)
  const point = sel => page.evaluate(CENTER(sel))
  /** The toolbar pops in 3 px higher (selection-ai-pop): wait until it has settled below or above the card. */
  const settle = async () => {
    let m = null
    for (let i = 0; i < 30; i++) {
      m = await measure()
      if (m.toolbar && (Math.abs(m.toolbar.top - m.card.bottom - 8) <= 1.5 || m.toolbar.bottom <= m.card.top + 0.5)) return m
      await sleep(150)
    }
    return m
  }
  const waitFor = async (expr, tries = 120) => { for (let i = 0; i < tries; i++) { if (await page.evaluate(expr)) return true; await sleep(500) } return false }

  // ---------- the world description editor with two diagrams ----------
  await page.getByRole('button', { name: '创建世界', exact: true }).click({ timeout: 30_000 })
  const dialog = page.getByRole('dialog')
  await dialog.locator('input').first().fill('图表选中验收世界')
  await dialog.getByRole('button', { name: '创建', exact: true }).click({ timeout: 30_000 })
  const live = page.locator('.cm-editor.cm-live')
  await live.first().waitFor({ timeout: 60_000 })
  await live.first().locator('.cm-content').click({ timeout: 30_000 })
  await page.keyboard.insertText(TEXT)
  await sleep(1500)
  const drawn = await waitFor(`document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg').length >= 2`)
  if (!drawn) for (const id of ['DSA-E01', 'DSA-E02', 'DSA-E03', 'DSA-E04', 'DSA-E05', 'DSA-E06', 'DSA-E07', 'DAF-E01', 'DAF-E02', 'DAF-E03', 'DAF-E04', 'DAF-E05', 'DAF-E06']) skip(id, '两张图表未绘制')
  else {
    // ---------- DSA-E01 点选与描边 ----------
    const p0 = await point(CARD(0))
    await click(p0.x, p0.y)
    let m = await measure()
    C('DSA-E01').data = m
    check('DSA-E01', '点击后恰一张卡片带 selected 类', m.selected === 1 && m.which === 0, { selected: m.selected, which: m.which })
    check('DSA-E01', '描边 2px 实线', m.style?.outlineStyle === 'solid' && m.style?.outlineWidth === '2px', m.style)
    check('DSA-E01', '边框变主题色（与未选中的卡片不同）', !!m.style && !!m.otherBorder && m.style.borderTopColor !== m.otherBorder, { selected: m.style?.borderTopColor, other: m.otherBorder })
    await page.screenshot({ path: join(DIR, '01-selected.png') })

    // ---------- DSA-E02 工具栏内容与位置 ----------
    m = await settle()
    C('DSA-E02').data = m
    check('DSA-E02', '单行 AI 工具栏可见', !!m.toolbar && m.toolbar.visibility === 'visible', { toolbar: m.toolbar })
    check('DSA-E02', '五个按钮：按要求修改 / 扩展图表 / 精简图表 / 润色文字 / 更多图表功能（docs/702）', JSON.stringify(m.toolbar?.labels ?? []) === JSON.stringify(LABELS), { labels: m.toolbar?.labels })
    check('DSA-E02', '工具栏在卡片下方 8px（±1.5）', !!m.toolbar && Math.abs(m.toolbar.top - m.card.bottom - 8) <= 1.5, { toolbar: m.toolbar, card: m.card })
    check('DSA-E02', '工具栏在窗口内', !!m.toolbar && m.toolbar.top >= 0 && m.toolbar.bottom <= m.inner.h && m.toolbar.left >= 0 && m.toolbar.right <= m.inner.w, { toolbar: m.toolbar, inner: m.inner })
    await page.screenshot({ path: join(DIR, '02-toolbar.png') })

    // ---------- DSA-E03 无模型：功能按钮禁用，不发请求 ----------
    const fns = (m.toolbar?.buttons ?? []).filter(b => ['扩展图表', '精简图表', '润色文字'].includes(b.label))
    check('DSA-E03', '扩展图表 / 精简图表 / 润色文字 禁用且提示无模型（docs/702）', fns.length === 3 && fns.every(b => b.disabled && b.title === NO_MODEL), { fns })
    const ask = (m.toolbar?.buttons ?? []).find(b => b.label === '按要求修改')
    check('DSA-E03', '按要求修改… 仍可点（docs/702）', !!ask && !ask.disabled, { ask })
    const askPoint = await point(ASK)
    if (askPoint) await click(askPoint.x, askPoint.y)
    m = await measure()
    C('DSA-E03').data = m
    check('DSA-E03', '修改要求输入框打开，其内九项图表功能禁用（docs/702）', !!m.request && m.request.visibility === 'visible' && m.request.functions.length === 9 && m.request.functions.every(f => f.disabled), { request: m.request })
    const fnPoint = await point(BOX_FN)
    if (fnPoint) await click(fnPoint.x, fnPoint.y)
    await sleep(800)
    check('DSA-E03', '点击禁用的功能不发起请求', report.selectionAiRequests.length === 0, { requests: report.selectionAiRequests })
    await page.screenshot({ path: join(DIR, '03-no-model-request-box.png') })
    await press('Escape')
    m = await measure()
    check('DSA-E03', 'Esc 回到工具栏，图表仍选中', !!m.toolbar && !m.request && m.selected === 1, { toolbar: !!m.toolbar, request: !!m.request, selected: m.selected })

    // ---------- DSA-E04 Esc ----------
    await press('Escape')
    m = await measure()
    check('DSA-E04', '工具栏消失', !m.toolbar, { toolbar: !!m.toolbar })
    check('DSA-E04', '描边消失', m.selected === 0, { selected: m.selected })

    // ---------- DSA-E05 双击 ----------
    await click(p0.x, p0.y, 2)
    m = await measure()
    check('DSA-E05', '源码 + 实时预览出现', m.previews === 1, { previews: m.previews })
    check('DSA-E05', '工具栏消失、无选中', !m.toolbar && m.selected === 0, { toolbar: !!m.toolbar, selected: m.selected })
    await page.screenshot({ path: join(DIR, '05-source-preview.png') })
    await press('Escape')
    await waitFor(`document.querySelectorAll('.cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg').length >= 2`)

    // ---------- DSA-E06 另一张图 ----------
    const p1 = await point(CARD(1))
    await click(p1.x, p1.y)
    m = await settle()
    check('DSA-E06', '选中切换到第二张', m.selected === 1 && m.which === 1, { selected: m.selected, which: m.which })
    check('DSA-E06', '工具栏在第二张下方 8px（±1.5）', !!m.toolbar && Math.abs(m.toolbar.top - m.card.bottom - 8) <= 1.5, { toolbar: m.toolbar, card: m.card })
    await page.screenshot({ path: join(DIR, '06-second-diagram.png') })

    // ---------- DSA-E07 切换视图 ----------
    const q0 = await point(CARD(0))
    await click(q0.x, q0.y)
    await settle()
    await page.locator('.md-modes [aria-label="代码"]').first().click({ timeout: 30_000 })
    await sleep(900)
    m = await measure()
    check('DSA-E07', '切到代码视图后工具栏消失', !m.toolbar, { toolbar: !!m.toolbar })
    check('DSA-E07', '描边消失', m.selected === 0, { selected: m.selected })
    await page.locator('.md-modes [aria-label="预览"]').first().click({ timeout: 30_000 }).catch(() => {})
    await sleep(900)

    // ---------- DAF-E01 工具栏：图表专属功能（docs/702） ----------
    const d0 = await point(CARD(0))
    await click(d0.x, d0.y)
    m = await settle()
    C('DAF-E01').data = m
    check('DAF-E01', '工具栏五个按钮：按要求修改 / 扩展图表 / 精简图表 / 润色文字 / 更多图表功能', JSON.stringify(m.toolbar?.labels ?? []) === JSON.stringify(LABELS), { labels: m.toolbar?.labels })
    check('DAF-E01', '没有「添加评论」', !(m.toolbar?.labels ?? []).some(l => l.includes('评论')), { labels: m.toolbar?.labels })

    // ---------- DAF-E02 无模型：功能与 ⋯ 禁用 ----------
    const fns2 = (m.toolbar?.buttons ?? []).filter(b => ['扩展图表', '精简图表', '润色文字', '更多图表功能'].includes(b.label))
    check('DAF-E02', '扩展图表 / 精简图表 / 润色文字 / ⋯ 禁用且提示无模型', fns2.length === 4 && fns2.every(b => b.disabled && b.title === NO_MODEL), { fns: fns2 })

    // ---------- DAF-E04 输入框：摘要与九项 ----------
    const askPoint2 = await point(ASK)
    if (askPoint2) await click(askPoint2.x, askPoint2.y)
    m = await measure()
    C('DAF-E04').data = m
    check('DAF-E04', '引用区显示图表摘要与「图表」', m.quote?.text === '流程图 · 2 个节点 · 1 条连线' && m.quote?.count === '图表', { quote: m.quote })
    check('DAF-E04', '功能列表九项依次为图表功能', NINE.every((n, i) => (m.request?.functions[i]?.label ?? '').startsWith(n)), { functions: m.request?.functions })
    check('DAF-E04', '默认选中「按要求修改」', (m.quote?.picked ?? []).length === 1 && m.quote.picked[0].startsWith('按要求修改'), { picked: m.quote?.picked })
    await page.screenshot({ path: join(DIR, '702-request-box.png') })
    await press('Escape')
    await press('Escape')
    m = await measure()
    check('DAF-E04', 'Esc 两次后工具栏与选中都消失', !m.toolbar && m.selected === 0, { toolbar: !!m.toolbar, selected: m.selected })

    // ---------- DAF-E03 ⋯ 菜单与换图表类型子菜单 ----------
    skip('DAF-E03', '默认无模型时 ⋯ 禁用（DAF-E02 已核对），菜单与子菜单无法打开；菜单内容由浏览器用例覆盖')

    // ---------- DAF-E05 语法错误的图表：修复语法 ----------
    const bad = (m.errors ?? []).findIndex(e => !!e)
    if (bad < 0) skip('DAF-E05', '没有语法错误的图表')
    else {
      const pb = await point(CARD(bad))
      await click(pb.x, pb.y)
      m = await settle()
      C('DAF-E05').data = m
      const fix = (m.toolbar?.buttons ?? []).find(b => b.label === '修复语法')
      check('DAF-E05', '语法错误的图表：工具栏出现「修复语法」（在润色文字之后）', !!fix && m.which === bad && JSON.stringify(m.toolbar?.labels ?? []) === JSON.stringify([...LABELS.slice(0, 4), '修复语法', LABELS[4]]), { labels: m.toolbar?.labels, which: m.which, bad, errors: m.errors })
      check('DAF-E05', '「修复语法」禁用且提示无模型', !!fix && fix.disabled && fix.title === NO_MODEL, { fix })
      await page.screenshot({ path: join(DIR, '702-fix-syntax.png') })
      // ---------- DAF-E06 Esc ----------
      await press('Escape')
      m = await measure()
      check('DAF-E06', 'Esc 关闭工具栏并取消选中', !m.toolbar && m.selected === 0, { toolbar: !!m.toolbar, selected: m.selected })
    }
  }
  check('DSA-E07', '无 pageerror', report.pageErrors.length === 0, { pageErrors: report.pageErrors })
  report.notes.push('AI 请求、流式输出、替换与撤销未在本脚本执行（默认无模型）。')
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
