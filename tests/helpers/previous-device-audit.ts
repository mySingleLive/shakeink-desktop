import { createHash } from 'node:crypto'
import { lstat, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CURRENT_NAMES } from '../../desktop/shared/brand-names'

/** Keep the real audit inode. Simulate only the four device numbers from a previous mount. */
export async function previousDeviceAudit(path: string, variant = 'completed') {
  const file = join(path, CURRENT_NAMES.audit)
  const { fileIdentity, payload } = JSON.parse(await readFile(file, 'utf8'))
  const old = String(BigInt(fileIdentity.device) + 1n)
  fileIdentity.device = payload.work.device = payload.lock.device = old
  if (variant !== 'mixed') payload.ownerProof.revision.device = old
  if (variant === 'observed') payload.phase = 'observed'
  if (variant === 'path') payload.work.path += '-other'
  if (variant === 'directory') payload.work.inode += '0'
  if (variant === 'reuse') {
    const lock = join(path, CURRENT_NAMES.lock)
    payload.lock.inode = String((await lstat(lock, { bigint: true })).ino)
    payload.ownerProof.revision.inode = String((await lstat(join(lock, 'owner.json'), { bigint: true })).ino)
  }
  const checksum = createHash('sha256').update(JSON.stringify({ fileIdentity, payload })).digest('hex')
  await writeFile(file, JSON.stringify({ fileIdentity, payload, checksum: variant === 'invalid' ? '0'.repeat(64) : checksum }))
  return file
}
