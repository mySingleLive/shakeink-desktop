// Cross-platform guest acceptance, startup memory and sharp lazy-load verifier.
// Runs inside a target OS guest (native VM or minimal-resource local VM). Uses only
// node:* builtins at module load; playwright is loaded from --driver-root.
import assert from 'node:assert/strict'
import {spawn, spawnSync, execFile} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {createHash, randomUUID} from 'node:crypto'
import {constants as fsConstants, existsSync, readFileSync, readdirSync, lstatSync, realpathSync} from 'node:fs'
import {lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir, totalmem, freemem, cpus, type as osType, release as osRelease, platform as osPlatform} from 'node:os'
import {basename, dirname, isAbsolute, join, relative, resolve, sep, posix, win32} from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {deflateSync} from 'node:zlib'

const execFileAsync = promisify(execFile)
const REQUIRED_FLAGS = ['target', 'installer', 'executable', 'evidence', 'expected-sha256', 'source-commit', 'driver-root']
const OPTIONAL_VALUE_FLAGS = ['baseline-executable', 'pairs', 'max-median-kib', 'max-single-kib', 'ready-timeout-ms', 'ci-source-commit']
const TARGETS = {
  'mac-arm64': {target: 'mac-arm64', platform: 'darwin', arch: 'arm64', version: '0.2.0'},
  'mac-x64': {target: 'mac-x64', platform: 'darwin', arch: 'x64', version: '0.2.0'},
  'win-x64': {target: 'win-x64', platform: 'win32', arch: 'x64', version: '0.2.0'},
  'win-arm64': {target: 'win-arm64', platform: 'win32', arch: 'arm64', version: '0.2.0'},
  'linux-x64': {target: 'linux-x64', platform: 'linux', arch: 'x64', version: '0.2.0'},
}

function argFail(message) {
  const error = new Error(message)
  error.exitCode = 2
  return error
}

function kebabToCamel(key) {
  return key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()).replace(/Kib$/, 'KiB')
}

function parseFlagMap(argv, allowedKeys, booleanFlags = new Set()) {
  assert.ok(Array.isArray(argv), 'argv must be array')
  const allowed = new Set(allowedKeys)
  const values = {}
  const seen = new Set()
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (typeof token !== 'string' || !token.startsWith('--') || token === '--') throw argFail('Unexpected positional or bad token')
    const eq = token.indexOf('=')
    const rawKey = eq >= 0 ? token.slice(2, eq) : token.slice(2)
    if (booleanFlags.has(rawKey)) {
      if (eq >= 0) throw argFail(`Boolean flag does not take value: ${rawKey}`)
      const camel = kebabToCamel(rawKey)
      if (seen.has(camel)) throw argFail(`Duplicate flag: ${rawKey}`)
      seen.add(camel)
      values[camel] = true
      continue
    }
    if (!allowed.has(rawKey)) throw argFail(`Unknown flag: ${rawKey}`)
    const camel = kebabToCamel(rawKey)
    if (seen.has(camel)) throw argFail(`Duplicate flag: ${rawKey}`)
    seen.add(camel)
    let value
    if (eq >= 0) {
      value = token.slice(eq + 1)
      if (!value || value.startsWith('--')) throw argFail(`Missing value for ${rawKey}`)
    } else {
      value = argv[++i]
      if (typeof value !== 'string' || !value || value.startsWith('--')) throw argFail(`Missing value for ${rawKey}`)
    }
    values[camel] = value
  }
  return values
}

function parsePositiveInt(value, fallback, name, {oddMin3 = false} = {}) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) throw argFail(`Invalid integer for ${name}`)
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n <= 0) throw argFail(`Non-positive integer for ${name}`)
  if (oddMin3 && (n < 3 || n % 2 === 0)) throw argFail(`pairs must be odd integer >= 3`)
  return n
}

/** @param {string[]} argv @returns {any} */
export function parseArgs(argv) {
  const v = parseFlagMap(argv, [...REQUIRED_FLAGS, ...OPTIONAL_VALUE_FLAGS])
  for (const k of REQUIRED_FLAGS) {
    const camel = kebabToCamel(k)
    if (typeof v[camel] !== 'string' || !v[camel]) throw argFail(`Missing required flag: --${k}`)
  }
  const target = v.target
  if (!Object.hasOwn(TARGETS, target)) throw argFail(`Unknown target: ${target}`)
  const expectedSha256 = v.expectedSha256.toLowerCase()
  const sourceCommit = v.sourceCommit.toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(expectedSha256)) throw argFail('Invalid expected-sha256')
  if (!/^[0-9a-f]{40}$/.test(sourceCommit)) throw argFail('Invalid source-commit')
  let ciSourceCommit
  if (v.ciSourceCommit !== undefined) {
    ciSourceCommit = v.ciSourceCommit.toLowerCase()
    if (!/^[0-9a-f]{40}$/.test(ciSourceCommit) || ciSourceCommit !== sourceCommit) throw argFail('ci-source-commit mismatch')
  }
  return {
    target,
    installer: v.installer,
    executable: v.executable,
    evidence: v.evidence,
    expectedSha256,
    sourceCommit,
    driverRoot: v.driverRoot,
    baselineExecutable: v.baselineExecutable,
    pairs: parsePositiveInt(v.pairs, 5, 'pairs', {oddMin3: true}),
    maxMedianKiB: parsePositiveInt(v.maxMedianKiB, 983040, 'max-median-kib'),
    maxSingleKiB: parsePositiveInt(v.maxSingleKiB, 1146880, 'max-single-kib'),
    readyTimeoutMs: parsePositiveInt(v.readyTimeoutMs, 90000, 'ready-timeout-ms'),
    ciSourceCommit,
  }
}

/** @param {string} target @returns {any} */
export function targetSpec(target) {
  if (!Object.hasOwn(TARGETS, target)) throw new Error(`Unknown target: ${target}`)
  return {...TARGETS[target]}
}

function assertFiniteArray(values, {odd = true, minLen = 1} = {}) {
  if (!Array.isArray(values) || values.length < minLen) throw new Error('values length invalid')
  if (odd && values.length % 2 === 0) throw new Error('values length must be odd')
  if (!values.every(v => typeof v === 'number' && Number.isFinite(v))) throw new Error('values must be finite numbers')
}

function mid(sorted) {
  const m = sorted.length
  return m % 2 === 1 ? sorted[(m - 1) / 2] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2
}

/** @param {number[]} values @returns {number} */
export function median(values) {
  assertFiniteArray(values, {odd: true, minLen: 1})
  const s = [...values].sort((a, b) => a - b)
  return s[(s.length - 1) / 2]
}

/** @param {number[]} values @returns {any} */
export function tukeyHinges(values) {
  assertFiniteArray(values, {odd: true, minLen: 3})
  const s = [...values].sort((a, b) => a - b)
  const m = (s.length - 1) / 2
  const q1 = mid(s.slice(0, m))
  const med = mid(s)
  const q3 = mid(s.slice(m + 1))
  return {q1, median: med, q3, iqr: q3 - q1}
}

/** @param {number[]} values @returns {any} */
export function summarizeSamples(values) {
  assertFiniteArray(values, {odd: true, minLen: 1})
  const s = [...values].sort((a, b) => a - b)
  if (s.length === 1) return {n: 1, min: s[0], q1: s[0], median: s[0], q3: s[0], max: s[0], iqr: 0}
  const h = tukeyHinges(s)
  return {n: s.length, min: s[0], q1: h.q1, median: h.median, q3: h.q3, max: s[s.length - 1], iqr: h.iqr}
}

/** @param {any} options @returns {any} */
export function evaluateMemoryGate({newSamplesKiB, baselineSamplesKiB = null, maxMedianKiB = 983040, maxSingleKiB = 1146880} = {}) {
  assertFiniteArray(newSamplesKiB, {odd: true, minLen: 3})
  if (newSamplesKiB.some(v => v <= 0)) throw new Error('newSamplesKiB must be positive')
  if (!Number.isFinite(maxMedianKiB) || maxMedianKiB <= 0 || !Number.isFinite(maxSingleKiB) || maxSingleKiB <= 0) throw new Error('invalid thresholds')
  if (baselineSamplesKiB !== null) {
    assertFiniteArray(baselineSamplesKiB, {odd: true, minLen: 3})
    if (baselineSamplesKiB.length !== newSamplesKiB.length || baselineSamplesKiB.some(v => v <= 0)) throw new Error('baselineSamplesKiB invalid')
  }
  const newMedianKiB = median(newSamplesKiB)
  const newMaxKiB = Math.max(...newSamplesKiB)
  const medianOk = newMedianKiB <= maxMedianKiB
  const singleOk = newMaxKiB <= maxSingleKiB
  const baselineCompared = baselineSamplesKiB !== null
  let baselineOk = true
  let baselineMedianKiB = null
  let pairedMedianDiffKiB = null
  let regressed = null
  let pairDiffs = null
  if (baselineCompared) {
    pairDiffs = newSamplesKiB.map((v, k) => v - baselineSamplesKiB[k])
    pairedMedianDiffKiB = median(pairDiffs)
    baselineMedianKiB = median(baselineSamplesKiB)
    regressed = (pairedMedianDiffKiB > baselineMedianKiB * 0.02) && (pairedMedianDiffKiB > 16384)
    baselineOk = !regressed
  }
  return {
    passed: medianOk && singleOk && baselineOk,
    medianOk,
    singleOk,
    baselineCompared,
    baselineOk,
    regressed,
    newMedianKiB,
    newMaxKiB,
    baselineMedianKiB,
    pairedMedianDiffKiB,
    thresholds: {maxMedianKiB, maxSingleKiB},
    newStats: summarizeSamples(newSamplesKiB),
    baselineStats: baselineSamplesKiB ? summarizeSamples(baselineSamplesKiB) : null,
    pairDiffStats: pairDiffs ? summarizeSamples(pairDiffs) : null,
  }
}

function makeErrors(errCounter) {
  return {pageErrors: errCounter.pageErrors, crashes: errCounter.crashes, httpRequests: errCounter.httpRequests}
}

function makeIdentitySummary(identity) {
  return {
    version: identity.version,
    platform: identity.platform,
    arch: identity.arch,
    packaged: identity.packaged,
    sandbox: identity.sandbox,
    visible: identity.visible,
    servers: identity.servers,
    sandboxDisabled: identity.sandboxDisabled,
  }
}

// Playwright 1.63 spawns Electron with shell:true only on Windows. A distinct
// PID is acceptable solely for the verified driver -> cmd.exe -> installed EXE chain.
export function verifyLaunchPid(platform, launcherPid, identity, executable, proof) {
  assert.ok(Number.isSafeInteger(launcherPid) && launcherPid > 0, 'invalid launcher PID')
  assert.ok(Number.isSafeInteger(identity.pid) && identity.pid > 0, 'invalid Electron PID')
  if (identity.pid === launcherPid) return launcherPid
  assert.equal(platform, 'win32', 'main process pid mismatch')
  assert.equal(identity.ppid, launcherPid, 'Electron parent PID mismatch')
  assert.ok(proof?.main && proof.shell && win32.isAbsolute(proof.systemRoot), 'missing Win32_Process evidence')
  assert.equal(proof.shell.ProcessId, launcherPid)
  assert.equal(proof.shell.ParentProcessId, process.pid)
  assert.ok(win32.isAbsolute(proof.shell.ExecutablePath))
  assert.equal(win32.relative(proof.shell.ExecutablePath, win32.join(proof.systemRoot, 'System32', 'cmd.exe')), '')
  assert.equal(proof.main.ProcessId, identity.pid)
  assert.equal(proof.main.ParentProcessId, launcherPid)
  assert.ok(win32.isAbsolute(proof.main.ExecutablePath) && win32.isAbsolute(executable))
  assert.equal(win32.relative(proof.main.ExecutablePath, executable), '', 'installed EXE mismatch')
  return proof.main.ProcessId
}

export function evaluateStartupGate(target, details, pairs) {
  const {platform} = targetSpec(target)
  assert.ok(Array.isArray(details) && details.length === pairs && pairs >= 3, 'missing startup samples')
  const samplesMs = Array.from(details, s => s?.readyMs)
  assert.ok(samplesMs.every(ms => Number.isFinite(ms) && ms > 0), 'invalid ready time')
  const medianMs = median(samplesMs)
  if (target === 'win-arm64') {
    assert.ok(pairs >= 5, 'Windows ARM64 requires five or more launches')
    const windowsArmLimitMs = 10158
    return {samplesMs, medianMs, windowsArmLimitMs, passed: medianMs <= windowsArmLimitMs}
  }
  const linuxLimitMs = 15000
  return {samplesMs, medianMs, linuxLimitMs, passed: platform !== 'linux' || medianMs < linuxLimitMs}
}

const WRITE_SAMPLE_INTERVAL_MS = 100
function checkPersistence(persistence) {
  const {first, reopen} = persistence
  for (const run of [first, reopen]) {
    assert.ok(run.rootVerified === true && run.matched === true && run.cleanExit === true, 'persistence checks failed')
    const metrics = [run.readyMs, run.readyKiB, run.readMs, run.readKiB]
    if (run === first) metrics.push(first.writeMs, first.writeKiB, first.writePeakKiB)
    assert.ok(metrics.every(n => Number.isFinite(n) && n > 0), 'invalid persistence measurements')
  }
  assert.ok(first.created === true && first.writePeakKiB >= first.writeKiB, 'invalid first write')
  assert.ok(Number.isSafeInteger(first.writeSamples) && first.writeSamples >= 2)
  assert.equal(first.writeSampleIntervalMs, WRITE_SAMPLE_INTERVAL_MS)
}

export function completeAcceptance(report) {
  assert.ok(report.theme?.first && report.theme.reopen && report.sharpLazy?.passed && report.localeFallback?.passed)
  // Keep the samples and complete the functional probes even if the budget failed.
  report.step = 'memory'
  assert.equal(report.memory?.gate?.passed, true, 'memory budget gate failed')
  report.step = 'startup'
  assert.deepEqual(report.startup, evaluateStartupGate(report.target, report.memory.newSamplesDetail, report.args.pairs))
  assert.equal(report.startup.passed, true, report.target === 'win-arm64'
    ? 'Windows ARM64 median ready time must be at most 10158 ms'
    : 'Linux median ready time must be below 15000 ms')
  report.step = 'persistence'
  assert.equal(report.persistence?.passed, true)
  checkPersistence(report.persistence)
  report.step = 'complete'
  report.passed = true
}

/** @param {any} actual @param {any} spec @param {string} launchPath @param {number|undefined} pid @returns {any} */
export function checkRuntimeIdentity(actual, spec, launchPath, pid) {
  assert.ok(actual && typeof actual === 'object', 'identity object missing')
  assert.equal(actual.platform, spec.platform, 'platform mismatch')
  assert.equal(actual.arch, spec.arch, 'arch mismatch')
  assert.equal(actual.version, spec.version, 'version mismatch')
  assert.equal(actual.packaged, true, 'must be packaged')
  assert.equal(actual.visible, true, 'window must be visible')
  assert.equal(actual.sandbox, true, 'sandbox must be enabled')
  assert.equal(actual.sandboxDisabled, false, 'no-sandbox switch must not be present')
  assert.equal(actual.servers, 0, 'no listening Node TCP servers')
  if (pid !== undefined) assert.equal(actual.pid, pid, 'main process pid mismatch')
  if (spec.platform === 'linux') {
    assert.equal(actual.image, launchPath, 'APPIMAGE must equal launchPath')
    assert.ok(isAbsolute(actual.appDir), 'APPDIR must be absolute')
    assert.equal(dirname(actual.executable), actual.appDir, 'dirname(process.execPath) must equal APPDIR')
  } else {
    assert.equal(relative(actual.executable, launchPath), '', 'process.execPath must match launchPath')
  }
  const expectedAppPath = join(dirname(actual.executable), spec.platform === 'darwin' ? '../Resources/app' : 'resources/app')
  assert.equal(relative(actual.appPath, expectedAppPath), '', 'app.getAppPath mismatch')
  return makeIdentitySummary(actual)
}

function parseKiBFields(text, mapping) {
  const out = {}
  for (const key of Object.values(mapping)) out[key] = null
  if (typeof text !== 'string') return out
  for (const line of text.split('\n')) {
    const m = /^([A-Za-z_]+):\s+(\d+)\s+kB\s*$/.exec(line)
    if (!m) continue
    const key = mapping[m[1]]
    if (key) out[key] = Number(m[2])
  }
  return out
}

/** @param {string} text @returns {any} */
export function parseSmapsRollup(text) {
  return parseKiBFields(text, {Pss: 'pssKiB', Rss: 'rssKiB', Private_Clean: 'privateCleanKiB', Private_Dirty: 'privateDirtyKiB'})
}

/** @param {string} text @returns {any} */
export function parseMeminfo(text) {
  return parseKiBFields(text, {MemTotal: 'memTotalKiB', MemAvailable: 'memAvailableKiB', SwapTotal: 'swapTotalKiB', SwapFree: 'swapFreeKiB'})
}

/** @param {string} text @returns {any} */
export function parseProcMapsPaths(text) {
  assert.equal(typeof text, 'string')
  const lines = text.split('\n').filter(l => l.trim().length > 0)
  const found = new Set()
  for (const line of lines) {
    const parts = line.trim().split(/\s+/).slice(5).join(' ')
    if (!parts) continue
    const clean = parts.endsWith(' (deleted)') ? parts.slice(0, -10) : parts
    if (clean.startsWith('/')) found.add(clean)
  }
  return {rawCount: lines.length, paths: [...found].sort()}
}

/** @param {string} text @returns {number} */
export function parseProcStatPpid(text) {
  if (typeof text !== 'string') throw new Error('stat line must be string')
  const idx = text.lastIndexOf(')')
  if (idx < 0) throw new Error('stat line missing closing paren')
  const tokens = text.slice(idx + 1).trim().split(/\s+/)
  const ppid = Number(tokens[1])
  if (!Number.isInteger(ppid) || ppid < 0) throw new Error('invalid ppid in stat line')
  return ppid
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xFFFFFFFF
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), 8 + data.length)
  return out
}

/** @param {number} width @param {number} height @param {any} rgbaBytes @returns {Buffer} */
export function encodePngFromRgba(width, height, rgbaBytes) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) throw new Error('invalid PNG dimensions')
  if (!rgbaBytes || rgbaBytes.length !== width * height * 4) throw new Error('rgba length mismatch')
  const rgba = Buffer.isBuffer(rgbaBytes) ? rgbaBytes : Buffer.from(rgbaBytes.buffer ?? rgbaBytes, rgbaBytes.byteOffset ?? 0, rgbaBytes.byteLength ?? rgbaBytes.length)
  const stride = width * 4
  const scan = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    scan[y * (stride + 1)] = 0
    rgba.copy(scan, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(scan)), pngChunk('IEND', Buffer.alloc(0))])
}

/** @param {number} width @param {number} height @param {any} rgba @returns {Buffer} */
export function makeSolidPng(width, height, rgba) {
  if (!Array.isArray(rgba) || rgba.length !== 4 || rgba.some(v => !Number.isInteger(v) || v < 0 || v > 255)) throw new Error('rgba tuple invalid')
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) throw new Error('invalid dimensions')
  const buf = Buffer.alloc(width * height * 4)
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = rgba[0]; buf[i + 1] = rgba[1]; buf[i + 2] = rgba[2]; buf[i + 3] = rgba[3]
  }
  return encodePngFromRgba(width, height, buf)
}

/** @param {Buffer} ppmBuffer @returns {Buffer} */
export function ppmToPng(ppmBuffer) {
  const buf = Buffer.isBuffer(ppmBuffer) ? ppmBuffer : Buffer.from(ppmBuffer)
  let i = 0
  const nextToken = () => {
    for (;;) {
      while (i < buf.length && (buf[i] === 0x20 || buf[i] === 0x09 || buf[i] === 0x0a || buf[i] === 0x0d)) i++
      if (i < buf.length && buf[i] === 0x23) {
        while (i < buf.length && buf[i] !== 0x0a) i++
        continue
      }
      break
    }
    const start = i
    while (i < buf.length && !(buf[i] === 0x20 || buf[i] === 0x09 || buf[i] === 0x0a || buf[i] === 0x0d || buf[i] === 0x23)) i++
    return buf.toString('ascii', start, i)
  }
  if (nextToken() !== 'P6') throw new Error('PPM must be P6')
  const width = Number(nextToken())
  const height = Number(nextToken())
  const maxval = Number(nextToken())
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0 || maxval !== 255) throw new Error('unsupported PPM dimensions/maxval')
  if (i >= buf.length) throw new Error('PPM missing pixel separator')
  if (buf[i] === 0x0d && buf[i + 1] === 0x0a) i += 2
  else i += 1
  const pixelBytes = width * height * 3
  if (buf.length - i < pixelBytes) throw new Error('PPM pixel data truncated')
  const rgba = Buffer.alloc(width * height * 4)
  for (let p = 0; p < width * height; p++) {
    rgba[p * 4] = buf[i + p * 3]
    rgba[p * 4 + 1] = buf[i + p * 3 + 1]
    rgba[p * 4 + 2] = buf[i + p * 3 + 2]
    rgba[p * 4 + 3] = 255
  }
  return encodePngFromRgba(width, height, rgba)
}

/** @param {string[]} paths @param {{platform: string, arch: string}} target @returns {string[]} */
export function findSharpNativeModules(paths, {platform, arch} = {}) {
  assert.ok(Array.isArray(paths), 'paths must be array')
  const found = new Set()
  for (const p of paths) {
    if (typeof p !== 'string') continue
    if (/libvips/i.test(p) || /sharp-(?:darwin|win32|linux)-[a-z0-9]+\.(?:node|dll|so|dylib)(?:\.|$)/i.test(p) || /[/\\]sharp[/\\][^/\\]+\.node$/i.test(p)) found.add(p)
  }
  return [...found]
}

/** @param {string[]} sharedObjects @returns {boolean} */
export function hasSystemModulesPositiveControl(sharedObjects) {
  if (!Array.isArray(sharedObjects) || sharedObjects.length <= 20) return false
  return sharedObjects.filter(p => typeof p === 'string' && /ntdll\.dll|kernel32\.dll|libc\.so|libsystem/i.test(p)).length >= 1
}

export function countSharpCacheEntries(cacheKeys) {
  if (!Array.isArray(cacheKeys)) throw new Error('cacheKeys must be array')
  return cacheKeys.filter(k => typeof k === 'string' && k.replaceAll('\\', '/').includes('/node_modules/sharp/')).length
}

/** @param {any[]} entries @returns {any} */
export function sumTreeMetrics(entries) {
  const out = {processCount: entries.length, workingSetKiB: 0, privateKiB: 0, pssKiB: 0}
  for (const e of entries) {
    if (!e) continue
    if (Number.isFinite(e.workingSetKiB)) out.workingSetKiB += e.workingSetKiB
    if (Number.isFinite(e.privateKiB)) out.privateKiB += e.privateKiB
    if (Number.isFinite(e.pssKiB)) out.pssKiB += e.pssKiB
  }
  return out
}

/** @param {Buffer} buffer @returns {any} */
export function inspectAppImageSquashfsHeader(buffer) {
  assert.ok(Buffer.isBuffer(buffer) && buffer.length >= 1024 * 1024, 'AppImage header buffer too small')
  assert.ok(buffer[0] === 0x7f && buffer.toString('ascii', 1, 4) === 'ELF', 'not ELF magic')
  assert.equal(buffer[4], 2, 'expected ELFCLASS64')
  assert.equal(buffer.readUInt16LE(18), 0x3e, 'expected x86-64 ELF machine')
  assert.ok(buffer[8] === 0x41 && buffer[9] === 0x49 && buffer[10] === 0x02, 'expected AppImage Type 2 magic')
  const needle = Buffer.from('hsqs', 'latin1')
  let pos = buffer.indexOf(needle, 0)
  while (pos !== -1 && pos + 64 <= buffer.length) {
    const compression = buffer.readUInt16LE(pos + 20)
    const blockSize = buffer.readUInt32LE(pos + 12)
    const sMajor = buffer.readUInt16LE(pos + 28)
    if (sMajor === 4 && compression >= 1 && compression <= 7 && blockSize >= 4096 && blockSize <= 1048576 && (blockSize & (blockSize - 1)) === 0) {
      return {compression, compressionName: compression === 4 ? 'xz' : compression === 1 ? 'gzip' : String(compression), blockSize, superblockOffset: pos}
    }
    pos = buffer.indexOf(needle, pos + 1)
  }
  throw new Error('valid squashfs superblock not found')
}

/** @param {Buffer} buffer @returns {any} */
export function evaluateAppImageXzHeader(buffer) {
  const h = inspectAppImageSquashfsHeader(buffer)
  return {passed: h.compression === 4 && h.blockSize === 1048576, ...h}
}

const QMP_PUNCT = {
  ' ': 'spc', '.': 'dot', '-': 'minus', '_': ['shift', 'minus'], '/': 'slash', '\\': 'backslash',
  ':': ['shift', 'semicolon'], ';': 'semicolon', '%': ['shift', '5'], '(': ['shift', '9'], ')': ['shift', '0'],
  '=': 'equal', '+': ['shift', 'equal'],
}

/** @param {string} text @returns {any} */
export function qmpKeySequence(text) {
  if (typeof text !== 'string') throw new Error('qmp text must be string')
  const out = []
  for (const ch of text) {
    if (/^[a-z0-9]$/.test(ch)) out.push([{type: 'qcode', data: ch}])
    else if (/^[A-Z]$/.test(ch)) out.push([{type: 'qcode', data: 'shift'}, {type: 'qcode', data: ch.toLowerCase()}])
    else if (Object.hasOwn(QMP_PUNCT, ch)) {
      const m = QMP_PUNCT[ch]
      if (typeof m === 'string') out.push([{type: 'qcode', data: m}])
      else out.push(m.map(d => ({type: 'qcode', data: d})))
    } else throw new Error(`unsupported qmp character: ${ch}`)
  }
  return out
}

/** @param {string} value @returns {string} */
export function shQuote(value) {
  if (typeof value !== 'string') throw new Error('shQuote expects string')
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

/** @param {any} r @returns {string} */
export function wfPath(r) {
  return r && typeof r.path === 'string' ? r.path.split('@')[0] : ''
}

// ---------- Guest runner internals (only used by main(), never by pure functions) ----------

const sleep = ms => new Promise(r => setTimeout(r, ms))

function bounded(promise, ms, label) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label || 'bounded timeout')), ms)
      timer.unref()
    }),
  ]).finally(() => { if (timer) clearTimeout(timer) })
}

function runPowerShell(script, timeoutMs = 60000) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {encoding: 'utf8', timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024})
  if (r.error) throw r.error
  if (r.status !== 0) {
    const err = new Error(`powershell exited ${r.status}: ${(r.stderr || '').slice(-800)}`)
    err.stdout = r.stdout
    throw err
  }
  return (r.stdout ?? '').trim()
}

function tryTool(cmd, args, options = {}) {
  try {
    const r = spawnSync(cmd, args, {encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024, ...options})
    return {status: r.status, signal: r.signal, stdout: r.stdout ?? '', stderr: r.stderr ?? ''}
  } catch (e) {
    return {error: String(e?.message ?? e)}
  }
}

function launchEnv(root) {
  const allowed = /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TMP|TEMP|LANG|LC_ALL|DISPLAY|XAUTHORITY|XDG_(RUNTIME_DIR|CONFIG_HOME|DATA_HOME|CACHE_HOME|SESSION_TYPE)|DBUS_SESSION_BUS_ADDRESS|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|USERPROFILE|USERNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|COMMONPROGRAMFILES|HOMEDRIVE|HOMEPATH)$/i
  const env = {...Object.fromEntries(Object.entries(process.env).filter(([k]) => allowed.test(k))), SHAKEINK_TEST_ROOT: root}
  delete env.NODE_OPTIONS
  delete env.ELECTRON_RUN_AS_NODE
  delete env.NODE_PATH
  return env
}

async function closeVisibleWindow(pid) {
  assert.ok(Number.isSafeInteger(pid) && pid > 0)
  const opts = {timeout: 90000}
  if (process.platform === 'win32') {
    const ps = `
      $ErrorActionPreference = 'Stop'
      $p = Get-Process -Id ${pid}
      for ($i=0; $i -lt 120; $i++) {
        $p.Refresh()
        if ($p.HasExited) {exit 1}
        if ($p.MainWindowHandle -ne 0) {
          Start-Sleep -Seconds 2
          if ($p.CloseMainWindow()) {exit 0}
        }
        Start-Sleep -Milliseconds 500
      }
      exit 1`
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], opts)
  } else if (process.platform === 'darwin') {
    const closeDir = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-close-'))
    try {
      const srcPath = join(closeDir, 'close.swift')
      const binPath = join(closeDir, 'closewin')
      await writeFile(srcPath, `
import AppKit
import Foundation
let pid: pid_t = ${pid}
for _ in 0..<120 {
  let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
  if windows.contains(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == pid &&
                              ($0[kCGWindowLayer as String] as? Int) == 0 }) {
    Thread.sleep(forTimeInterval: 2)
    exit(NSRunningApplication(processIdentifier: pid)?.terminate() == true ? 0 : 1)
  }
  Thread.sleep(forTimeInterval: 0.5)
}
exit(1)
`)
      await execFileAsync('/usr/bin/swiftc', ['-o', binPath, srcPath], {timeout: 60000, maxBuffer: 4 * 1024 * 1024})
      await execFileAsync(binPath, [], opts)
    } finally {
      await rm(closeDir, {recursive: true, force: true, maxRetries: 3}).catch(() => {})
    }
  } else {
    await execFileAsync('/usr/bin/python3', ['-c', `
import subprocess, time
from Xlib import display
from Xlib.protocol.event import ClientMessage
d = display.Display()
for _ in range(120):
    ids = subprocess.run(['xdotool','search','--onlyvisible','--pid','${pid}'],capture_output=True).stdout.split()
    for xid in ids:
        w = d.create_resource_object('window', int(xid))
        g = w.get_geometry()
        if g.width < 760 or g.height < 580: continue
        time.sleep(2)
        w.send_event(ClientMessage(window=w,client_type=d.intern_atom('WM_PROTOCOLS'),
            data=(32,[d.intern_atom('WM_DELETE_WINDOW'),0,0,0,0])))
        d.sync()
        raise SystemExit(0)
    time.sleep(.5)
raise SystemExit(1)`], opts)
  }
}

async function sha256Stream(path) {
  const hash = createHash('sha256')
  const fh = await open(path, 'r')
  try {
    const stream = fh.createReadStream()
    for await (const chunk of stream) hash.update(chunk)
  } finally {
    await fh.close().catch(() => {})
  }
  return hash.digest('hex')
}

function readPeMachine(filePath) {
  const fd = readFileSync(filePath)
  assert.ok(fd.length >= 64 && fd[0] === 0x4d && fd[1] === 0x5a, 'MZ header missing')
  const peOffset = fd.readUInt32LE(60)
  assert.ok(peOffset + 6 <= fd.length && fd.toString('ascii', peOffset, peOffset + 4) === 'PE\0\0', 'PE signature missing')
  return fd.readUInt16LE(peOffset + 4)
}

// The NSIS bootstrapper may be x86. Check the installed Electron binary.
export function windowsArchitecture(target, driverArch, machine, info) {
  const spec = targetSpec(target)
  assert.equal(spec.platform, 'win32')
  assert.equal(driverArch, spec.arch)
  if (target === 'win-arm64') {
    assert.match(info.OsName, /Windows 11\b/i)
    assert.match(info.CsSystemType, /\bARM64\b/i)
    assert.equal(machine, 0xaa64, 'installed exe must be ARM64')
    return 'ARM64 Windows OS running arm64 package natively'
  }
  assert.equal(machine, 0x8664, 'installed exe must be x64 PE machine 0x8664')
  return /ARM64/i.test(`${info.OsArchitecture ?? ''} ${info.CsSystemType ?? ''}`)
    ? 'ARM64 Windows OS running x64 package via OS emulation'
    : 'x64 Windows OS running x64 package natively'
}

export function verifyArmSharp(paths, libDir, readMachine = readPeMachine, actualDir = realpathSync.native(libDir)) {
  assert.equal(relative(libDir, actualDir), '', 'redirected Sharp installation')
  assert.ok(paths.some(p => basename(p) === 'sharp-win32-arm64.node'))
  assert.ok(paths.some(p => /^libvips.*\.dll$/i.test(basename(p))))
  for (const file of paths) {
    assert.equal(relative(libDir, dirname(file)), '', 'loaded Sharp library outside installation')
    assert.equal(readMachine(file), 0xaa64, 'Sharp library must be ARM64')
  }
}

function parseOsRelease(text) {
  const out = {}
  for (const line of text.split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (!m) continue
    out[m[1]] = m[2].replace(/^"|"$/g, '')
  }
  return out
}

function descendantPidsFromPairs(pairs, rootPid) {
  const children = new Map()
  for (const [pid, ppid] of pairs) {
    if (!children.has(ppid)) children.set(ppid, [])
    children.get(ppid).push(pid)
  }
  const result = []
  const queue = [rootPid]
  const seen = new Set([rootPid])
  while (queue.length) {
    const cur = queue.shift()
    result.push(cur)
    for (const child of children.get(cur) ?? []) {
      if (!seen.has(child)) { seen.add(child); queue.push(child) }
    }
  }
  return result
}

async function collectOsTree(rootPid, platform) {
  if (platform === 'linux') {
    const pairs = []
    for (const name of readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue
      try {
        const text = readFileSync(`/proc/${name}/stat`, 'utf8')
        pairs.push([Number(name), parseProcStatPpid(text)])
      } catch {}
    }
    const pids = descendantPidsFromPairs(pairs, rootPid)
    let treePssKiB = 0, treeRssKiB = 0, treePrivateKiB = 0
    for (const pid of pids) {
      try {
        const r = parseSmapsRollup(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))
        if (r.pssKiB !== null) treePssKiB += r.pssKiB
        if (r.rssKiB !== null) treeRssKiB += r.rssKiB
        treePrivateKiB += (r.privateCleanKiB ?? 0) + (r.privateDirtyKiB ?? 0)
      } catch {}
    }
    const mem = parseMeminfo(readFileSync('/proc/meminfo', 'utf8'))
    const swapUsedKiB = Math.max(0, (mem.swapTotalKiB ?? 0) - (mem.swapFreeKiB ?? 0))
    return {treeProcessCount: pids.length, treePssKiB, treeRssKiB, treePrivateKiB, memAvailableKiB: mem.memAvailableKiB ?? 0, swapUsedKiB}
  }
  if (platform === 'darwin') {
    const out = spawnSync('/bin/ps', ['-axo', 'pid=,ppid='], {encoding: 'utf8', timeout: 15000}).stdout ?? ''
    const pairs = []
    for (const line of out.split('\n')) {
      const t = line.trim().split(/\s+/).map(Number)
      if (t.length === 2 && t.every(Number.isFinite)) pairs.push([t[0], t[1]])
    }
    const pids = descendantPidsFromPairs(pairs, rootPid)
    let treeRssKiB = 0
    if (pids.length) {
      const rssOut = spawnSync('/bin/ps', ['-o', 'rss=', '-p', pids.join(',')], {encoding: 'utf8', timeout: 15000}).stdout ?? ''
      for (const line of rssOut.split('\n')) {
        const v = Number(line.trim())
        if (Number.isFinite(v) && v > 0) treeRssKiB += v
      }
    }
    const sw = spawnSync('/usr/sbin/sysctl', ['vm.swapusage'], {encoding: 'utf8'}).stdout ?? ''
    const m = /used\s*=\s*([\d.]+)\s*([KMGT])/i.exec(sw)
    const mult = {K: 1024, M: 1024 * 1024, G: 1024 * 1024 * 1024, T: 1024 * 1024 * 1024 * 1024}
    const swapUsedKiB = m ? Math.round(Number(m[1]) * mult[m[2].toUpperCase()] / 1024) : 0
    return {treeProcessCount: pids.length, treeRssKiB, swapUsedKiB}
  }
  const json = runPowerShell(`
    $root = ${Number(rootPid)}
    $all = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId
    $ids = New-Object System.Collections.Generic.HashSet[int]
    [void]$ids.Add($root)
    for ($i=0; $i -lt 20; $i++) {
      $changed = $false
      foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) { [void]$ids.Add([int]$p.ProcessId); $changed = $true } }
      if (-not $changed) { break }
    }
    $rows = @()
    foreach ($id in $ids) {
      $p = Get-Process -Id $id -ErrorAction SilentlyContinue
      if ($null -ne $p) { $rows += @{ workingSetKiB = [int64]($p.WorkingSet64 / 1024); privateKiB = [int64]($p.PrivateMemorySize64 / 1024) } }
    }
    $os = Get-CimInstance Win32_OperatingSystem
    @{ procs = $rows; freePhysicalKiB = [int64]$os.FreePhysicalMemory } | ConvertTo-Json -Depth 5 -Compress
  `)
  const parsed = JSON.parse(json)
  const rows = Array.isArray(parsed.procs) ? parsed.procs : (parsed.procs ? [parsed.procs] : [])
  const sums = sumTreeMetrics(rows.map(r => ({workingSetKiB: r.workingSetKiB, privateKiB: r.privateKiB})))
  return {treeProcessCount: rows.length, treeWorkingSetKiB: sums.workingSetKiB, treePrivateKiB: sums.privateKiB, freePhysicalKiB: parsed.freePhysicalKiB}
}

async function readNativeState(app) {
  return app.evaluate(() => {
    const rep = process.report.getReport()
    const mod = process.getBuiltinModule('module')
    const cache = mod && mod._cache ? mod._cache : null
    return {pid: process.pid, sharedObjects: (rep.sharedObjects || []).slice(), cacheKeys: cache ? Object.keys(cache) : []}
  })
}

function auxExternalNative(pid, platform, spec) {
  try {
    if (platform === 'darwin') {
      const r = tryTool('/usr/sbin/lsof', ['-p', String(pid)], {maxBuffer: 32 * 1024 * 1024})
      if (r.error || r.status !== 0) return {auxError: r.error || `lsof status ${r.status}`}
      const lines = r.stdout.split('\n').filter(l => /libvips|sharp-/.test(l))
      return {matchingLines: lines.length, libvipsLines: lines.filter(l => /libvips/i.test(l)).length}
    }
    if (platform === 'linux') {
      const text = readFileSync(`/proc/${pid}/maps`, 'utf8')
      const maps = parseProcMapsPaths(text)
      return {mapsSharpMatches: findSharpNativeModules(maps.paths, spec).length}
    }
    const out = runPowerShell(`try { (Get-Process -Id ${Number(pid)} -Module -ErrorAction Stop | ForEach-Object { $_.FileName }) -join [char]10 } catch { Write-Error $_.Exception.Message; exit 3 }`)
    const files = out ? out.split('\n').map(s => s.trim()).filter(Boolean) : []
    return {externalModulesCount: files.length, sharpMatches: findSharpNativeModules(files, spec).length}
  } catch (e) {
    return {auxError: String(e?.message ?? e)}
  }
}

function themeToSelect(theme) {
  assert.ok(['ink', 'paper', 'system'].includes(theme))
  return theme === 'ink' ? 'paper' : 'ink'
}

// Playwright evaluates this function in the renderer. A saved setting can
// precede React committing the controlled input, so inspect the DOM after IPC.
export async function onboardingThemeReady(value) {
  if (!document.documentElement.classList.contains(value)) return false
  const snapshot = await window.desktop.bootstrap()
  if (snapshot.settings.appearance.theme !== value || !document.documentElement.classList.contains(value)) return false
  const radios = Array.from(document.querySelectorAll('[role="dialog"] input[type="radio"][name="onboarding-theme"]'))
  const targets = radios.filter(input => input.value === value)
  if (targets.length !== 1 || radios.filter(input => input.checked).length !== 1) return false
  const input = targets[0]
  const dialog = input.closest('[role="dialog"]')
  return input.checked && !input.disabled && !!dialog && !dialog.querySelector('[role="alert"]')
}

function attachPageCounters(context, page) {
  const errors = {pageErrors: 0, crashes: 0, httpRequests: 0}
  context.on('weberror', () => { errors.pageErrors++ })
  page.on('crash', () => { errors.crashes++ })
  context.on('request', req => { if (/^https?:/i.test(req.url())) errors.httpRequests++ })
  return errors
}

async function appIdentity(app) {
  return app.evaluate(({app, BrowserWindow}) => {
    const main = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'shakeink://app/') ?? BrowserWindow.getAllWindows()[0]
    return {
      platform: process.platform, arch: process.arch, version: app.getVersion(), packaged: app.isPackaged,
      executable: process.execPath, appPath: app.getAppPath(), image: process.env.APPIMAGE, appDir: process.env.APPDIR,
      pid: process.pid, ppid: process.ppid,
      sandbox: main?.webContents.getLastWebPreferences().sandbox, visible: main?.isVisible(),
      sandboxDisabled: app.commandLine.hasSwitch('no-sandbox') || process.argv.some(a => /^--no-sandbox(?:=|$)/.test(a)),
      servers: process._getActiveHandles().filter(h => h.constructor?.name === 'Server' && h.listening && h.address()?.port).length,
      locale: app.getLocale(),
    }
  })
}

// Hold the process handle from the CIM snapshot through exit. The helper can
// terminate this exact instance only after the driver has verified the chain.
async function watchWindowsMain(mainPid, launcherPid) {
  assert.ok([launcherPid, mainPid].every(pid => Number.isSafeInteger(pid) && pid > 0))
  const script = `
    $ErrorActionPreference = 'Stop'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $p = [System.Diagnostics.Process]::GetProcessById(${mainPid})
    try {
      [void]$p.Handle
      $main = Get-CimInstance Win32_Process -Filter "ProcessId = ${mainPid}" | Select-Object ProcessId,ParentProcessId,ExecutablePath
      $shell = Get-CimInstance Win32_Process -Filter "ProcessId = ${launcherPid}" | Select-Object ProcessId,ParentProcessId,ExecutablePath
      if ($p.HasExited) { throw 'Electron exited before verification' }
      [Console]::WriteLine((@{main=$main; shell=$shell; systemRoot=$env:SystemRoot} | ConvertTo-Json -Depth 3 -Compress))
      [Console]::Out.Flush()
      $action = [Console]::ReadLine()
      if ($action -eq 'reap') { if (-not $p.HasExited) { $p.Kill() } }
      elseif ($action -ne 'read') { exit 2 }
      if (-not $p.WaitForExit(10000)) { $p.Kill(); exit 3 }
      [Console]::WriteLine($p.ExitCode)
    } finally { $p.Dispose() }
  `
  const helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {stdio: ['pipe','pipe','ignore']})
  const closed = once(helper, 'close')
  closed.catch(() => {})
  helper.stdin.on('error', () => {}) // EOF or nonzero helper exit below is fatal.
  const lines = createInterface({input: helper.stdout})[Symbol.asyncIterator]()
  const read = async () => {
    const line = await bounded(lines.next(), 30000, 'Windows process monitor timeout')
    assert.ok(!line.done, 'Windows process monitor closed before response')
    return JSON.parse(line.value)
  }
  const dispose = () => { if (helper.exitCode === null) helper.kill() }
  try {
    const proof = await read()
    const finish = async clean => {
      try {
        helper.stdin.end(clean ? 'reap\n' : 'read\n')
        const code = await read()
        assert.ok(Number.isInteger(code))
        assert.deepEqual(await bounded(closed, 5000, 'monitor exit timeout'), [0, null])
        return code
      } finally { dispose() }
    }
    return {proof, finish, dispose}
  } catch (error) { dispose(); throw error }
}

async function checkDriverIdentity(identity, spec, executable, handle, report) {
  const launcherPid = handle.child.pid
  const watcher = spec.platform === 'win32' && identity.pid !== launcherPid
    ? await watchWindowsMain(identity.pid, launcherPid) : null
  try {
    const mainPid = verifyLaunchPid(spec.platform, launcherPid, identity, executable, watcher?.proof)
    checkRuntimeIdentity(identity, spec, executable, mainPid)
    if (watcher) {
      const record = {step: report.step, launcherPid, mainPid, parentPid: identity.ppid, verified: true}
      report.windowsLaunches.push(record)
      handle.watcher = {...watcher, record}
    }
    return mainPid
  } catch (error) { watcher?.dispose(); throw error }
}

export async function normalQuit(handle, method = 'evaluate') {
  const {app, exitPromise, watcher} = handle
  if (method === 'close') await bounded(app.close(), 45000, 'app.close timeout')
  else await app.evaluate(({app}) => { setTimeout(() => app.quit(), 50) })
  const [code, signal] = await bounded(exitPromise, method === 'close' ? 10000 : 45000, 'normal quit timeout')
  if (watcher) {
    watcher.record.launcherExit = code
    watcher.record.mainExit = await watcher.finish(false)
    assert.equal(watcher.record.mainExit, 0, 'Electron exit code')
  }
  assert.deepEqual({code, signal}, {code: 0, signal: null}, 'launcher exit code/signal')
  if (method !== 'close') await app.close().catch(() => {})
  return {code, signal}
}

async function closeAndReapHandle(h, timeoutMs = 5000) {
  if (!h) return
  const {app, child, watcher} = h
  if (watcher && watcher.record.launcherExit === undefined) await watcher.finish(true).catch(() => {})
  if (child && child.exitCode === null && child.signalCode === null) {
    try { child.kill('SIGKILL') } catch {}
  }
  if (app) await bounded(app.close().catch(() => {}), timeoutMs, 'stage cleanup').catch(() => {})
}

async function launchReady(electron, spec, executable, cwd, root, readyTimeoutMs, args = []) {
  const app = await electron.launch({executablePath: executable, args, cwd, env: launchEnv(root), chromiumSandbox: true, timeout: readyTimeoutMs})
  const child = app.process()
  const exitPromise = once(child, 'exit')
  exitPromise.catch(() => {})
  try {
    const context = app.context()
    context.setDefaultTimeout(readyTimeoutMs)
    const page = await app.firstWindow({timeout: readyTimeoutMs})
    const errors = attachPageCounters(context, page)
    await context.setOffline(true)
    const dialog = page.getByRole('dialog', {name: '选择主题', exact: true})
    await dialog.waitFor({state: 'visible'})
    await page.getByRole('button', {name: /^账号菜单/, includeHidden: true}).first().waitFor({state: 'attached', timeout: readyTimeoutMs})
    return {app, child, exitPromise, context, page, errors, dialog}
  } catch (error) {
    await closeAndReapHandle({app, child})
    throw error
  }
}

// Executed in the packaged renderer. Only an opaque ID crosses back into the
// driver for comparison. Neither this ID nor the synthetic row goes in evidence.
async function rendererPrompt({prompt, method, id}) {
  const create = method === 'POST'
  const response = await fetch('/api/admin/prompts', create
    ? {method, headers: {'content-type': 'application/json'}, body: JSON.stringify(prompt)}
    : {method})
  if (response.status !== (create ? 201 : 200)) return null
  const data = await response.json()
  const rows = create ? [data.prompt] : data.prompts.filter(row => row.key === prompt.key)
  const row = rows[0]
  if (rows.length !== 1 || !row || typeof row.id !== 'string' || !row.id || (!create && row.id !== id)) return null
  if (row.key !== prompt.key || row.name !== prompt.name || row.content !== prompt.content ||
      row.source !== 'user' || row.version !== 1 || row.enabled !== true) return null
  return row.id
}

async function workingSetKiB(app) {
  const values = await app.evaluate(({app}) => app.getAppMetrics().map(m => m.memory.workingSetSize))
  assert.ok(values.length && values.every(n => Number.isFinite(n) && n >= 0))
  const total = values.reduce((sum, n) => sum + n, 0)
  assert.ok(total > 0)
  return total
}

async function measureFirstWrite(handle, prompt, run, timeoutMs) {
  const began = performance.now()
  let done = false
  const write = bounded(handle.page.evaluate(rendererPrompt, {prompt, method: 'POST'}), timeoutMs, 'POST timeout')
    .finally(() => { run.writeMs = performance.now() - began; done = true })
  // Sample independently of the renderer, without delaying the completion
  // measurement for an outstanding poll or adding the polling interval to writeMs.
  const samples = []
  const poll = async () => {
    do {
      samples.push(await workingSetKiB(handle.app))
      if (!done) await Promise.race([write, sleep(WRITE_SAMPLE_INTERVAL_MS)])
    } while (!done)
  }
  const onCompletion = write.then(async id => {
    run.writeKiB = await workingSetKiB(handle.app)
    return id
  })
  const [id] = await Promise.all([onCompletion, poll()])
  run.writePeakKiB = Math.max(...samples, run.writeKiB)
  run.writeSamples = samples.length + 1
  run.writeSampleIntervalMs = WRITE_SAMPLE_INTERVAL_MS
  run.created = Boolean(id)
  assert.ok(run.created)
  return id
}

export async function runPersistence({electron, spec, launchPath, readyTimeoutMs, report}) {
  const result = report.persistence = {first: {}, reopen: {}, passed: false}
  const prompt = {key: 'user.release-' + randomUUID(), name: '离线写入校验', content: randomUUID()}
  let stage = 'isolation'
  try {
    const cwd = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-write-'))
    const root = join(cwd, 'data')
    let id
    try {
      assert.ok(!existsSync(root))
      for (const phase of ['first', 'reopen']) {
        const run = result[phase]
        stage = phase + ' launch'
        const started = performance.now()
        const handle = await launchReady(electron, spec, launchPath, cwd, root, readyTimeoutMs)
        try {
          run.readyMs = performance.now() - started
          const {app, page, errors} = handle
          run.readyKiB = await workingSetKiB(app)
          stage = phase + ' identity'
          assert.ok(page.url() === 'shakeink://app/')
          await checkDriverIdentity(await appIdentity(app), spec, launchPath, handle, report)
          const dataRoot = await page.evaluate(async () => (await window.desktop.bootstrap()).dataRoot)
          run.rootVerified = await realpath(dataRoot) === await realpath(root)
          assert.ok(run.rootVerified)
          if (phase === 'first') {
            stage = 'first write'
            id = await measureFirstWrite(handle, prompt, run, readyTimeoutMs)
          }
          stage = phase + ' read'
          const readStart = performance.now()
          const readId = await bounded(page.evaluate(rendererPrompt, {prompt, method: 'GET', id}), readyTimeoutMs, 'GET timeout')
          run.readMs = performance.now() - readStart
          run.readKiB = await workingSetKiB(app)
          run.matched = Boolean(id && readId === id)
          assert.ok(run.matched)
          assert.equal(errors.pageErrors + errors.crashes + errors.httpRequests, 0)
          stage = phase + ' exit'
          await normalQuit(handle)
          run.cleanExit = true
        } finally {
          if (!run.cleanExit) await closeAndReapHandle(handle)
        }
      }
      stage = 'cleanup'
    } finally {
      await rm(cwd, {recursive: true, force: true, maxRetries: 3})
    }
    stage = 'measurements'
    checkPersistence(result)
    result.passed = true
  } catch {
    // Avoid propagating paths, Playwright arguments or renderer payloads.
    throw new Error('persistence probe failed at ' + stage)
  }
}

async function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch {
    process.exitCode = 2
    return
  }
  const evidence = resolve(options.evidence)
  const spec = targetSpec(options.target)
  const report = {
    schemaVersion: 1, target: options.target, sourceCommit: options.sourceCommit,
    expectedSha256: options.expectedSha256, installerSha256: null, installerSize: null,
    executableSha256: null, launchPath: null, startedAt: new Date().toISOString(), completedAt: null,
    step: 'init', passed: false,
    args: {target: options.target, pairs: options.pairs, maxMedianKiB: options.maxMedianKiB, maxSingleKiB: options.maxSingleKiB, readyTimeoutMs: options.readyTimeoutMs},
    guest: null, osInfoFile: 'os-info.json', ordinary: null, memory: null, theme: null, sharpLazy: null,
    localeFallback: null, screenshots: ['vm-first.png', 'vm-reopen.png'], cleanupWarnings: [], windowsLaunches: [],
  }

  const cleanupTemp = async dir => {
    if (!dir) return
    try { await rm(dir, {recursive: true, force: true, maxRetries: 3}) }
    catch (e) { report.cleanupWarnings.push(`${dir}: ${String(e?.message ?? e)}`) }
  }

  try {
    await mkdir(evidence, {recursive: true})
    report.step = 'identity'
    assert.equal(process.platform, spec.platform, 'guest platform mismatch')
    assert.equal(process.arch, spec.arch, 'guest arch mismatch')
    const driverRequire = createRequire(join(resolve(options.driverRoot), 'package.json'))
    const { _electron: electron } = driverRequire('playwright')
    assert.ok(electron, 'playwright _electron missing from driver root')
    const readyTimeoutMs = options.readyTimeoutMs

    const osInfo = {
      nodeVersion: process.version, startedAt: report.startedAt, cpuCount: cpus().length,
      totalmemBytes: totalmem(), freememBytes: freemem(), osType: osType(), osRelease: osRelease(),
      arch: process.arch, platform: process.platform, osArchNote: null,
    }
    if (spec.platform === 'darwin') {
      osInfo.swVers = tryTool('/usr/bin/sw_vers', []).stdout
      osInfo.unameMachine = tryTool('/usr/bin/uname', ['-m']).stdout.trim()
      osInfo.procTranslated = tryTool('/usr/sbin/sysctl', ['-in', 'sysctl.proc_translated'])
      if (options.target === 'mac-arm64') {
        osInfo.optionalArm64 = tryTool('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64']).stdout.trim()
        assert.equal(osInfo.unameMachine, 'arm64')
        assert.equal(osInfo.optionalArm64, '1')
        assert.equal(osInfo.procTranslated.status, 0)
        assert.equal(osInfo.procTranslated.stdout.trim(), '0')
      } else {
        osInfo.cpuVendor = tryTool('/usr/sbin/sysctl', ['-n', 'machdep.cpu.vendor']).stdout.trim()
        assert.equal(osInfo.unameMachine, 'x86_64')
        assert.equal(osInfo.cpuVendor, 'GenuineIntel')
        assert.equal(osInfo.procTranslated.status, 0)
        assert.ok(osInfo.procTranslated.stdout.trim() === '' || osInfo.procTranslated.stdout.trim() === '0')
      }
      osInfo.hwNcpu = tryTool('/usr/sbin/sysctl', ['-n', 'hw.ncpu']).stdout.trim()
      osInfo.hwMemsize = tryTool('/usr/sbin/sysctl', ['-n', 'hw.memsize']).stdout.trim()
    } else if (spec.platform === 'linux') {
      osInfo.osReleaseParsed = parseOsRelease(readFileSync('/etc/os-release', 'utf8'))
      osInfo.unameMachine = tryTool('/usr/bin/uname', ['-m']).stdout.trim()
      assert.equal(osInfo.unameMachine, 'x86_64')
      const mem = parseMeminfo(readFileSync('/proc/meminfo', 'utf8'))
      osInfo.meminfo = mem
      const un = tryTool('unshare', ['-Ur', 'true'])
      assert.equal(un.status, 0, `unshare -Ur true failed: ${un.stderr}`)
      osInfo.usernsUnshareOk = true
    } else {
      const psInfo = JSON.parse(runPowerShell(`Get-ComputerInfo -Property OsName,OsVersion,OsArchitecture,CsSystemType,CsNumberOfLogicalProcessors,CsTotalPhysicalMemory | ConvertTo-Json -Compress`))
      osInfo.computerInfo = psInfo
      osInfo.installerPeMachine = null
    }

    const installerPath = await realpath(options.installer)
    assert.ok((await lstat(installerPath)).isFile(), 'installer not regular file')
    const installerSize = (await stat(installerPath)).size
    const installerSha256 = await sha256Stream(installerPath)
    assert.equal(installerSha256, options.expectedSha256, 'installer SHA-256 mismatch')
    report.installerSha256 = installerSha256
    report.installerSize = installerSize

    const launchPath = await realpath(options.executable)
    assert.ok((await lstat(launchPath)).isFile(), 'executable not regular file')
    report.launchPath = launchPath
    if (spec.platform === 'linux') {
      const executableSha256 = await sha256Stream(launchPath)
      assert.equal(executableSha256, installerSha256, 'Linux running AppImage bytes must equal installer bytes')
      report.executableSha256 = executableSha256
    }
    if (spec.platform === 'win32') {
      osInfo.installerPeMachine = readPeMachine(installerPath)
      osInfo.executablePeMachine = readPeMachine(launchPath)
      osInfo.osArchNote = windowsArchitecture(spec.target, process.arch, osInfo.executablePeMachine, osInfo.computerInfo)
      const pkgJson = JSON.parse(readFileSync(join(dirname(launchPath), 'resources', 'app', 'package.json'), 'utf8'))
      assert.equal(pkgJson.version, '0.2.0', 'installed resources/app package.json version')
    }
    report.guest = {...osInfo, osArchNote: osInfo.osArchNote}
    await writeFile(join(evidence, 'os-info.json'), JSON.stringify(osInfo, null, 2) + '\n')

    report.step = 'ordinary'
    {
      const cwdOrd = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-cwd-'))
      const root = join(cwdOrd, 'data')
      let child = null
      let forcedCleanup = false
      let stopMarkerPoll = false
      try {
        child = spawn(launchPath, [], {cwd: cwdOrd, env: launchEnv(root), stdio: 'ignore'})
        const ordExitPromise = once(child, 'exit')
        ordExitPromise.catch(() => {})
        const earlyExitOrError = ordExitPromise.then(
          pair => { throw new Error('ordinary launch early exit ' + JSON.stringify(pair)) },
          err => { throw new Error('ordinary launch spawn error: ' + String(err?.message ?? err)) },
        )
        const began = Date.now()
        let markerBytes = null
        const waitMarker = async () => {
          while (!stopMarkerPoll) {
            try {
              const st = await lstat(join(root, 'shakeink-app.json'))
              if (st.isFile() && st.size > 0) { markerBytes = st.size; return }
            } catch {}
            if (Date.now() - began > readyTimeoutMs) throw new Error('ordinary launch marker timeout')
            await sleep(500)
          }
        }
        await Promise.race([waitMarker(), earlyExitOrError])
        await closeVisibleWindow(child.pid)
        const [code, signal] = await bounded(ordExitPromise, 45000, 'ordinary exit timeout')
        assert.equal(signal, null)
        assert.equal(code, 0)
        report.ordinary = {windowObserved: true, exit: {code, signal}, forcedCleanup: false, markerName: 'shakeink-app.json', markerBytes}
      } catch (err) {
        if (child && child.exitCode === null && child.signalCode === null) forcedCleanup = true
        throw err
      } finally {
        stopMarkerPoll = true
        if (child && child.exitCode === null && child.signalCode === null) {
          try { child.kill('SIGKILL') } catch {}
          await bounded(once(child, 'exit'), 3000, 'kill exit timeout').catch(() => {})
          if (report.ordinary) report.ordinary.forcedCleanup = true
        }
        await cleanupTemp(cwdOrd)
      }
    }

    report.step = 'memory'
    {
      let baselineLaunchPath = null
      let baselineFileSha256 = null
      if (options.baselineExecutable) {
        baselineLaunchPath = await realpath(options.baselineExecutable)
        assert.ok((await lstat(baselineLaunchPath)).isFile(), 'baseline executable not regular file')
        assert.notEqual(baselineLaunchPath, launchPath, 'baseline must differ from new launchPath')
        baselineFileSha256 = await sha256Stream(baselineLaunchPath)
        if (spec.platform === 'linux') assert.notEqual(baselineFileSha256, installerSha256, 'Linux baseline must not equal new AppImage')
      }

      const measureRun = async (executablePath, kind, pairIndex) => {
        const armReal = await realpath(executablePath)
        const cwdM = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-mem-'))
        const rootM = join(cwdM, 'data')
        let app = null
        let handle = null
        let exited = false
        try {
          const began = performance.now()
          app = await electron.launch({executablePath: armReal, args: [], cwd: cwdM, env: launchEnv(rootM), chromiumSandbox: true, timeout: readyTimeoutMs})
          const child = app.process()
          const exitPromise = once(child, 'exit')
          exitPromise.catch(() => {})
          handle = {app, child, exitPromise}
          const context = app.context()
          context.setDefaultTimeout(readyTimeoutMs)
          const page = await app.firstWindow({timeout: readyTimeoutMs})
          const errors = attachPageCounters(context, page)
          await context.setOffline(true)
          await page.getByRole('dialog', {name: '选择主题', exact: true}).waitFor({state: 'visible'})
          await page.getByRole('button', {name: /^账号菜单/, includeHidden: true}).first().waitFor({state: 'attached', timeout: readyTimeoutMs})
          const readyMs = performance.now() - began
          assert.equal(page.url(), 'shakeink://app/')
          await page.waitForTimeout(5000)
          const identity = await appIdentity(app)
          const metrics = await app.evaluate(({app}) => app.getAppMetrics().map(x => ({type: x.type, workingSetKiB: x.memory.workingSetSize, privateKiB: x.memory.privateBytes ?? null})))
          // Sample at ready + 5s, before waiting for a separate PowerShell process.
          const mainPid = await checkDriverIdentity(identity, spec, armReal, handle, report)
          const workingSetKiB = metrics.reduce((sum, m) => sum + m.workingSetKiB, 0)
          const osTree = await collectOsTree(mainPid, spec.platform)
          const probe = await page.evaluate(async () => {
            const b = await window.desktop.bootstrap()
            const r = await fetch('/api/novels')
            const data = await r.json()
            return {root: b.dataRoot, models: b.models.length, novels: r.ok && Array.isArray(data.novels) ? data.novels.length : null, theme: b.settings.appearance.theme}
          })
          assert.equal(probe.models, 0, 'measure run models must be 0')
          assert.equal(probe.novels, 0, 'measure run /api/novels must return empty array')
          assert.ok(probe.theme === 'ink' || probe.theme === 'paper', 'measure run theme must be ink or paper')
          assert.equal(await realpath(probe.root), await realpath(rootM), 'measure dataRoot realpath')
          assert.equal(errors.pageErrors + errors.crashes + errors.httpRequests, 0, 'measure run errors')
          const exit = await normalQuit(handle)
          exited = true
          const privVals = metrics.map(m => m.privateKiB).filter(v => typeof v === 'number')
          const privateMetrics = {totalPrivateKiB: privVals.length === metrics.length ? privVals.reduce((a, b) => a + b, 0) : null}
          return {
            kind, pairIndex, workingSetKiB, privateMetrics, osTree, readyMs, locale: identity.locale,
            metrics, identitySummary: makeIdentitySummary(identity), exit, errors: makeErrors(errors), forcedCleanup: false, passed: true,
          }
        } finally {
          if (!exited && app) {
            await closeAndReapHandle(handle ?? {app, child: app.process()})
          }
          await cleanupTemp(cwdM)
        }
      }

      const n = options.pairs
      const newSamplesDetail = [], baselineSamplesDetail = []
      for (let k = 0; k < n; k++) {
        const order = baselineLaunchPath ? (k % 2 === 0 ? ['baseline', 'new'] : ['new', 'baseline']) : ['new']
        for (const kind of order) {
          const sample = await measureRun(kind === 'new' ? launchPath : baselineLaunchPath, kind, k)
          if (kind === 'new') newSamplesDetail.push(sample)
          else baselineSamplesDetail.push(sample)
        }
      }
      const newSamples = newSamplesDetail.map(s => s.workingSetKiB)
      const baselineSamples = baselineLaunchPath ? baselineSamplesDetail.map(s => s.workingSetKiB) : null
      const gate = evaluateMemoryGate({newSamplesKiB: newSamples, baselineSamplesKiB: baselineSamples, maxMedianKiB: options.maxMedianKiB, maxSingleKiB: options.maxSingleKiB})
      report.memory = {pairs: n, newSamples, baselineSamples, baselineFileSha256, newSamplesDetail, baselineSamplesDetail, gate}
      report.startup = evaluateStartupGate(options.target, newSamplesDetail, n)
    }

    report.step = 'theme'
    {
      const cwdTheme = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-theme-'))
      const rootTheme = join(cwdTheme, 'data')
      const liveHandles = []
      try {
        const firstLaunch = await launchReady(electron, spec, launchPath, cwdTheme, rootTheme, readyTimeoutMs)
        liveHandles.push(firstLaunch)
        const {app: app1, page: page1, errors: err1, dialog: dlg1} = firstLaunch
        assert.equal(page1.url(), 'shakeink://app/')
        const identity1 = await appIdentity(app1)
        await checkDriverIdentity(identity1, spec, launchPath, firstLaunch, report)
        const state = await page1.evaluate(async () => {
          const b = await window.desktop.bootstrap()
          const r = await fetch('/api/novels')
          const data = await r.json()
          return {theme: b.settings.appearance.theme, models: b.models.length, novels: r.ok && Array.isArray(data.novels) ? data.novels.length : null}
        })
        assert.equal(state.models, 0)
        assert.equal(state.novels, 0)
        const selected = themeToSelect(state.theme)
        const radio = dlg1.getByRole('radio', {name: selected === 'ink' ? '玄墨' : '宣纸', exact: true})
        await radio.click()
        await page1.waitForFunction(onboardingThemeReady, selected)
        assert.equal(await radio.isChecked(), true)
        await page1.screenshot({path: join(evidence, 'vm-first.png')})
        assert.equal(err1.pageErrors + err1.crashes + err1.httpRequests, 0)
        const exitFirst = await normalQuit(firstLaunch, 'close')
        const firstRecord = {theme: selected, locale: identity1.locale, exit: exitFirst, identitySummary: makeIdentitySummary(identity1), errors: makeErrors(err1), models: state.models, novels: state.novels}

        const secondLaunch = await launchReady(electron, spec, launchPath, cwdTheme, rootTheme, readyTimeoutMs)
        liveHandles.push(secondLaunch)
        const {app: app2, page: page2, errors: err2, dialog: dlg2} = secondLaunch
        assert.equal(page2.url(), 'shakeink://app/')
        const identity2 = await appIdentity(app2)
        await checkDriverIdentity(identity2, spec, launchPath, secondLaunch, report)
        const state2 = await page2.evaluate(async () => {
          const b = await window.desktop.bootstrap()
          return {theme: b.settings.appearance.theme, models: b.models.length}
        })
        assert.equal(state2.theme, selected)
        assert.equal(state2.models, 0)
        const radio2 = dlg2.getByRole('radio', {name: selected === 'ink' ? '玄墨' : '宣纸', exact: true})
        assert.equal(await radio2.isChecked(), true)
        assert.equal(await page2.evaluate(v => document.documentElement.classList.contains(v), selected), true)
        assert.equal(await page2.evaluate(onboardingThemeReady, selected), true)
        report.themeConverged = true
        await page2.screenshot({path: join(evidence, 'vm-reopen.png')})
        assert.equal(err2.pageErrors + err2.crashes + err2.httpRequests, 0)
        const exitReopen = await normalQuit(secondLaunch, 'close')
        report.theme = {initialTheme: state.theme, savedTheme: selected, first: firstRecord, reopen: {theme: selected, locale: identity2.locale, exit: exitReopen, identitySummary: makeIdentitySummary(identity2), errors: makeErrors(err2)}}
      } finally {
        for (const h of liveHandles) await closeAndReapHandle(h)
        await cleanupTemp(cwdTheme)
      }
    }

    report.step = 'sharp-lazy'
    {
      const cwdSharp = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-sharp-'))
      const rootSharp = join(cwdSharp, 'data')
      const liveHandles = []
      try {
        const runSharp = await launchReady(electron, spec, launchPath, cwdSharp, rootSharp, readyTimeoutMs)
        liveHandles.push(runSharp)
        const {app, errors, page} = runSharp
        assert.equal(page.url(), 'shakeink://app/')
        const identity = await appIdentity(app)
        const mainPid = await checkDriverIdentity(identity, spec, launchPath, runSharp, report)

        const beforeRaw = await readNativeState(app)
        assert.equal(beforeRaw.pid, mainPid)
        const systemOkBefore = hasSystemModulesPositiveControl(beforeRaw.sharedObjects)
        const sharpNativeBefore = findSharpNativeModules(beforeRaw.sharedObjects, spec)
        const sharpCacheBefore = countSharpCacheEntries(beforeRaw.cacheKeys)
        assert.equal(systemOkBefore, true, 'before system module positive control')
        assert.equal(sharpNativeBefore.length, 0, 'sharp native modules must not be loaded at ready')
        assert.equal(sharpCacheBefore, 0, 'sharp module cache entries must be 0 at ready')
        const auxBefore = auxExternalNative(mainPid, spec.platform, spec)

        const avatarPath = join(cwdSharp, 'avatar.png')
        await writeFile(avatarPath, makeSolidPng(40, 60, [196, 171, 133, 255]))
        await app.evaluate(({dialog}, filePath) => {
          const original = dialog.showOpenDialog
          const wrapper = async (...args) => {
            dialog.showOpenDialog = original
            return {canceled: false, filePaths: [filePath]}
          }
          wrapper.__shakeinkWasTemporary = true
          dialog.showOpenDialog = wrapper
          if (dialog.showOpenDialog !== wrapper || dialog.showOpenDialog.__shakeinkWasTemporary !== true) {
            throw new Error('dialog.showOpenDialog replacement failed')
          }
        }, avatarPath)

        const draft = await page.evaluate(async () => {
          const r = await window.desktop.chooseAvatar(crypto.randomUUID(), null)
          return {draftId: r.draftId, width: r.width, height: r.height, bytes: r.bytes, previewDataUrlPrefixOk: r.previewDataUrl.startsWith('data:image/png;base64,')}
        })
        assert.ok(typeof draft.draftId === 'string' && draft.draftId.length > 0)
        assert.equal(draft.width, 40)
        assert.equal(draft.height, 60)
        assert.ok(draft.bytes > 0)
        assert.equal(draft.previewDataUrlPrefixOk, true)

        const restored = await app.evaluate(({dialog}) => dialog.showOpenDialog.__shakeinkWasTemporary !== true)
        assert.equal(restored, true)

        const afterRaw = await readNativeState(app)
        assert.equal(afterRaw.pid, mainPid)
        const systemOkAfter = hasSystemModulesPositiveControl(afterRaw.sharedObjects)
        const sharpNativeAfter = findSharpNativeModules(afterRaw.sharedObjects, spec)
        const sharpCacheAfter = countSharpCacheEntries(afterRaw.cacheKeys)
        assert.equal(systemOkAfter, true)
        assert.ok(sharpNativeAfter.length > 0, 'sharp native binding must be loaded after image processing')
        if (spec.target === 'win-arm64') {
          const libDir = join(dirname(launchPath), 'resources/app/node_modules/@img/sharp-win32-arm64/lib')
          verifyArmSharp(sharpNativeAfter.map(p => realpathSync.native(p)), libDir)
        }
        assert.ok(sharpCacheAfter > 0, 'sharp module cache entries must be > 0 after image processing')
        const auxAfter = auxExternalNative(mainPid, spec.platform, spec)

        assert.equal(errors.pageErrors + errors.crashes + errors.httpRequests, 0)
        const exit = await normalQuit(runSharp)
        report.sharpLazy = {
          before: {pid: beforeRaw.pid, systemOk: systemOkBefore, sharpCacheEntries: sharpCacheBefore, sharpMatches: sharpNativeBefore, sharedObjectsCount: beforeRaw.sharedObjects.length},
          after: {systemOk: systemOkAfter, sharpCacheEntries: sharpCacheAfter, sharpMatches: sharpNativeAfter, sharedObjectsCount: afterRaw.sharedObjects.length},
          auxBefore, auxAfter, draft, restored, exit, errors: makeErrors(errors), passed: true,
        }
      } finally {
        for (const h of liveHandles) await closeAndReapHandle(h)
        await cleanupTemp(cwdSharp)
      }
    }

    report.step = 'locale-fallback'
    {
      const cwdLoc = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-loc-'))
      const rootLoc = join(cwdLoc, 'data')
      const liveHandles = []
      try {
        const runLoc = await launchReady(electron, spec, launchPath, cwdLoc, rootLoc, readyTimeoutMs, ['--lang=ja'])
        liveHandles.push(runLoc)
        const {app, errors, page} = runLoc
        assert.equal(page.url(), 'shakeink://app/')
        const identity = await appIdentity(app)
        await checkDriverIdentity(identity, spec, launchPath, runLoc, report)
        const models = await page.evaluate(async () => (await window.desktop.bootstrap()).models.length)
        assert.equal(models, 0)
        assert.equal(errors.pageErrors + errors.crashes + errors.httpRequests, 0)
        const exit = await normalQuit(runLoc)
        report.localeFallback = {locale: identity.locale, exit, identitySummary: makeIdentitySummary(identity), errors: makeErrors(errors), passed: true}
      } finally {
        for (const h of liveHandles) await closeAndReapHandle(h)
        await cleanupTemp(cwdLoc)
      }
    }

    for (const name of ['vm-first.png', 'vm-reopen.png']) {
      const st = await lstat(join(evidence, name))
      assert.ok(st.isFile() && st.size > 0, `screenshot missing: ${name}`)
    }
    report.step = 'persistence'
    await runPersistence({electron, spec, launchPath, readyTimeoutMs, report})
    completeAcceptance(report)
  } catch (error) {
    report.passed = false
    report.failure = {step: report.step, message: String(error?.message ?? error), stack: String(error?.stack ?? '').slice(0, 4000)}
    process.exitCode = 1
  } finally {
    report.completedAt = new Date().toISOString()
    await mkdir(evidence, {recursive: true})
    await writeFile(join(evidence, 'guest-accept.json'), JSON.stringify(report, null, 2) + '\n')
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
  main().catch(() => {
    process.exitCode = process.exitCode || 1
  })
}
