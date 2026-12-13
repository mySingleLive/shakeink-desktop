import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { hostname, tmpdir } from 'node:os'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, readdir, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { lockDirectory } from '../../desktop/service/workspaces'
import { CURRENT_NAMES } from '../../desktop/shared/brand-names'

const deadPid = (async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' })
  await once(child, 'exit')
  assert.ok(child.pid)
  assert.throws(() => process.kill(child.pid!, 0), { code: 'ESRCH' })
  return child.pid!
})()

const temporaryName = /^\.[0-9a-f-]{36}\.tmp$/u

async function work() {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-lock-directory-')))
  return { path, lock: join(path, CURRENT_NAMES.lock), ownerPath: join(path, CURRENT_NAMES.lock, 'owner.json'), cleanup: () => rm(path, { recursive: true, force: true }) }
}

test('WLP-60/65: acquisition publishes a complete owner record and leaves no temporary behind', async () => {
  const w = await work()
  try {
    const release = await lockDirectory(w.path, CURRENT_NAMES)
    assert.deepEqual(await readdir(w.lock), ['owner.json'])
    const owner = JSON.parse(await readFile(w.ownerPath, 'utf8'))
    assert.equal(owner.pid, process.pid); assert.equal(owner.host, hostname()); assert.match(owner.token, /^[0-9a-f-]{36}$/u)
    assert.deepEqual((await readdir(w.path)).filter(name => temporaryName.test(name)), [])
    await release.assertHeld()
    await release()
    await assert.rejects(lstat(w.lock), { code: 'ENOENT' })
  } finally { await w.cleanup() }
})

test('WLP-61/63: a failed atomic move reclaims our own empty lock and its temporary, and reports the failure', async () => {
  const w = await work(), original = fs.renameSync
  try {
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
      if (String(to).endsWith('owner.json')) throw Object.assign(Error('private kernel IO'), { code: 'EIO' })
      return Reflect.apply(original, fs, [from, to])
    }) as typeof fs.renameSync; syncBuiltinESMExports()
    await assert.rejects(lockDirectory(w.path, CURRENT_NAMES), { code: 'EIO' })
    assert.deepEqual(await readdir(w.path), [])
  } finally { fs.renameSync = original; syncBuiltinESMExports(); await w.cleanup() }
})

test('WLP-64: an existing stale or live lease keeps its bytes and the attempt leaves no temporary', async () => {
  for (const scenario of ['stale', 'live'] as const) {
    const w = await work()
    try {
      await mkdir(w.lock)
      const owner = JSON.stringify({ token: randomUUID(), pid: scenario === 'live' ? process.pid : await deadPid, host: hostname() })
      await writeFile(w.ownerPath, owner)
      const error = await lockDirectory(w.path, CURRENT_NAMES).then(() => null, (reason: unknown) => reason)
      assert.ok(error instanceof Error)
      if (scenario === 'stale') assert.equal((error as { code?: string }).code, 'WORK_LEASE_STALE')
      else assert.match((error as Error).message, /其他进程/)
      assert.equal(await readFile(w.ownerPath, 'utf8'), owner)
      assert.deepEqual((await readdir(w.path)).filter(name => temporaryName.test(name)), [])
    } finally { await w.cleanup() }
  }
})

test('WLP-65b: a lease whose owner record changed is refused and kept', async () => {
  const w = await work()
  try {
    const release = await lockDirectory(w.path, CURRENT_NAMES)
    await writeFile(w.ownerPath, JSON.stringify({ token: randomUUID(), pid: process.pid, host: hostname() }))
    await assert.rejects(release.assertHeld(), /归属发生变化/)
    assert.deepEqual(await readdir(w.lock), ['owner.json'])
  } finally { await w.cleanup() }
})
