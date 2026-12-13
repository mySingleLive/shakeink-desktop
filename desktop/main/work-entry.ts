import { randomUUID } from "node:crypto"
import { lstat, realpath } from "node:fs/promises"

import { WORK_ENTRY_CHANGED, WORK_ENTRY_MIXED, type WorkEntryChoice, type WorkEntryConfirmation, type WorkFolderProbe } from "../shared/work-entry"
import { canonicalEntryPath, resolveWorkFolders, WorkEntryError } from "./work-entry-probe"
import type { ImportSourceGrant } from "./novel-import-files"

/** The probe and the controller refuse with the same error shape (docs/631). */
export { WorkEntryError } from "./work-entry-probe"

export interface FolderIdentity { path: string; device: string; inode: string }
interface EntryItem extends FolderIdentity { grant?: ImportSourceGrant }
interface Entry { owner: string; source: "folder" | "files"; probe: WorkFolderProbe; items: EntryItem[]; expires: number; handed?: boolean }
interface Target extends FolderIdentity { owner: string; requestId: string | null; expires: number }

const changed = () => new WorkEntryError(WORK_ENTRY_CHANGED, "所选文件夹的内容已变化，请重新选择。")
/** File-system errors carry English text and full paths; the dialog only ever sees this (docs/622). */
const unreadable = (folder = true) => new WorkEntryError("UNREADABLE", folder ? "无法读取这个文件夹，请检查访问权限或选择其他文件夹。" : "无法读取所选文件，请检查访问权限或重新选择。")
async function readable<T>(run: () => Promise<T>, folder = true): Promise<T> { try { return await run() } catch (error) { if (error instanceof WorkEntryError) throw error; throw unreadable(folder) } }
/** docs/631: one drop is either one folder or a set of files. */
const mixed = () => new WorkEntryError(WORK_ENTRY_MIXED, "一次只能拖入一个文件夹，或只拖入文件。")

export const WORK_ENTRY_LIMITS = Object.freeze({ entryMs: 30 * 60_000, targetMs: 24 * 60 * 60_000, entriesPerOwner: 8, targetsPerOwner: 8 })

/** docs/631: where the source came from. kind comes from the 打开 button, paths only from a drop. */
export type WorkEntryDialogKind = "any" | "folder" | "files"
export interface WorkEntryChooseInput { kind?: WorkEntryDialogKind; paths?: string[] }

export interface WorkEntryDependencies {
  /** Native dialog; returns the selected paths or null when cancelled. */
  showDialog(kind: WorkEntryDialogKind): Promise<string[] | null>
  probe(path: string): Promise<WorkFolderProbe>
  /** docs/631: classify dropped files. */
  probeFiles(paths: string[]): Promise<WorkFolderProbe>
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
 * re-checks owner, expiry and folder identity, and confirm re-classifies the folder. docs/631 adds file sources.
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

  choose(owner: string, assertCurrent: () => void = () => {}, input: WorkEntryChooseInput = {}): Promise<WorkEntryChoice | null> {
    // docs/631: the in-flight key carries the input, so two different drops never share one promise.
    const key = `${owner}|${input.kind ?? "any"}|${input.paths ? JSON.stringify(input.paths) : ""}`
    const running = this.choosing.get(key)
    if (running) return running
    const result = this.chooseOnce(owner, assertCurrent, input).finally(() => { if (this.choosing.get(key) === result) this.choosing.delete(key) })
    this.choosing.set(key, result)
    return result
  }
  private async chooseOnce(owner: string, assertCurrent: () => void, input: WorkEntryChooseInput): Promise<WorkEntryChoice | null> {
    const selected = input.paths?.length ? input.paths : await this.deps.showDialog(input.kind ?? "any")
    assertCurrent()
    if (!selected?.length) return null
    const normalized = await this.normalizeSelection(selected, assertCurrent); assertCurrent()
    let items: EntryItem[], probe: WorkFolderProbe, source: "folder" | "files"
    if (normalized.kind === "folder") {
      source = "folder"
      const folder = await readable(() => this.identity(normalized.path)); assertCurrent()
      probe = await readable(() => this.deps.probe(folder.path)); assertCurrent()
      // Capture the source grant now so the import later proves it reads the very folder that was classified.
      const grant = probe.kind === "novel" ? await readable(() => this.deps.captureGrant(folder.path)) : undefined; assertCurrent()
      if (grant && (grant.path !== folder.path || grant.proof.device !== folder.device || grant.proof.inode !== folder.inode)) throw changed()
      items = [{ ...folder, ...(grant ? { grant } : {}) }]
    } else {
      source = "files"
      items = []
      // The grants are captured one after the other; a long drop keeps the dialog busy but never blocks it.
      for (const path of normalized.paths) {
        const grant = await readable(() => this.deps.captureGrant(path), false); assertCurrent()
        items.push({ path, device: grant.proof.device, inode: grant.proof.inode, grant })
      }
      probe = await readable(() => this.deps.probeFiles(items.map(item => item.path)), false); assertCurrent()
    }
    this.prune()
    const id = randomUUID()
    this.entries.set(id, { owner, source, probe, items, expires: this.clock() + WORK_ENTRY_LIMITS.entryMs })
    this.cap(this.entries, owner, WORK_ENTRY_LIMITS.entriesPerOwner)
    return { id, probe }
  }

  /**
   * docs/631 §4.2: the canonical form of a selection. A link or a special file is refused; one folder or a set of
   * files is the only other possibility. Files of one and the same work become that work folder.
   */
  private async normalizeSelection(paths: string[], assertCurrent: () => void): Promise<{ kind: "folder"; path: string } | { kind: "files"; paths: string[] }> {
    const entries: { path: string; directory: boolean }[] = []
    for (const path of paths) { entries.push(await canonicalEntryPath(path)); assertCurrent() }
    const folders = entries.filter(entry => entry.directory)
    const files = entries.filter(entry => !entry.directory)
    if (folders.length && files.length) throw mixed()
    if (folders.length > 1) throw mixed()
    if (folders.length === 1) return { kind: "folder", path: folders[0].path }
    const works = await resolveWorkFolders(files.map(entry => entry.path)); assertCurrent()
    if (works.length && works.every(work => work !== null) && new Set(works).size === 1) return { kind: "folder", path: works[0]! }
    return { kind: "files", paths: files.map(entry => entry.path) }
  }

  async confirm(owner: string, id: string, assertCurrent: () => void = () => {}): Promise<WorkEntryConfirmation> {
    const entry = this.entry(owner, id)
    await this.recheck(entry); assertCurrent()
    if (entry.source === "files") return this.confirmFiles(entry, id, assertCurrent)
    const folder = entry.items[0]
    let probe: WorkFolderProbe
    try { probe = await this.deps.probe(folder.path) } catch { throw changed() }
    assertCurrent()
    if (probe.kind !== entry.probe.kind || (probe.kind === "work" && probe.work?.novelId !== entry.probe.work?.novelId)) throw changed()
    if (probe.kind === "empty") {
      this.entries.delete(id)
      const token = randomUUID()
      this.targets.set(token, { path: folder.path, device: folder.device, inode: folder.inode, owner, requestId: null, expires: this.clock() + WORK_ENTRY_LIMITS.targetMs })
      this.cap(this.targets, owner, WORK_ENTRY_LIMITS.targetsPerOwner)
      return { kind: "empty", target: token }
    }
    if (probe.kind === "work") {
      const novelId = await this.deps.openWork({ path: folder.path, device: folder.device, inode: folder.inode })
      this.entries.delete(id)
      return { kind: "work", novelId }
    }
    if (probe.kind === "novel") { entry.handed = true; return { kind: "novel", source: id } }
    throw new WorkEntryError("UNUSABLE", "这个文件夹不能使用，请选择其他文件夹。")
  }

  /**
   * docs/631 §4.3: a file source is re-checked against its grants and re-classified. It never turns into a work or
   * an empty folder; a file that moved into a work can no longer be imported.
   */
  private async confirmFiles(entry: Entry, id: string, assertCurrent: () => void): Promise<WorkEntryConfirmation> {
    for (const item of entry.items) {
      if (!item.grant) throw changed()
      try { await this.deps.verifyGrant(item.grant) } catch { throw changed() }
      assertCurrent()
    }
    let probe: WorkFolderProbe
    try { probe = await this.deps.probeFiles(entry.items.map(item => item.path)) } catch { throw changed() }
    assertCurrent()
    if (probe.kind === "protected" && probe.inWorkFiles) throw new WorkEntryError("UNUSABLE", "所选文件位于作品内部，不能导入。请一次只选择一个作品的文件。")
    // A file source is never empty and never a work: anything but a novel cannot be imported.
    if (probe.kind !== "novel") throw new WorkEntryError("UNUSABLE", "所选文件不能使用，请重新选择。")
    if (entry.probe.kind !== "novel") throw changed()
    entry.handed = true
    return { kind: "novel", source: id }
  }

  /** Import: verify and hand over the grants captured at selection. The entry stays until the import starts. */
  async source(owner: string, id: string): Promise<ImportSourceGrant[]> {
    const entry = this.entry(owner, id)
    if (entry.probe.kind !== "novel" || !entry.items.length || entry.items.some(item => !item.grant)) throw new WorkEntryError("UNUSABLE", entry.source === "files" ? "所选文件不能导入。" : "这个文件夹不能导入。")
    const grants = entry.items.map(item => item.grant!)
    for (const grant of grants) { try { await this.deps.verifyGrant(grant) } catch { throw changed() } }
    return grants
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
    if (entry.source === "files") {
      for (const item of entry.items) {
        let current
        try { current = await lstat(item.path, { bigint: true }) } catch { throw changed() }
        if (current.isSymbolicLink() || !current.isFile() || String(current.dev) !== item.device || String(current.ino) !== item.inode) throw changed()
      }
      return
    }
    let current: FolderIdentity
    try { current = await this.identity(entry.items[0].path) } catch { throw changed() }
    if (!sameFolder(current, entry.items[0])) throw changed()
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
