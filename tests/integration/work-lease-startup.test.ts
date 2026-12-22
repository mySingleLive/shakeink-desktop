import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { hostname, tmpdir } from 'node:os'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Workspaces } from '../../desktop/service/workspaces'
import { LocalDispatcher } from '../../desktop/service/dispatcher'
import { directoryIdentity } from '../../desktop/core/root-ownership'
import { DataRootManager } from '../../desktop/core/data-root'
import { recoverWorkLeasesAutomatically } from '../../desktop/main/work-lease-startup-recovery'
import { prisma } from '../../src/lib/db'
import { previousDeviceAudit } from '../helpers/previous-device-audit'

const deadPid = (async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' })
  await once(child, 'exit')
  assert.ok(child.pid)
  assert.throws(() => process.kill(child.pid!, 0), { code: 'ESRCH' })
  return child.pid!
})()

const input = { version: 1 as const, id: randomUUID(), path: '/api/novels', method: 'GET' as const, headers: {} }
async function closedDatabaseDigest(root: string) {
  const hash = createHash('sha256')
  const files = await readdir(root, { recursive: true, withFileTypes: true })
  for (const entry of files.filter(item => item.isFile()).map(item => join(item.parentPath, item.name)).sort()) {
    hash.update(entry).update(createHash('sha256').update(await readFile(entry)).digest())
  }
  return hash.digest('hex')
}
const list = async (works: Workspaces) => {
  const response = await new LocalDispatcher(works).handle(input, new AbortController().signal)
  assert.equal(response.status, 200)
  return await response.json() as { novels: { id: string }[]; unavailableWorks: { workId: string }[] }
}

test('WLP-30/32: a cold sweep recovers a stale work lease so the real databases reopen without any manual step', { timeout: 180000 }, async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-lease-startup-int-'))), boot = join(base, 'bootstrap'), root = join(base, 'data')
  await mkdir(boot)
  let works = new Workspaces(root, resolve('prisma/migrations'))
  try {
    await works.initialize()
    const records = []
    for (const title of ['健康作品', '遗留锁作品']) {
      const path = join(base, String(records.length)); await mkdir(path)
      records.push(await works.create(await directoryIdentity(path), { title, requestId: randomUUID() }))
    }
    const [healthy, stale] = records
    await works.close()
    await new DataRootManager(boot, root).adopt(await directoryIdentity(root))
    const lock = join(stale.path, '.shakeink-lock'); await mkdir(lock)
    await writeFile(join(lock, 'owner.json'), JSON.stringify({ token: randomUUID(), pid: await deadPid, host: hostname() }))
    const catalog = await readFile(join(root, 'catalog.json'))
    const manifest = await readFile(join(stale.path, 'shakeink-work.json'))
    const database = join(stale.path, 'database')
    const before = await closedDatabaseDigest(database)
    const report = await recoverWorkLeasesAutomatically({ bootstrap: boot, assertColdHost() {} })
    assert.deepEqual(report.recovered, [stale.id])
    assert.deepEqual(report.skipped, [{ workId: healthy.id, reason: 'no-lock' }])
    // A later crash leaves a fresh owner beside an older completed audit.
    await previousDeviceAudit(stale.path)
    await mkdir(lock)
    await writeFile(join(lock, 'owner.json'), JSON.stringify({ token: randomUUID(), pid: await deadPid, host: hostname() }))
    const next = await recoverWorkLeasesAutomatically({ bootstrap: boot, assertColdHost() {} })
    assert.deepEqual(next.recovered, [stale.id])
    assert.equal(await closedDatabaseDigest(database), before)
    works = new Workspaces(root, resolve('prisma/migrations')); await works.initialize()
    const restored = await list(works)
    assert.deepEqual(restored.unavailableWorks, [])
    assert.equal(restored.novels.length, 2)
    assert.equal(await works.run(stale.id, () => prisma.novel.count()), 1)
    assert.deepEqual(await readFile(join(root, 'catalog.json')), catalog)
    assert.deepEqual(await readFile(join(stale.path, 'shakeink-work.json')), manifest)
    // A live lease of this very process must never be touched; after closing, the sweep is a no-op.
    const whileOpen = await recoverWorkLeasesAutomatically({ bootstrap: boot, assertColdHost() {} })
    assert.deepEqual(whileOpen.recovered, [])
    assert.deepEqual(whileOpen.skipped.map(row => row.reason), ['owner-alive', 'owner-alive'])
    await works.close()
    const again = await recoverWorkLeasesAutomatically({ bootstrap: boot, assertColdHost() {} })
    assert.deepEqual(again.recovered, [])
    assert.deepEqual(again.skipped.map(row => row.reason), ['no-lock', 'no-lock'])
  } finally { await works.close().catch(() => undefined); await rm(base, { recursive: true, force: true }) }
})
