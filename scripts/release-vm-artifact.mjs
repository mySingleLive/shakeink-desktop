// Only transfer one installer and its provenance. Apple trust is verified separately.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {constants, createReadStream} from 'node:fs'
import {appendFile, copyFile, lstat, mkdir, open, readFile, readdir, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'

const targets = {
  'win-arm64': {platform: 'win32', arch: 'arm64', suffix: 'win-arm64.exe'},
  'win-x64': {platform: 'win32', arch: 'x64', suffix: 'win-x64.exe'},
  'linux-x64': {platform: 'linux', arch: 'x64', suffix: 'linux-x86_64.AppImage'},
  'mac-arm64': {platform: 'darwin', arch: 'arm64', suffix: 'mac-arm64.dmg'},
  'mac-x64': {platform: 'darwin', arch: 'x64', suffix: 'mac-x64.dmg'},
}
const [mode, target, ...paths] = process.argv.slice(2)
assert((mode === 'collect' && paths.length === 2) || (mode === 'verify' && paths.length === 1),
  'Usage: collect <target> <source> <destination> | verify <target> <destination>')
assert(Object.hasOwn(targets, target), 'Unknown target')
const {platform, arch, suffix} = targets[target]
const {version} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
assert.match(version, /^\d+\.\d+\.\d+$/)
// A later verification run transports the original binaries, not a new build.
const sourceCommit = process.env.BUILD_COMMIT ?? process.env.GITHUB_SHA
assert.match(sourceCommit, /^[a-f0-9]{40}$/)
if (mode === 'verify') assert.match(process.env.EXPECTED_SHA256 ?? '', /^[a-f0-9]{64}$/)
const name = `ShakeInk-${version}-${suffix}`
const destination = resolve(paths.at(-1))
const manifest = join(destination, 'artifact.json')
const file = join(destination, name)

async function directory(path) {
  assert((await lstat(path)).isDirectory(), 'Expected a directory, not a link')
  return readdir(path)
}

async function locate(source) {
  let root = source
  if (platform !== 'darwin') {
    // The workflow must start with a clean release/.staging. Never pick "latest".
    const stages = (await directory(source)).filter(item => item.startsWith('local-'))
    assert.equal(stages.length, 1, 'Expected exactly one native staging directory')
    assert.ok(stages[0].startsWith(`local-${arch}-`), 'Unexpected staging architecture')
    root = join(source, stages[0])
  }
  const packages = (await directory(root)).filter(item => /\.(exe|AppImage|dmg|zip|deb|rpm)$/i.test(item))
  assert.deepEqual(packages, [name], 'Missing, stale or ambiguous installer')
  return join(root, name)
}

async function regular(path) {
  const stat = await lstat(path)
  assert(stat.isFile() && stat.nlink === 1, 'Refusing linked or non-regular file')
  return stat.size
}

// Catch renamed archives before running them. The NSIS stub can be 32-bit,
// so check the installed application architecture in the independent VM test.
async function inspect(path) {
  const size = await regular(path)
  assert(size >= 512, 'Truncated artifact')
  const handle = await open(path, 'r')
  try {
    const bytes = Buffer.alloc(platform === 'win32' ? Math.min(size, 1024 * 1024) : 512)
    const {bytesRead} = await handle.read(bytes, 0, bytes.length, platform === 'darwin' ? size - 512 : 0)
    assert.equal(bytesRead, bytes.length)
    if (platform === 'darwin') {
      assert.equal(bytes.toString('latin1', 0, 4), 'koly', 'Missing DMG trailer')
    } else if (platform === 'linux') {
      assert.equal(bytes.toString('latin1', 0, 6), '\x7fELF\x02\x01')
      assert.equal(bytes.readUInt16LE(18), 0x3e, 'Expected ELF x86-64')
      assert.equal(bytes.toString('latin1', 8, 11), 'AI\x02', 'Expected AppImage type 2')
    } else {
      assert.equal(bytes.toString('latin1', 0, 2), 'MZ')
      const offset = bytes.readUInt32LE(60)
      assert.equal(bytes.toString('latin1', offset, offset + 4), 'PE\0\0')
      assert(bytes.includes(Buffer.from('\xef\xbe\xad\xdeNullsoftInst', 'latin1')), 'Missing NSIS header')
    }
  } finally {
    await handle.close()
  }
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  const sha256 = hash.digest('hex')
  if (process.env.EXPECTED_SHA256 !== undefined) assert.equal(sha256, process.env.EXPECTED_SHA256, 'Independent hash mismatch')
  return {name, size, sha256, target, version, sourceCommit}
}

let metadata
if (mode === 'collect') {
  const source = await locate(resolve(paths[0]))
  metadata = await inspect(source)
  await mkdir(destination)
  await copyFile(source, file, constants.COPYFILE_EXCL)
  assert.deepEqual(await inspect(file), metadata, 'Installer changed during transfer')
  await writeFile(manifest, JSON.stringify(metadata, null, 2) + '\n', {flag: 'wx'})
} else {
  assert.equal(process.platform, platform, 'Unexpected guest OS')
  assert.equal(process.arch, arch, 'Unexpected guest architecture')
  assert.deepEqual((await directory(destination)).sort(), [name, 'artifact.json'].sort())
  assert(await regular(manifest) < 4096, 'Oversized manifest')
  metadata = await inspect(file)
  assert.deepEqual(JSON.parse(await readFile(manifest, 'utf8')), metadata, 'Artifact provenance mismatch')
}
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `name=${name}\nsha256=${metadata.sha256}\n`)
}
console.log(JSON.stringify({mode, ...metadata}))
