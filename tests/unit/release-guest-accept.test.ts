import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, writeFileSync, rmSync, mkdirSync, readdirSync} from 'node:fs'
import {EventEmitter} from 'node:events'
import {runInNewContext} from 'node:vm'
import {tmpdir} from 'node:os'
import {join, resolve, relative, dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import * as mod from '../../scripts/release-guest-accept.mjs'

const mm: any = mod
const require = createRequire(import.meta.url)
const sharp = require('sharp')
const projectRoot = resolve(import.meta.dirname, '../..')

const HEX64 = 'a'.repeat(64)
const HEX40 = 'b'.repeat(40)

function basePairs(): Array<[string, string]> {
  return [
    ['--target', 'mac-arm64'],
    ['--installer', '/tmp/a.dmg'],
    ['--executable', '/tmp/a.app/Contents/MacOS/app'],
    ['--evidence', '/tmp/evidence'],
    ['--expected-sha256', HEX64],
    ['--source-commit', HEX40],
    ['--driver-root', '/tmp/driver'],
  ]
}

function buildArgv(extra: string[] = [], dropKeys: string[] = []): string[] {
  const out: string[] = []
  for (const [k, v] of basePairs()) {
    if (dropKeys.includes(k)) continue
    out.push(k, v)
  }
  return [...out, ...extra]
}

const isExit2 = (err: any) => err?.exitCode === 2

test('RGA-U01 parseArgs defaults and assignment forms', () => {
  const pairs = basePairs()
  const mixed: string[] = []
  pairs.forEach(([k, v], i) => {
    if (i % 2 === 0) mixed.push(k, v)
    else mixed.push(`${k}=${v}`)
  })
  const opts = mm.parseArgs(mixed)
  assert.equal(opts.target, 'mac-arm64')
  assert.equal(opts.expectedSha256, HEX64)
  assert.equal(opts.sourceCommit, HEX40)
  assert.equal(opts.pairs, 5)
  assert.equal(opts.maxMedianKiB, 983040)
  assert.equal(opts.maxSingleKiB, 1146880)
  assert.equal(opts.readyTimeoutMs, 90000)
  assert.equal(opts.baselineExecutable, undefined)

  const upper = mm.parseArgs(buildArgv().map(v => (v === HEX64 ? 'A'.repeat(64) : v === HEX40 ? 'B'.repeat(40) : v)))
  assert.equal(upper.expectedSha256, 'a'.repeat(64))
  assert.equal(upper.sourceCommit, 'b'.repeat(40))
  const ciSame = mm.parseArgs(buildArgv(['--ci-source-commit', HEX40]))
  assert.equal(ciSame.sourceCommit, HEX40)
})

test('RGA-U02 parseArgs negative inputs throw exitCode 2', () => {
  const cases: string[][] = [
    buildArgv(['--bogus']),
    buildArgv(['--target', 'mac-arm64']),
    buildArgv(['--installer']),
    buildArgv(['--installer', '--executable', '/x']),
    buildArgv(['extra']),
    buildArgv(['--pairs', '4']),
    buildArgv(['--pairs', '1']),
    buildArgv(['--pairs', '0']),
    buildArgv(['--pairs', '-3']),
    buildArgv(['--pairs', '3.5']),
    buildArgv(['--pairs', 'abc']),
    buildArgv(['--expected-sha256', 'xyz']),
    buildArgv(['--expected-sha256', 'a'.repeat(63)]),
    buildArgv(['--source-commit', 'a'.repeat(39)]),
    buildArgv(['--target', 'linux-arm64']),
    buildArgv(['--ci-source-commit', 'c'.repeat(40)]),
    buildArgv(['--max-median-kib', '0']),
    buildArgv(['--max-single-kib', '1.5']),
    buildArgv(['--ready-timeout-ms', '-1']),
  ]
  for (const [k] of basePairs()) cases.push(buildArgv([], [k]))
  for (const c of cases) assert.throws(() => mm.parseArgs(c), isExit2, JSON.stringify(c))
})

test('RGA-U03 targetSpec mapping', () => {
  assert.deepEqual(mm.targetSpec('mac-arm64'), {target: 'mac-arm64', platform: 'darwin', arch: 'arm64', version: '0.2.0'})
  assert.deepEqual(mm.targetSpec('mac-x64'), {target: 'mac-x64', platform: 'darwin', arch: 'x64', version: '0.2.0'})
  assert.deepEqual(mm.targetSpec('win-x64'), {target: 'win-x64', platform: 'win32', arch: 'x64', version: '0.2.0'})
  assert.deepEqual(mm.targetSpec('linux-x64'), {target: 'linux-x64', platform: 'linux', arch: 'x64', version: '0.2.0'})
  assert.throws(() => mm.targetSpec('other'), Error)
})

test('RGA-U04 median numeric order and constraints', () => {
  assert.equal(mm.median([100, 9, 50]), 50)
  const arr = [5, 1, 3]
  assert.equal(mm.median(arr), 3)
  assert.deepEqual(arr, [5, 1, 3])
  assert.throws(() => mm.median([]), Error)
  assert.throws(() => mm.median([1, 2]), Error)
  assert.throws(() => mm.median([1, NaN, 3]), Error)
})

test('RGA-U05 tukeyHinges and summarizeSamples', () => {
  assert.deepEqual(mm.tukeyHinges([10, 20, 30, 40, 50]), {q1: 15, median: 30, q3: 45, iqr: 30})
  assert.deepEqual(mm.tukeyHinges([10, 20, 30]), {q1: 10, median: 20, q3: 30, iqr: 20})
  assert.deepEqual(mm.tukeyHinges([1, 2, 3, 4, 5, 6, 7]), {q1: 2, median: 4, q3: 6, iqr: 4})
  assert.throws(() => mm.tukeyHinges([1, 2, 3, 4]), Error)
  assert.throws(() => mm.tukeyHinges([1]), Error)
  assert.deepEqual(mm.summarizeSamples([7]), {n: 1, min: 7, q1: 7, median: 7, q3: 7, max: 7, iqr: 0})
  assert.deepEqual(mm.summarizeSamples([40, 10, 50, 20, 30]), {n: 5, min: 10, q1: 15, median: 30, q3: 45, max: 50, iqr: 30})
})

test('RGA-U06 evaluateMemoryGate absolute thresholds without baseline', () => {
  const ok = mm.evaluateMemoryGate({newSamplesKiB: [800000, 800000, 800000, 800000, 800000]})
  assert.equal(ok.passed, true)
  assert.equal(ok.medianOk, true)
  assert.equal(ok.singleOk, true)
  assert.equal(ok.baselineCompared, false)
  assert.equal(ok.baselineOk, true)
  assert.equal(ok.baselineMedianKiB, null)
  assert.equal(ok.pairedMedianDiffKiB, null)
  assert.equal(ok.regressed, null)
  assert.equal(ok.pairDiffStats, null)
  assert.equal(ok.baselineStats, null)
  assert.deepEqual(ok.thresholds, {maxMedianKiB: 983040, maxSingleKiB: 1146880})

  assert.equal(mm.evaluateMemoryGate({newSamplesKiB: [983040, 983040, 983040, 983040, 983040]}).medianOk, true)
  const overMed = mm.evaluateMemoryGate({newSamplesKiB: [983041, 983041, 983041, 983041, 983041]})
  assert.equal(overMed.medianOk, false)
  assert.equal(overMed.passed, false)
  assert.equal(mm.evaluateMemoryGate({newSamplesKiB: [800000, 800000, 1146880, 800000, 800000]}).singleOk, true)
  const overMax = mm.evaluateMemoryGate({newSamplesKiB: [800000, 800000, 1146881, 800000, 800000]})
  assert.equal(overMax.singleOk, false)
  assert.equal(overMax.passed, false)

  for (const bad of [[1, 2], [1], [1, 2, 0], [1, 2, -3]]) assert.throws(() => mm.evaluateMemoryGate({newSamplesKiB: bad}), Error)
  assert.throws(() => mm.evaluateMemoryGate({newSamplesKiB: [1, 2, 3], baselineSamplesKiB: [1, 2]}), Error)
})

test('RGA-U07 evaluateMemoryGate baseline truth table and boundaries', () => {
  const rows: Array<[number, number, boolean]> = [
    [819200, 16384, false],
    [819200, 16385, true],
    [500000, 12000, false],
    [1000000, 17000, false],
    [1000000, 20001, true],
    [1000000, -50000, false],
  ]
  for (const [B, D, expectedRegressed] of rows) {
    const g = mm.evaluateMemoryGate({
      newSamplesKiB: Array(5).fill(B + D),
      baselineSamplesKiB: Array(5).fill(B),
      maxMedianKiB: 3000000,
      maxSingleKiB: 4000000,
    })
    assert.equal(g.pairedMedianDiffKiB, D, `pairDiff for ${B},${D}`)
    assert.equal(g.regressed, expectedRegressed, `regressed for ${B},${D}`)
    assert.equal(g.baselineOk, !expectedRegressed)
    assert.equal(g.passed, !expectedRegressed)
    assert.equal(g.baselineCompared, true)
  }
})

test('RGA-U08 pair diff median distinct from difference of medians', () => {
  const g = mm.evaluateMemoryGate({
    newSamplesKiB: [100, 200, 300, 1000, 1000],
    baselineSamplesKiB: [90, 195, 280, 100, 1100],
    maxMedianKiB: 3000000,
    maxSingleKiB: 4000000,
  })
  assert.equal(g.pairedMedianDiffKiB, 10)
  assert.equal(g.newMedianKiB, 300)
  assert.equal(g.baselineMedianKiB, 195)
  assert.equal(g.medianOk && g.singleOk && g.passed, true)
})

test('RGA-U09 wfPath strips @ref suffix', () => {
  assert.equal(mm.wfPath({path: '.github/workflows/release-020.yml@build/0.2.0-vm'}), '.github/workflows/release-020.yml')
  assert.equal(mm.wfPath({path: '.github/workflows/release-020.yml'}), '.github/workflows/release-020.yml')
  assert.equal(mm.wfPath({path: 'a/b.yml@refs/heads/x@y'}), 'a/b.yml')
  assert.equal(mm.wfPath(null), '')
  assert.equal(mm.wfPath(undefined), '')
  assert.equal(mm.wfPath({}), '')
  assert.equal(mm.wfPath({path: 123}), '')
})

test('RGA-U10 checkRuntimeIdentity assertions across platforms', () => {
  const spec = mm.targetSpec('mac-arm64')
  const exe = '/A.app/Contents/MacOS/玄印写作'
  const appPath = join(dirname(exe), '../Resources/app')
  const good = {platform: 'darwin', arch: 'arm64', version: '0.2.0', packaged: true, visible: true, sandbox: true, sandboxDisabled: false, servers: 0, executable: exe, appPath, image: undefined, appDir: undefined, pid: 4321}
  assert.doesNotThrow(() => mm.checkRuntimeIdentity(good, spec, exe, 4321))
  assert.doesNotThrow(() => mm.checkRuntimeIdentity(good, spec, exe, undefined))
  const mutations = [
    {platform: 'linux'}, {arch: 'x64'}, {version: '0.2.1'}, {packaged: false}, {visible: false},
    {sandbox: false}, {sandboxDisabled: true}, {servers: 1}, {executable: '/B.app/Contents/MacOS/玄印写作'}, {appPath: '/A.app/Wrong'},
  ]
  for (const m of mutations) assert.throws(() => mm.checkRuntimeIdentity({...good, ...m}, spec, exe, 4321), Error, JSON.stringify(m))
  assert.throws(() => mm.checkRuntimeIdentity(good, spec, exe, 9999), Error)

  const linuxLaunch = '/tmp/real/ShakeInk.AppImage'
  const linuxGood = {platform: 'linux', arch: 'x64', version: '0.2.0', packaged: true, visible: true, sandbox: true, sandboxDisabled: false, servers: 0, executable: '/tmp/.mount_ABC/shakeink', appPath: '/tmp/.mount_ABC/resources/app', image: linuxLaunch, appDir: '/tmp/.mount_ABC', pid: 55}
  const lspec = mm.targetSpec('linux-x64')
  assert.doesNotThrow(() => mm.checkRuntimeIdentity(linuxGood, lspec, linuxLaunch, 55))
  for (const m of [{image: '/other/AppImage'}, {appDir: 'relative/dir'}, {appDir: '/tmp/real'}, {appDir: '/tmp/.mount_OTHER'}, {appPath: '/wrong/resources/app'}]) {
    assert.throws(() => mm.checkRuntimeIdentity({...linuxGood, ...m}, lspec, linuxLaunch, 55), Error, JSON.stringify(m))
  }
  const wspec = mm.targetSpec('win-x64')
  const wexe = join(tmpdir(), 'w', '玄印写作.exe')
  const wgood = {...good, platform: 'win32', arch: 'x64', executable: wexe, appPath: join(dirname(wexe), 'resources/app')}
  assert.doesNotThrow(() => mm.checkRuntimeIdentity(wgood, wspec, wexe, 4321))
})

test('RGA-U11 proc and meminfo parsers', () => {
  const smaps = '00400000-00500000 r-xp ...\nPss: 100 kB\nRss: 200 kB\nPrivate_Clean: 30 kB\nPrivate_Dirty: 40 kB\n'
  assert.deepEqual(mm.parseSmapsRollup(smaps), {pssKiB: 100, rssKiB: 200, privateCleanKiB: 30, privateDirtyKiB: 40})
  assert.equal(mm.parseSmapsRollup('Pss: 5 kB\n') .privateDirtyKiB, null)
  const mem = mm.parseMeminfo('MemTotal: 1000 kB\nMemFree: 200 kB\nMemAvailable: 600 kB\nSwapTotal: 500 kB\nSwapFree: 300 kB\n')
  assert.deepEqual(mem, {memTotalKiB: 1000, memAvailableKiB: 600, swapTotalKiB: 500, swapFreeKiB: 300})

  const mapsText = [
    '00400000-00500000 r-xp 00000000 08:01 111   /path/with space/libfoo.so',
    '00600000-00700000 r-xp 00000000 08:01 222   /lib/bar.so (deleted)',
    '00800000-00900000 rw-p 00000000 00:00 0     [heap]',
    '00a00000-00b00000 rw-p 00000000 00:00 0     [stack]',
    '',
    '00c00000-00d00000 rw-p 00000000 00:00 0',
  ].join('\n') + '\n'
  assert.deepEqual(mm.parseProcMapsPaths(mapsText), {rawCount: 5, paths: ['/lib/bar.so', '/path/with space/libfoo.so']})

  assert.equal(mm.parseProcStatPpid('1234 (app name) S 5678 1 2 0'), 5678)
  assert.equal(mm.parseProcStatPpid('1234 (foo) bar) S 4321 1 2'), 4321)
  assert.equal(mm.parseProcStatPpid('4321 (weird ) name ) (x) R 8765 1 2'), 8765)
  assert.throws(() => mm.parseProcStatPpid('no-paren'), Error)
  assert.throws(() => mm.parseProcStatPpid('1234 (x) S'), Error)
})

test('RGA-U12 PNG encoding and PPM conversion', async () => {
  const png = mm.makeSolidPng(40, 60, [196, 171, 133, 255])
  const meta = await sharp(png).metadata()
  assert.equal(meta.width, 40)
  assert.equal(meta.height, 60)
  assert.equal(meta.channels, 4)
  const raw = await sharp(png).raw().toBuffer()
  const px = (x: number, y: number) => [raw[(y * 40 + x) * 4], raw[(y * 40 + x) * 4 + 1], raw[(y * 40 + x) * 4 + 2], raw[(y * 40 + x) * 4 + 3]]
  for (const [x, y] of [[0, 0], [39, 0], [0, 59], [39, 59], [0, 0], [39, 59]]) assert.deepEqual(px(x, y), [196, 171, 133, 255])

  const rgba = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 128])
  const small = mm.encodePngFromRgba(2, 1, rgba)
  assert.deepEqual([...await sharp(small).raw().toBuffer()], [...rgba])
  assert.throws(() => mm.encodePngFromRgba(2, 1, Uint8Array.from([1, 2, 3])), Error)

  const ppm = Buffer.concat([Buffer.from('P6\n# comment\n2 1\n255\n', 'ascii'), Buffer.from([255, 0, 0, 0, 255, 0])])
  const fromPpm = mm.ppmToPng(ppm)
  assert.deepEqual([...await sharp(fromPpm).raw().toBuffer()], [255, 0, 0, 255, 0, 255, 0, 255])
  assert.throws(() => mm.ppmToPng(Buffer.from('P3\n1 1\n255\n0 0 0\n')), Error)
  assert.throws(() => mm.ppmToPng(Buffer.from('P6\n1 1\n65535\n' + 'a'.repeat(6))), Error)
})

test('RGA-U13 findSharpNativeModules and sumTreeMetrics', () => {
  const macList = ['/System/Library/Frameworks/AppKit.framework/AppKit', '/x/libvips-cpp.8.17.3.dylib', '/y/sharp-darwin-arm64.node', '/node_modules/sharp/lib/index.js', 'icudtl.dat', '/y/sharp-darwin-arm64.node']
  const macFound = mm.findSharpNativeModules(macList, {platform: 'darwin', arch: 'arm64'})
  assert.equal(macFound.length, 2)
  const winFound = mm.findSharpNativeModules(['C:\\app\\libvips-42.dll', 'C:\\app\\sharp-win32-x64.node', 'C:\\app\\sharp\\lib.js'], {platform: 'win32', arch: 'x64'})
  assert.equal(winFound.length, 2)
  const linuxFound = mm.findSharpNativeModules(['/usr/lib/libc.so.6', '/app/libvips.so.42', '/app/sharp-linux-x64.node'], {platform: 'linux', arch: 'x64'})
  assert.equal(linuxFound.length, 2)
  assert.deepEqual(mm.findSharpNativeModules(['/a/Electron', '/usr/lib/libc.so.6'], {platform: 'linux', arch: 'x64'}), [])

  assert.deepEqual(mm.sumTreeMetrics([{workingSetKiB: 100, privateKiB: 50, pssKiB: 60}, {workingSetKiB: 20}, {}]), {processCount: 3, workingSetKiB: 120, privateKiB: 50, pssKiB: 60})
})

test('RGA-U14 hasSystemModulesPositiveControl', () => {
  const mk = (libs: string[]) => libs
  const linux = mk(Array.from({length: 24}, (_, i) => `/usr/lib/libfoo${i}.so.1`).concat(['/lib/x86_64-linux-gnu/libc.so.6']))
  assert.equal(mm.hasSystemModulesPositiveControl(linux), true)
  const mac = mk(Array.from({length: 24}, (_, i) => `/System/libfoo${i}.dylib`).concat(['/usr/lib/libSystem.B.dylib']))
  assert.equal(mm.hasSystemModulesPositiveControl(mac), true)
  const win = mk(Array.from({length: 24}, (_, i) => `C:\\dll${i}.dll`).concat(['C:\\Windows\\System32\\ntdll.dll']))
  assert.equal(mm.hasSystemModulesPositiveControl(win), true)
  const exactly20WithLibc = linux.slice(0, 19).concat(['/lib/x86_64-linux-gnu/libc.so.6'])
  assert.equal(exactly20WithLibc.length, 20)
  assert.equal(mm.hasSystemModulesPositiveControl(exactly20WithLibc), false)
  assert.equal(mm.hasSystemModulesPositiveControl(Array.from({length: 25}, (_, i) => `/usr/lib/none${i}.so`)), false)
  assert.equal(mm.hasSystemModulesPositiveControl([]), false)
  assert.equal(mm.hasSystemModulesPositiveControl('not-array'), false)
})

test('RGA-U15 countSharpCacheEntries handles separators and self containment', () => {
  const winKeys = ['C:\\app\\node_modules\\sharp\\lib\\index.js', 'C:\\app\\node_modules\\other\\x.js']
  assert.equal(mm.countSharpCacheEntries(winKeys), 1)
  assert.equal(mm.countSharpCacheEntries(['/a/node_modules/sharp/lib/index.js', '/a/node_modules/sharp/package.json', '/a/node_modules/sharp-foo/x.js', 42]), 2)
  assert.equal(mm.countSharpCacheEntries([]), 0)
  const fnSrc = mm.countSharpCacheEntries.toString()
  const isolated = new Function('cacheKeys', `return (${fnSrc})(cacheKeys)`)
  assert.equal(isolated(winKeys), 1)
})

test('RGA-U16 AppImage squashfs header detection and xz evaluation', () => {
  const mkBuf = (compression: number, blockSize: number, offset: number, sMajor = 4) => {
    const b = Buffer.alloc(4 * 1024 * 1024)
    b[0] = 0x7f; b[1] = 0x45; b[2] = 0x4c; b[3] = 0x46
    b[4] = 2
    b.writeUInt16LE(0x3e, 18)
    b.write('AI\x02', 8, 'latin1')
    if (offset >= 0) {
      b.write('hsqs', offset, 'latin1')
      b.writeUInt32LE(blockSize, offset + 12)
      b.writeUInt16LE(compression, offset + 20)
      b.writeUInt16LE(sMajor, offset + 28)
    }
    return b
  }
  const good = mm.evaluateAppImageXzHeader(mkBuf(4, 1048576, 12345))
  assert.equal(good.passed, true)
  assert.equal(good.superblockOffset, 12345)
  assert.equal(good.compression, 4)
  const gzip = mm.evaluateAppImageXzHeader(mkBuf(1, 1048576, 12345))
  assert.equal(gzip.passed, false)
  assert.equal(gzip.compressionName, 'gzip')
  assert.equal(mm.evaluateAppImageXzHeader(mkBuf(4, 65536, 4096)).passed, false)
  assert.throws(() => mm.inspectAppImageSquashfsHeader(mkBuf(4, 1048576, 4096, 3)), Error)
  assert.throws(() => mm.inspectAppImageSquashfsHeader(mkBuf(4, 100000, 4096)), Error)

  const two = mkBuf(4, 1048576, 50000)
  two.write('hsqs', 100, 'latin1')
  two.writeUInt16LE(0, 100 + 28)
  assert.equal(mm.inspectAppImageSquashfsHeader(two).superblockOffset, 50000)

  assert.throws(() => mm.inspectAppImageSquashfsHeader(mkBuf(4, 1048576, -1)), Error)
  const badElf = mkBuf(4, 1048576, 4096); badElf[0] = 0
  assert.throws(() => mm.inspectAppImageSquashfsHeader(badElf), Error)
  const badAi = mkBuf(4, 1048576, 4096); badAi.write('XX', 8, 'latin1')
  assert.throws(() => mm.inspectAppImageSquashfsHeader(badAi), Error)
  const badMachine = mkBuf(4, 1048576, 4096); badMachine.writeUInt16LE(0xb7, 18)
  assert.throws(() => mm.inspectAppImageSquashfsHeader(badMachine), Error)
  assert.throws(() => mm.inspectAppImageSquashfsHeader(Buffer.alloc(1024)), Error)
})

test('RGA-U17 qmpKeySequence inverse mapping and keycode whitelist', () => {
  const allowed = new Set([...'abcdefghijklmnopqrstuvwxyz', ...'0123456789', 'shift', 'spc', 'dot', 'minus', 'slash', 'backslash', 'semicolon', 'equal', 'meta_l', 'ret', 'esc'])
  const cmd = 'cmd /c for %d in (d e f g h i j k l) do if exist %d:\\v.cmd call %d:\\v.cmd'
  const seq = mm.qmpKeySequence(cmd)
  assert.ok(Array.isArray(seq) && seq.length > 0)
  for (const keys of seq) {
    assert.ok(Array.isArray(keys) && keys.length >= 1)
    for (const k of keys) {
      assert.equal(k.type, 'qcode')
      assert.ok(allowed.has(k.data), `unexpected qcode ${k.data}`)
    }
  }
  const singleInv: Record<string, string> = {
    ...Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map(c => [c, c])),
    ...Object.fromEntries([...'0123456789'].map(c => [c, c])),
    spc: ' ', dot: '.', minus: '-', slash: '/', backslash: '\\', semicolon: ';', equal: '=',
  }
  const shiftInv: Record<string, string> = {
    semicolon: ':', '5': '%', '9': '(', '0': ')', minus: '_', equal: '+',
    ...Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map(c => [c, c.toUpperCase()])),
  }
  const decode = (items: any[]) => items.map(keys => {
    if (keys.length === 1) {
      const v = singleInv[keys[0].data]
      assert.notEqual(v, undefined, `no single inverse for ${keys[0].data}`)
      return v
    }
    assert.equal(keys.length, 2)
    assert.equal(keys[0].type, 'qcode')
    assert.equal(keys[0].data, 'shift')
    assert.equal(keys[1].type, 'qcode')
    const v = shiftInv[keys[1].data]
    assert.notEqual(v, undefined, `no shift inverse for ${keys[1].data}`)
    return v
  }).join('')
  assert.equal(decode(seq), cmd)
  assert.equal(decode(mm.qmpKeySequence('Ab')), 'Ab')
  assert.throws(() => mm.qmpKeySequence('中'), Error)
})

test('RGA-U18 shQuote round trips safely through bash', () => {
  const inputs = ['abc', '', 'a b', "a'b", 'q"v', '$HOME`echo HACKED`', '$(touch /tmp/sq-pwn)', 'a;b|c&d', '第一行\n第二行']
  for (const s of inputs) {
    const r = spawnSync('/bin/bash', ['-c', 'printf %s ' + mm.shQuote(s)], {encoding: 'utf8', timeout: 10000})
    assert.equal(r.status, 0)
    assert.equal(r.stdout, s)
  }
  const dir = mkdtempSync(join(tmpdir(), 'shquote-test-'))
  try {
    const marker = join(dir, 'should-not-exist')
    const r = spawnSync('/bin/bash', ['-c', mm.shQuote('$(touch ' + marker + ')')], {encoding: 'utf8'})
    assert.notEqual(r.status, null)
    assert.equal(require('node:fs').existsSync(marker), false)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

test('RGA-U19 isMain guard import side effects and exit code 2 without args', () => {
  const cleanTmp = mkdtempSync(join(tmpdir(), 'rga-import-'))
  try {
    const env = {PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: cleanTmp, TMPDIR: cleanTmp} as unknown as NodeJS.ProcessEnv
    for (const rel of ['scripts/release-guest-accept.mjs', 'scripts/verify-packaged-pdf-synthetic.mjs']) {
      const abs = join(projectRoot, rel)
      const url = pathToFileURL(abs).href
      const imp = spawnSync(process.execPath, ['--input-type=module', '-e', 'await import(process.argv[1]); console.log("IMPORT_OK")', url], {env, cwd: cleanTmp, encoding: 'utf8', timeout: 30000})
      assert.equal(imp.status, 0, imp.stderr)
      assert.equal(imp.stdout.trim(), 'IMPORT_OK')
      assert.equal(imp.stderr.trim(), '')
      assert.deepEqual(readdirSync(cleanTmp), [])

      const noArgs = spawnSync(process.execPath, [abs], {env, cwd: cleanTmp, encoding: 'utf8', timeout: 30000})
      assert.equal(noArgs.status, 2, `${rel} expected exit 2, got ${noArgs.status} stderr=${noArgs.stderr}`)
      assert.equal(require('node:fs').existsSync(join(cleanTmp, 'guest-accept.json')), false)
      assert.equal(require('node:fs').existsSync(join(cleanTmp, 'pdf-synthetic-result.json')), false)
      assert.deepEqual(readdirSync(cleanTmp), [])
    }
  } finally {
    rmSync(cleanTmp, {recursive: true, force: true})
  }
})

test('RGA-U20 non symmetric samples medians and pair stats', () => {
  const g = mm.evaluateMemoryGate({
    newSamplesKiB: [700000, 710000, 720000, 730000, 900000],
    baselineSamplesKiB: [695000, 720000, 705000, 720000, 895000],
  })
  assert.equal(g.newMedianKiB, 720000)
  assert.equal(g.baselineMedianKiB, 720000)
  assert.equal(g.pairedMedianDiffKiB, 5000)
  assert.equal(g.medianOk, true)
  assert.equal(g.singleOk, true)
  assert.equal(g.regressed, false)
  assert.equal(g.baselineOk, true)
  assert.equal(g.passed, true)
  assert.equal(g.newStats.n, 5)
  assert.equal(g.pairDiffStats.n, 5)
  for (const st of [g.newStats, g.baselineStats, g.pairDiffStats]) {
    for (const k of ['min', 'q1', 'median', 'q3', 'max', 'iqr']) assert.equal(typeof st[k] === 'number' && Number.isFinite(st[k]), true)
  }
})

test('RGA-U21 launcher and Electron PID must match unless Windows proves a direct cmd.exe child', () => {
  const exe = 'C:\\安装 目录\\玄印写作.exe'
  const identity = {pid: 401, ppid: 300}
  const main = {ProcessId: 401, ParentProcessId: 300, ExecutablePath: exe}
  const shell = {ProcessId: 300, ParentProcessId: process.pid, ExecutablePath: 'C:\\Windows\\System32\\cmd.exe'}
  const proof = {main, shell, systemRoot: 'C:\\Windows'}
  const check = (observed: unknown) => mm.verifyLaunchPid('win32', 300, identity, exe, observed)
  for (const platform of ['darwin', 'linux', 'win32']) {
    assert.equal(mm.verifyLaunchPid(platform, 401, identity, exe), 401)
    assert.throws(() => mm.verifyLaunchPid(platform, undefined, identity, exe), Error)
    assert.throws(() => mm.verifyLaunchPid(platform, 0, {pid: 0}, exe), Error)
    if (platform !== 'win32') assert.throws(() => mm.verifyLaunchPid(platform, 300, identity, exe, proof), Error)
  }
  assert.equal(check(proof), 401)
  assert.equal(check({...proof, main: {...main, ExecutablePath: exe.toLowerCase()}}), 401)
  for (const mutation of [
    undefined, {}, {...proof, main: null}, {...proof, shell: null},
    {...proof, shell: {...shell, ProcessId: 299}},
    {...proof, shell: {...shell, ParentProcessId: process.pid + 1}},
    {...proof, shell: {...shell, ExecutablePath: 'C:\\Temp\\cmd.exe'}},
    {...proof, main: {...main, ProcessId: 402}},
    {...proof, main: {...main, ParentProcessId: 299}},
    {...proof, main: {...main, ExecutablePath: 'C:\\Other\\玄印写作.exe'}},
    {...proof, main: {...main, ExecutablePath: null}},
  ]) assert.throws(() => check(mutation), Error)
  assert.throws(() => mm.verifyLaunchPid('win32', 300, {...identity, ppid: 301}, exe, proof), Error)
})

function persistenceFixture() {
  const read = {readyMs: 1500, readyKiB: 100, readMs: 12, readKiB: 160, matched: true, rootVerified: true, cleanExit: true}
  return {
    passed: true, reopen: {...read},
    first: {...read, writeMs: 230, writeKiB: 130, writePeakKiB: 140, writeSamples: 3, writeSampleIntervalMs: 100, created: true},
  }
}

function startupFixture() {
  const samplesMs = [18000, 14000, 14999, 17000, 13000]
  return {
    target: 'linux-x64', args: {pairs: 5},
    startup: {samplesMs, medianMs: 14999, linuxLimitMs: 15000, passed: true},
    memory: {gate: mm.evaluateMemoryGate({newSamplesKiB: Array(5).fill(983040)}), newSamplesDetail: samplesMs.map(readyMs => ({readyMs}))},
  }
}

test('RGA-U22 final decision requires completed functionality and preserves a failed memory gate', () => {
  const report = {
    step: 'locale-fallback', passed: false, theme: {first: {}, reopen: {}},
    sharpLazy: {passed: true}, localeFallback: {passed: true},
    memory: {gate: mm.evaluateMemoryGate({newSamplesKiB: Array(5).fill(983041)})},
  }
  assert.throws(() => mm.completeAcceptance(report), /memory budget gate failed/)
  assert.equal(report.passed, false)
  assert.equal(report.step, 'memory')
  assert.equal(report.localeFallback.passed, true)
  assert.equal(report.memory.gate.passed, false)
  const ok = {...report, ...startupFixture(), persistence: persistenceFixture()}
  for (const field of ['memory', 'theme', 'sharpLazy', 'localeFallback']) {
    assert.throws(() => mm.completeAcceptance({...ok, [field]: null}), Error)
  }
  mm.completeAcceptance(ok)
  assert.equal(ok.step, 'complete')
  assert.equal(ok.passed, true)
})

test('RGA-U23 independently verifies launcher and held Electron exit results', async () => {
  const events: string[] = []
  const handle = (main: number, shell = 0) => ({
    app: {evaluate: async () => { events.push('quit') }, close: async () => { events.push('close') }},
    exitPromise: Promise.resolve([shell, null]),
    watcher: {finish: async (clean: boolean) => { events.push(clean ? 'reap' : 'read'); return main }, record: {}},
  })
  const normal = handle(0)
  assert.deepEqual(await mm.normalQuit(normal), {code: 0, signal: null})
  assert.deepEqual(events, ['quit', 'read', 'close'])
  assert.deepEqual(normal.watcher.record, {launcherExit: 0, mainExit: 0})
  const failed = handle(41)
  await assert.rejects(mm.normalQuit(failed, 'close'), /Electron exit/)
  assert.deepEqual(failed.watcher.record, {launcherExit: 0, mainExit: 41})
  await assert.rejects(mm.normalQuit(handle(0, 55)), /launcher exit/)
  const direct = {...handle(0), watcher: undefined}
  assert.deepEqual(await mm.normalQuit(direct), {code: 0, signal: null})
  direct.app.evaluate = async () => { throw Error('quit did not schedule') }
  await assert.rejects(mm.normalQuit(direct), /quit did not schedule/)
})

test('RGA-U24 ready gate uses all new samples, strict Linux median and no Linux limit on other targets', () => {
  const {startup, memory} = startupFixture()
  const gate = (target: string, values: any[]) => mm.evaluateStartupGate(target, values.map(readyMs => ({readyMs})), 5)
  assert.deepEqual(mm.evaluateStartupGate('linux-x64', memory.newSamplesDetail, 5), startup)
  for (const median of [15000, 15000.001, 35000]) {
    const values = [46000, 4000, median, 41000, 12000]
    assert.equal(gate('linux-x64', values).passed, false)
    for (const target of ['mac-arm64', 'mac-x64', 'win-x64']) {
      assert.deepEqual(gate(target, values), {samplesMs: values, medianMs: median, linuxLimitMs: 15000, passed: true})
    }
  }
  for (const invalid of [NaN, Infinity, 0, -1, '100', null, undefined]) {
    assert.throws(() => gate('linux-x64', [1, 2, 3, 4, invalid]))
  }
  assert.throws(() => gate('linux-x64', [1, 2, 3]))
  assert.throws(() => gate('linux-x64', Array(5)))
  assert.throws(() => gate('other', startup.samplesMs))
})

test('RGA-U25 final decision rejects missing or inconsistent measurements and failed persistence', () => {
  function report(): any {
    return {...startupFixture(), passed: false, theme: {first: {}, reopen: {}}, sharpLazy: {passed: true},
      localeFallback: {passed: true}, persistence: persistenceFixture()}
  }
  const reject = (mutate: (r: any) => void) => {
    const r = report()
    mutate(r)
    assert.throws(() => mm.completeAcceptance(r))
    assert.equal(r.passed, false)
  }
  reject(r => { delete r.startup })
  reject(r => { r.memory.newSamplesDetail[2].readyMs = 15000 })
  reject(r => { r.startup.medianMs = 13000 })
  reject(r => {
    r.memory.newSamplesDetail[2].readyMs = 15000
    r.startup = mm.evaluateStartupGate(r.target, r.memory.newSamplesDetail, 5)
  })
  reject(r => { delete r.persistence })
  reject(r => { r.persistence.passed = false })
  for (const phase of ['first', 'reopen']) {
    for (const key of Object.keys(report().persistence[phase])) {
      reject(r => { delete r.persistence[phase][key] })
      reject(r => { r.persistence[phase][key] = 0 })
    }
    reject(r => { r.persistence[phase].readMs = NaN })
    reject(r => { r.persistence[phase].cleanExit = false })
    reject(r => { r.persistence[phase].matched = false })
  }
  reject(r => { r.persistence.first.writeSamples = 1 })
  reject(r => { r.persistence.first.writePeakKiB = r.persistence.first.writeKiB - 1 })
})

// Simulate only the driver boundaries. Each evaluate runs in a separate realm as
// it does with Playwright, without access to Node-side closures or helpers.
async function exercisePersistence(fault = '', waitForPoll = false) {
  const events: string[] = [], roots: string[] = []
  const report: any = {step: 'persistence'}
  const launchPath = join(tmpdir(), 'fixture.AppImage')
  let stored: any
  const electron = {launch: async ({env}: any) => {
    const root = env.SHAKEINK_TEST_ROOT
    const reopen = roots.length > 0
    assert.equal(existsSync(root), reopen)
    if (!reopen) mkdirSync(root)
    roots.push(root)
    events.push('launch')
    const pid = 300 + roots.length
    const child = Object.assign(new EventEmitter(), {pid, exitCode: null as number | null, signalCode: null, kill() { events.push('kill') }})
    const quit = () => {
      events.push('quit')
      child.exitCode = fault === 'exit' && reopen ? 7 : 0
      child.emit('exit', child.exitCode, null)
    }
    const context = Object.assign(new EventEmitter(), {setDefaultTimeout() {}, setOffline: async (v: boolean) => assert.equal(v, true)})
    const browserWindow = {webContents: {getURL: () => 'shakeink://app/', getLastWebPreferences: () => ({sandbox: true})}, isVisible: () => true}
    const role = {waitFor: async () => {}, first: () => role}
    let finishWrite: (() => void) | undefined
    const fetch = async (path: string, init: any = {}) => {
      assert.equal(path, '/api/admin/prompts')
      const method = init.method ?? 'GET'
      events.push(method)
      if (method === 'POST') {
        const prompt = JSON.parse(init.body)
        assert.match(prompt.key, /^[a-z0-9_.-]{1,100}$/)
        stored = {...prompt, source: 'user', enabled: true, id: 'test-only-id', version: 1}
        if (waitForPoll) await new Promise<void>(resolve => { finishWrite = resolve })
        return Response.json({prompt: stored}, {status: fault === 'create' ? 200 : 201})
      }
      if (reopen && fault === 'exception') throw Error('private:' + stored.key)
      const row = reopen && fault in stored ? {...stored, [fault]: 'changed'} : stored
      const prompts = reopen && fault === 'duplicate' ? [row, row] : [row]
      return Response.json({prompts}, {status: reopen && fault === 'status' ? 201 : 200})
    }
    const evaluate = (fn: Function, globals: any, arg: any) => runInNewContext('(' + fn.toString() + ')(arg)', {...globals, arg})
    const page = Object.assign(new EventEmitter(), {
      getByRole: () => role, url: browserWindow.webContents.getURL,
      evaluate: async (fn: Function, arg: any) => evaluate(fn, {fetch, window: {desktop: {bootstrap: async () => ({
        dataRoot: fault === 'root' || (reopen && fault === 'reopenRoot') ? tmpdir() : root, models: [],
      })}}}, arg),
    })
    let samples = 0
    const app = {
      quit, isPackaged: true, getVersion: () => '0.2.0', getLocale: () => 'zh-CN',
      commandLine: {hasSwitch: () => false}, getAppPath: () => join(dirname(launchPath), 'resources', 'app'),
      getAppMetrics: () => {
        const peak = ++samples === (waitForPoll ? 3 : 2)
        if (peak) finishWrite?.()
        return [100, peak ? 230 : 40].map(workingSetSize => ({memory: {workingSetSize}}))
      },
    }
    return {
      process: () => child, context: () => context, firstWindow: async () => page, close: async () => {},
      evaluate: async (fn: Function) => evaluate(fn, {
        process: {pid, platform: 'linux', arch: 'x64', execPath: launchPath, argv: [], _getActiveHandles: () => [],
          env: {APPIMAGE: launchPath, APPDIR: dirname(launchPath)}},
        setTimeout: (fn: () => void) => fn(),
      }, {app, BrowserWindow: {getAllWindows: () => [browserWindow]}}),
    }
  }}
  const run = mm.runPersistence({electron, spec: mm.targetSpec('linux-x64'), launchPath, readyTimeoutMs: 5000, report})
  if (fault) await assert.rejects(run, (error: Error) => error.message.startsWith('persistence probe failed at ') &&
    !error.message.includes('private:') && !error.message.includes(stored?.key) && !error.message.includes(roots[0]))
  else await run
  assert.equal(existsSync(roots[0]), false)
  assert.equal(JSON.stringify(report).includes('test-only-id'), false)
  if (stored) assert.equal(JSON.stringify(report).includes(stored.key), false)
  return {report, events, roots}
}

test('RGA-U26 first POST, immediate read, normal quit, same-root read in a new process and sampled peak', async () => {
  const {report, events, roots} = await exercisePersistence()
  assert.deepEqual(events, ['launch', 'POST', 'GET', 'quit', 'launch', 'GET', 'quit'])
  assert.equal(roots[0], roots[1])
  assert.equal(report.persistence.passed, true)
  assert.equal(report.persistence.first.writePeakKiB, 330)
  assert.equal(report.persistence.first.writeKiB, 140)
  assert.ok(report.persistence.first.writeSamples >= 2)
  assert.equal(report.persistence.first.writeSampleIntervalMs, 100)
  for (const phase of ['first', 'reopen']) {
    const measurements = report.persistence[phase]
    for (const [key, expected] of Object.entries((persistenceFixture() as any)[phase])) {
      if (expected === true) assert.equal(measurements[key], true)
      else assert.ok(Number.isFinite(measurements[key]) && measurements[key] > 0)
    }
    assert.ok(Object.values(measurements).every(v => v === true || Number.isFinite(v)))
  }
})

test('RGA-U27 persistence refuses wrong root, status, duplicate, changed data, exceptions and nonzero exit', async () => {
  for (const fault of ['root', 'reopenRoot', 'create', 'status', 'id', 'key', 'name', 'content', 'version', 'source', 'enabled', 'duplicate', 'exception', 'exit']) {
    const {report, events} = await exercisePersistence(fault)
    assert.equal(report.persistence.passed, false)
    if (fault === 'root') assert.ok(!events.includes('POST'))
    else assert.equal(events.filter(e => e === 'POST').length, 1)
    if (fault === 'reopenRoot') assert.equal(events.filter(e => e === 'GET').length, 1)
    else if (fault !== 'root' && fault !== 'create') assert.equal(events.filter(e => e === 'GET').length, 2)
  }
})

test('RGA-U28 a write spanning multiple polls retains the intermediate high and the lower end sample', async () => {
  const {report} = await exercisePersistence('', true)
  const {first} = report.persistence
  assert.ok(first.writeSamples >= 3)
  assert.equal(first.writePeakKiB, 330)
  assert.equal(first.writeKiB, 140)
})

test('RGA native Windows ARM requires ARM OS, driver, installed PE and Electron runtime', () => {
  const spec = mm.targetSpec('win-arm64')
  assert.deepEqual(spec, {target:'win-arm64', platform:'win32', arch:'arm64', version:'0.2.0'})
  assert.equal(mm.parseArgs(buildArgv(['--target','win-arm64'],['--target'])).target, spec.target)
  const info = {CsSystemType:'ARM64-based PC', OsName:'Microsoft Windows 11 Enterprise'}
  const check = (arch:string, pe:number, host = info) => mm.windowsArchitecture(spec.target, arch, pe, host)
  assert.equal(check('arm64', 0xaa64), 'ARM64 Windows OS running arm64 package natively')
  assert.throws(() => check('x64', 0xaa64))
  assert.throws(() => check('arm64', 0x8664))
  assert.throws(() => check('arm64', 0xaa64, {...info, CsSystemType:'x64-based PC'}))
  assert.throws(() => check('arm64', 0xaa64, {...info, OsName:'Windows 10'}))
  assert.throws(() => mm.windowsArchitecture('win-x64', 'x64', 0xaa64, info))
  assert.match(mm.windowsArchitecture('win-x64','x64',0x8664,info), /emulation/)
  const exe = join(tmpdir(), 'arm', '玄印写作.exe')
  const run = {...spec, packaged:true, visible:true, sandbox:true, sandboxDisabled:false, servers:0, pid:500, executable:exe, appPath:join(dirname(exe), 'resources/app')}
  assert.doesNotThrow(() => mm.checkRuntimeIdentity(run, spec, exe, 500))
  for (const changed of [{arch:'x64'}, {executable:exe+'2'}, {packaged:false}, {version:'0.1.0'}])
    assert.throws(() => mm.checkRuntimeIdentity({...run, ...changed}, spec, exe, 500))
})

test('RGA native Windows ARM needs five independent launches and <=10158 ms median', () => {
  const gate = (values:number[]) => mm.evaluateStartupGate('win-arm64', values.map(readyMs => ({readyMs})), values.length)
  assert.equal(gate([24000,10000,9000,11000,10158]).passed, true)
  assert.equal(gate([24000,10000,9000,11000,10159]).passed, false)
  assert.throws(() => gate([1,2,3]))
  for (const n of [NaN,Infinity,0,-1]) assert.throws(() => gate([1,2,3,4,n]))
})

test('RGA ARM64 Sharp proof needs loaded native binding and libvips from the installation', () => {
  const dir = join(tmpdir(), 'native-sharp')
  const libs = ['sharp-win32-arm64.node', 'libvips-42.dll'].map(n => join(dir, n))
  const verify = (paths:string[], pe = 0xaa64) => mm.verifyArmSharp(paths, dir, () => pe, dir)
  assert.doesNotThrow(() => verify(libs))
  for (const files of [[], libs.slice(0,1), libs.slice(1), [join(dir,'sharp-win32-x64.node'), libs[1]], [join(dir,'..','sharp-win32-arm64.node'), libs[1]]])
    assert.throws(() => verify(files))
  assert.throws(() => verify(libs, 0x8664))
})

test('RGA native Sharp rejects a redirected library directory even if every module follows it', () => {
  const dir = join(tmpdir(), 'expected')
  const libs = ['sharp-win32-arm64.node','libvips-42.dll'].map(n => join(dir,n))
  assert.throws(() => mm.verifyArmSharp(libs,dir,()=>0xaa64,join(tmpdir(),'other')))
})

function themeHarness() {
  const checked = {value: 'ink', disabled: false, checked: true}
  const model = {
    css: 'ink', saved: 'ink', alert: false, reads: 0,
    radios: [checked, {value: 'paper', disabled: false, checked: false}],
    duringRead() {},
  }
  const dialog = {querySelector(selector: string) {
    assert.equal(selector, '[role="alert"]')
    return model.alert ? {} : null
  }}
  const document = {
    documentElement: {classList: {contains: (value: string) => model.css === value}},
    querySelectorAll(selector: string) {
      assert.equal(selector, '[role="dialog"] input[type="radio"][name="onboarding-theme"]')
      return model.radios.map(item => ({...item, closest: () => dialog}))
    },
  }
  const window = {desktop: {async bootstrap() {
    model.reads++
    model.duringRead()
    return {settings: {appearance: {theme: model.saved}}}
  }}}
  assert.equal(typeof mm.onboardingThemeReady, 'function')
  const check = runInNewContext('(' + mm.onboardingThemeReady.toString() + ')', {document, window})
  return {model, checked, check}
}

test('theme acceptance waits for the controlled input even when CSS and saved theme already agree', async () => {
  const {model, checked, check} = themeHarness()
  checked.checked = false
  assert.equal(await check('ink'), false)
  checked.checked = true
  checked.disabled = true
  assert.equal(await check('ink'), false)
  checked.disabled = false
  assert.equal(await check('ink'), true)
  model.radios.reverse()
  assert.equal(await check('ink'), true)
  model.css = 'paper'
  assert.equal(await check('ink'), false)
  model.saved = 'paper'
  checked.checked = false
  model.radios[0].checked = true
  assert.equal(await check('paper'), true)
})

test('theme acceptance rejects missing, incorrect, ambiguous, errored or stale UI state', async () => {
  const {model, checked, check} = themeHarness()
  model.saved = 'paper'
  assert.equal(await check('ink'), false)
  model.saved = 'ink'
  model.alert = true
  assert.equal(await check('ink'), false)
  model.alert = false
  model.radios[1].checked = true
  assert.equal(await check('ink'), false)
  model.radios = [checked, {...checked, checked: false}]
  assert.equal(await check('ink'), false)
  model.radios = [{...checked, value:'paper'}]
  assert.equal(await check('ink'), false)
  model.radios = []
  assert.equal(await check('ink'), false)
  model.radios = [checked]
  model.duringRead = () => { model.radios = [{...checked, checked:false}] }
  assert.equal(await check('ink'), false)
  model.radios = [checked]
  model.duringRead = () => { model.css = 'paper' }
  assert.equal(await check('ink'), false)
  model.css = 'ink'
  model.duringRead = () => { throw new Error('failed bootstrap') }
  await assert.rejects(check('ink'), /failed bootstrap/)
})
