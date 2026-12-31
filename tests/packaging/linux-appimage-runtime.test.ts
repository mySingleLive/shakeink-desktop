import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync} from 'node:fs'

const require = createRequire(import.meta.url)
const {generateAppRunScript, buildLegacyFuse2AppImage} = require('app-builder-lib/out/targets/appimage/appImageUtil.js')
const {Arch} = require('builder-util')
const load = () => import('../../scripts/linux-appimage-runtime.mjs')
const appRun = generateAppRunScript({ExecutableName: 'shakeink'})
const warm = '/bin/cat -- "$BIN" >/dev/null || :\n'

test('LINUX-R01 only the native Linux x64 AppImage uses the additional tools', async () => {
  const {usesLinuxAppImage} = await load()
  for (const target of [undefined, 'AppImage', 'appimage']) assert.equal(usesLinuxAppImage('linux', 'x64', target), true)
  for (const platform of ['darwin', 'win32']) assert.equal(usesLinuxAppImage(platform, 'x64'), false)
  assert.equal(usesLinuxAppImage('linux', 'arm64'), false)
  assert.equal(usesLinuxAppImage('linux', 'x64', 'dir'), false)
  assert.equal(usesLinuxAppImage('linux', 'x64', 'deb'), false)
})

test('LINUX-R02 warm just the Electron ELF, preserving builder arguments, exit path and namespace checks', async () => {
  const {warmAppRun} = await load()
  const next = warmAppRun(appRun)
  assert.ok(next.includes('BIN="$APPDIR/shakeink"\n' + warm))
  assert.equal(next.replace(warm, ''), appRun)
  assert.throws(() => warmAppRun(next))
  assert.throws(() => warmAppRun(appRun + appRun))
  assert.throws(() => warmAppRun(appRun.replace('/shakeink', '/other')))
  if (process.platform !== 'win32') {
    const tmp = mkdtempSync(join(tmpdir(), 'launcher with spaces '))
    try {
      const script = join(tmp, 'AppRun')
      writeFileSync(script, next.replace('/bin/cat', '/usr/bin/false'), {mode: 0o755})
      writeFileSync(join(tmp, 'unshare'), '#!/bin/sh\nexit 0\n', {mode: 0o755})
      writeFileSync(join(tmp, 'shakeink'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', {mode: 0o755})
      const args = ['a b', 'hello;&']
      const out = execFileSync(script, args, {encoding: 'utf8', env: {NODE_ENV: 'test', APPDIR: tmp, PATH: '/bin:/usr/bin'}})
      assert.equal(out, args.join('\n') + '\n')
    } finally { rmSync(tmp, {recursive: true}) }
  }
})

test('LINUX-R03 toolset overrides cannot inject binaries and failures leave no environment or temporary tree', async () => {
  const {withAppImageTools} = await load()
  const prior = process.env.APPIMAGE_TOOLS_PATH
  try {
    process.env.APPIMAGE_TOOLS_PATH = '/untrusted'
    await assert.rejects(withAppImageTools(async () => assert.fail()), /APPIMAGE_TOOLS_PATH/)
    assert.equal(process.env.APPIMAGE_TOOLS_PATH, '/untrusted')
    delete process.env.APPIMAGE_TOOLS_PATH
    let dir = ''
    await assert.rejects(withAppImageTools(async (root: string) => {
      dir = root
      assert.ok(existsSync(dir))
      throw new Error('builder failed')
    }), /builder failed/)
    assert.equal(existsSync(dir), false)
    assert.equal(process.env.APPIMAGE_TOOLS_PATH, undefined)
  } finally {
    if (prior === undefined) delete process.env.APPIMAGE_TOOLS_PATH
    else process.env.APPIMAGE_TOOLS_PATH = prior
  }
})

test('LINUX-R04 builder sees original flags, bundles libraries, writes an embedded blockmap after the new prefix', {skip: process.platform === 'win32'}, async () => {
  const {withAppImageTools, installAppImageTools, verifyLinuxAppImage} = await load()
  await withAppImageTools(async (dir: string) => {
    const runtime = Buffer.alloc(4096)
    runtime.write('\x7fELF\x02')
    runtime.write('AI\x02', 8)
    runtime.writeUInt16LE(0x3e, 18)
    writeFileSync(join(dir, 'runtime-x64'), runtime)
    const appDir = join(dir, 'app')
    const stageDir = join(dir, 'stage with spaces')
    const libraries = join(dir, 'libraries')
    mkdirSync(join(dir, 'notices'))
    const output = join(dir, 'test.AppImage')
    for (const d of [appDir, stageDir, libraries]) mkdirSync(d)
    writeFileSync(join(appDir, 'shakeink'), 'synthetic app')
    writeFileSync(join(libraries, 'library.so'), 'synthetic library')
    const mk = join(dir, 'synthetic mksquashfs')
    writeFileSync(mk, `#!/usr/bin/env node
const fs = require('node:fs'), assert = require('node:assert/strict')
const [stage, output, ...args] = process.argv.slice(2)
assert.equal(fs.realpathSync(stage),process.cwd())
assert.deepEqual(args,['-offset','4096','-all-root','-noappend','-no-progress','-quiet','-no-xattrs','-no-fragments','-comp','xz','-Xdict-size','100%','-b','1048576'])
assert.ok(fs.readFileSync('AppRun','utf8').includes('/bin/cat -- "$BIN"'))
assert.ok(fs.existsSync('usr/lib/library.so'))
const image = Buffer.alloc(1048576)
image.write('hsqs',4096)
image.writeUInt32LE(1048576,4096+12)
image.writeUInt16LE(4,4096+20)
image.writeUInt16LE(4,4096+28)
fs.writeFileSync(output,image)
`, {mode: 0o755})
    await installAppImageTools(dir, {mksquashfs: mk, desktopFileValidate: mk, runtimeLibraries: libraries})
    const options = {
      executableName: 'shakeink', desktopEntry: 'Exec=AppRun %U', productName: 'ShakeInk', productFilename: 'ShakeInk',
      icons: [{size: 256, file: join(import.meta.dirname, '../../build/icon.png')}], compression: 'xz',
    }
    const info = await buildLegacyFuse2AppImage({appDir, stageDir, arch: Arch.x64, output, options})
    assert.equal(readFileSync(join(stageDir, 'shakeink.desktop'), 'utf8'), options.desktopEntry)
    assert.equal(readFileSync(join(stageDir, 'AppRun'), 'utf8').replace(warm, ''), appRun)
    const original = readFileSync(output)
    assert.equal(info.sha512, createHash('sha512').update(original).digest('base64'))
    assert.equal(original.readUInt32BE(original.length - 4), info.blockMapSize)
    await verifyLinuxAppImage(output, runtime)
    for (const offset of [60, 4096 + 14, 4096 + 20, original.length - 4]) {
      const damaged = Buffer.from(original)
      damaged[offset] ^= 1
      writeFileSync(output, damaged)
      await assert.rejects(verifyLinuxAppImage(output, runtime))
    }
    writeFileSync(output, original.subarray(0, 1048576))
    await assert.rejects(verifyLinuxAppImage(output, runtime))
    truncateSync(output, 260120332)
    await assert.rejects(verifyLinuxAppImage(output, runtime), /size/)
    const target = join(dir, 'outside')
    writeFileSync(target, appRun)
    rmSync(join(stageDir, 'AppRun'))
    symlinkSync(target, join(stageDir, 'AppRun'))
    const wrapper = join(dir, process.platform === 'darwin' ? 'darwin' : 'linux-x64', 'mksquashfs')
    assert.throws(() => execFileSync(wrapper, [stageDir, output], {cwd: stageDir, stdio: 'ignore'}))
    assert.equal(readFileSync(target, 'utf8'), appRun)
  })
})
