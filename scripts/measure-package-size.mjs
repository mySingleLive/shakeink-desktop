#!/usr/bin/env node
// Measure a packaged application directory without modifying it.
// Usage: node scripts/measure-package-size.mjs <app-path> [--zip <zip-path>]
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, readlink, realpath, rm, stat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { once } from 'node:events'
import { createGzip } from 'node:zlib'

const MIB = 1024 * 1024

function comparePath(a, b) {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

function usage(message) {
  if (message) console.error(message)
  console.error('Usage: node scripts/measure-package-size.mjs <app-path> [--zip <zip-path>]')
  process.exit(2)
}

async function collect(root) {
  const entries = []
  async function walk(directory) {
    const names = await readdir(directory)
    for (const name of names) {
      const abs = join(directory, name)
      const rel = relative(root, abs).split(sep).join('/')
      const info = await lstat(abs)
      if (info.isSymbolicLink()) {
        entries.push({ path: rel, abs, kind: 'symlink', target: await readlink(abs), size: info.size })
      } else if (info.isDirectory()) {
        await walk(abs)
      } else if (info.isFile()) {
        entries.push({ path: rel, abs, kind: 'file', size: info.size })
      } else {
        throw new Error('Unsupported filesystem entry: ' + rel)
      }
    }
  }
  await walk(root)
  entries.sort(comparePath)
  return entries
}

function hashFileStream(path) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('error', reject)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('end', () => resolvePromise(hash.digest('hex')))
  })
}

async function gzipEstimate(files) {
  const gzip = createGzip({ level: 6 })
  let bytes = 0
  const finished = new Promise((resolvePromise, reject) => {
    gzip.on('data', chunk => { bytes += chunk.length })
    gzip.on('end', resolvePromise)
    gzip.on('error', reject)
  })
  for (const file of files) {
    for await (const chunk of createReadStream(file.abs)) {
      if (!gzip.write(chunk)) await once(gzip, 'drain')
    }
  }
  gzip.end()
  await finished
  return bytes
}

async function cleanZipEntries(zipPath) {
  const output = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const entries = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const dirty = entries.filter(entry =>
    entry.startsWith('__MACOSX/') || entry.startsWith('._') ||
    entry.split('/').some(segment => segment.startsWith('._')))
  return { entries: entries.length, cleanEntries: entries.length > 0 && dirty.length === 0, dirtySample: dirty.slice(0, 5) }
}

async function measureZip(app, zipArg) {
  const zipPath = resolve(zipArg)
  await mkdir(dirname(zipPath), { recursive: true })
  await unlink(zipPath).catch(error => { if (error.code !== 'ENOENT') throw error })
  const temporary = await mkdtemp(join(tmpdir(), 'shakeink-package-size-'))
  try {
    execFileSync('cp', ['-R', app, temporary])
    const copy = join(temporary, basename(app))
    const copied = await stat(copy)
    if (!copied.isDirectory()) throw new Error('cp -R did not create the expected app copy')
    // com.apple.provenance cannot be removed with xattr on this host, so ask
    // ditto not to store resource forks, extended attributes, quarantine or ACLs.
    execFileSync('ditto', ['-c', '-k', '--keepParent', '--norsrc', '--noextattr', '--noqtn', '--noacl', copy, zipPath])
    const info = await stat(zipPath)
    const clean = await cleanZipEntries(zipPath)
    const sha256 = await hashFileStream(zipPath)
    return {
      zip: { path: zipPath, bytes: info.size, sha256, cleanEntries: clean.cleanEntries },
      zipMiB: info.size / MIB,
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

async function main() {
  const argv = process.argv.slice(2)
  if (!argv.length) usage()
  const appArg = argv[0]
  let zipArg = null
  for (let index = 1; index < argv.length; index++) {
    if (argv[index] === '--zip') {
      if (!argv[index + 1]) usage('--zip requires a zip path')
      zipArg = argv[++index]
    } else {
      usage('Unknown argument: ' + argv[index])
    }
  }

  const app = await realpath(resolve(appArg))
  const info = await stat(app)
  if (!info.isDirectory()) usage('Not a directory: ' + appArg)

  const entries = await collect(app)
  const files = entries.filter(entry => entry.kind === 'file')
  const symlinks = entries.filter(entry => entry.kind === 'symlink')
  const logicalBytes = files.reduce((sum, entry) => sum + entry.size, 0)

  const tree = createHash('sha256')
  for (const entry of entries) {
    if (entry.kind === 'symlink') {
      tree.update(`${entry.path}\0symlink\0${entry.target}\n`)
    } else {
      const sha256 = await hashFileStream(entry.abs)
      tree.update(`${entry.path}\0${entry.size}\0${sha256}\n`)
    }
  }
  const treeSha256 = tree.digest('hex')
  const gzipBytes = await gzipEstimate(files)

  const result = {
    app,
    logicalBytes,
    logicalMiB: logicalBytes / MIB,
    fileCount: files.length,
    symlinkCount: symlinks.length,
    gzipEstimateBytes: gzipBytes,
    gzipEstimateMiB: gzipBytes / MIB,
    treeSha256,
  }
  if (zipArg) {
    const { zip, zipMiB } = await measureZip(app, zipArg)
    result.zip = zip
    result.zipMiB = zipMiB
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
