import test, {type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'

const require = createRequire(import.meta.url)
const {version} = require('../../package.json')
const script = join(import.meta.dirname, '../../scripts/release-vm-artifact.mjs')
const sourceCommit = 'a'.repeat(40)
const targets = {
  'mac-arm64': 'mac-arm64.dmg', 'mac-x64': 'mac-x64.dmg',
  'win-arm64': 'win-arm64.exe', 'win-x64': 'win-x64.exe', 'linux-x64': 'linux-x86_64.AppImage',
}
type Target = keyof typeof targets

// Header fixtures exercise file selection and hashing only. No executable is run.
function fixtureBytes(target: Target) {
  const bytes = Buffer.alloc(2048)
  if (target === 'win-x64' || target === 'win-arm64') {
    bytes.write('MZ')
    bytes.writeUInt32LE(128, 60)
    bytes.write('PE\0\0', 128)
    bytes.writeUInt16LE(0x14c, 132) // NSIS installer stub can be 32-bit.
    bytes.writeUInt32LE(0xdeadbeef, 1028)
    bytes.write('NullsoftInst', 1032)
  } else if (target === 'linux-x64') {
    bytes.write('\x7fELF\x02\x01')
    bytes.write('AI\x02', 8)
    bytes.writeUInt16LE(0x3e, 18)
  } else bytes.write('koly', bytes.length - 512)
  return bytes
}

async function setup(t: TestContext, target: Target) {
  const dir = await mkdtemp(join(tmpdir(), 'shakeink-artifact-'))
  t.after(() => rm(dir, {recursive: true, force: true}))
  const source = join(dir, 'input'), dest = join(dir, 'output'), output = join(dir, 'github-output')
  const stage = target.startsWith('mac') ? source : join(source, target === 'win-arm64' ? 'local-arm64-AB01ab' : 'local-x64-AB01ab')
  const name = `ShakeInk-${version}-${targets[target]}`
  const file = join(stage, name), bytes = fixtureBytes(target)
  await mkdir(stage, {recursive: true})
  await writeFile(file, bytes)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const run = (args: string[], commit = sourceCommit, expected = sha256, build?: string) => spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8', env: {...process.env, GITHUB_OUTPUT: output, GITHUB_SHA: commit, BUILD_COMMIT: build, EXPECTED_SHA256: args[0] === 'verify' ? expected : undefined},
  })
  const collect = () => run(['collect', target, source, dest])
  const verify = (commit = sourceCommit, expected = sha256, build?: string) => run(['verify', target, dest], commit, expected, build)
  return {source, stage, dest, output, name, file, bytes, sha256, collect, verify}
}

for (const target of Object.keys(targets) as Target[]) {
  test('R02 collect ' + target + ' checks bytes, CI output, and exclusive destination', async t => {
    const f = await setup(t, target)
    const result = f.collect()
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(await readFile(join(f.dest, f.name)), f.bytes)
    assert.deepEqual(JSON.parse(await readFile(join(f.dest, 'artifact.json'), 'utf8')),
      {name: f.name, size: f.bytes.length, sha256: f.sha256, target, version, sourceCommit})
    assert.equal(await readFile(f.output, 'utf8'), `name=${f.name}\nsha256=${f.sha256}\n`)
    assert.notEqual(f.collect().status, 0)
    const native = `${({darwin:'mac', win32:'win', linux:'linux'} as Record<string,string>)[process.platform]}-${process.arch}`
    if (native === target) {
      const checked = f.verify()
      assert.equal(checked.status, 0, checked.stderr)
      assert.notEqual(f.verify('b'.repeat(40)).status, 0)
      assert.equal(f.verify('b'.repeat(40), f.sha256, sourceCommit).status, 0)
      assert.notEqual(f.verify(sourceCommit, f.sha256, 'c'.repeat(40)).status, 0)
      assert.notEqual(f.verify('b'.repeat(40), '', sourceCommit).status, 0)
      assert.notEqual(f.verify(sourceCommit, 'f'.repeat(64)).status, 0)
      f.bytes[800]++
      await writeFile(join(f.dest, f.name), f.bytes)
      assert.notEqual(f.verify().status, 0)
      const forgedHash = createHash('sha256').update(f.bytes).digest('hex')
      assert.notEqual(f.verify(sourceCommit, forgedHash).status, 0, 'The manifest must still match')
      await writeFile(join(f.dest, f.name), fixtureBytes(target))
      await writeFile(join(f.dest, 'unexpected'), 'extra')
      assert.notEqual(f.verify().status, 0)
    } else assert.notEqual(f.verify().status, 0)
  })
}

test('R02 rejects absent, stale, ambiguous and non-regular packages', async t => {
  const f = await setup(t, 'linux-x64')
  const old = join(f.stage, 'ShakeInk-0.0.0-linux-x86_64.AppImage')
  await rename(f.file, old)
  assert.notEqual(f.collect().status, 0)
  await writeFile(f.file, f.bytes)
  assert.notEqual(f.collect().status, 0)
  await rm(old)
  await rm(f.file)
  assert.notEqual(f.collect().status, 0)
  if (process.platform !== 'win32') {
    await writeFile(join(f.source, 'elsewhere'), f.bytes)
    await symlink(join(f.source, 'elsewhere'), f.file)
    assert.notEqual(f.collect().status, 0)
    await rm(f.file)
  }
  await writeFile(f.file, f.bytes)
  const other = join(f.source, 'local-x64-AB02ab')
  await mkdir(other)
  await writeFile(join(other, f.name), f.bytes)
  assert.notEqual(f.collect().status, 0)
  await assert.rejects(readFile(join(f.dest, 'artifact.json')), {code: 'ENOENT'})
})

test('R02 rejects invalid container bytes for each platform before emitting a manifest', async t => {
  for (const target of ['win-x64', 'linux-x64', 'mac-arm64'] as const) {
    const f = await setup(t, target)
    if (target === 'linux-x64') f.bytes.writeUInt16LE(0xb7, 18) // arm64 ELF
    if (target === 'win-x64') f.bytes.fill(0, 1028) // ordinary PE, not NSIS
    if (target === 'mac-arm64') f.bytes.fill(0)
    await writeFile(f.file, f.bytes)
    assert.notEqual(f.collect().status, 0)
    await assert.rejects(readFile(join(f.dest, 'artifact.json')), {code: 'ENOENT'})
  }
})

test('R02 Windows installers reject mismatched staging architecture and non-NSIS ARM bytes', async t => {
  for (const target of ['win-arm64','win-x64'] as const) {
    const f = await setup(t, target)
    const wrong = join(f.source, target === 'win-arm64' ? 'local-x64-other' : 'local-arm64-other')
    await rename(f.stage, wrong)
    assert.notEqual(f.collect().status, 0)
    await rename(wrong, f.stage)
    f.bytes.fill(0, 1028)
    await writeFile(f.file, f.bytes)
    assert.notEqual(f.collect().status, 0)
  }
})

test('R02 two local staging architectures cannot attest a single build', async t => {
  const f = await setup(t, 'win-arm64')
  await mkdir(join(f.source, 'local-x64-other'))
  assert.notEqual(f.collect().status, 0)
})
