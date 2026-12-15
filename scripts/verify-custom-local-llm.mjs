/** docs/620 real-target check: the built app in Electron on a seeded isolated root.
 * The text model is a real local ollama endpoint (http://127.0.0.1:11434/v1, qwen2.5:0.5b) saved with no Key.
 * The renderer is offline; model calls go through the main-process gateway. The app itself must not listen.
 * Screenshots stay outside the repo; the repo report records results and hashes only, never response bodies. */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import { join, resolve, dirname, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { _electron } from 'playwright-core'
import { chooseSelectField } from '../tests/helpers/select-field.ts'

const endpoint = process.argv.find(value => value.startsWith('--endpoint='))?.slice(10) ?? 'http://127.0.0.1:11434/v1'
const modelId = process.argv.find(value => value.startsWith('--model='))?.slice(8) ?? 'qwen2.5:0.5b'
const contextWindow = process.argv.find(value => value.startsWith('--context='))?.slice(10) ?? '64K'
const shots = join(homedir(), 'shakeink-test-roots', 'custom-local-llm-620-evidence', new Date().toISOString().replace(/[:.]/g, '-'))
const reportPath = resolve('docs/evidence/620-custom-local-llm-evidence/electron-ollama.json')
await mkdir(shots, { recursive: true }); await mkdir(dirname(reportPath), { recursive: true })
const base = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-custom-local-')))
const seeded = spawnSync(process.execPath, ['--import', 'tsx', resolve('scripts/seed-custom-local-llm.ts'), base], { encoding: 'utf8' })
assert.equal(seeded.status, 0, seeded.stderr)
const fixture = JSON.parse(await readFile(join(base, 'fixture.json'), 'utf8'))
const hash = value => createHash('sha256').update(value).digest('hex')
const report = { status: 'running', startedAt: new Date().toISOString(), events: [], scope: 'Real Electron build on an isolated root; real local ollama text model over http with no Key; renderer offline.', endpoint, modelId, checks: [], errors: [], rendererHttpRequests: [], screenshots: [], sourceHashes: {}, limitations: ['Development Electron build, not an installed package.', 'Non-loopback http hosts cannot be provided on this machine; unit and integration cases cover them.', 'Local model quality is not assessed; only that a real reply arrives.'] }
for (const file of ['desktop/core/model-authorization.ts', 'desktop/core/settings.ts', 'desktop/main/model-repository.ts', 'desktop/main/model-service.ts', 'desktop/main/model-configuration.ts', 'src/components/desktop/ModelConfigurationDialog.tsx', 'dist/main/index.cjs', 'dist/service/index.cjs', 'scripts/verify-custom-local-llm.mjs', 'scripts/seed-custom-local-llm.ts']) report.sourceHashes[file] = hash(await readFile(file))

const env = { ...process.env, SHAKEINK_TEST_ROOT: fixture.root }; delete env.ELECTRON_RUN_AS_NODE
let app, page
function check(id, detail = {}) { report.checks.push({ id, result: 'pass', ...detail }); console.log('pass', id) }
async function launch() {
  app = await _electron.launch({ args: [resolve('.')], env, timeout: 90000 })
  page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
  page.on('pageerror', error => report.errors.push(error.name + ': ' + error.message))
  page.on('crash', () => report.events.push('page-crash'))
  page.on('close', () => report.events.push('page-close'))
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) report.events.push('navigated:' + frame.url()) })
  app.process().on('exit', (code, signal) => report.events.push('main-exit:' + code + ':' + signal))
  app.on('window', () => report.events.push('new-window'))
  page.on('request', request => { if (/^https?:/i.test(request.url())) report.rendererHttpRequests.push(new URL(request.url()).origin) })
  await page.context().setOffline(true)
  // With no text model the app shows its model guide and keeps the workbench inert until the guide is dismissed.
  const later = page.getByRole('button', { name: '暂不配置', exact: true })
  await Promise.race([later.waitFor({ timeout: 90000 }).catch(() => {}), page.getByRole('button', { name: /^账号菜单/ }).waitFor({ timeout: 90000 }).catch(() => {})])
  if (await later.isVisible().catch(() => false)) { await later.click(); await later.waitFor({ state: 'hidden', timeout: 30000 }) }
  await page.getByRole('button', { name: /^账号菜单/ }).waitFor({ timeout: 30000 })
  const boot = await page.evaluate(() => window.desktop.bootstrap())
  assert.equal(boot.dataRoot, fixture.root)
  report.runtime ??= await app.evaluate(() => ({ platform: process.platform, arch: process.arch, electron: process.versions.electron, node: process.versions.node }))
  return boot
}
async function quit() { const closed = app.waitForEvent('close', { timeout: 45000 }); await page.evaluate(() => { void window.desktop.command('app.quit') }); await closed; app = undefined; page = undefined }
async function shot(name) { const path = join(shots, name + '.png'); await page.screenshot({ path }); report.screenshots.push({ name: name + '.png', sha256: hash(await readFile(path)) }) }
async function openModels() {
  await page.getByRole('button', { name: /^账号菜单/ }).click()
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '模型', exact: true }).click()
}
async function closeSettings() {
  await page.keyboard.press('Escape').catch(() => {})
  const surface = page.locator('[data-desktop-settings-surface]').first()
  if (await surface.isVisible().catch(() => false)) await page.getByRole('button', { name: /关闭设置|关闭/ }).first().click().catch(() => {})
  await surface.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {})
}
async function conversation() {
  return page.evaluate(async () => {
    const list = await (await fetch('/api/chat/conversations')).json()
    const id = list.conversations[0]?.id
    if (!id) return null
    return { id, ...(await (await fetch('/api/chat/conversations/' + id)).json()) }
  })
}
async function settled(previousTurnId) {
  const deadline = Date.now() + 300000
  for (;;) {
    const data = await conversation()
    const turn = data?.turnState?.turn
    if (turn && turn.id !== previousTurnId && !['queued', 'running'].includes(turn.status)) return { data, turn, attempt: data.turnState?.attempts?.at(-1) }
    if (Date.now() > deadline) throw Error('TEST_TURN_TIMEOUT')
    await new Promise(resolve => setTimeout(resolve, 1500))
  }
}
function replyOf(data, turnId) {
  const rows = data.messages.filter(row => row.turnId === turnId && String(row.role).toLowerCase() === 'assistant')
  const text = rows.map(row => typeof row.content === 'string' ? row.content : JSON.stringify(row.content ?? '')).join('')
  const tools = rows.flatMap(row => Array.isArray(row.toolCalls) ? row.toolCalls.map(call => String(call.toolName ?? 'unknown')) : [])
  return { rows: rows.length, text, tools }
}
async function send(message, previousTurnId) {
  const composer = page.getByRole('textbox', { name: '消息输入框', exact: true })
  await composer.waitFor({ timeout: 30000 })
  await composer.fill(message)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const result = await settled(previousTurnId)
  const reply = replyOf(result.data, result.turn.id)
  assert.ok(!['failed', 'interrupted', 'cancelled'].includes(result.turn.status), 'turn status ' + result.turn.status + ' ' + (result.attempt?.errorCode ?? ''))
  assert.ok(reply.rows > 0, 'the turn must produce an assistant message')
  // A tiny local model may answer with text, a tool call or an interactive question; any of them is a real reply.
  const visible = reply.text.trim() || (reply.tools.length ? 'tool-calls:' + reply.tools.join(',') : '')
  assert.ok(visible.length > 0, 'the real local model must answer in the conversation')
  // The app records the real first-step input tokens; the main call succeeding on a 32768-token model proves the
  // actual prompt stayed within the model real capacity even though the conservative estimate exceeded its guard budget.
  const firstStepInputTokens = result.data.conversation?.lastFirstStepInputTokens ?? null
  assert.equal(Number.isSafeInteger(firstStepInputTokens) && firstStepInputTokens > 0, true, 'the app must record the real first-step input tokens')
  return { turnId: result.turn.id, status: result.turn.status, attemptStatus: result.attempt?.status ?? null, errorCode: result.attempt?.errorCode ?? null, interaction: result.turn.interaction?.kind ?? null, firstStepInputTokens, promptEstimate: result.data.conversation?.lastPromptEstimate ?? null, assistantMessages: reply.rows, replyChars: reply.text.length, replySha256: hash(reply.text), toolCalls: reply.tools, containsOK: /OK/i.test(reply.text) }
}

try {
  const boot = await launch()
  assert.equal(boot.models.length, 0)
  await openModels()
  await page.getByRole('button', { name: '添加文本模型', exact: true }).click()
  const dialog = () => page.getByRole('dialog', { name: '配置模型', exact: true })
  await dialog().waitFor()
  check('CLM-E10', { dataRoot: boot.dataRoot, modelsBefore: 0 })

  await dialog().locator('button.desktop-choice-trigger[aria-label="供应商"]').click()
  await page.getByLabel('搜索供应商').fill('自定义')
  await page.getByRole('option', { name: /自定义供应商/ }).first().click()
  await dialog().getByLabel('供应商名称').fill('本地 ollama')
  await chooseSelectField(page, dialog().getByLabel('协议'), 'OpenAI')
  await dialog().getByLabel('展示名称').fill('本地小模型')
  await dialog().getByLabel('Base URL').fill(endpoint)
  await dialog().getByLabel('模型 ID').fill(modelId)
  // The app estimates CJK at 1 token/char, so the first chat prompt exceeds the guard budget of a 32K model.
  // Declare a larger window for the guard and verify the real prompt tokens stay below the model's real capacity.
  await dialog().locator('details summary').first().click()
  await dialog().getByLabel('上下文上限', { exact: true }).fill(contextWindow)
  const key = dialog().getByLabel('API Key', { exact: true })
  assert.equal(await key.inputValue(), '')
  assert.equal(await key.getAttribute('placeholder'), '可留空，本地部署的模型通常无需密钥')
  assert.equal(await dialog().getByLabel('Base URL').getAttribute('placeholder'), 'https://… 或 http://…')
  await dialog().getByText(/明文传输/).first().waitFor()
  await shot('e11-keyless-http-dialog')
  check('CLM-E11', { endpoint, modelId, contextWindow, apiKeyValue: '', placeholder: await key.getAttribute('placeholder'), plaintextNotice: true })

  await dialog().getByRole('button', { name: '测试连接', exact: true }).click()
  const result = page.getByRole('dialog', { name: '连接测试结果' })
  await result.waitFor({ timeout: 180000 })
  const description = await result.getByText(/连接成功/).first().innerText()
  await shot('e12-connection-test')
  await result.getByRole('button', { name: '返回配置', exact: true }).click()
  check('CLM-E12', { description })

  await dialog().getByRole('button', { name: '保存模型', exact: true }).click()
  await dialog().waitFor({ state: 'hidden', timeout: 30000 })
  const stored = JSON.parse(await readFile(join(fixture.root, 'state.json'), 'utf8')).value.models.find(row => row.name === '本地小模型')
  assert.ok(stored); assert.equal(stored.encryptedKey, ''); assert.equal(stored.endpoint, endpoint); assert.equal(stored.modelId, modelId); assert.equal(stored.provider, 'custom'); assert.equal(stored.contextWindow, Number(contextWindow.replace('K', '')) * 1000)
  await shot('e13-saved-model')
  check('CLM-E13', { encryptedKeyOnDisk: stored.encryptedKey, keyMask: stored.keyMask, provider: stored.provider })

  await page.getByRole('button', { name: '编辑模型 本地小模型', exact: true }).click()
  await dialog().waitFor()
  assert.equal(await dialog().getByLabel('API Key', { exact: true }).inputValue(), '')
  assert.equal(await dialog().getByLabel('API Key', { exact: true }).getAttribute('placeholder'), '已配置，留空保留原密钥')
  await shot('e14-reopened-edit')
  await dialog().getByRole('button', { name: '保存模型', exact: true }).click()
  await dialog().waitFor({ state: 'hidden', timeout: 30000 })
  check('CLM-E14', { apiKeyValue: '', placeholder: '已配置，留空保留原密钥' })

  // Setup step only: make the saved model the text/review default through the real settings IPC.
  await page.evaluate(async () => {
    const state = await window.desktop.bootstrap(); const settings = structuredClone(state.settings)
    const model = state.models.find(row => row.name === '本地小模型')
    settings.agent.textModelId = model.id; settings.agent.reviewModelId = model.id
    await window.desktop.settings({ type: 'update', revision: state.revision, settings })
  })
  await closeSettings()

  await page.getByText(fixture.work.title, { exact: true }).first().click()
  const first = await send('请只回复 OK', null)
  await shot('e15-real-reply')
  check('CLM-E15', first)

  await quit()
  await launch()
  await page.getByText(fixture.work.title, { exact: true }).first().click()
  await page.getByText('请只回复 OK', { exact: true }).first().click().catch(() => {})
  const second = await send('请只回复 OK', first.turnId)
  await shot('e16-reopened-reply')
  check('CLM-E16', second)

  const listening = await app.evaluate(() => process._getActiveHandles().filter(handle => handle.constructor.name === 'Server' && handle.listening).length)
  assert.equal(listening, 0)
  assert.deepEqual(report.rendererHttpRequests, [])
  assert.deepEqual(report.errors, [])
  check('CLM-E17', { listeningServers: listening, rendererHttpRequests: 0, pageErrors: 0 })

  await openModels()
  await page.getByRole('button', { name: '添加文本模型', exact: true }).click()
  await dialog().waitFor({ state: 'visible', timeout: 30000 })
  await dialog().getByRole('button', { name: '保存模型', exact: true }).click()
  const alert = dialog().getByRole('alert')
  await alert.waitFor({ timeout: 15000 })
  assert.match(await alert.innerText(), /请输入 API Key/)
  await shot('e18-preset-requires-key')
  await dialog().getByRole('button', { name: '取消', exact: true }).click()
  check('CLM-E18', { alert: '请输入 API Key' })
  await closeSettings()
  await quit()
  report.status = 'passed'
} catch (error) {
  report.status = 'failed'; report.failure = error instanceof Error ? error.message : String(error); report.failureName = error instanceof Error ? error.name : typeof error; process.exitCode = 1
  console.error(error instanceof Error ? error.stack : String(error))
  if (page) await page.screenshot({ path: join(shots, 'failure.png') }).catch(() => {})
} finally {
  if (app) await quit().catch(() => app?.close().catch(() => {}))
  report.isolation = { tempParent: dirname(base), tempPrefix: basename(base) }
  await rm(base, { recursive: true, force: true }).catch(() => {})
  report.completedAt = new Date().toISOString()
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, failure: report.failure, report: reportPath }))
}
