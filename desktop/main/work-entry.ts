import { randomUUID } from "node:crypto"
import { lstat, realpath } from "node:fs/promises"

import { WORK_ENTRY_CHANGED, type WorkEntryChoice, type WorkEntryConfirmation, type WorkFolderProbe } from "../shared/work-entry"
import type { ImportSourceGrant } from "./novel-import-files"

export interface FolderIdentity { path: string; device: string; inode: string }
interface Entry extends FolderIdentity { owner: string; probe: WorkFolderProbe; grant?: ImportSourceGrant; expires: number; handed?: boolean }
interface Target extends FolderIdentity { owner: string; requestId: string | null; expires: number }

export class WorkEntryError extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}
const changed = () => new WorkEntryError(WORK_ENTRY_CHANGED, "所选文件夹的内容已变化，请重新选择。")
/** File-system errors carry English text and full paths; the dialog only ever sees this (docs/622). */
const unreadable = () => new WorkEntryError("UNREADABLE", "无法读取这个文件夹，请检查访问权限或选择其他文件夹。")
async function readable<T>(run: () => Promise<T>): Promise<T> { try { return await run() } catch (error) { if (error instanceof WorkEntryError) throw error; throw unreadable() } }

export const WORK_ENTRY_LIMITS = Object.freeze({ entryMs: 30 * 60_000, targetMs: 24 * 60 * 60_000, entriesPerOwner: 8, targetsPerOwner: 8 })

export interface WorkEntryDependencies {
  /** Native folder dialog; returns the selected path or null when cancelled. */
  showDialog(): Promise<string | null>
  probe(path: string): Promise<WorkFolderProbe>
  captureGrant(path: string): Promise<ImportSourceGrant>
  verifyGrant(grant: ImportSourceGrant): Promise<void>
  /** Registers and opens the work at an identity-checked folder; returns its novel id. */
  openWork(folder: FolderIdentity): Promise<string>
  identity?(path: string): Promise<FolderIdentity>
  /** The folder's work manifest was written by this creation request. */
  ownsManifest?(path: string, requestId: string): Promise<boolean>
  clock?(): number
}

async function folderIdentity(path: string): Promise<FolderIdentity> {
  const canonical = await realpath(path), info = await lstat(canonical, { bigint: true })
  if (!info.isDirectory()) throw new WorkEntryError("NOT_DIRECTORY", "请选择文件夹")
  return { path: canonical, device: String(info.dev), inode: String(info.ino) }
}
const sameFolder = (a: FolderIdentity, b: FolderIdentity) => a.path === b.path && a.device === b.device && a.inode === b.inode

/**
 * docs/625 §2.2 + R1: folders chosen in the 创建作品 dialog. The renderer only ever holds opaque ids; every use
 * re-checks owner, expiry and folder identity, and confirm re-classifies the folder.
 */
export class WorkEntryController {
  private readonly entries = new Map<string, Entry>()
  private readonly targets = new Map<string, Target>()
  private readonly choosing = new Map<string, Promise<WorkEntryChoice | null>>()
  private readonly clock: () => number
  private readonly identity: (path: string) => Promise<FolderIdentity>
  constructor(private readonly deps: WorkEntryDependencies) {
    this.clock = deps.clock ?? Date.now
    this.identity = deps.identity ?? folderIdentity
  }

  choose(owner: string, assertCurrent: () => void = () => {}): Promise<WorkEntryChoice | null> {
    const running = this.choosing.get(owner)
    if (running) return running
    const result = this.chooseOnce(owner, assertCurrent).finally(() => { if (this.choosing.get(owner) === result) this.choosing.delete(owner) })
    this.choosing.set(owner, result)
    return result
  }
  private async chooseOnce(owner: string, assertCurrent: () => void): Promise<WorkEntryChoice | null> {
    const selected = await this.deps.showDialog(); assertCurrent()
    if (!selected) return null
    const folder = await readable(() => this.identity(selected)); assertCurrent()
    const probe = await readable(() => this.deps.probe(folder.path)); assertCurrent()
    // Capture the source grant now so the import later proves it reads the very folder that was classified.
    const grant = probe.kind === "novel" ? await readable(() => this.deps.captureGrant(folder.path)) : undefined; assertCurrent()
    if (grant && (grant.path !== folder.path || grant.proof.device !== folder.device || grant.proof.inode !== folder.inode)) throw changed()
    this.prune()
    const id = randomUUID()
    this.entries.set(id, { ...folder, owner, probe, ...(grant ? { grant } : {}), expires: this.clock() + WORK_ENTRY_LIMITS.entryMs })
    this.cap(this.entries, owner, WORK_ENTRY_LIMITS.entriesPerOwner)
    return { id, probe }
  }

  async confirm(owner: string, id: string, assertCurrent: () => void = () => {}): Promise<WorkEntryConfirmation> {
    const entry = this.entry(owner, id)
    await this.recheck(entry); assertCurrent()
    let probe: WorkFolderProbe
    try { probe = await this.deps.probe(entry.path) } catch { throw changed() }
    assertCurrent()
    if (probe.kind !== entry.probe.kind || (probe.kind === "work" && probe.work?.novelId !== entry.probe.work?.novelId)) throw changed()
    if (probe.kind === "empty") {
      this.entries.delete(id)
      const token = randomUUID()
      this.targets.set(token, { path: entry.path, device: entry.device, inode: entry.inode, owner, requestId: null, expires: this.clock() + WORK_ENTRY_LIMITS.targetMs })
      this.cap(this.targets, owner, WORK_ENTRY_LIMITS.targetsPerOwner)
      return { kind: "empty", target: token }
    }
    if (probe.kind === "work") {
      const novelId = await this.deps.openWork({ path: entry.path, device: entry.device, inode: entry.inode })
      this.entries.delete(id)
      return { kind: "work", novelId }
    }
    if (probe.kind === "novel") { entry.handed = true; return { kind: "novel", source: id } }
    throw new WorkEntryError("UNUSABLE", "这个文件夹不能使用，请选择其他文件夹。")
  }

  /** Import: verify and hand over the grant captured at selection. The entry stays until the import starts. */
  async source(owner: string, id: string): Promise<ImportSourceGrant> {
    const entry = this.entry(owner, id)
    if (entry.probe.kind !== "novel" || !entry.grant) throw new WorkEntryError("UNUSABLE", "这个文件夹不能导入。")
    try { await this.deps.verifyGrant(entry.grant) } catch { throw changed() }
    return entry.grant
  }
  /** The import session was created from this entry. */
  consumeSource(owner: string, id: string) { const entry = this.entries.get(id); if (entry?.owner === owner) this.entries.delete(id) }

  /**
   * Creation: the first use binds the token to a creation request; retries of that request reuse the folder.
   * Returns null when the token is unknown, expired, bound to another request, or the folder changed.
   */
  async useTarget(owner: string, token: string, requestId: string): Promise<FolderIdentity | null> {
    const target = this.targets.get(token)
    if (!target || target.owner !== owner) return null
    if (target.expires <= this.clock()) { this.targets.delete(token); return null }
    if (target.requestId !== null && target.requestId !== requestId) return null
    try { if (!sameFolder(await this.identity(target.path), target)) { this.targets.delete(token); return null } } catch { this.targets.delete(token); return null }
    target.requestId = requestId
    return { path: target.path, device: target.device, inode: target.inode }
  }
  /**
   * create-work failed (R2-1). Keep the token only when the outcome is unknown: the folder is still empty or holds
   * this request's own unfinished manifest. Anything else (files added, another request, gone) invalidates it.
   */
  async failedTarget(owner: string, token: string, requestId: string) {
    const target = this.targets.get(token)
    if (!target || target.owner !== owner) return
    let keep = false
    try {
      if (sameFolder(await this.identity(target.path), target)) {
        const probe = await this.deps.probe(target.path)
        keep = probe.kind === "empty" || (probe.kind === "work-incomplete" && (await this.deps.ownsManifest?.(target.path, requestId) ?? false))
      }
    } catch { keep = false }
    if (!keep) this.targets.delete(token)
  }
  completeTarget(owner: string, token: string) { const target = this.targets.get(token); if (target?.owner === owner) this.targets.delete(token) }
  revokeTarget(owner: string, token: string) { this.completeTarget(owner, token) }
  /** Dialog closed before confirming. An entry handed to the import is only consumed by it or expires. */
  release(owner: string, id: string) { const entry = this.entries.get(id); if (entry?.owner === owner && !entry.handed) this.entries.delete(id) }
  /** Import replaced or abandoned the hand-over. */
  drop(owner: string, id: string) { const entry = this.entries.get(id); if (entry?.owner === owner) this.entries.delete(id) }
  revokeOwner(owner: string) {
    for (const [id, entry] of this.entries) if (entry.owner === owner) this.entries.delete(id)
    for (const [id, target] of this.targets) if (target.owner === owner) this.targets.delete(id)
  }

  private entry(owner: string, id: string): Entry {
    const entry = this.entries.get(id)
    if (!entry || entry.owner !== owner || entry.expires <= this.clock()) { if (entry && entry.owner === owner) this.entries.delete(id); throw new WorkEntryError("EXPIRED", "文件夹选择已失效，请重新选择。") }
    return entry
  }
  private async recheck(entry: Entry) {
    let current: FolderIdentity
    try { current = await this.identity(entry.path) } catch { throw changed() }
    if (!sameFolder(current, entry)) throw changed()
  }
  private prune() {
    const now = this.clock()
    for (const [id, entry] of this.entries) if (entry.expires <= now) this.entries.delete(id)
    for (const [id, target] of this.targets) if (target.expires <= now) this.targets.delete(id)
  }
  private cap<T extends { owner: string }>(map: Map<string, T>, owner: string, limit: number) {
    const mine = [...map].filter(([, value]) => value.owner === owner)
    for (const [id] of mine.slice(0, Math.max(0, mine.length - limit))) map.delete(id)
  }
}
