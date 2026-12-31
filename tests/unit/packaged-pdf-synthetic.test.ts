import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, writeFile, rm, readdir, symlink, readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {createRequire} from 'node:module'
import * as pdfMod from '../../scripts/verify-packaged-pdf-synthetic.mjs'

const pm: any = pdfMod
const project = resolve(import.meta.dirname, '../..')
const require = createRequire(import.meta.url)

const sha256 = (b: string | Buffer) => createHash('sha256').update(b).digest('hex')

async function hashTree(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  const walk = async (dir: string) => {
    for (const name of (await readdir(dir)).sort()) {
      const p = join(dir, name)
      const st = await import('node:fs/promises').then(m => m.lstat(p))
      if (st.isDirectory()) await walk(p)
      else if (st.isFile()) out[p.slice(root.length + 1)] = sha256(await readFile(p))
    }
  }
  await walk(root)
  return out
}

test('PDFS-U01 recursiveRelativeFiles paths, symlink rejection and unexpectedPdfjsFiles contract', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pdf-rel-'))
  const pdfRoot = await mkdtemp(join(tmpdir(), 'pdf-subset-'))
  try {
    await mkdir(join(root, 'a/c'), {recursive: true})
    await mkdir(join(root, 'empty'), {recursive: true})
    await writeFile(join(root, 'a/b.txt'), 'b')
    await writeFile(join(root, 'a/c/d.pak'), 'd')
    await writeFile(join(root, 'LICENSE'), 'l')
    assert.deepEqual(await pm.recursiveRelativeFiles(root), ['LICENSE', 'a/b.txt', 'a/c/d.pak'])
    await symlink('b.txt', join(root, 'a/link'))
    await assert.rejects(pm.recursiveRelativeFiles(root))
    await assert.rejects(pm.recursiveRelativeFiles(join(root, 'does-not-exist')))

    const profile = JSON.parse(await readFile(join(project, 'desktop/main/novel-import-pdf-resource-manifest.json'), 'utf8'))
    assert.ok(profile.files['package.json'])
    assert.ok(profile.files['cmaps/GBK-EUC-H.bcmap'])
    await mkdir(join(pdfRoot, 'cmaps'), {recursive: true})
    await writeFile(join(pdfRoot, 'package.json'), '{}')
    await writeFile(join(pdfRoot, 'cmaps/GBK-EUC-H.bcmap'), 'map')
    await writeFile(join(pdfRoot, 'LICENSE'), 'lic')
    await writeFile(join(pdfRoot, 'CODE_OF_CONDUCT.md'), 'coc')
    const slim = await import('../../scripts/packaging-slimming.mjs')
    assert.deepEqual(slim.unexpectedPdfjsFiles(await pm.recursiveRelativeFiles(pdfRoot), profile), [])
    const top = await readdir(pdfRoot)
    assert.ok(top.includes('cmaps'))
    assert.deepEqual(slim.unexpectedPdfjsFiles(top, profile), ['cmaps'])
  } finally {
    await rm(root, {recursive: true, force: true})
    await rm(pdfRoot, {recursive: true, force: true})
  }
})

test('PDFS-U02 PDF_LICENSE_SHA256 and real manifest font files match', async () => {
  assert.equal(pm.PDF_LICENSE_SHA256, '6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2')
  const profile = JSON.parse(await readFile(join(project, 'desktop/main/novel-import-pdf-resource-manifest.json'), 'utf8'))
  assert.ok(Object.keys(profile.files).length >= 201)
  assert.match(profile.fontGzipHash, /^[0-9a-f]{64}$/)
  assert.match(profile.fontHash, /^[0-9a-f]{64}$/)
  const gz = await readFile(join(project, 'out/fonts/noto-sans-sc/NotoSansSC-Regular.ttf.gz'))
  assert.equal(sha256(gz), profile.fontGzipHash)
  assert.equal(sha256(gunzipSync(gz)), profile.fontHash)
  const lic = await readFile(join(project, 'out/fonts/noto-sans-sc/LICENSE'))
  assert.equal(sha256(lic), pm.PDF_LICENSE_SHA256)
  assert.ok((await readFile(join(project, 'out/fonts/noto-sans-sc/README.md'))).length > 100)
})

test('PDFS-U03 assemblePdfResult fields, passed formula and workerHash validation', () => {
  const valid = {platform: 'linux', arch: 'x64', checkedResourceHashes: 201, workerHash: 'a'.repeat(64), pageCount: 2, renderedPages: 2, inkByPage: [1234, 2345], pdfjsUnexpectedFiles: [], fontAndLicenseVerified: true, negativeMissingRejected: true, negativeCorruptRejected: true, restoredRenderPassed: true}
  const r = pm.assemblePdfResult(valid)
  const expectedKeys = ['arch', 'checkedResourceHashes', 'fontAndLicenseVerified', 'inkByPage', 'negativeCorruptRejected', 'negativeMissingRejected', 'pageCount', 'passed', 'pdfjsUnexpectedFiles', 'platform', 'renderedPages', 'restoredRenderPassed', 'screenshots', 'workerHash']
  assert.deepEqual(Object.keys(r).sort(), expectedKeys.sort())
  assert.equal(r.passed, true)
  assert.equal(r.renderedPages, 2)
  assert.deepEqual(r.screenshots, ['synthetic-page-1.png', 'synthetic-page-2.png'])
  assert.deepEqual(r.pdfjsUnexpectedFiles, [])
  assert.match(r.workerHash, /^[0-9a-f]{64}$/)

  for (const k of ['negativeMissingRejected', 'negativeCorruptRejected', 'restoredRenderPassed', 'fontAndLicenseVerified']) {
    assert.equal(pm.assemblePdfResult({...valid, [k]: false}).passed, false, k)
  }
  assert.equal(pm.assemblePdfResult({...valid, pdfjsUnexpectedFiles: ['x']}).passed, false)
  for (const badHash of [undefined, '', 'xyz', 'a'.repeat(63), 'a'.repeat(65)]) {
    assert.throws(() => pm.assemblePdfResult({...valid, workerHash: badHash}), Error)
  }
  const invalidFields: Array<[string, unknown]> = [
    ['platform', ''], ['platform', 1],
    ['arch', ''], ['arch', null],
    ['checkedResourceHashes', 0], ['checkedResourceHashes', 1.5], ['checkedResourceHashes', '201'],
    ['pageCount', 0], ['pageCount', 2.5],
    ['renderedPages', 0], ['renderedPages', -1],
    ['inkByPage', [1234]], ['inkByPage', 'not-array'], ['inkByPage', [NaN, 1]], ['inkByPage', [1234, Infinity]],
    ['pdfjsUnexpectedFiles', null], ['pdfjsUnexpectedFiles', 'x'],
  ]
  for (const [k, v] of invalidFields) {
    assert.throws(() => pm.assemblePdfResult({...valid, [k]: v}), Error, `${k}=${String(v)}`)
  }
  for (const k of ['fontAndLicenseVerified', 'negativeMissingRejected', 'negativeCorruptRejected', 'restoredRenderPassed']) {
    for (const bad of [0, 'true', null, undefined]) {
      assert.throws(() => pm.assemblePdfResult({...valid, [k]: bad}), Error, `${k}=${String(bad)}`)
    }
  }
})

test('PDFS-U04 parsePdfArgs negative cases throw exitCode 2 and valid forms return options', () => {
  const parent = ['--app-root', '/tmp/app', '--project', '/tmp/proj', '--evidence', '/tmp/ev']
  const child = ['--child', '--app-copy', '/tmp/shakeink-pdf-synth-0123456789abcdef-x/app', '--input', '/tmp/in', '--evidence', '/tmp/out', '--token', '0123456789abcdef']
  const childPairs: Array<[string, string]> = [
    ['--app-copy', '/tmp/shakeink-pdf-synth-0123456789abcdef-x/app'],
    ['--input', '/tmp/in'],
    ['--evidence', '/tmp/out'],
    ['--token', '0123456789abcdef'],
  ]
  const childMissing = (drop: string) => ['--child', ...childPairs.flatMap(([k, v]) => (k === drop ? [] : [k, v]))]
  const bad: string[][] = [
    ['--project', '/tmp/proj', '--evidence', '/tmp/ev'],
    ['--app-root', '/tmp/app', '--evidence', '/tmp/ev'],
    ['--app-root', '/tmp/app', '--project', '/tmp/proj'],
    [...parent, '--bogus', 'x'],
    [...parent, '--app-root', '/other'],
    [...parent, 'extra'],
    childMissing('--app-copy'),
    childMissing('--input'),
    childMissing('--evidence'),
    childMissing('--token'),
    ['--child', '--app-copy', childPairs[0][1], '--input'],
    [...child.slice(0, -1), '0123456789abcde'],
    [...child.slice(0, -1), '0123456789abcdeg'],
    [...child.slice(0, -1), 'ABCDEF0123456789'],
  ]
  for (const argv of bad) assert.throws(() => pm.parsePdfArgs(argv), (err: any) => err?.exitCode === 2, JSON.stringify(argv))
  assert.doesNotThrow(() => pm.parsePdfArgs(parent))
  assert.doesNotThrow(() => pm.parsePdfArgs(child))
})

test('PDFS-U05 child token guard rejects with status 2 without touching target directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pdf-guard-'))
  try {
    const tmpHome = join(root, 'home')
    const wrongPath = join(root, 'not-token-dir')
    const appCopy = wrongPath
    await mkdir(tmpHome, {recursive: true})
    await mkdir(join(appCopy, 'node_modules/pdfjs-dist/cmaps'), {recursive: true})
    await writeFile(join(appCopy, 'marker.txt'), 'keep')
    await writeFile(join(appCopy, 'node_modules/pdfjs-dist/cmaps/GBK-EUC-H.bcmap'), 'cmap-original')
    const before = await hashTree(appCopy)
    const inputDir = join(root, 'input')
    const outDir = join(root, 'out')
    await mkdir(inputDir)
    await mkdir(outDir)
    const cleanEnv = {PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: tmpHome, TMPDIR: tmpHome} as unknown as NodeJS.ProcessEnv
    const scriptPath = join(project, 'scripts/verify-packaged-pdf-synthetic.mjs')
    const r = spawnSync(process.execPath, [scriptPath, '--child', '--app-copy', appCopy, '--input', inputDir, '--evidence', outDir, '--token', '0123456789abcdef'], {encoding: 'utf8', env: cleanEnv, timeout: 30000})
    assert.equal(r.status, 2, `expected status 2 got ${r.status} stderr=${r.stderr}`)
    assert.equal(r.signal, null)
    assert.equal(existsSync(join(outDir, 'pdf-synthetic-result.json')), false)
    assert.deepEqual(await hashTree(appCopy), before)
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('PDFS-U06 Windows-compatible native realpath and pdfjs trailing-slash resource URLs', async () => {
  const scriptSrc = await readFile(join(project, 'scripts/verify-packaged-pdf-synthetic.mjs'), 'utf8')
  assert.ok(scriptSrc.includes('const cleanedP = String(p).startsWith(\'file:\') ? fileURLToPath(p) : resolve(p)'), 'mappedNodes loop must normalize verbatim/file paths before native realpath')
  assert.ok(scriptSrc.includes('realpathSync.native(cleanedP)'), 'mappedNodes loop must use realpathSync.native for NT verbatim paths')
  assert.ok(!scriptSrc.includes('const rp = realpathSync(p)'), 'mappedNodes loop must not call non-native realpathSync directly on sharedObjects paths')

  const resSrc = await readFile(join(project, 'desktop/main/novel-import-pdf-resources.ts'), 'utf8')
  assert.ok(!resSrc.includes('+sep'), 'pdfjs factory URLs must not use platform sep (Windows backslash fails pdfjs trailing-slash check)')

  const {loadPdfResources} = await import('../../desktop/main/novel-import-pdf-resources')
  const r = await loadPdfResources(project)
  for (const key of ['cMapUrl', 'standardFontDataUrl', 'wasmUrl'] as const) {
    assert.ok(typeof r[key] === 'string' && r[key].endsWith('/'), `${key} must end with forward slash for pdfjs getFactoryUrlProp`)
  }
  const cmapBytes = await readFile(`${r.cMapUrl}GBK-EUC-H.bcmap`)
  assert.ok(cmapBytes.length > 0)
})
