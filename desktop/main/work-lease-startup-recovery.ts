import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { assertCurrentApplicationMarker, assertRootAuthorityDirectory, assertRootAuthorityFile, observeRootAuthority, readRootAuthority, type RootAuthorityFile } from '../core/root-authority'
import { applicationNames, readWorkBrand } from '../core/brand-names'
import { directoryIdentity } from '../core/root-ownership'
import { WorkLeaseRecovery, WorkLeaseRecoveryError, type WorkLeaseRecoveryPreview } from '../core/work-lease-recovery'
import { catalogSchema } from '../service/workspaces'
import type { RootIdentity } from '../core/data-root'
import type { BrandNames } from '../shared/brand-names'

export type WorkLeaseSkipReason =
  | 'directory-missing' | 'identity-changed' | 'brand-unreadable' | 'manifest-mismatch' | 'no-lock'
  | 'owner-foreign' | 'owner-alive' | 'owner-uncertain' | 'owner-unreadable' | 'lock-unreadable'
  | 'audit-unreadable' | 'recovery-failed' | 'budget-exhausted'

export interface WorkLeaseStartupReport {
  recovered: string[]
  skipped: { workId: string; reason: WorkLeaseSkipReason }[]
  reason?: 'no-authority' | 'no-catalog' | 'host-lost'
}

export interface WorkLeaseStartupOptions {
  bootstrap: string
  /** Cold-host proof: no worker, window, repository or model service may exist yet. */
  assertColdHost(): void
  attempts?: number
  wait?(failedAttempt: number): Promise<void>
  deadlineMs?: number
  now?(): number
  probePid?(pid: number): void
}

const envelope = z.object({ schemaVersion: z.literal(1), revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), value: catalogSchema }).strict()

const skipReasons: Record<string, WorkLeaseSkipReason> = {
  OWNER_FOREIGN: 'owner-foreign',
  OWNER_ALIVE: 'owner-alive',
  OWNER_UNCERTAIN: 'owner-uncertain',
  OWNER_INVALID: 'owner-unreadable',
  OWNER_CHANGED: 'owner-unreadable',
  LOCK_CONTENTS_UNKNOWN: 'lock-unreadable',
  LOCK_CHANGED: 'lock-unreadable',
  WORK_CHANGED: 'identity-changed',
  AUDIT_INVALID: 'audit-unreadable',
  AUDIT_CHANGED: 'audit-unreadable',
  AUDIT_DURABILITY_UNCONFIRMED: 'audit-unreadable',
  AUDIT_WRITE_FAILED: 'audit-unreadable',
}

/** Cold startup triage for listed works. Only a lease whose owner provably exited on this
 * host is recovered, through the same audited protocol as the manual repair. Anything
 * uncertain is skipped, so no live or foreign writer can ever lose its lock here. */
export async function recoverWorkLeasesAutomatically(options: WorkLeaseStartupOptions): Promise<WorkLeaseStartupReport> {
  const report: WorkLeaseStartupReport = { recovered: [], skipped: [] }
  const now = options.now ?? (() => Date.now())
  const deadline = now() + (options.deadlineMs ?? 5000)
  const attempts = Math.max(1, options.attempts ?? 2)
  const wait = options.wait ?? (() => new Promise<void>(resolve => setTimeout(resolve, 250)))
  let boot: RootIdentity, authority: ReturnType<typeof readRootAuthority>, dataRoot: RootIdentity, marker: ReturnType<typeof assertCurrentApplicationMarker>
  try {
    boot = await directoryIdentity(options.bootstrap); options.assertColdHost()
    authority = readRootAuthority(boot, options.assertColdHost)
    if (authority.records.some(record => record.kind === 'application') || authority.unreadMigrationResultIds.length
      || authority.retainedMigration && !['complete', 'rolled-back'].includes(authority.retainedMigration.phase)) return { ...report, reason: 'no-authority' }
    dataRoot = Object.freeze({ ...authority.pointer.root })
    marker = assertCurrentApplicationMarker(authority.pointer)
  } catch { return { ...report, reason: 'no-authority' } }
  const bound = () => {
    options.assertColdHost()
    assertRootAuthorityDirectory(boot); authority.assertCurrent()
    assertRootAuthorityDirectory(dataRoot)
    assertRootAuthorityFile(dataRoot, applicationNames(dataRoot).appMarker, marker)
  }
  let rows: { id: string; path: string; identity: { device: string; inode: string }; novelId: string }[]
  let catalog: RootAuthorityFile
  try {
    bound()
    const snapshot = observeRootAuthority(dataRoot, 'catalog.json', 4 * 1024 * 1024)
    if (!snapshot) throw Error('CATALOG_MISSING')
    catalog = snapshot.proof
    rows = envelope.parse(JSON.parse(snapshot.text)).value
  }
  catch { return { ...report, reason: 'no-catalog' } }
  for (const row of rows) {
    if (now() >= deadline) { report.skipped.push({ workId: row.id, reason: 'budget-exhausted' }); continue }
    let work: RootIdentity, names: Readonly<BrandNames>, assertColdRegistration: () => void
    try { bound() } catch { return { ...report, reason: 'host-lost' } }
    try {
      try { work = await directoryIdentity(row.path) }
      catch (error) { report.skipped.push({ workId: row.id, reason: ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '') ? 'directory-missing' : 'identity-changed' }); continue }
      if (work.device !== row.identity.device || work.inode !== row.identity.inode) { report.skipped.push({ workId: row.id, reason: 'identity-changed' }); continue }
      const brand = await readWorkBrand(work)
      names = brand.names
      if (brand.value.id !== row.id || brand.value.novelId !== row.novelId || brand.value.phase !== 'ready') { report.skipped.push({ workId: row.id, reason: 'manifest-mismatch' }); continue }
      assertColdRegistration = () => {
        assertRootAuthorityFile(dataRoot, 'catalog.json', catalog)
        brand.assertCurrent()
      }
    } catch { report.skipped.push({ workId: row.id, reason: 'brand-unreadable' }); continue }
    try { await lstat(join(work.path, names.lock)) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') { report.skipped.push({ workId: row.id, reason: 'no-lock' }); continue } }
    let outcome: WorkLeaseSkipReason | 'recovered' = 'recovery-failed'
    let approved: WorkLeaseRecoveryPreview | undefined
    const recovery = new WorkLeaseRecovery({
      namesForWork: () => names,
      assertHost: bound,
      assertColdRegistration,
      // Nothing is open at cold start; the host proof above is the closed-work evidence.
      assertWorkClosed: () => undefined,
      assertConfirmed: (id, target, owner) => {
        bound()
        if (!approved || approved.requestId !== id || JSON.stringify(target) !== JSON.stringify(approved.work) || JSON.stringify(owner) !== JSON.stringify(approved.owner)) throw Error('CONFIRMATION_REQUIRED')
      },
      ...(options.probePid ? { probePid: options.probePid } : {}),
    })
    try {
      // An I/O retry must keep the original proof. A new preview could approve
      // an owner or an audit that was replaced during the previous attempt.
      approved = await recovery.prepare(work)
      for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
          const result = await recovery.recover(approved.requestId)
          if (result.status === 'recovered') { outcome = 'recovered'; break }
        } catch (error) {
          if (attempt === attempts || !(error instanceof WorkLeaseRecoveryError) ||
              !['AUDIT_DURABILITY_UNCONFIRMED', 'AUDIT_WRITE_FAILED', 'RECOVERY_IO_FAILED'].includes(error.code)) throw error
        }
        if (attempt < attempts) await wait(attempt)
      }
    } catch (error) {
      if (error instanceof WorkLeaseRecoveryError && error.code === 'HOST_NOT_OWNED') return { ...report, reason: 'host-lost' }
      outcome = error instanceof WorkLeaseRecoveryError ? skipReasons[error.code] ?? 'recovery-failed' : 'recovery-failed'
    } finally {
      await recovery.flush()
      if (approved) recovery.cancel(approved.requestId)
    }
    if (outcome === 'recovered') report.recovered.push(row.id)
    else report.skipped.push({ workId: row.id, reason: outcome })
  }
  return report
}
