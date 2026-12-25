// Cross-platform packaged PDF worker verifier using a pdf-lib generated 2-page PDF.
// Copies appRoot to an isolated temp directory before negative mutations so the
// real package bytes are never modified. Only node:* builtins loaded statically.
import assert from 'node:assert/strict'
import {createHash, randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises'
import {existsSync, lstatSync, readFileSync, readdirSync, realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {Worker} from 'node:worker_threads'

export const PDF_LICENSE_SHA256 = '6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2'
const PARENT_FLAGS = ['app-root', 'project', 'evidence']
const CHILD_FLAGS = ['app-copy', 'input', 'evidence', 'token']

function argError(msg) {
  return Object.assign(new Error(msg), {exitCode: 2})
}

function kebabToCamel(k) {
  return k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
}

/** @param {string[]} argv @returns {any} */
export function parsePdfArgs(argv) {
  assert.ok(Array.isArray(argv), 'argv must be array')
  let isChild = false
  for (const token of argv) {
    if (token === '--child') isChild = true
    else if (token.startsWith('--child=')) throw argError('boolean --child takes no value')
  }
  const allowed = new Set(isChild ? [...PARENT_FLAGS.slice(2), ...CHILD_FLAGS.filter(k => k !== 'evidence'), 'evidence'] : PARENT_FLAGS)
  if (isChild) for (const f of PARENT_FLAGS.filter(f => f !== 'evidence')) allowed.delete(f)
  const values = {}
  const seen = new Set()
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i]
    if (typeof t !== 'string' || !t.startsWith('--') || t === '--') throw argError('unexpected positional argument')
    if (t === '--child') {
      if (seen.has('child')) throw argError('duplicate --child')
      seen.add('child')
      values.child = true
      continue
    }
    const eq = t.indexOf('=')
    const key = eq >= 0 ? t.slice(2, eq) : t.slice(2)
    if (!allowed.has(key)) throw argError(`unknown flag ${key} in ${isChild ? 'child' : 'parent'} mode`)
    const camel = kebabToCamel(key)
    if (seen.has(camel)) throw argError(`duplicate flag ${key}`)
    seen.add(camel)
    let v
    if (eq >= 0) {
      v = t.slice(eq + 1)
      if (!v || v.startsWith('--')) throw argError(`missing value for ${key}`)
    } else {
      v = argv[++i]
      if (typeof v !== 'string' || !v || v.startsWith('--')) throw argError(`missing value for ${key}`)
    }
    values[camel] = v
  }
  if (isChild) {
    for (const f of ['appCopy', 'input', 'evidence', 'token']) if (typeof values[f] !== 'string' || !values[f]) throw argError(`child missing ${f}`)
    if (!/^[0-9a-f]{16,}$/.test(values.token)) throw argError('invalid child token format')
    if (!values.appCopy.includes(`shakeink-pdf-synth-${values.token}`)) throw argError('child app-copy missing token directory prefix')
    return {child: true, appCopy: values.appCopy, input: values.input, evidence: values.evidence, token: values.token}
  }
  for (const camel of ['appRoot', 'project', 'evidence']) if (typeof values[camel] !== 'string' || !values[camel]) throw argError(`parent missing ${camel}`)
  return {child: false, appRoot: values.appRoot, project: values.project, evidence: values.evidence}
}

/** @param {string} root @returns {Promise<string[]>} */
export async function recursiveRelativeFiles(root) {
  const files = []
  const walk = async (dir, prefix) => {
    const names = (await readdir(dir)).sort()
    for (const name of names) {
      const full = join(dir, name)
      const st = await lstat(full)
      if (st.isSymbolicLink()) throw new Error(`symbolic link not allowed in pdfjs tree: ${full}`)
      const rel = prefix ? `${prefix}/${name}` : name
      if (st.isDirectory()) await walk(full, rel)
      else if (st.isFile()) files.push(rel)
      else throw new Error(`unsupported filesystem entry in pdfjs tree: ${full}`)
    }
  }
  await walk(root, '')
  return files.sort()
}

/** @param {any} input @returns {any} */
export function assemblePdfResult(input) {
  assert.ok(input && typeof input === 'object', 'input required')
  assert.ok(typeof input.platform === 'string' && input.platform.length > 0)
  assert.ok(typeof input.arch === 'string' && input.arch.length > 0)
  assert.ok(Number.isInteger(input.checkedResourceHashes) && input.checkedResourceHashes > 0)
  assert.ok(typeof input.workerHash === 'string' && /^[0-9a-f]{64}$/.test(input.workerHash), 'workerHash must be 64 lowercase hex')
  assert.ok(Number.isInteger(input.pageCount) && input.pageCount > 0)
  assert.ok(Number.isInteger(input.renderedPages) && input.renderedPages > 0)
  assert.ok(Array.isArray(input.inkByPage) && input.inkByPage.length === input.renderedPages && input.inkByPage.every(v => typeof v === 'number' && Number.isFinite(v)))
  assert.ok(Array.isArray(input.pdfjsUnexpectedFiles))
  for (const k of ['fontAndLicenseVerified', 'negativeMissingRejected', 'negativeCorruptRejected', 'restoredRenderPassed']) {
    assert.equal(typeof input[k], 'boolean', `${k} must be boolean`)
  }
  const passed = input.fontAndLicenseVerified === true && input.pdfjsUnexpectedFiles.length === 0 && input.negativeMissingRejected === true && input.negativeCorruptRejected === true && input.restoredRenderPassed === true
  return {
    passed,
    platform: input.platform,
    arch: input.arch,
    checkedResourceHashes: input.checkedResourceHashes,
    pdfjsUnexpectedFiles: [...input.pdfjsUnexpectedFiles],
    fontAndLicenseVerified: input.fontAndLicenseVerified,
    workerHash: input.workerHash,
    pageCount: input.pageCount,
    renderedPages: input.renderedPages,
    inkByPage: [...input.inkByPage],
    negativeMissingRejected: input.negativeMissingRejected,
    negativeCorruptRejected: input.negativeCorruptRejected,
    restoredRenderPassed: input.restoredRenderPassed,
    screenshots: Array.from({length: input.pageCount}, (_, i) => `synthetic-page-${i + 1}.png`),
  }
}

const sha256 = b => createHash('sha256').update(b).digest('hex')

async function runChild(options) {
  const appCopy = await realpath(options.appCopy)
  const inputDir = options.input
  const evidence = options.evidence
  assert.equal(appCopy, options.appCopy, 'child appCopy must already be realpath')
  assert.equal(process.env.NODE_PATH, undefined)
  assert.equal(process.env.DISABLE_SYSTEM_FONTS_LOAD, '1')
  await mkdir(evidence, {recursive: true})

  const appRequire = createRequire(join(appCopy, 'package.json'))
  const canvas = appRequire('@napi-rs/canvas')
  const mappedNodes = (process.report.getReport().sharedObjects || []).filter(p => /\.node$/.test(p))
  assert.ok(mappedNodes.length > 0, 'expected native canvas .node mapped in process')
  for (const p of mappedNodes) {
    const cleanedP = String(p).startsWith('file:') ? fileURLToPath(p) : resolve(p)
    const rp = realpathSync.native(cleanedP)
    assert.ok(rp.startsWith(appCopy + sep), `native module outside appCopy: ${rp}`)
  }

  const workerPath = join(appCopy, 'dist/main/novel-import-pdf-worker.cjs')
  const bootstrap = `const {workerData}=require('node:worker_threads');for(const id of ['node:http','node:https']){const m=require(id);m.request=m.get=()=>{throw Error('NETWORK_DISABLED')}};for(const id of ['node:net','node:tls']){const m=require(id);m.connect=m.createConnection=()=>{throw Error('NETWORK_DISABLED')}};globalThis.fetch=()=>{throw Error('NETWORK_DISABLED')};require(workerData.workerPath);`

  function runWorker(fileName, page) {
    return (async () => {
      const source = await readFile(join(inputDir, fileName))
      const bytes = Uint8Array.from(source)
      return new Promise((resolve, reject) => {
        const worker = new Worker(bootstrap, {eval: true, workerData: {workerPath}, execArgv: [], env: {HOME: inputDir, TMPDIR: inputDir, DISABLE_SYSTEM_FONTS_LOAD: '1'}, stdout: true, stderr: true})
        const diagnosticSeal = new SharedArrayBuffer(4)
        let final, output = false, settled = false
        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          worker.terminate()
          reject(new Error('PDF_PROBE_TIMEOUT'))
        }, page === undefined ? 120000 : 25000)
        for (const stream of [worker.stdout, worker.stderr]) stream.on('data', () => { output = true })
        worker.on('error', error => { if (!settled) { settled = true; clearTimeout(timer); reject(error) } })
        worker.on('message', message => { if (['result', 'failed'].includes(message.type)) final = message })
        worker.on('exit', code => {
          clearTimeout(timer)
          if (settled) return
          settled = true
          if (output || code !== 0 || !final || Atomics.load(new Int32Array(diagnosticSeal), 0)) reject(new Error('PDF_PROBE_WORKER_FAILURE'))
          else resolve(final)
        })
        worker.postMessage({task: page === undefined ? {type: 'inspect', sourceTextPolicy: 'current'} : {type: 'preview', page}, bytes, appRoot: appCopy, diagnosticSeal}, [bytes.buffer])
      })
    })()
  }

  async function renderInk(fileName, page) {
    const result = await runWorker(fileName, page)
    assert.equal(result.type, 'result', `preview page ${page} must succeed`)
    const bitmap = result.value
    assert.ok(bitmap.png instanceof Uint8Array && bitmap.png.byteLength > 0, 'preview PNG non-empty')
    assert.ok(bitmap.width > 0 && bitmap.width <= 4096 && bitmap.height > 0 && bitmap.height <= 4096 && bitmap.width * bitmap.height <= 4000000)
    const image = await canvas.loadImage(bitmap.png)
    const target = canvas.createCanvas(image.width, image.height)
    const context = target.getContext('2d')
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, image.width, image.height).data
    let ink = 0
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 0 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 190) ink++
    assert.ok(ink > 1000, `page ${page} ink must exceed 1000, got ${ink}`)
    return {bitmap, ink}
  }

  const inspection = await runWorker('synthetic.pdf', undefined)
  assert.equal(inspection.type, 'result', 'inspect must succeed')
  const ledger = inspection.value.pdfInspection
  assert.equal(ledger.pageCount, 2)
  assert.equal(ledger.scanState, 'complete')
  assert.equal(ledger.blocker, undefined)

  const inkByPage = []
  for (const page of [1, 2]) {
    const {bitmap, ink} = await renderInk('synthetic.pdf', page)
    inkByPage.push(ink)
    await writeFile(join(evidence, `synthetic-page-${page}.png`), bitmap.png)
  }

  const cmapPath = join(appCopy, 'node_modules/pdfjs-dist/cmaps/GBK-EUC-H.bcmap')
  const saved = `${cmapPath}.synth-saved`
  await rename(cmapPath, saved)
  let negativeMissingRejected = false, negativeCorruptRejected = false
  try {
    const missing = await runWorker('synthetic.pdf', 1)
    assert.equal(missing.type, 'failed')
    assert.equal(missing.code, 'resource-missing')
    negativeMissingRejected = true
    await writeFile(cmapPath, 'corrupt PDF resource')
    const corrupt = await runWorker('synthetic.pdf', 1)
    assert.equal(corrupt.type, 'failed')
    assert.equal(corrupt.code, 'resource-missing')
    negativeCorruptRejected = true
  } finally {
    await rm(cmapPath, {force: true})
    await rename(saved, cmapPath)
  }
  const restored = await runWorker('synthetic.pdf', 1)
  assert.equal(restored.type, 'result')
  assert.ok(restored.value.png.byteLength > 0)
  const restoredRenderPassed = true

  process.stdout.write(JSON.stringify({passed: true, platform: process.platform, arch: process.arch, pageCount: ledger.pageCount, renderedPages: 2, inkByPage, negativeMissingRejected, negativeCorruptRejected, restoredRenderPassed}) + '\n')
}

async function main() {
  let options
  try {
    options = parsePdfArgs(process.argv.slice(2))
  } catch {
    process.exitCode = 2
    return
  }
  if (options.child) {
    try {
      await runChild(options)
    } catch {
      process.exitCode = 1
    }
    return
  }

  const evidence = resolve(options.evidence)
  const appRoot = await realpath(options.appRoot)
  const project = await realpath(options.project)
  const scriptRealPath = await realpath(process.argv[1])
  let resultObj = null
  let exitCode = 0
  let step = 'init'
  let tmpWork = null

  try {
    step = 'preflight'
    for (const rel of ['dist/main/novel-import-pdf-worker.cjs', 'dist/runtime-dependencies.json', 'package.json']) {
      await lstat(join(appRoot, rel))
    }
    const token = randomBytes(8).toString('hex')
    tmpWork = await mkdtemp(join(await realpath(tmpdir()), `shakeink-pdf-synth-${token}-`))
    const appCopy = join(tmpWork, 'app')
    step = 'copy'
    await cp(appRoot, appCopy, {recursive: true, verbatimSymlinks: true})
    const realCopy = await realpath(appCopy)
    assert.ok(realCopy.includes(`shakeink-pdf-synth-${token}`), 'appCopy realpath must contain token directory name')

    step = 'resources'
    const slim = await import(pathToFileURL(join(project, 'scripts/packaging-slimming.mjs')).href)
    const profile = JSON.parse(await readFile(join(project, 'desktop/main/novel-import-pdf-resource-manifest.json'), 'utf8'))
    const pdfjsCopyRoot = join(realCopy, 'node_modules/pdfjs-dist')
    const relFiles = await recursiveRelativeFiles(pdfjsCopyRoot)
    const unexpected = slim.unexpectedPdfjsFiles(relFiles, profile)
    assert.deepEqual(unexpected, [], `unexpected pdfjs files: ${unexpected.join(',')}`)

    const expectedResourceCount = Object.keys(profile.files).length
    for (const [rel, expected] of Object.entries(profile.files)) {
      const bytes = await readFile(join(pdfjsCopyRoot, rel))
      assert.ok(bytes.length <= 12 * 1024 * 1024, `pdfjs file too large: ${rel}`)
      assert.equal(sha256(bytes), expected, `pdfjs hash mismatch: ${rel}`)
    }
    const fontGz = await readFile(join(realCopy, 'out/fonts/noto-sans-sc/NotoSansSC-Regular.ttf.gz'))
    assert.equal(sha256(fontGz), profile.fontGzipHash)
    assert.equal(sha256(gunzipSync(fontGz)), profile.fontHash)
    assert.equal(sha256(await readFile(join(realCopy, 'out/fonts/noto-sans-sc/LICENSE'))), PDF_LICENSE_SHA256)
    assert.ok((await readFile(join(realCopy, 'out/fonts/noto-sans-sc/README.md'))).length > 100)

    const workerPath = join(realCopy, 'dist/main/novel-import-pdf-worker.cjs')
    const workerHash = sha256(await readFile(workerPath))
    const rtManifest = JSON.parse(await readFile(join(realCopy, 'dist/runtime-dependencies.json'), 'utf8'))
    const workerEntry = rtManifest.entries.find(e => e.path === 'dist/main/novel-import-pdf-worker.cjs')
    assert.ok(workerEntry && workerEntry.sha256 === workerHash, 'worker hash must match runtime manifest')

    step = 'generate-pdf'
    const projectRequire = createRequire(join(project, 'package.json'))
    const {PDFDocument, StandardFonts} = projectRequire('pdf-lib')
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page1 = doc.addPage([400, 500])
    page1.drawText('ShakeInk packaged PDF probe page 1', {font, size: 20, x: 20, y: 400})
    const page2 = doc.addPage([400, 500])
    page2.drawText('ShakeInk packaged PDF probe page 2', {font, size: 20, x: 20, y: 400})
    const pdfBytes = await doc.save()
    const inputDir = join(tmpWork, 'input')
    await mkdir(inputDir, {recursive: true})
    await writeFile(join(inputDir, 'synthetic.pdf'), pdfBytes)

    step = 'child-run'
    const childEnv = {PATH: process.env.PATH ?? '', HOME: tmpWork, TMPDIR: tmpWork, DISABLE_SYSTEM_FONTS_LOAD: '1', NODE_ENV: 'test'}
    assert.equal('NODE_PATH' in childEnv, false)
    const childArgs = [scriptRealPath, '--child', '--app-copy', realCopy, '--input', inputDir, '--evidence', evidence, '--token', token]
    const child = spawnSync(process.execPath, childArgs, {cwd: inputDir, env: childEnv, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024})
    assert.equal(child.error, undefined, `child spawn error: ${child.error?.message}`)
    assert.equal(child.status, 0, `child exit status ${child.status}, stderr=${(child.stderr || '').slice(0, 300)}`)
    assert.equal(child.signal, null)
    assert.equal((child.stderr || '').trim(), '', `child stderr must be empty: ${(child.stderr || '').slice(0, 300)}`)
    const lastLine = (child.stdout || '').trim().split('\n').filter(Boolean).at(-1)
    assert.ok(lastLine, 'child produced no stdout JSON')
    const childResult = JSON.parse(lastLine)
    assert.equal(childResult.passed, true)

    step = 'restore-check'
    assert.deepEqual(slim.unexpectedPdfjsFiles(await recursiveRelativeFiles(pdfjsCopyRoot), profile), [])
    resultObj = assemblePdfResult({
      platform: process.platform,
      arch: process.arch,
      checkedResourceHashes: expectedResourceCount,
      workerHash,
      pageCount: childResult.pageCount,
      renderedPages: childResult.renderedPages,
      inkByPage: childResult.inkByPage,
      pdfjsUnexpectedFiles: [],
      fontAndLicenseVerified: true,
      negativeMissingRejected: childResult.negativeMissingRejected,
      negativeCorruptRejected: childResult.negativeCorruptRejected,
      restoredRenderPassed: childResult.restoredRenderPassed,
    })
  } catch (error) {
    exitCode = 1
    resultObj = {passed: false, platform: process.platform, arch: process.arch, step, error: String(error?.message ?? error)}
  } finally {
    if (tmpWork) {
      try { await rm(tmpWork, {recursive: true, force: true, maxRetries: 3}) }
      catch (e) { if (resultObj) resultObj.cleanupWarning = String(e?.message ?? e) }
    }
    await mkdir(evidence, {recursive: true})
    await writeFile(join(evidence, 'pdf-synthetic-result.json'), JSON.stringify(resultObj, null, 2) + '\n')
    if (exitCode !== 0) process.exitCode = exitCode
  }
}

const isDirectRun = (() => {
  try {
    if (!process.argv[1] || process.execArgv.some(a =>
      a === '-e' || a === '--eval' || a.startsWith('--eval=') ||
      a === '-p' || a === '--print' || a.startsWith('--print='))) return false
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
  } catch { return false }
})()
if (isDirectRun) {
  main().catch(() => { process.exitCode = 1 })
}
