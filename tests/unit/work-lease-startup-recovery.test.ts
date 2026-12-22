import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { hostname, tmpdir } from 'node:os'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, lstat, readdir, rename } from 'node:fs/promises'
import fs, { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { DataRootManager } from '../../desktop/core/data-root'
import { directoryIdentity } from '../../desktop/core/root-ownership'
import { recoverWorkLeasesAutomatically } from '../../desktop/main/work-lease-startup-recovery'
import { observeWorkLeaseAudit, WorkLeaseRecovery } from '../../desktop/core/work-lease-recovery'
import { CURRENT_NAMES } from '../../desktop/shared/brand-names'
import { previousDeviceAudit } from '../helpers/previous-device-audit'

const deadPid = (async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' })
  await once(child, 'exit')
  assert.ok(child.pid)
  assert.throws(() => process.kill(child.pid!, 0), { code: 'ESRCH' })
  return child.pid!
})()

interface Work { id: string; novelId: string; path: string; lock: string; ownerPath: string }

async function fixture(works: number) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-lease-startup-'))), boot = join(base, 'bootstrap'), root = join(base, 'root')
  await mkdir(boot); await mkdir(join(root, 'inbox', 'database'), { recursive: true })
  const rootId = randomUUID()
  await writeFile(join(root, 'shakeink-app.json'), JSON.stringify({ schemaVersion: 1, app: 'ShakeInk', id: rootId, phase: 'ready', inboxReady: true }))
  const rows: unknown[] = [], created: Work[] = []
  for (let index = 0; index < works; index++) {
    const path = join(base, `work-${index}`), id = randomUUID(), novelId = `novel-${index}`
    await mkdir(join(path, 'database'), { recursive: true }); await mkdir(join(path, 'assets'), { recursive: true })
    await writeFile(join(path, 'assets', 'original.png'), `asset ${index}`)
    await writeFile(join(path, 'shakeink-work.json'), JSON.stringify({ schemaVersion: 1, id, phase: 'ready', novelId, title: `作品${index}`, requestId: `request-${index}`, requestHash: `hash-${index}`, createdAt: '2026-01-01T00:00:00.000Z' }))
    const identity = await directoryIdentity(path)
    rows.push({ id, path, identity: { device: identity.device, inode: identity.inode }, novelId, title: `作品${index}`, requestId: `request-${index}`, requestHash: `hash-${index}`, createdAt: '2026-01-01T00:00:00.000Z' })
    created.push({ id, novelId, path, lock: join(path, '.shakeink-lock'), ownerPath: join(path, '.shakeink-lock', 'owner.json') })
  }
  await writeFile(join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, revision: 1, value: rows }))
  await new DataRootManager(boot, root).adopt(await directoryIdentity(root))
  return { base, boot, root, works: created, cleanup: () => rm(base, { recursive: true, force: true }) }
}

async function staleLock(work: Work, owner: Record<string, unknown> | string) {
  await mkdir(work.lock)
  await writeFile(work.ownerPath, typeof owner === 'string' ? owner : JSON.stringify(owner))
}

const cold = { assertColdHost() {} }

async function historicalWork(variant = 'completed') {
  const f = await fixture(1)
  const [work] = f.works
  const prior = { token: randomUUID(), pid: await deadPid, host: hostname() }
  await staleLock(work, prior)
  const options = { bootstrap: f.boot, ...cold }
  assert.deepEqual((await recoverWorkLeasesAutomatically(options)).recovered, [work.id])
  const owner = { ...prior, token: variant === 'replay' ? prior.token : randomUUID() }
  if (variant === 'live') owner.pid = process.pid
  if (variant === 'foreign') owner.host = 'other.invalid'
  if (variant === 'empty') await mkdir(work.lock)
  else await staleLock(work, owner)
  const audit = await previousDeviceAudit(work.path, variant)
  if (variant === 'replaced') {
    await rename(audit, audit + '.saved')
    await writeFile(audit, await readFile(audit + '.saved'))
  }
  return { ...f, work, options, owner, audit }
}

test('only a listed cold work with a separate dead owner can supersede a completed audit from a prior device', async () => {
  const f = await historicalWork('reuse')
  try {
    const { work, options, audit } = f
    const root = await directoryIdentity(work.path)
    assert.throws(() => observeWorkLeaseAudit(root, CURRENT_NAMES), { code: 'AUDIT_CHANGED' })
    const ordinary = new WorkLeaseRecovery({ namesForWork: () => CURRENT_NAMES, assertHost() {}, assertWorkClosed() {}, assertConfirmed() {} })
    await assert.rejects(ordinary.prepare(root), { code: 'AUDIT_CHANGED' })
    const files = [join(f.root, 'catalog.json'), join(work.path, CURRENT_NAMES.workManifest), join(work.path, 'assets', 'original.png')]
    const bytes = () => Promise.all(files.map(file => readFile(file)))
    const before = await bytes()
    const old = JSON.parse(await readFile(audit, 'utf8'))
    assert.deepEqual((await recoverWorkLeasesAutomatically(options)).recovered, [work.id])
    await assert.rejects(lstat(work.lock), { code: 'ENOENT' })
    assert.equal(observeWorkLeaseAudit(root, CURRENT_NAMES).phase, 'recovered')
    const current = JSON.parse(await readFile(audit, 'utf8'))
    assert.equal(current.payload.revision, old.payload.revision + 2)
    assert.equal(current.fileIdentity.device, root.device)
    assert.deepEqual(current.payload.owner, f.owner)
    assert.deepEqual(await bytes(), before)
    assert.deepEqual((await recoverWorkLeasesAutomatically(options)).recovered, [])
  } finally { await f.cleanup() }
})

test('prior-device audits never authorize ambiguous, altered, replayed or unowned locks', async () => {
  for (const variant of ['mixed', 'observed', 'path', 'directory', 'invalid', 'replaced', 'empty', 'replay', 'live', 'foreign', 'uncertain']) {
    const f = await historicalWork(variant)
    try {
      const bytes = await readFile(f.audit)
      const report = await recoverWorkLeasesAutomatically({
        ...f.options,
        ...(variant === 'uncertain' ? { probePid() { throw Object.assign(Error(), { code: 'EPERM' }) } } : {}),
      })
      assert.deepEqual(report.recovered, [], variant)
      assert.deepEqual(await readFile(f.audit), bytes, variant)
      if (variant === 'empty') assert.deepEqual(await readdir(f.work.lock), [])
      else assert.equal(await readFile(f.work.ownerPath, 'utf8'), JSON.stringify(f.owner), variant)
    } finally { await f.cleanup() }
  }
})

test('cold recovery stops when a registered manifest, catalog or current owner changes after the PID probe', async () => {
  for (const name of ['manifest', 'catalog', 'owner', 'audit', 'process', 'authority']) {
    const f = await historicalWork()
    try {
      const { work } = f
      const file = name === 'manifest' ? join(work.path, CURRENT_NAMES.workManifest) : name === 'catalog' ? join(f.root, 'catalog.json') : name === 'audit' ? f.audit : work.ownerPath
      let probes = 0
      const report = await recoverWorkLeasesAutomatically({
        ...f.options,
        assertColdHost() { if (name === 'authority' && probes > 0) throw Error('lost instance lock') },
        probePid() {
          probes++
          if (name === 'process' && probes > 1) return
          if (probes === 1 && name !== 'process' && name !== 'authority') {
            const saved = join(f.base, 'saved')
            renameSync(file, saved)
            writeFileSync(file, readFileSync(saved))
          }
          throw Object.assign(Error(), { code: 'ESRCH' })
        },
      })
      assert.ok(probes > 0, name)
      assert.deepEqual(report.recovered, [], name)
      assert.equal(await readFile(work.ownerPath, 'utf8'), JSON.stringify(f.owner), name)
    } finally { await f.cleanup() }
  }
})

test('an audit write retry only finishes the original lease and never adopts a replacement', async () => {
  for (const replace of [false, true]) {
    const f = await historicalWork()
    let failures = 0, waits = 0
    const original = fs.renameSync
    try {
      fs.renameSync = (from, to) => {
        if (to === f.audit && !failures) {
          failures++
          throw Object.assign(Error('transient write failure'), { code: 'EIO' })
        }
        original(from, to)
      }
      syncBuiltinESMExports()
      const result = await recoverWorkLeasesAutomatically({
        ...f.options,
        async wait() {
          waits++
          if (replace) {
            await rename(f.work.ownerPath, join(f.base, 'original'))
            await writeFile(f.work.ownerPath, JSON.stringify(f.owner))
          }
        },
      })
      assert.equal(failures, 1)
      assert.equal(waits, 1)
      assert.deepEqual(result.recovered, replace ? [] : [f.work.id])
      if (replace) assert.equal(await readFile(f.work.ownerPath, 'utf8'), JSON.stringify(f.owner))
    } finally {
      fs.renameSync = original
      syncBuiltinESMExports()
      await f.cleanup()
    }
  }
})

test('WLP-01/02/03/05: only a provably exited local owner is recovered; live, foreign and unlocked works are left alone', { timeout: 60000 }, async () => {
  const f = await fixture(4)
  try {
    const [stale, live, foreign, unlocked] = f.works
    await staleLock(stale, { token: randomUUID(), pid: await deadPid, host: hostname() })
    await staleLock(live, { token: randomUUID(), pid: process.pid, host: hostname() })
    await staleLock(foreign, { token: randomUUID(), pid: await deadPid, host: 'foreign-host.invalid' })
    const before = await readFile(join(stale.path, 'assets', 'original.png'), 'utf8')
    const report = await recoverWorkLeasesAutomatically({ bootstrap: f.boot, ...cold })
    assert.deepEqual(report.recovered, [stale.id])
    assert.deepEqual(report.skipped.map(row => row.reason).sort(), ['no-lock', 'owner-alive', 'owner-foreign'])
    await assert.rejects(lstat(stale.lock), { code: 'ENOENT' })
    assert.equal(JSON.parse(await readFile(join(stale.path, '.shakeink-lease-recovery.json'), 'utf8')).payload.phase, 'recovered')
    assert.equal(await readFile(join(stale.path, 'assets', 'original.png'), 'utf8'), before)
    assert.equal(JSON.parse(await readFile(live.ownerPath, 'utf8')).pid, process.pid)
    assert.equal(JSON.parse(await readFile(foreign.ownerPath, 'utf8')).host, 'foreign-host.invalid')
    assert.equal((await readdir(unlocked.path)).includes('.shakeink-lock'), false)
  } finally { await f.cleanup() }
})

test('WLP-06a/06c/16: unknown lock contents and unreadable owners are preserved; the injected probe is used', { timeout: 60000 }, async () => {
  const f = await fixture(3)
  try {
    const [unknown, truncated, valid] = f.works
    await staleLock(unknown, { token: randomUUID(), pid: await deadPid, host: hostname() })
    await writeFile(join(unknown.lock, 'foreign'), 'keep')
    await staleLock(truncated, '{"token":"not-json')
    await staleLock(valid, { token: randomUUID(), pid: process.pid, host: hostname() })
    let probed = 0
    const report = await recoverWorkLeasesAutomatically({ bootstrap: f.boot, ...cold, probePid: () => { probed++; throw Object.assign(Error('probe'), { code: 'ESRCH' }) } })
    assert.deepEqual(report.recovered, [valid.id])
    assert.deepEqual(report.skipped.map(row => row.reason).sort(), ['lock-unreadable', 'owner-unreadable'])
    assert.equal(await readFile(join(unknown.lock, 'foreign'), 'utf8'), 'keep')
    assert.equal(await readFile(truncated.ownerPath, 'utf8'), '{"token":"not-json')
    assert.ok(probed > 0, 'the injected probe must reach WorkLeaseRecovery')
  } finally { await f.cleanup() }
})

test('WLP-08/09: an unusable root authority or catalog skips the whole sweep without touching any work', { timeout: 60000 }, async () => {
  const f = await fixture(1)
  try {
    const [work] = f.works
    await staleLock(work, { token: randomUUID(), pid: await deadPid, host: hostname() })
    const blocked = await recoverWorkLeasesAutomatically({ bootstrap: f.boot, assertColdHost() { throw Error('host already started') } })
    assert.deepEqual(blocked, { recovered: [], skipped: [], reason: 'no-authority' })
    await writeFile(join(f.root, 'catalog.json'), '{"schemaVersion":1}')
    const broken = await recoverWorkLeasesAutomatically({ bootstrap: f.boot, ...cold })
    assert.deepEqual(broken, { recovered: [], skipped: [], reason: 'no-catalog' })
    assert.equal(JSON.parse(await readFile(work.ownerPath, 'utf8')).pid, await deadPid)
  } finally { await f.cleanup() }
})

test('WLP-17: a legacy work is judged by its own brand lock name', { timeout: 60000 }, async () => {
  const f = await fixture(1)
  try {
    const [work] = f.works
    await rm(join(work.path, 'shakeink-work.json'))
    const id = randomUUID(), novelId = 'legacy-novel'
    await writeFile(join(work.path, 'xuanxiang-work.json'), JSON.stringify({ schemaVersion: 1, id, phase: 'ready', novelId, title: '旧作品', requestId: 'legacy-request', requestHash: 'legacy-hash', createdAt: '2026-01-01T00:00:00.000Z' }))
    const identity = await directoryIdentity(work.path)
    await writeFile(join(f.root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, revision: 2, value: [{ id, path: work.path, identity: { device: identity.device, inode: identity.inode }, novelId, title: '旧作品', requestId: 'legacy-request', requestHash: 'legacy-hash', createdAt: '2026-01-01T00:00:00.000Z' }] }))
    const lock = join(work.path, '.xuanxiang-lock')
    await mkdir(lock); await writeFile(join(lock, 'owner.json'), JSON.stringify({ token: randomUUID(), pid: await deadPid, host: hostname() }))
    const report = await recoverWorkLeasesAutomatically({ bootstrap: f.boot, ...cold })
    assert.deepEqual(report.recovered, [id])
    await assert.rejects(lstat(lock), { code: 'ENOENT' })
  } finally { await f.cleanup() }
})
