// Packaged macOS app verification of the four native image paths.
// Launches the packaged executable with an isolated SHAKEINK_TEST_ROOT, zero models,
// and no network access. Only the native picker/clipboard/save dialog endpoints are
// replaced inside the disposable main process for automation.
import { _electron as electron } from 'playwright'
import { expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, readdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const projectRoot = resolve(import.meta.dirname, '..')
const executableArg = process.argv[2]
const evidenceArg = process.argv[3]
if (!executableArg) {
  console.error('Usage: node scripts/verify-image-paths-packaged.mjs <packaged-executable> [evidence-directory]')
  process.exit(2)
}
const executable = resolve(executableArg)
const evidence = evidenceArg
  ? resolve(evidenceArg)
  : join(projectRoot, 'docs/evidence/package-slimming-20261225/native-images')

const startedAt = new Date().toISOString()
const report = {
  scope: 'Packaged macOS Electron app executablePath with isolated SHAKEINK_TEST_ROOT; zero models, no HTTP requests; four image paths (work cover/scene upload, preview copy/save, settings avatar picker, chat composer image paste). Playwright supplies synthetic fixture images; native file picker, clipboard and save-dialog endpoints are replaced in the disposable main process.',
  executable,
  platform: process.platform,
  arch: process.arch,
  startedAt,
  isolatedDataRoot: '<isolated-temp>/data',
  launch: {},
  exit: null,
  paths: [],
  screenshots: [],
  errors: [],
  httpRequests: [],
  passed: false,
}
const errors = report.errors
const httpRequests = report.httpRequests
let current = null
let app, page
let exitedNaturally = false
let temporary = null
let root = null
let saveDir = null

const scrub = value => String(value)
  .replaceAll(temporary ?? '\u0000never-match\u0000', '<isolated-temp>')
  .replaceAll(projectRoot, '<repo>')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

function startPath(id, name) {
  current = { id, name, status: 'running', checks: [], screenshots: [], startedAt: new Date().toISOString() }
  report.paths.push(current)
  return current
}
function check(name, detail) {
  current.checks.push({ name, passed: true, ...(detail === undefined ? {} : { detail }) })
}
function finishPath() {
  current.status = 'passed'
  current.completedAt = new Date().toISOString()
  current = null
}
async function shot(name) {
  const file = join(evidence, current.id + '-' + name + '.png')
  await page.waitForTimeout(250)
  await page.screenshot({ path: file, scale: 'css' })
  report.screenshots.push(file)
  current.screenshots.push(file)
  return file
}
const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))

async function focusWindow() {
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'shakeink://app/') ?? BrowserWindow.getAllWindows()[0]
    if (!win) throw new Error('应用窗口不可用')
    electronApp.focus({ steal: true })
    win.focus()
    win.webContents.focus()
  })
  await page.bringToFront()
  await expect.poll(() => page.evaluate(() => document.hasFocus()), { timeout: 8000 }).toBe(true)
}

const imageReady = async (locator, width, height) =>
  expect.poll(() => locator.evaluate(img => [img.complete, img.naturalWidth, img.naturalHeight]), { timeout: 15000 })
    .toEqual([true, width, height])

const fetchBytes = src => page.evaluate(async url => {
  const response = await fetch(url, { redirect: 'error' })
  if (!response.ok) throw new Error('读取本地图片失败 ' + response.status)
  return Array.from(new Uint8Array(await response.arrayBuffer()))
}, src)

async function ready() {
  const dismiss = page.getByRole('button', { name: '暂不配置', exact: true })
  const account = page.getByRole('button', { name: '账号菜单' })
  await dismiss.or(account).first().waitFor({ timeout: 60000 })
  if (await dismiss.isVisible().catch(() => false)) await dismiss.click()
  await account.waitFor({ timeout: 60000 })
  assert.equal(page.url(), 'shakeink://app/')
}

async function quitNormally() {
  const child = app.process()
  const exitPromise = new Promise(resolvePromise => {
    if (child.exitCode !== null || child.signalCode !== null) resolvePromise({ code: child.exitCode, signal: child.signalCode })
    else child.once('exit', (code, signal) => resolvePromise({ code, signal }))
  })
  const requestedAt = new Date().toISOString()
  await app.evaluate(({ app: electronApp }) => electronApp.quit()).catch(() => {})
  const result = await Promise.race([exitPromise, sleep(45000).then(() => null)])
  if (!result) throw new Error('应用未在 45 秒内通过 app.quit 正常退出')
  return { requested: 'app.quit', requestedAt, exitedAt: new Date().toISOString(), code: result.code, signal: result.signal, forcedTermination: false }
}

async function main() {
  const exeStat = await stat(executable)
  assert.ok(exeStat.isFile(), '打包应用可执行文件不存在: ' + executable)
  temporary = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-packaged-images-')))
  root = join(temporary, 'data')
  saveDir = join(temporary, 'saved')
  await mkdir(saveDir, { recursive: true })
  await mkdir(evidence, { recursive: true })

  const { default: sharp } = await import('sharp')
  const seedOutput = execFileSync(process.execPath, ['--import', 'tsx', join(projectRoot, 'scripts/seed-electron-fixture.ts'), temporary], {
    encoding: 'utf8', cwd: projectRoot,
  })
  const seed = JSON.parse(seedOutput.trim().split('\n').at(-1))

  const files = []
  for (const [index, color] of ['#c4ab85', '#262a30'].entries()) {
    const bytes = await sharp({ create: { width: 40, height: 60, channels: 3, background: color } }).png().toBuffer()
    const path = join(temporary, 'image-' + index + '.png')
    await writeFile(path, bytes)
    files.push({ path, bytes, sha256: sha256(bytes) })
  }

  const launchEnv = { ...process.env, SHAKEINK_TEST_ROOT: root }
  delete launchEnv.ELECTRON_RUN_AS_NODE
  const launchedAt = new Date().toISOString()
  app = await electron.launch({ executablePath: executable, args: [], env: launchEnv, timeout: 90000 })
  const child = app.process()
  const pid = child.pid
  page = await app.firstWindow({ timeout: 90000 })
  page.setDefaultTimeout(20000)
  page.on('pageerror', error => { errors.push(error.message) })
  page.on('request', request => { if (/^https?:/i.test(request.url())) httpRequests.push(request.url().slice(0, 300)) })
  await page.context().route(/^https?:\/\//i, route => route.abort())
  await ready()
  // SLIM-N07: with SHAKEINK_VERIFY_OFFLINE=1 the renderer context is offline
  // for every path below, so local reads and writes must still work.
  if (process.env.SHAKEINK_VERIFY_OFFLINE === '1') { await page.context().setOffline(true); report.offline = true }

  const actual = await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) { win.setSize(1560, 960); win.focus() }
    return {
      packaged: electronApp.isPackaged,
      version: electronApp.getVersion(),
      appPath: electronApp.getAppPath(),
      userData: electronApp.getPath('userData'),
      listeningServers: process._getActiveHandles().filter(handle => handle.constructor?.name === 'Server' && handle.listening).length,
      windows: BrowserWindow.getAllWindows().map(window => ({
        url: window.webContents.getURL(),
        sandbox: window.webContents.getLastWebPreferences().sandbox,
      })),
    }
  })
  assert.equal(actual.packaged, true, '目标不是打包后的应用')
  assert.equal(actual.windows.length, 1)
  assert.equal(actual.windows[0].url, 'shakeink://app/')
  assert.ok(actual.userData.startsWith(temporary + sep), 'userData 未隔离到临时目录: ' + actual.userData)
  report.launch = {
    executable,
    args: [],
    pid,
    launchedAt,
    packaged: actual.packaged,
    version: actual.version,
    appPath: actual.appPath.replace(temporary, '<isolated-temp>'),
    userData: actual.userData.replace(temporary, '<isolated-temp>'),
    windowUrl: actual.windows[0].url,
    windowSandbox: actual.windows[0].sandbox,
    listeningServers: actual.listeningServers,
  }

  const bootstrap = await page.evaluate(async () => {
    const value = await window.desktop.bootstrap()
    return { dataRoot: value.dataRoot, models: value.models?.length ?? 0, platform: value.platform, version: value.version }
  })
  assert.equal(bootstrap.dataRoot, root, 'SHAKEINK_TEST_ROOT 未生效')
  assert.equal(bootstrap.models, 0, '测试会话不应配置任何模型')

  const scene = await page.evaluate(async novelId => {
    const response = await fetch('/api/novels/' + novelId + '/scenes', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '本地图像场景' }),
    })
    if (!response.ok) throw new Error('创建本地图像场景失败 ' + response.status)
    return (await response.json()).scene
  }, seed.novelId)
  assert.ok(scene?.id, '场景夹具创建失败')
  await page.reload()
  await ready()
  await page.getByText('主题', { exact: true }).first().click()

  // Path 1: work cover and scene image upload, byte equality, thumbnail dimensions, history, preview, remove, restore.
  startPath('work-cover-scene-upload', '作品封面与场景图上传')
  try {
    await page.getByTitle('点击打开封面面板', { exact: true }).click()
    await page.locator('.workspace-content input[type=file]').last().setInputFiles(files[0].path)
    const cover = () => page.getByRole('img', { name: '桌面验收夹具封面', exact: true })
    await imageReady(cover(), 40, 60)
    const firstSrc = await cover().getAttribute('src')
    assert.match(firstSrc, /^\/_desktop\/assets\//)
    assert.deepEqual(Buffer.from(await fetchBytes(firstSrc)), files[0].bytes)
    check('作品封面首次上传：地址位于 /_desktop/assets/，自然尺寸 40x60，取回字节与源 PNG 逐字节一致', { src: firstSrc, sha256: files[0].sha256 })

    await page.locator('.workspace-content input[type=file]').last().setInputFiles(files[1].path)
    await expect(cover()).not.toHaveAttribute('src', firstSrc)
    await imageReady(cover(), 40, 60)
    const secondSrc = await cover().getAttribute('src')
    assert.match(secondSrc, /^\/_desktop\/assets\//)
    assert.notEqual(secondSrc, firstSrc)
    assert.deepEqual(Buffer.from(await fetchBytes(secondSrc)), files[1].bytes)
    check('作品封面上传第二张：封面切换到新地址，自然尺寸 40x60，取回字节与第二张 PNG 逐字节一致', { src: secondSrc, sha256: files[1].sha256 })

    await page.getByTitle(/手动上传，点击设为当前/).click()
    await expect(cover()).toHaveAttribute('src', firstSrc)
    await imageReady(cover(), 40, 60)
    check('作品封面重新选择历史版本：封面恢复为第一张地址与 40x60 图像')
    await shot('cover')

    const nav = page.locator('.sidebar-navigation')
    await nav.getByRole('button', { name: '场景', exact: true }).click()
    const sceneWorkspace = page.getByTestId('scene-workspace')
    await expect(sceneWorkspace).toBeVisible()
    await sceneWorkspace.getByRole('treeitem').filter({ hasText: '本地图像场景' }).click()
    await page.getByRole('button', { name: '打开场景外部示意图生成面板', exact: true }).click()
    await page.locator('.scene-image-workspace input[type=file]').setInputFiles(files[0].path)
    const sceneImage = page.getByRole('button', { name: '预览外部示意图原图', exact: true }).getByRole('img')
    await imageReady(sceneImage, 40, 60)
    const sceneUrl = await sceneImage.getAttribute('src')
    assert.ok(sceneUrl.includes(scene.id), '场景图地址未包含场景 ID')
    assert.deepEqual(Buffer.from(await fetchBytes(sceneUrl)), files[0].bytes)
    check('场景外部示意图上传：地址包含场景 ID，取回字节与原图逐字节一致', { src: sceneUrl, sceneId: scene.id })
    await shot('scene-panel')

    await page.getByRole('button', { name: '预览外部示意图原图', exact: true }).click()
    const sceneDialog = page.getByRole('dialog', { name: /外部示意图原图/ })
    await expect(sceneDialog).toBeVisible()
    const dialogImage = sceneDialog.getByRole('img')
    await imageReady(dialogImage, 40, 60)
    assert.equal(await dialogImage.getAttribute('src'), sceneUrl)
    check('场景图预览弹窗：弹窗图像自然尺寸 40x60，src 与场景面板一致')
    await shot('scene-preview')
    await page.keyboard.press('Escape')
    await expect(sceneDialog).toHaveCount(0)

    await page.getByRole('button', { name: '移除当前图', exact: true }).click()
    await expect(sceneImage).toHaveCount(0)
    await page.getByRole('button', { name: '设为当前', exact: true }).click()
    await imageReady(sceneImage, 40, 60)
    assert.equal(await sceneImage.getAttribute('src'), sceneUrl)
    check('场景图移除与恢复：移除当前图后图像消失，设为当前后从历史恢复原图')

    const workAssets = await readdir(join(temporary, 'work', 'assets'))
    assert.equal(workAssets.length, 3, '作品资源应有 3 个版本（两张封面 + 一张场景图）')
    check('作品资源落盘：works/assets 保留 3 个版本文件', { count: workAssets.length })
    finishPath()
  } catch (error) {
    current.status = 'failed'; current.error = scrub(error?.message ?? error); current.completedAt = new Date().toISOString()
    throw error
  }

  // Isolate native clipboard + save dialog inside the disposable main process for paths 2 and 4.
  await app.evaluate(({ clipboard, ClipboardItem, dialog, nativeImage, BrowserWindow }, targets) => {
    globalThis.previewCopies = []
    const memory = globalThis.previewClipboard = { items: [], text: '', reads: 0, imageReads: 0 }
    const copy = async ([item]) => {
      const blob = await item.getType('image/png')
      const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
      const png = new Blob([image.toPNG()], { type: 'image/png' })
      memory.items = [new ClipboardItem({ 'image/png': png })]
      memory.text = ''
      globalThis.previewCopies.push({ mime: blob.type, ...image.getSize() })
    }
    const replacements = {
      write: copy,
      read: async () => {
        memory.reads++
        if (memory.items.some(item => item.types.includes('image/png'))) memory.imageReads++
        return memory.items
      },
      has: async type => memory.items.some(item => item.types.includes(type)),
      readText: async () => memory.text,
      writeText: async text => { memory.items = [new ClipboardItem({ 'text/plain': text })]; memory.text = text },
    }
    const save = async (_win, options) => {
      globalThis.previewSaveCalls = (globalThis.previewSaveCalls ?? [])
      globalThis.previewSaveCalls.push({ title: options?.title, defaultPath: options?.defaultPath })
      if (options?.title !== '图片另存为') return { canceled: true }
      return { canceled: false, filePath: targets.saved }
    }
    Object.assign(clipboard, replacements)
    dialog.showSaveDialog = save
    if (Object.entries(replacements).some(([key, method]) => clipboard[key] !== method) || dialog.showSaveDialog !== save)
      throw new Error('未能隔离系统剪贴板和另存对话框')
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'shakeink://app/')
    if (!win) throw new Error('未找到应用窗口')
    win.setSize(1560, 960)
    win.focus()
  }, { saved: join(saveDir, 'scene-saved.png') })

  // Path 2: preview dialog copy and save-as from the real scene preview dialog.
  startPath('image-preview-copy-save', '图片预览弹窗的复制与另存')
  try {
    await focusWindow()
    await page.getByRole('button', { name: '预览外部示意图原图', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: /外部示意图原图/ })
    await expect(dialog).toBeVisible()
    await imageReady(dialog.getByRole('img'), 40, 60)
    const menu = page.getByRole('menu')
    const choose = async text => {
      await focusWindow()
      await dialog.getByRole('button', { name: '图片菜单' }).click()
      await expect(menu).toBeVisible()
      const item = menu.getByRole('menuitem').filter({ hasText: text })
      await expect(item).toBeEnabled()
      await item.click()
      await expect(menu).toBeHidden()
    }

    const copiesBefore = await app.evaluate(() => globalThis.previewCopies.length)
    await choose('复制图片')
    await expect(dialog.locator('.viewer-feedback')).toHaveText('图片已复制')
    await expect.poll(() => app.evaluate(() => globalThis.previewCopies.length)).toBe(copiesBefore + 1)
    const copied = await app.evaluate(() => globalThis.previewCopies.at(-1))
    assert.deepEqual(copied, { mime: 'image/png', width: 40, height: 60 })
    check('预览弹窗复制：菜单“复制图片”完成后显示“图片已复制”，剪贴板写入 40x60 image/png', copied)
    await shot('copy-feedback')

    const savedPath = join(saveDir, 'scene-saved.png')
    await choose('另存为')
    await expect(dialog.locator('.viewer-feedback')).toHaveText('图片已保存')
    await expect.poll(async () => {
      try { return (await readFile(savedPath)).equals(files[0].bytes) } catch { return false }
    }, { timeout: 10000 }).toBe(true)
    const savedBytes = await readFile(savedPath)
    assert.equal(sha256(savedBytes), files[0].sha256)
    const saveCalls = await app.evaluate(() => globalThis.previewSaveCalls ?? [])
    assert.ok(saveCalls.some(call => call.title === '图片另存为'), '未调用“图片另存为”原生保存框')
    check('预览弹窗另存为：菜单“另存为”完成后显示“图片已保存”，落盘文件与上传原图逐字节一致', { bytes: savedBytes.length, sha256: files[0].sha256, saveCalls })
    await shot('save-feedback')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    finishPath()
  } catch (error) {
    current.status = 'failed'; current.error = scrub(error?.message ?? error); current.completedAt = new Date().toISOString()
    throw error
  }

  // Path 3: settings avatar picker through the real desktop:avatar-choose IPC.
  startPath('settings-avatar', '设置页头像')
  try {
    await app.evaluate(({ dialog }, avatarPath) => {
      const original = dialog.showOpenDialog
      globalThis.__verifyAvatarDialog = { original, calls: [] }
      const replacement = async (...args) => {
        const options = args.at(-1)
        globalThis.__verifyAvatarDialog.calls.push({
          title: options?.title,
          properties: options?.properties,
          filters: options?.filters,
        })
        return { canceled: false, filePaths: [avatarPath] }
      }
      dialog.showOpenDialog = replacement
      if (dialog.showOpenDialog !== replacement) throw new Error('未能临时替换 dialog.showOpenDialog')
    }, files[0].path)
    try {
      const result = await page.evaluate(async () => {
        const sessionId = crypto.randomUUID()
        const draft = await window.desktop.chooseAvatar(sessionId, null)
        return { sessionId, draft }
      })
      const { sessionId, draft } = result
      assert.match(sessionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
      assert.ok(draft, 'window.desktop.chooseAvatar 返回空')
      assert.match(draft.draftId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
      assert.ok(draft.previewDataUrl.startsWith('data:image/png;base64,'), 'previewDataUrl 不是 PNG data URL')
      const normalized = Buffer.from(draft.previewDataUrl.slice('data:image/png;base64,'.length), 'base64')
      assert.equal(draft.width, 40)
      assert.equal(draft.height, 60)
      assert.equal(draft.bytes, normalized.length)
      assert.deepEqual(normalized.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      const metadata = await sharp(normalized).metadata()
      assert.equal(metadata.format, 'png')
      assert.equal(metadata.width, 40)
      assert.equal(metadata.height, 60)
      const calls = await app.evaluate(() => globalThis.__verifyAvatarDialog.calls)
      assert.equal(calls.at(-1)?.title, '选择头像')
      assert.ok(calls.at(-1)?.properties?.includes('openFile'), '头像选择框缺少 openFile')
      check('设置页头像选择：desktop:avatar-choose（sessionId=crypto.randomUUID()）返回草稿含 draftId、data:image/png;base64, 预览，宽高 40x60，字节数与解码 PNG 一致', {
        sessionId, draftId: draft.draftId, width: draft.width, height: draft.height, bytes: draft.bytes,
        previewSha256: sha256(normalized), pickerCall: calls.at(-1),
      })
    } finally {
      const restored = await app.evaluate(({ dialog }) => {
        const state = globalThis.__verifyAvatarDialog
        if (!state) return false
        dialog.showOpenDialog = state.original
        return dialog.showOpenDialog === state.original
      })
      assert.equal(restored, true, 'dialog.showOpenDialog 未恢复为原函数')
      report.avatarPickerRestored = true
    }
    check('头像选择框隔离清理：dialog.showOpenDialog 已恢复为原函数')
    finishPath()
  } catch (error) {
    current.status = 'failed'; current.error = scrub(error?.message ?? error); current.completedAt = new Date().toISOString()
    throw error
  }

  // Path 4: chat composer image paste, attachment preview and /_desktop/chat-images/ path.
  startPath('chat-composer-paste', '对话输入框粘贴图片附件')
  try {
    await page.evaluate(() => {
      window.previewSends = 0
      const fetchLocal = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href)
        if (url.pathname === '/api/chat' && (init?.method ?? input.method) === 'POST') {
          window.previewSends++
          return Promise.reject(new Error('图片粘贴不应发送对话'))
        }
        return fetchLocal(input, init)
      }
      window.addEventListener('keydown', event => {
        if ((event.metaKey || event.ctrlKey) && /^[cv]$/i.test(event.key) && !event.defaultPrevented) {
          event.preventDefault()
          throw new Error('未通过应用的复制粘贴快捷键')
        }
      })
    })
    await app.evaluate(({ ClipboardItem }, png) => {
      const memory = globalThis.previewClipboard
      memory.text = ''
      memory.items = [new ClipboardItem({ 'image/png': new Blob([Buffer.from(png, 'base64')], { type: 'image/png' }) })]
    }, files[1].bytes.toString('base64'))

    const editor = page.getByTestId('composer-editor')
    const attachments = page.getByTestId('composer-images')
    const photos = attachments.getByRole('img')
    await expect(editor).toBeEditable()
    await expect(photos).toHaveCount(0)
    const draft = '比较这些图片的构图和色彩。'
    await editor.fill(draft)
    await expect(editor).toHaveText(draft)

    await focusWindow()
    await editor.focus()
    await expect(editor).toBeFocused()
    const readsBefore = await app.evaluate(() => globalThis.previewClipboard.imageReads)
    await page.keyboard.press('ControlOrMeta+v')
    await expect.poll(() => app.evaluate(() => globalThis.previewClipboard.imageReads)).toBe(readsBefore + 1)
    await expect(photos).toHaveCount(1)
    await expect(page.getByTestId('chat-image-importing')).toBeHidden()
    await expect(editor).toHaveText(draft)
    const src = await photos.first().evaluate(async image => { await image.decode(); return image.getAttribute('src') })
    assert.match(src, /^\/_desktop\/chat-images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|jpeg|webp|gif)$/i)
    const attachmentVisible = await attachments.isVisible()
    assert.equal(attachmentVisible, true)
    check('对话输入框粘贴图片：附件栏出现 1 张图片，输入文字保留，路径为 /_desktop/chat-images/<uuid>.<ext>', { src })
    await shot('chat-paste')

    await attachments.getByRole('button', { name: '预览粘贴的图片' }).click()
    const previewDialog = page.getByRole('dialog', { name: '粘贴的图片' })
    await expect(previewDialog).toBeVisible()
    const previewImage = previewDialog.getByRole('img')
    await imageReady(previewImage, 40, 60)
    assert.equal(await previewImage.getAttribute('src'), src)
    check('粘贴图片预览：点击附件预览弹窗打开，图像 src 与附件一致且自然尺寸 40x60')
    await shot('chat-preview')
    await page.keyboard.press('Escape')
    await expect(previewDialog).toHaveCount(0)

    assert.equal(await page.evaluate(() => window.previewSends), 0, '粘贴图片触发了对话发送')
    await expect(page.getByTestId('message-images')).toHaveCount(0)
    assert.equal(await page.evaluate(async () => (await window.desktop.bootstrap()).models.length), 0)
    check('零模型约束：粘贴后未发送对话（/api/chat 请求 0 次），消息区无已发送图片，模型仍为 0')
    finishPath()
  } catch (error) {
    current.status = 'failed'; current.error = scrub(error?.message ?? error); current.completedAt = new Date().toISOString()
    throw error
  }

  assert.deepEqual(errors, [], '页面错误列表应为空')
  assert.deepEqual(httpRequests, [], '不应发出任何 HTTP(S) 请求')
  const exitInfo = await quitNormally()
  report.exit = exitInfo
  exitedNaturally = true
  await Promise.race([app.close().catch(() => {}), sleep(5000)])
  app = null
  assert.equal(exitInfo.code, 0, '应用退出码应为 0，实际为 ' + exitInfo.code)
  assert.equal(exitInfo.signal, null, '应用应正常退出而不是被信号终止')
  report.completedAt = new Date().toISOString()
  report.passed = true
  await writeFile(join(evidence, 'verify-image-paths-packaged.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({
    passed: true,
    executable,
    paths: report.paths.map(row => ({ id: row.id, status: row.status, checks: row.checks.length, screenshots: row.screenshots.length })),
    pageErrors: errors.length,
    httpRequests: httpRequests.length,
    exit: exitInfo,
    evidence: join(evidence, 'verify-image-paths-packaged.json'),
  }))
}

try {
  await main()
} catch (error) {
  const reason = scrub(error?.stack ?? error)
  if (current && current.status === 'running') {
    current.status = 'failed'; current.error = scrub(error?.message ?? error); current.completedAt = new Date().toISOString()
  }
  report.passed = false
  report.error = reason
  report.completedAt = new Date().toISOString()
  if (app && !exitedNaturally) {
    report.exit = { requested: 'failure cleanup (forced)', forcedTermination: true, pid: app.process()?.pid ?? null }
  }
  try {
    if (page && !page.isClosed()) {
      const failureShot = join(evidence, 'verify-image-paths-packaged-failure.png')
      await page.screenshot({ path: failureShot, scale: 'css' })
      report.screenshots.push(failureShot)
    }
  } catch {}
  await writeFile(join(evidence, 'verify-image-paths-packaged-failure.json'), JSON.stringify(report, null, 2) + '\n').catch(() => {})
  console.error('Packaged image paths verification failed:')
  console.error(reason)
  if (temporary) console.error('Retained isolated fixture:', temporary)
  process.exitCode = 1
} finally {
  if (app && !exitedNaturally) {
    const timer = setTimeout(() => app?.process().kill('SIGKILL'), 8000)
    try {
      await app.evaluate(({ BrowserWindow }) => {
        for (const window of BrowserWindow.getAllWindows()) window.destroy()
      }).catch(() => {})
      await app.close().catch(() => {})
    } finally {
      clearTimeout(timer)
    }
  }
  if (report.passed && temporary) {
    await rm(temporary, { recursive: true, force: true })
    await rm(root + '-bootstrap', { recursive: true, force: true }).catch(() => {})
  }
}
