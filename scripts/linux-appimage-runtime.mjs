import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs'
import {mkdtemp, open, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {inflateRawSync} from 'node:zlib'
import {getAppImageTools} from 'app-builder-lib/out/toolsets/linux.js'
import {Arch} from 'builder-util'
import {evaluateAppImageXzHeader} from './release-guest-accept.mjs'

export function usesLinuxAppImage(platform, arch, target = 'AppImage') {
  return platform === 'linux' && arch === 'x64' && target.toLowerCase() === 'appimage'
}

export function warmAppRun(text) {
  const marker = 'BIN="$APPDIR/shakeink"\n'
  // A sequential, streaming read lets FUSE populate reclaimable file pages
  // once. Failure leaves the normal Electron launch and sandbox checks intact.
  const warm = '/bin/cat -- "$BIN" >/dev/null || :\n'
  assert.equal(text.split(marker).length, 2, 'unexpected electron-builder AppRun')
  assert.ok(!text.includes(warm), 'AppRun already prefetched')
  return text.replace(marker, marker + warm)
}

export function packStage(mksquashfs, notices, args) {
  assert.equal(realpathSync(args[0]), process.cwd())
  const launcher = lstatSync('AppRun')
  assert.ok(launcher.isFile() && launcher.nlink === 1 && lstatSync('shakeink').isFile())
  writeFileSync('AppRun', warmAppRun(readFileSync('AppRun', 'utf8')))
  cpSync(notices, 'usr/share/doc/shakeink-appimage', {recursive: true})
  execFileSync(mksquashfs, args, {stdio: 'inherit'})
}

export function installAppImageTools(dir, original) {
  const tools = join(dir, process.platform === 'darwin' ? 'darwin' : 'linux-x64')
  mkdirSync(tools)
  cpSync(original.desktopFileValidate, join(tools, 'desktop-file-validate'))
  cpSync(original.runtimeLibraries, join(dir, 'lib/x64'), {recursive: true, verbatimSymlinks: true})
  // Only the temporary stage is changed, before builder computes the
  // embedded blockmap, update metadata and final hash.
  const wrapper = `#!/usr/bin/env node
import(${JSON.stringify(import.meta.url)}).then(({packStage}) =>
  packStage(${JSON.stringify(original.mksquashfs)}, ${JSON.stringify(join(dir, 'notices'))}, process.argv.slice(2)))
`
  writeFileSync(join(tools, 'mksquashfs'), wrapper, {mode: 0o755, flag: 'wx'})
  process.env.APPIMAGE_TOOLS_PATH = dir
}

export async function withAppImageTools(fn) {
  assert.equal(process.env.APPIMAGE_TOOLS_PATH, undefined, 'external APPIMAGE_TOOLS_PATH is not supported')
  const dir = await mkdtemp(join(tmpdir(), 'shakeink-appimage-'))
  try {
    return await fn(dir)
  } finally {
    delete process.env.APPIMAGE_TOOLS_PATH
    await rm(dir, {recursive: true, force: true})
  }
}

export async function verifyLinuxAppImage(file, runtime) {
  const fd = await open(file, 'r')
  try {
    const {size} = await fd.stat()
    assert.ok(size < 260120332, 'Linux AppImage size regression')
    const read = async (offset, length) => {
      const bytes = Buffer.alloc(length)
      assert.equal((await fd.read(bytes, 0, length, offset)).bytesRead, length)
      return bytes
    }
    const prefix = await read(0, Math.min(size, 4 * 1024 * 1024))
    const header = evaluateAppImageXzHeader(prefix)
    assert.ok(header.passed && header.superblockOffset === runtime.length)
    assert.ok(prefix.subarray(0, runtime.length).equals(runtime), 'unexpected AppImage runtime')
    const length = (await read(size - 4, 4)).readUInt32BE()
    assert.ok(length > 0 && length < 4 * 1024 * 1024, 'missing embedded blockmap')
    const offset = size - 4 - length
    const map = JSON.parse(inflateRawSync(await read(offset, length), {maxOutputLength: 8 * 1024 * 1024}).toString())
    assert.equal(map.version, '2')
    assert.equal(map.files.length, 1)
    const entry = map.files[0]
    assert.equal(entry.offset, 0)
    assert.equal(entry.checksums.length, entry.sizes.length)
    assert.equal(entry.sizes.reduce((sum, value) => sum + value, 0), offset)
  } finally {
    await fd.close()
  }
}

export async function buildLinuxAppImage(build) {
  return withAppImageTools(async dir => {
    const original = await getAppImageTools('0.0.0', Arch.x64)
    const script = fileURLToPath(new URL('./build-linux-appimage-runtime.sh', import.meta.url))
    execFileSync('bash', [script], {cwd: dir, stdio: 'inherit'})
    const runtime = readFileSync(join(dir, 'runtime-x64'))
    installAppImageTools(dir, original)
    const artifacts = await build()
    const images = artifacts.filter(path => path.endsWith('.AppImage'))
    assert.equal(images.length, 1)
    await verifyLinuxAppImage(images[0], runtime)
    return artifacts
  })
}
