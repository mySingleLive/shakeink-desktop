import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { _electron as electron } from 'playwright-core'
import { DataRootManager } from '../../desktop/core/data-root'
import { directoryIdentity } from '../../desktop/core/root-ownership'
import { recoverWorkLeasesAutomatically } from '../../desktop/main/work-lease-startup-recovery'
import { CURRENT_NAMES } from '../../desktop/shared/brand-names'
import { previousDeviceAudit } from '../helpers/previous-device-audit'

test('cold startup recovers a second stale lease and reopens the original chapter twice', { timeout: 180_000 }, async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-startup-lease-')))
  const root = join(base, 'data'), bootstrap = root + '-bootstrap', work = join(base, 'work')
  const lock = join(work, CURRENT_NAMES.lock)
  try {
    const output = execFileSync(process.execPath, ['--disable-wasm-trap-handler', '--import', 'tsx', 'scripts/seed-electron-fixture.ts', base], { encoding: 'utf8' })
    const { novelId, chapterId } = JSON.parse(output.trim().split('\n').at(-1)!)
    await mkdir(bootstrap)
    await new DataRootManager(bootstrap, root).adopt(await directoryIdentity(root))
    const catalog = await readFile(join(root, 'catalog.json'))
    const manifest = await readFile(join(work, CURRENT_NAMES.workManifest))
    const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)'])
    assert.equal(dead.status, 0)
    assert.throws(() => process.kill(dead.pid, 0), { code: 'ESRCH' })
    async function stale() {
      const token = randomUUID()
      await mkdir(lock)
      await writeFile(join(lock, 'owner.json'), JSON.stringify({ token, pid: dead.pid, host: hostname() }))
      return token
    }
    await stale()
    const report = await recoverWorkLeasesAutomatically({ bootstrap, assertColdHost() {} })
    assert.equal(report.recovered.length, 1)
    const audit = await previousDeviceAudit(work)
    const token = await stale()
    for (let launch = 0; launch < 2; launch++) {
      const instance = await electron.launch({
        args: [resolve('.')], chromiumSandbox: true,
        env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 60_000,
      })
      const stderr: string[] = []
      instance.process().stderr!.on('data', chunk => stderr.push(chunk.toString()))
      try {
        const page = await instance.firstWindow({ timeout: 45_000 })
        // The loading screen also has text. Wait for DesktopApp to install IPC and initialize the draft session.
        await page.getByText('桌面验收夹具', { exact: true }).first().waitFor({ timeout: 45_000 })
        assert.equal(new URL(page.url()).protocol, 'shakeink:')
        assert.equal(await page.evaluate(async () => (await window.desktop!.bootstrap()).dataRoot), root)
        const list = await page.evaluate(async () => (await fetch('/api/novels')).json())
        assert.deepEqual(list.unavailableWorks, [])
        assert.equal(list.novels[0].id, novelId)
        const chapter = await page.evaluate(async path => (await (await fetch(path)).json()).chapter, '/api/novels/' + novelId + '/chapters/' + chapterId)
        assert.equal(chapter.id, chapterId)
        assert.equal(chapter.content, '用于独立桌面测试的中文正文。'.repeat(35) + '\n第二行正文。')
      } finally { await instance.close() }
      assert.equal(/changed metadata|作品目录锁需要恢复|作品目录锁归属发生变化|net\/disk_cache/.test(stderr.join('')), false)
      await assert.rejects(lstat(lock), { code: 'ENOENT' })
      const { payload } = JSON.parse(await readFile(audit, 'utf8'))
      assert.equal(payload.phase, 'recovered')
      assert.equal(payload.owner.token, token)
      assert.equal(payload.revision, 4)
      assert.deepEqual(await readFile(join(root, 'catalog.json')), catalog)
      assert.deepEqual(await readFile(join(work, CURRENT_NAMES.workManifest)), manifest)
    }
  } finally { await rm(base, { recursive: true, force: true }) }
})
