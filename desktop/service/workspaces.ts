import type { DirectoryProof } from "../main/directory-authority"
import { randomUUID } from "node:crypto"
import { lstatSync, realpathSync, mkdirSync, renameSync, rmdirSync, unlinkSync, readdirSync, type BigIntStats } from "node:fs"
import { mkdir, readdir, readFile, realpath, stat, lstat, writeFile, unlink, rmdir, open, type FileHandle } from "node:fs/promises"
import { dirname, join } from "node:path"
import { homedir, hostname } from "node:os"
import { z } from "zod"
import { PGlite } from "@electric-sql/pglite"
import { PrismaClient } from "../../src/generated/prisma/client"
import { atomicWrite, VersionedStore } from "../core/versioned-store"
import { LocalPGliteAdapter } from "./database/pglite-adapter"
import { loadMigrations, migrateDatabase, type Migration } from "./database/migrations"
import { LOCAL_AUTHOR_ID, getDatabaseContext, runInDatabaseContext } from "./context"
import { requestHash } from "../../src/lib/services/content-commit"
import { ContentError } from "../../src/lib/content-errors"
import { createNovelOnce, novelCreationSchema } from "../../src/lib/services/novel-create"
import {WorkspaceAssets} from "./workspace-assets"
import {workManifestSchema as manifestSchema} from "../shared/workspace"
import {workspaceStorage} from "./workspace-storage"
import {assertDirectory,directoryIdentity,readMetadata,sameIdentity,within} from "../core/root-ownership"
import {assertDirectoryImmediately} from "../core/application-backup-files"
import {assertLeaseOwner} from "./lease-owner"
import {syncOwnedDirectory} from "../core/directory-sync"
import {CURRENT_NAMES,BRAND_NAMES,type BrandNames} from "../shared/brand-names"
import {readApplicationBrand,readWorkBrand,assertBrandControls,brandRootIdentity,type BrandObservation} from "../core/brand-names"
import {WorkCreationReservations} from "./work-creation-reservations"
import {markWorkFault} from "./work-unavailability"
import type {RootIdentity} from "../core/data-root"

const identitySchema = z.object({ device: z.string(), inode: z.string() }).strict()
const recordSchema = z.object({ id: z.uuid(), path: z.string(), identity: identitySchema, novelId: z.string(), title: z.string(), requestId: z.string(), requestHash: z.string(), createdAt: z.string() }).strict()
export const catalogSchema = z.array(recordSchema)
export type WorkRecord = z.infer<typeof recordSchema>
export interface WorkImportInitializer { importHash:string; initialize(novelId:string):Promise<void>; verify(novelId:string):Promise<void>; phase?(phase:'before-initialize'|'domain-writing'|'database-committed'|'manifest-ready'|'catalog-committed'):void|Promise<void> }
interface Connection { engine: PGlite; db: PrismaClient; assets:WorkspaceAssets; unlock: () => Promise<void>; assertCurrent():void; assertLease():Promise<void>; storagePath:string }
interface Slot { connection: Promise<Connection>; active: number; lastUsed: number }
async function identity(path: string) { const info = await stat(path, { bigint: true }); return { device: String(info.dev), inode: String(info.ino) } }
function alive(pid:number){try{process.kill(pid,0);return true}catch(error){return (error as NodeJS.ErrnoException).code!=="ESRCH"}}
/** App-written top-level names in a work directory: either brand family's manifest, storage, lock,
 * lease, restore/preserve and migration entries and the app root marker, plus database, assets and
 * atomic-write temporaries. Finder's .DS_Store and author files do not count. */
const WORK_STORAGE_ENTRY=/^\.?(shakeink|xuanxiang)-/u,WORK_STORAGE_NAMES=new Set(['database','assets']),ATOMIC_TEMPORARY=/^\.[0-9a-f-]{36}\.tmp$/u
async function holdsWorkStorage(path:string):Promise<boolean>{
  let names:string[]
  try{names=await readdir(path)}
  catch(error){const code=(error as NodeJS.ErrnoException).code;return !(code==='ENOENT'||code==='ENOTDIR')}
  return names.some(name=>WORK_STORAGE_ENTRY.test(name)||WORK_STORAGE_NAMES.has(name)||ATOMIC_TEMPORARY.test(name))
}
export interface TreeFs { lstat(path:string,options:{bigint:true}):Promise<{dev:bigint;ino:bigint;isSymbolicLink():boolean;isDirectory():boolean}>; readdir(path:string):Promise<string[]>; unlink(path:string):Promise<void>; rmdir(path:string):Promise<void> }
const nodeTreeFs:TreeFs={lstat:(path,options)=>lstat(path,options),readdir:path=>readdir(path),unlink,rmdir}
/** docs/608: remove a tree without following links or crossing onto another file system. Stops at the
 * first entry on a different device; the caller keeps what remains. */
export async function removeTreeOnDevice(path:string,device:bigint,fs:TreeFs=nodeTreeFs):Promise<void>{
  const info=await fs.lstat(path,{bigint:true})
  if(info.isSymbolicLink()||!info.isDirectory()){await fs.unlink(path);return}
  if(info.dev!==device)throw Error("作品目录中有其他磁盘的内容，已停止删除")
  const names=await fs.readdir(path),again=await fs.lstat(path,{bigint:true})
  if(again.isSymbolicLink()||again.dev!==info.dev||again.ino!==info.ino)throw Error("作品目录内容已变化，已停止删除")
  for(const name of names)await removeTreeOnDevice(join(path,name),device,fs)
  await fs.rmdir(path)
}
/** docs/608: pure checks on the folder path itself; returns a refusal message or null. */
export function deletionRefusal(input: { path: string; device: bigint; parentDevice: bigint; home: string; protectedRoots: string[] }): string | null {
  const { path } = input
  if (path === "/" || dirname(path) === path || path === input.home || within(input.home, path)) return "不能删除此目录"
  // A work created directly in a common user folder (docs/608 CR 低2) would take everything else with it.
  if (["Desktop", "Documents", "Downloads", "Library", "Movies", "Music", "Pictures", "Public", "Applications", "OneDrive", "iCloud Drive"].some(name => path === join(input.home, name))) return "作品位于常用文件夹，不能连目录删除，请手动删除作品文件"
  if (input.parentDevice !== input.device) return "作品目录是磁盘根目录，文件未删除"
  if (input.protectedRoots.some(root => within(path, root) || within(root, path))) return "作品目录与应用数据目录重叠，文件未删除"
  return null
}
/** The lock seen before the index commit: absent, or one stale lock folder and its owner.json bytes. */
export type LockSnapshot = null | { dev: bigint; ino: bigint; owner: string }
export interface DeletionTarget { root: RootIdentity; device: bigint; brand: BrandObservation<z.infer<typeof manifestSchema>>; lock?: LockSnapshot }
const unsafeFiles = (message: string) => new ContentError("WORK_FILES_UNSAFE", message, 409)
async function readLock(lock: string): Promise<LockSnapshot | "unknown"> {
  let info: Awaited<ReturnType<typeof lstat>>
  try { info = await lstat(lock, { bigint: true }) } catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : "unknown" }
  if (!info.isDirectory() || info.isSymbolicLink()) return "unknown"
  const entries = await readdir(lock).catch(() => null)
  if (!entries || entries.length !== 1 || entries[0] !== "owner.json") return "unknown"
  const owner = await readFile(join(lock, "owner.json"), "utf8").catch(() => null)
  return owner === null ? "unknown" : { dev: info.dev, ino: info.ino, owner }
}
/** After this process closed its connection, a remaining lock may only be a stale one: exactly
 * owner.json from this host whose process has ended. The worker shares its pid with main, so this
 * process's pid always counts as in use. Returns the snapshot that deletion re-checks. */
async function assertLockReleased(target: DeletionTarget): Promise<LockSnapshot> {
  const snapshot = await readLock(join(target.root.path, target.brand.names.lock))
  if (snapshot === null) return null
  const inUse = unsafeFiles("作品正在其他程序中使用，文件未删除")
  if (snapshot === "unknown") throw inUse
  let owner: { host?: unknown; pid?: unknown } | null = null
  try { owner = JSON.parse(snapshot.owner) } catch { throw inUse }
  if (!owner || owner.host !== hostname() || typeof owner.pid !== "number" || !Number.isSafeInteger(owner.pid) || owner.pid < 1 || owner.pid === process.pid || alive(owner.pid)) throw inUse
  return snapshot
}
const sameLock = (a: LockSnapshot | "unknown", b: LockSnapshot) => a === null || b === null || a === "unknown" ? a === b : a.dev === b.dev && a.ino === b.ino && a.owner === b.owner
/** Entry by entry, re-checking the folder identity, manifest and lock first; manifest and lock go last.
 * A lock that appeared or changed after the commit stops deletion (docs/608 CR 中1). */
export async function deleteWorkFolder(target: DeletionTarget, fs: TreeFs = nodeTreeFs) {
  const { root, brand } = target, names = brand.names, expected = target.lock ?? null
  const guard = async () => {
    await assertDirectory(root); brand.assertCurrent()
    if (!sameLock(await readLock(join(root.path, names.lock)), expected)) throw Error("作品目录锁已变化，已停止删除")
  }
  await guard()
  for (const name of (await fs.readdir(root.path)).filter(name => name !== names.workManifest && name !== names.lock)) { await guard(); await removeTreeOnDevice(join(root.path, name), target.device, fs) }
  await guard()
  if (expected) await removeTreeOnDevice(join(root.path, names.lock), target.device, fs)
  await assertDirectory(root); brand.assertCurrent()
  if (await readLock(join(root.path, names.lock)) !== null) throw Error("作品目录锁已变化，已停止删除")
  await fs.unlink(join(root.path, names.workManifest))
  await assertDirectory(root); await fs.rmdir(root.path)
}
/** Remove a directory tree without following symbolic links. */
async function removeTree(path:string):Promise<void>{
  const info=await lstat(path,{bigint:true})
  if(info.isSymbolicLink()||!info.isDirectory()){await unlink(path);return}
  const names=await readdir(path),again=await lstat(path,{bigint:true})
  // The directory must not be swapped (e.g. for a link) between the check and the listing.
  if(again.isSymbolicLink()||again.dev!==info.dev||again.ino!==info.ino)throw Error("作品目录内容已变化，已停止删除")
  for(const name of names)await removeTree(join(path,name))
  await rmdir(path)
}
async function regularFile(path: string) { const info = await lstat(path); if (!info.isFile() || info.isSymbolicLink()) throw new Error("作品元数据或数据库路径无效") }
function assertAliasDirectory(path:string,root:RootIdentity){
  const info=lstatSync(path,{bigint:true})
  if(!info.isDirectory()||info.isSymbolicLink()||realpathSync(path)!==root.path||String(info.dev)!==root.device||String(info.ino)!==root.inode)throw Error("WORKSPACE_DIRECTORY_CHANGED")
}
async function canonicalDirectory(path:string){
  const info=await lstat(path,{bigint:true})
  if(!info.isDirectory()||info.isSymbolicLink())throw Error("unsafe directory")
  const root=await directoryIdentity(await realpath(path))
  if(String(info.dev)!==root.device||String(info.ino)!==root.inode)throw Error("WORKSPACE_DIRECTORY_CHANGED")
  assertAliasDirectory(path,root);return root
}

/** Close the engine first and release the lease only once it really closed: an engine that
 * is still open must keep its lock, otherwise another process could open the same database
 * while this one can still write. A failed release keeps the lock and is reported. */
async function closeEngineAndRelease(db: PrismaClient | undefined, engine: PGlite | undefined, unlock: () => Promise<void>) {
  let failure: unknown
  try { await db?.$disconnect() } catch (error) { failure = error }
  try { if (engine && !engine.closed) await engine.close() } catch (error) { failure ??= error }
  if (!engine || engine.closed) { try { await unlock() } catch (error) { failure ??= error } }
  if (failure) throw failure
}

/** Per-directory writer lease; never steal a live or foreign-host lease. */
export async function lockDirectory(path: string,names:Readonly<BrandNames>,assertRegistration?:()=>void) {
  assertRegistration?.()
  const leaseRoot=brandRootIdentity(path);assertBrandControls(leaseRoot,names)
  const lock = join(path, names.lock); const token = randomUUID()
  // The owner record is prepared aside and moved into place, so this process never
  // leaves a lock directory whose owner.json is truncated or missing.
  const temporary = join(path, `.${randomUUID()}.tmp`), owner = Buffer.from(JSON.stringify({ token, pid: process.pid, host: hostname() }))
  const ownerPath = join(lock, "owner.json")
  let prepared: FileHandle | undefined, proof: BigIntStats
  const guardRoot = () => assertDirectoryImmediately(leaseRoot)
  const discardTemporary = (stat:BigIntStats) => {
    try { assertLeaseOwner(temporary,stat,owner,guardRoot); unlinkSync(temporary) } catch { /* preserve unknown files */ }
  }
  try {
    prepared = await open(temporary, "wx", 0o600)
    await prepared.writeFile(owner)
    await prepared.sync()
    proof = await prepared.stat({bigint:true})
  } catch (error) {
    const stat=await prepared?.stat({bigint:true}).catch(()=>undefined)
    await prepared?.close().catch(()=>undefined)
    if(stat)discardTemporary(stat)
    throw error
  }
  try { await prepared.close(); assertRegistration?.() }
  catch (error) { discardTemporary(proof); throw error }
  assertLeaseOwner(temporary,proof,owner,guardRoot)
  try { mkdirSync(lock) } catch (error) {
    discardTemporary(proof)
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    if (!(await lstat(lock)).isDirectory() || (await lstat(lock)).isSymbolicLink()) throw new Error("作品目录锁无效")
    const previous = JSON.parse(await readFile(join(lock, "owner.json"), "utf8"))
    if (previous.host !== hostname() || !Number.isSafeInteger(previous.pid) || previous.pid < 1) throw markWorkFault(new Error("作品已在其他进程或设备打开"),"in-use")
    try { process.kill(previous.pid, 0); throw markWorkFault(new Error("作品已在其他进程打开"),"in-use") }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause }
    // A pathname rename is not compare-and-swap: another process could have
    // replaced this stale lease. Recovery is a separate explicit operation
    // under the application's instance lock; ordinary opens never steal it.
    throw new ContentError("WORK_LEASE_STALE", "上次进程异常退出，作品目录锁需要恢复；原数据已保留")
  }
  // No yield between creating the directory and moving the record into it.
  const created = lstatSync(lock, { bigint: true })
  const captured = { path: lock, device: String(created.dev), inode: String(created.ino) }
  const guardDirectory = () => {
    assertBrandControls(leaseRoot,names)
    assertDirectoryImmediately(captured)
  }
  const guardOwner = () => {
    guardDirectory()
    const entries=readdirSync(lock)
    if(entries.length!==1||entries[0]!=="owner.json")throw Error("作品目录锁包含未知文件，已保留，请移出后重试关闭")
    assertDirectoryImmediately(captured)
  }
  try {
    guardDirectory()
    if(readdirSync(lock).length)throw Error("作品目录锁无效")
    renameSync(temporary, ownerPath)
  } catch (error) {
    try { guardDirectory(); rmdirSync(lock) } catch { /* preserve foreign replacements */ }
    discardTemporary(proof)
    throw error
  }
  const verify = () => assertLeaseOwner(ownerPath,proof,owner,guardOwner)
  let ownerRemoved=false,released=false
  const remove = () => {
    if(released)return
    // No asynchronous handoff from final path/byte verification to unlink.
    if(!ownerRemoved){verify();unlinkSync(ownerPath);ownerRemoved=true}
    guardDirectory()
    if(readdirSync(lock).length)throw Error("作品目录锁包含未知文件，已保留，请移出后重试关闭")
    assertDirectoryImmediately(captured)
    rmdirSync(lock)
    released=true
  }
  try {
    await syncOwnedDirectory(captured)
  } catch (error) {
    try { remove() } catch { /* preserve unverified or replaced leases */ }
    throw error
  }
  // A failed proof is final. Retrying it as rollback could remove a lease
  // that was unstable for both reads and only settled afterwards.
  verify()
  const assertHeld=async()=>verify()
  const release=async()=>remove()
  return Object.assign(release,{assertHeld,assertNow:verify})
}

/** Worker-owned catalog and connection pool. Paths only come from main's native grants. */
type Lease = (()=>Promise<void>) & {assertHeld:()=>Promise<void>}
function observeFile(path:string) {
  const initial = lstatSync(path, {bigint:true})
  if(!initial.isFile() || initial.isSymbolicLink()) throw Error("本地数据文件类型无效")
  return () => {
    const now = lstatSync(path, {bigint:true})
    if(!now.isFile() || now.dev!==initial.dev || now.ino!==initial.ino || now.size!==initial.size ||
       now.mtimeNs!==initial.mtimeNs || now.ctimeNs!==initial.ctimeNs) throw Error("本地数据文件已变化")
  }
}

export class Workspaces {
  private newInbox?: {id:string; check:()=>void}
  private inboxLease?: Lease
  private parkedCheck?: ()=>void
  private borrowed = false
  private readonly catalog: VersionedStore<WorkRecord[]>
  private readonly slots = new Map<string, Slot>()
  private readonly retiring = new Map<string, Promise<void>>()
  private readonly failedRetirements = new Map<string, Slot>()
  /** Works removed from the index in this process; no new connection may start. */
  private readonly forgotten = new Set<string>()
  private migrations: Migration[] = []
  private queue: Promise<unknown> = Promise.resolve()
  private closing = false
  private closingPromise: Promise<void> | undefined
  private readonly creationReservations = new WorkCreationReservations(run=>this.run('inbox',()=>run(getDatabaseContext().database)))
  /** Directories a permanent work deletion may never contain or enter (the bootstrap directory, docs/608). */
  protectedRoots: string[] = []
  /** Folders whose permanent deletion stopped part way in this process; they stay protected while they
   * still hold work storage even if no reservation exists (docs/608 CR 中2). */
  private readonly keptDeletions = new Set<string>()
  constructor(readonly root: string, readonly migrationsPath: string,private readonly databaseSeed?:Blob) {
    this.catalog = new VersionedStore(join(root, "catalog.json"), [], value => catalogSchema.parse(value))
  }
  private serialize<T>(run: () => Promise<T>): Promise<T> { if (this.closing) return Promise.reject(new Error("正在关闭本地数据库，请稍后重试")); const pending = this.queue.then(run); this.queue = pending.catch(() => undefined); return pending }
  async initialize(): Promise<void> {
    this.newInbox = undefined
    // Validate bundled resources before creating any authoritative state.
    this.migrations = await loadMigrations(this.migrationsPath)
    await mkdir(this.root, { recursive: true })
    await canonicalDirectory(this.root)
    const contents=await readdir(this.root)
    const names=BRAND_NAMES.some(names=>contents.includes(names.appMarker))?(await this.rootBrand()).names:CURRENT_NAMES
    const markerPath = join(this.root, names.appMarker)
    let exists = true
    try { await regularFile(markerPath) } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") exists = false; else throw error }
    if (!exists) {
      if ((await readdir(this.root)).length) throw new Error("应用数据目录不是空目录，请选择其他位置或恢复原目录")
      await writeFile(markerPath, JSON.stringify({ schemaVersion: 1, app: names.appIdentity, id: randomUUID(), phase: "initializing", inboxReady: false }), { flag: "wx", mode: 0o600 })
    }
    const markerBrand = await this.rootBrand(),marker=markerBrand.value
    if (marker.phase === "initializing") {
      let hasCatalog = true
      try { await regularFile(this.catalog.path) } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") hasCatalog = false; else throw error }
      if (!hasCatalog) await this.catalog.update(0, [])
      await mkdir(join(this.root, "inbox"), { recursive: true })
      await atomicWrite(markerPath, JSON.stringify({ ...marker, phase: "ready" }),{beforeRename:async()=>markerBrand.assertCurrent()})
    }
    await regularFile(this.catalog.path); await this.catalog.read()
    const info = await lstat(join(this.root, "inbox"))
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("全局收件箱目录缺失或已变化")
    if (this.databaseSeed && !exists && !contents.length && !marker.inboxReady && marker.phase==="initializing") {
      const ready = await this.rootBrand()
      const path=join(this.root,"inbox")
      const inbox = await canonicalDirectory(path)
      if (ready.value.id===marker.id && ready.value.phase==="ready" && !ready.value.inboxReady)
        this.newInbox = {id:marker.id, check:()=>{ready.assertCurrent();assertAliasDirectory(path,inbox)}}
    }
  }
  /** The initializer never owns the lease. Even after the transient engine
   * closes the process retains the same lock until first use or clean exit. */
  async initializeFreshInbox<T>(prepare:(id:string,check:()=>Promise<void>)=>Promise<T>) {
    const fresh=this.newInbox
    this.newInbox=undefined
    if(!fresh || this.slots.size || this.closing || this.inboxLease) return
    const path=join(this.root,"inbox")
    const catalog=observeFile(this.catalog.path)
    if ((await this.list()).length || (await readdir(path)).length) return
    fresh.check();catalog()
    const lease=await lockDirectory(await realpath(path),CURRENT_NAMES,fresh.check)
    const held=()=>{lease.assertNow();catalog()}
    held();fresh.check()
    const files=readdirSync(path)
    if (files.length!==1 || files[0]!==CURRENT_NAMES.lock) {
      await lease()
      throw Error("新收件箱目录已变化")
    }
    // On a crash or ambiguous shutdown retain the lock: a still-live engine
    // must never race a second writer. Only a confirmed close can hand it back.
    let first=true
    const result=await prepare(fresh.id,async()=>{
      held()
      if(first){fresh.check();first=false}
    })
    this.inboxLease=lease
    const brand=await this.rootBrand()
    if (brand.value.id!==fresh.id || !brand.value.inboxReady || brand.value.phase!=="ready") throw Error("收件箱未就绪")
    const directory=join(path,"database")
    const db=await canonicalDirectory(directory)
    const version=observeFile(join(db.path,"PG_VERSION"))
    const check=()=>{
      held()
      brand.assertCurrent()
      assertAliasDirectory(directory,db)
      version()
    }
    check()
    this.parkedCheck=check
    return {result,check}
  }
  /** Called solely by the private initialization worker, after parent recovery.
   * No second catalog or marker creation, no authority to remove the lock. */
  async borrowNewInbox(id:string,check:()=>Promise<void>) {
    this.migrations=await loadMigrations(this.migrationsPath)
    const brand=await this.rootBrand()
    if(brand.value.id!==id || brand.value.phase!=="ready" || brand.value.inboxReady ||
       brand.names.family!==CURRENT_NAMES.family || (await this.list()).length) throw Error("无效的新收件箱")
    await check()
    brand.assertCurrent()
    this.inboxLease=Object.assign(async()=>check(),{assertHeld:check})
    this.borrowed=true
  }
  private async rootBrand(){
    const root=await canonicalDirectory(this.root),observation=await readApplicationBrand(root)
    const assertCurrent=()=>{assertAliasDirectory(this.root,root);observation.assertCurrent()}
    assertCurrent();return{...observation,assertCurrent}
  }
  private async rootMarker() {
    return (await this.rootBrand()).value
  }
  private async verifySelection(selection: DirectoryProof) {
    try {
      const actual = await realpath(selection.path); const info = await identity(actual)
      if (actual !== selection.path || info.device !== selection.device || info.inode !== selection.inode || !(await lstat(actual)).isDirectory()) throw new Error("changed")
      return actual
    } catch { throw new Error("所选目录的授权身份已变化，请重新选择") }
  }
  private async assertWorkDataBoundary(path:string){
    const root=await directoryIdentity(await realpath(this.root))
    const guard=()=>{
      try{
        const actual=realpathSync(this.root),info=lstatSync(root.path,{bigint:true})
        if(actual!==root.path||!info.isDirectory()||info.isSymbolicLink()||String(info.dev)!==root.device||String(info.ino)!==root.inode)throw Error('changed')
      }catch{throw Error('WORKSPACE_APP_ROOT_CHANGED')}
      // Native work grants cannot claim the application, inbox, cache or any
      // managed descendant, including retained legacy backup directories.
      if(within(path,root.path)||within(root.path,path))throw Error('WORKSPACE_APP_NAMESPACE_OVERLAP')
    }
    guard();return guard
  }
  async list(): Promise<WorkRecord[]> { return (await this.catalog.read()).value }
  /** A listed or reserved directory is protected only while it still holds this app's work storage, so a
   * folder emptied after its work was deleted can be chosen again (docs/567, 2R). Unreadable folders stay
   * protected. Reservation records themselves are kept. */
  async protectedDirectories(): Promise<string[]> {
    const paths=[...new Set([...(await this.list()).map(record=>record.path),...await this.creationReservations.directories(),...this.keptDeletions])]
    const kept=await Promise.all(paths.map(async path=>await holdsWorkStorage(path)?path:null))
    return kept.filter((path):path is string=>path!==null)
  }
  assertNoPendingCreation(requestId:string):Promise<void>{return this.creationReservations.assertNoPendingCreation(requestId)}
  async importLeaseTarget(selection:DirectoryProof,input:{requestId:string;title:string;importHash:string},assertCurrent:()=>void):Promise<RootIdentity>{
    assertCurrent();const canonical=await this.verifySelection(selection),assertBoundary=await this.assertWorkDataBoundary(canonical)
    const assertSelection=()=>{assertCurrent();assertBoundary();assertAliasDirectory(selection.path,selection)};assertSelection()
    const fingerprint=requestHash({title:input.title,importHash:input.importHash})
    await this.creationReservations.requireExisting({requestId:input.requestId,requestHash:fingerprint,selection})
    assertSelection();const target={path:canonical,device:selection.device,inode:selection.inode},brand=await readWorkBrand(target);assertSelection()
    if(brand.value.requestId!==input.requestId||brand.value.requestHash!==fingerprint)throw Error('原导入目录请求不匹配')
    brand.assertCurrent();assertSelection();return target
  }
  async create(selection: DirectoryProof, input: unknown,assertCreation?:()=>void,initializer?:WorkImportInitializer): Promise<WorkRecord> {
    assertCreation?.()
    const path = selection.path
    const parsed = novelCreationSchema.parse(input)
    if(initializer&&!/^[a-f0-9]{64}$/.test(initializer.importHash))throw Error('导入指纹无效')
    const fingerprint = requestHash({ title: parsed.title, ...(parsed.position ? { position: parsed.position } : {}),...(initializer?{importHash:initializer.importHash}:{}) })
    return this.serialize(async () => {
      assertCreation?.()
      const canonical = await this.verifySelection(selection)
      assertCreation?.()
      const assertWorkPath=await this.assertWorkDataBoundary(canonical)
      let manifestObservation:BrandObservation<z.infer<typeof manifestSchema>>|undefined
      const assertRegistration=()=>{assertCreation?.();assertWorkPath();manifestObservation?.assertCurrent()}
      assertRegistration()
      const before = await this.catalog.read()
      assertRegistration()
      const reservation={requestId:parsed.requestId,requestHash:fingerprint,selection:{path:canonical,device:selection.device,inode:selection.inode}}
      const previous = before.value.find(row => row.requestId === parsed.requestId)
      if (previous) {
        if (previous.path !== canonical || previous.requestHash !== fingerprint) throw new ContentError("REQUEST_CONFLICT","建书请求已用于其他作品或目录")
        if (previous.identity.device !== selection.device || previous.identity.inode !== selection.inode) throw new Error("作品目录身份已变化，请重新关联")
        manifestObservation=await readWorkBrand(await directoryIdentity(canonical));const manifest=manifestObservation.value
        if (manifest.id !== previous.id || manifest.novelId !== previous.novelId || manifest.phase !== "ready") throw new Error("作品目录身份不匹配")
        await this.validateWorkDatabase(canonical)
        if(initializer)await this.run(previous.id,()=>initializer.verify(previous.novelId))
        assertRegistration()
        await this.creationReservations.reserve(reservation,assertRegistration)
        assertRegistration()
        await this.creationReservations.complete(reservation,assertRegistration)
        assertRegistration()
        return previous
      }
      let manifest: z.infer<typeof manifestSchema>,names:Readonly<BrandNames>=CURRENT_NAMES
      // Finder writes .DS_Store as soon as a folder is shown; it is not work content (docs/560).
      let contents = (await readdir(canonical)).filter(name => name !== ".DS_Store")
      assertRegistration()
      // docs/567 2R: an older listed work on this folder no longer has its data here (the folder holds nothing
      // or only this request's files). Close its connection before anything is written, so its engine cannot
      // touch the new work's files, then confirm the folder did not change. It leaves the list at registration.
      // Only when the folder is empty or holds this request's own manifest; any other content keeps the old
      // work listed and fails below with the usual error.
      const ownsFolder = !contents.length || (BRAND_NAMES.some(n => contents.includes(n.workManifest)) &&
        await readWorkBrand(await directoryIdentity(canonical)).then(brand => brand.value.requestId === parsed.requestId && brand.value.requestHash === fingerprint, () => false))
      const stale = ownsFolder ? before.value.filter(row => row.path === canonical) : []
      const restoreStale = () => { for (const row of stale) this.forgotten.delete(row.id) }
      if (stale.length) {
        await this.retireStaleWorks(stale)
        const after = (await readdir(canonical)).filter(name => name !== ".DS_Store")
        if (after.length !== contents.length || after.some(name => !contents.includes(name))) { restoreStale(); throw new Error("所选目录内容已变化，请重新选择目录") }
        contents = after
      }
      try {
        if (contents.length) {
          if (!BRAND_NAMES.some(names=>contents.includes(names.workManifest))) throw new Error("创建作品需要空目录，现有作品请使用打开")
          const brand=manifestObservation=await readWorkBrand(await directoryIdentity(canonical));names=brand.names;manifest=brand.value;brand.assertCurrent()
          if (manifest.requestId !== parsed.requestId || manifest.requestHash !== fingerprint) throw new ContentError("REQUEST_CONFLICT","此目录属于其他建书请求，请核对原请求")
          await this.creationReservations.reserve(reservation,assertRegistration)
          assertRegistration()
        } else {
          manifest = { schemaVersion: 1, id: randomUUID(), phase: "creating", novelId: null, title: parsed.title, requestId: parsed.requestId, requestHash: fingerprint, createdAt: new Date().toISOString() }
          await this.verifySelection(selection)
          assertRegistration()
          // Bind before the first target file write. Unknown outcomes keep this
          // exact directory; invalid selections never reserve a new request.
          await this.creationReservations.reserve(reservation,assertRegistration)
          assertRegistration()
          await writeFile(join(canonical, names.workManifest), JSON.stringify(manifest), { flag: "wx", mode: 0o600 })
        }
        manifestObservation=await readWorkBrand(await directoryIdentity(canonical))
        for (const name of ["assets"]) {
          await this.verifySelection(selection)
          assertRegistration()
          await mkdir(join(canonical, name), { recursive: true })
          const info = await lstat(join(canonical, name))
          if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("作品资源目录无效")
        }
        await this.verifySelection(selection)
        assertRegistration()
        const connection = await this.connect(canonical, manifest.phase === "creating",assertRegistration)
        try {
          assertRegistration()
          const result = await runInDatabaseContext({ workspaceId: manifest.id, database: connection.db, allowNovelCreation: true }, () => createNovelOnce(LOCAL_AUTHOR_ID, parsed,assertRegistration))
          if(initializer)await runInDatabaseContext({workspaceId:manifest.id,database:connection.db,assets:connection.assets},async()=>{await initializer.phase?.('before-initialize');assertRegistration();await initializer.initialize(result.id);assertRegistration();await initializer.verify(result.id);await initializer.phase?.('database-committed');assertRegistration()})
          manifest.novelId = result.id; manifest.phase = "ready"
          assertRegistration()
          await atomicWrite(join(canonical, names.workManifest), JSON.stringify(manifest),{beforeRename:async()=>assertRegistration()})
          manifestObservation=await readWorkBrand(await directoryIdentity(canonical))
          await initializer?.phase?.('manifest-ready')
          if(manifestObservation.names.family!==names.family||manifestObservation.value.id!==manifest.id||manifestObservation.value.novelId!==manifest.novelId||manifestObservation.value.phase!=="ready")throw Error("作品目录身份不匹配")
          const record: WorkRecord = { id: manifest.id, path: canonical, identity: await identity(canonical), novelId: result.id, title: result.title, requestId: parsed.requestId, requestHash: fingerprint, createdAt: manifest.createdAt }
          assertRegistration()
          for (const row of stale) await this.staleWorkHook?.(row.id)
          assertRegistration()
          await this.catalog.update(before.revision, [...before.value.filter(row => !stale.includes(row)), record],assertRegistration)
          await initializer?.phase?.('catalog-committed')
          assertRegistration()
          await this.creationReservations.complete(reservation,assertRegistration)
          assertRegistration()
          return record
        } finally { await connection.db.$disconnect(); await connection.engine.close(); await connection.unlock() }
      } catch (error) {
        // The old works reopen only while the catalog still lists them (the registration write did not happen).
        const listed = (await this.catalog.read().catch(() => before)).value
        if (stale.some(old => listed.some(row => row.id === old.id))) restoreStale()
        throw error
      }
    })
  }
  /** docs/560: undo what an unfinished import save wrote in its reserved folder. Only entries this request
   * created are removed, the manifest last; anything unexpected keeps the folder and is reported. */
  async discardImportCreation(input:{requestId:string;title:string;importHash:string},assertCurrent:()=>void):Promise<{state:'none'|'work'|'cleaned'|'kept';reason?:string}>{
    if(!/^[a-f0-9]{64}$/.test(input.importHash))throw Error('导入指纹无效')
    const fingerprint=requestHash({title:input.title,importHash:input.importHash})
    const kept=(reason:string)=>({state:'kept' as const,reason})
    return this.serialize(async()=>{try{
      assertCurrent()
      if((await this.catalog.read()).value.some(row=>row.requestId===input.requestId))return {state:'work' as const}
      const reservation=await this.creationReservations.find(input.requestId);assertCurrent()
      if(!reservation)return {state:'none' as const}
      if(reservation.requestHash!==fingerprint)return {state:'kept' as const,reason:'目录预留属于其他导入请求'}
      const release=async()=>{await this.creationReservations.release({requestId:reservation.requestId,requestHash:reservation.requestHash,selection:reservation.selection},assertCurrent)}
      let root:RootIdentity
      // Only a folder that is really gone releases its reservation; any other read error keeps it (docs/563).
      try{root=await directoryIdentity(await realpath(reservation.selection.path))}
      catch(error){const code=(error as NodeJS.ErrnoException).code;if(code==='ENOENT'||code==='ENOTDIR'){await release();return {state:'none' as const}}return kept('无法读取目标目录')}
      if(root.path!==reservation.selection.path||root.device!==reservation.selection.device||root.inode!==reservation.selection.inode){await release();return {state:'none' as const}}
        const entries=await readdir(root.path),found=BRAND_NAMES.filter(n=>entries.includes(n.workManifest))
        if(found.length>1)return kept('目录中同时有新旧两种作品清单，无法确认归属')
        const names=found[0]
        if(!names){await release();return {state:'none' as const}}
        const manifestPath=join(root.path,names.workManifest),manifestInfo=await lstat(manifestPath)
        if(!manifestInfo.isFile()||manifestInfo.isSymbolicLink())return kept('作品清单路径无效')
        const manifest=manifestSchema.safeParse(await readMetadata(manifestPath,64*1024))
        if(!manifest.success||manifest.data.requestId!==input.requestId||manifest.data.requestHash!==fingerprint)return kept('目录已属于其他作品')
        if(manifest.data.phase==='ready')return kept('目录中的作品已完成建库，尚未登记到作品列表；请用“打开作品目录”找回')
        const temporary=/^\.[0-9a-f-]{36}\.tmp$/u
        const known=new Set([names.workManifest,'database','assets',names.storage,names.storageRequired,names.lock])
        const ours=entries.filter(name=>known.has(name)||temporary.test(name))
        const foreign=entries.filter(name=>!ours.includes(name))
        if(foreign.some(name=>name.startsWith('.shakeink')||name.startsWith('.xuanxiang')||name===names.restores||name===names.preserved))return kept('目录中有无法确认来源的作品数据')
        for(const name of ours){const info=await lstat(join(root.path,name));if(info.isSymbolicLink())return kept('目录中有符号链接，无法确认归属')}
        const lock=join(root.path,names.lock)
        if(ours.includes(names.lock)){
          // A lock is removed only when it holds exactly a readable owner.json from this host whose process is gone or is this one.
          const lockEntries=await readdir(lock),owner=lockEntries.length===1&&lockEntries[0]==='owner.json'?await readMetadata(join(lock,'owner.json'),4096).catch(()=>null) as {pid?:unknown;host?:unknown}|null:null
          if(!owner||owner.host!==hostname()||typeof owner.pid!=='number'||owner.pid!==process.pid&&alive(owner.pid))return kept('作品目录正在使用或目录锁无法确认')
        }
        const guard=async()=>{assertCurrent();await assertDirectory(root)}
        for(const name of ours.filter(name=>temporary.test(name))){await guard();await unlink(join(root.path,name))}
        for(const name of ['assets','database']){if(!ours.includes(name))continue;await guard();await removeTree(join(root.path,name))}
        for(const name of [names.storage,names.storageRequired]){if(!ours.includes(name))continue;await guard();await unlink(join(root.path,name))}
        if(ours.includes(names.lock)){await guard();await removeTree(lock)}
        await guard();await unlink(manifestPath)
        await release()
        return {state:'cleaned' as const}
      }catch(error){return kept(error instanceof Error&&/^[\u4e00-\u9fa5]/u.test(error.message)&&error.message.length<=200?error.message:'目录内容无法删除')}
    })
  }
  async open(selection: DirectoryProof): Promise<WorkRecord> {
    const path = selection.path
    return this.serialize(async () => {
      const canonical = await this.verifySelection(selection)
      const assertPath=await this.assertWorkDataBoundary(canonical)
      const brand=await readWorkBrand(await directoryIdentity(canonical)),manifest=brand.value;brand.assertCurrent()
      const assertRegistration=()=>{assertPath();brand.assertCurrent()}
      if (manifest.phase !== "ready" || !manifest.novelId) throw new Error("作品创建未完成，请保留原创建请求并重试")
      await this.validateWorkDatabase(canonical)
      assertRegistration()
      const before = await this.catalog.read()
      assertRegistration()
      const previous = before.value.find(row => row.id === manifest.id || row.novelId === manifest.novelId)
      const fileId = await identity(canonical)
      if (previous && (previous.path !== canonical || previous.identity.device !== fileId.device || previous.identity.inode !== fileId.inode)) throw new Error("检测到重复作品，需要作者确认重新关联")
      const record: WorkRecord = { id: manifest.id, path: canonical, identity: fileId, novelId: manifest.novelId, title: manifest.title, requestId: manifest.requestId, requestHash: manifest.requestHash, createdAt: manifest.createdAt }
      const validate = async (db: PrismaClient) => {
        const novel = await db.novel.findFirst({ where: { id: record.novelId, userId: LOCAL_AUTHOR_ID, status: { not: "DELETED" } } })
        if (!novel || await db.novel.count() !== 1) throw new Error("作品目录与数据库不匹配")
        record.title = novel.title
      }
      // docs/569 2R 中2: an older row on this folder belongs to a work whose files are no longer here (the folder
      // now holds this other work); it leaves the list as in create(), so one folder never shows two works.
      const stale = before.value.filter(row => row.path === canonical && row.id !== record.id)
      await this.retireStaleWorks(stale)
      try {
        if (previous && this.slots.has(previous.id)) {
          assertRegistration()
          await this.run(previous.id, async () => { const { getDatabaseContext } = await import("./context"); await validate(getDatabaseContext().database) })
        } else {
          await this.retiring.get(record.id)
          const stranded = this.failedRetirements.get(record.id)
          if (stranded) { await this.disconnect(stranded); this.failedRetirements.delete(record.id) }
          assertRegistration()
          const connection = await this.connect(canonical, false,assertRegistration)
          try { await validate(connection.db) } finally { await connection.db.$disconnect(); await connection.engine.close(); await connection.unlock() }
        }
        assertRegistration()
        for (const row of stale) await this.staleWorkHook?.(row.id)
        assertRegistration()
        await this.catalog.update(before.revision, [...before.value.filter(row => row.id !== record.id && !stale.includes(row)), record],assertRegistration)
      } catch (error) {
        const listed = (await this.catalog.read().catch(() => before)).value
        if (stale.some(old => listed.some(row => row.id === old.id))) for (const row of stale) this.forgotten.delete(row.id)
        throw error
      }
      this.forgotten.delete(record.id)
      return record
    })
  }
  /** Set by the conversation runtime: marks a work's conversations deleted when the work leaves the list.
   * Runs inside serialize(); code holding a conversation gate must never call create/open/forget/discard. */
  staleWorkHook?: (id: string) => Promise<void>
  /** Closes idle connections of works about to leave the list, as forget() does; a running task refuses.
   * Their folder no longer holds their files, so a failed lock release (identity checked first, never
   * the new work's lock) drops the connection instead of keeping a failed retirement. */
  private async retireStaleWorks(rows: WorkRecord[]) {
    // Busy checks and forgotten.add run in one synchronous block, so no run() can start between them (docs/569 2R 中1).
    await Promise.all(rows.map(row => this.retiring.get(row.id)))
    const busy = rows.find(row => (this.slots.get(row.id)?.active ?? 0) > 0)
    if (busy) throw new ContentError("WORK_BUSY", `原目录中的作品《${busy.title}》仍有任务在运行，请稍后重试`, 409)
    for (const row of rows) this.forgotten.add(row.id)
    for (const row of rows) {
      for (const slot of [this.slots.get(row.id), this.failedRetirements.get(row.id)]) {
        if (!slot) continue
        if (this.slots.get(row.id) === slot) this.slots.delete(row.id)
        if (this.failedRetirements.get(row.id) === slot) this.failedRetirements.delete(row.id)
        // Each step runs even if an earlier one fails: the lock release is expected to fail (its folder was
        // emptied), but the engine must still close so no PGlite instance is left behind (docs/569 2R 低1).
        const connection = await slot.connection.catch(() => null)
        if (connection) {
          await connection.db.$disconnect().catch(() => undefined)
          if (!connection.engine.closed) await connection.engine.close().catch(() => undefined)
          await connection.unlock().catch(() => undefined)
        }
      }
    }
  }
  /** Removes one work from the index only. Never reads or writes its directory.
   * The guard is set synchronously with the busy check so no request can open a
   * new connection or register a conversation between cleanup and commit. */
  async forget(id: string, beforeCommit: () => Promise<void>): Promise<WorkRecord> {
    return (await this.removeWork(id, beforeCommit)).record
  }
  /** docs/608: removes one work from the index; with deleteFiles also permanently deletes its folder.
   * Every safety check runs before the index changes; deletion runs after the commit and any failure
   * there only reports `kept` (the manifest is removed last, so a leftover folder stays protected). */
  async removeWork(id: string, beforeCommit: () => Promise<void>, options: { deleteFiles?: boolean; path?: string } = {}): Promise<{ record: WorkRecord; files: "kept-by-choice" | "removed" | "missing" | "kept" }> {
    return this.serialize(async () => {
      const before = await this.catalog.read()
      const record = before.value.find(row => row.id === id)
      if (!record || id === "inbox") throw new ContentError("WORK_NOT_FOUND", "作品不存在或已从列表中删除", 404)
      if (options.deleteFiles && options.path !== record.path) throw new ContentError("WORK_PATH_CHANGED", "作品目录位置已变化，请关闭对话框后重试", 409)
      const busy = () => new ContentError("WORK_BUSY", "作品仍有任务在运行，请稍后重试", 409)
      if ((this.slots.get(id)?.active ?? 0) > 0) throw busy()
      // The async inspection may let a task start; after it, retiring is awaited again and the busy
      // check and forgotten.add run in one synchronous block, as in retireStaleWorks (docs/608 CR 高1).
      const target = options.deleteFiles ? await this.inspectDeletion(record, before.value) : null
      await this.retiring.get(id)
      if ((this.slots.get(id)?.active ?? 0) > 0) throw busy()
      this.forgotten.add(id)
      try {
        const idle = this.slots.get(id)
        if (idle) { this.slots.delete(id); const closed = await this.retire(id, idle); if (!closed && target) throw unsafeFiles("作品数据库未能关闭，文件未删除") }
        const stranded = this.failedRetirements.get(id)
        if (stranded) await this.disconnect(stranded).then(() => { if (this.failedRetirements.get(id) === stranded) this.failedRetirements.delete(id) }, () => undefined)
        if (target && this.failedRetirements.has(id)) throw unsafeFiles("作品数据库未能关闭，文件未删除")
        if (target) target.lock = await assertLockReleased(target)
        await beforeCommit()
        await this.catalog.update(before.revision, before.value.filter(row => row.id !== id))
      } catch (error) { this.forgotten.delete(id); throw error }
      if (!options.deleteFiles) return { record, files: "kept-by-choice" as const }
      if (!target) return { record, files: "missing" as const }
      try { await deleteWorkFolder(target); return { record, files: "removed" as const } }
      catch { this.keptDeletions.add(record.path); return { record, files: "kept" as const } }
    })
  }
  /** Read-only checks before a permanent folder deletion; null means the folder no longer exists. */
  private async inspectDeletion(record: WorkRecord, rows: WorkRecord[]): Promise<DeletionTarget | null> {
    let info: Awaited<ReturnType<typeof lstat>>
    try { info = await lstat(record.path, { bigint: true }) }
    catch (error) { const code = (error as NodeJS.ErrnoException).code; if (code === "ENOENT" || code === "ENOTDIR") return null; throw unsafeFiles("无法读取作品目录，文件未删除") }
    const changed = () => unsafeFiles("作品目录已变化，文件未删除")
    if (info.isSymbolicLink() || !info.isDirectory()) throw changed()
    const path = record.path
    if (await realpath(path).catch(() => null) !== path || String(info.dev) !== record.identity.device || String(info.ino) !== record.identity.inode) throw changed()
    const parent = await lstat(dirname(path), { bigint: true })
    const refusal = deletionRefusal({ path, device: info.dev, parentDevice: parent.dev, home: homedir(), protectedRoots: [await realpath(this.root), ...this.protectedRoots] })
    if (refusal) throw unsafeFiles(refusal)
    let brand: BrandObservation<z.infer<typeof manifestSchema>>
    try { brand = await readWorkBrand({ path, device: String(info.dev), inode: String(info.ino) }) } catch { throw changed() }
    if (brand.value.id !== record.id || brand.value.novelId !== record.novelId) throw changed()
    const nested = unsafeFiles("作品目录中还有其他作品，文件未删除")
    if (rows.some(row => row.id !== record.id && row.path !== path && within(row.path, path))) throw nested
    for (const reservation of await this.creationReservations.records()) {
      if (reservation.path === path || !within(reservation.path, path)) continue
      if (reservation.phase === "pending" || await holdsWorkStorage(reservation.path)) throw nested
    }
    const own = new Set([join(path, brand.names.restores), join(path, brand.names.preserved)])
    const markers = new Set(BRAND_NAMES.flatMap(names => [names.workManifest, names.appMarker]))
    const scan = async (directory: string, inOwnStorage: boolean): Promise<void> => {
      for (const name of await readdir(directory)) {
        const child = join(directory, name), entry = await lstat(child, { bigint: true })
        if (entry.dev !== info.dev) throw unsafeFiles("作品目录中有其他磁盘的内容，文件未删除")
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) await scan(child, inOwnStorage || own.has(child))
        else if (!inOwnStorage && markers.has(name)) throw nested
      }
    }
    try {
      for (const name of await readdir(path)) {
        const child = join(path, name), entry = await lstat(child, { bigint: true })
        if (entry.dev !== info.dev) throw unsafeFiles("作品目录中有其他磁盘的内容，文件未删除")
        if (entry.isDirectory() && !entry.isSymbolicLink()) await scan(child, own.has(child))
      }
    } catch (error) { if (error instanceof ContentError) throw error; throw unsafeFiles("无法读取作品目录，文件未删除") }
    return { root: { path, device: String(info.dev), inode: String(info.ino) }, device: info.dev, brand }
  }
  /** LRU-compatible retirement. A failed close is retained for close(); it never throws. */
  private async retire(id: string, slot: Slot): Promise<boolean> {
    const retiring = this.disconnect(slot); this.retiring.set(id, retiring)
    try { await retiring; return true } catch { this.failedRetirements.set(id, slot); return false } finally { if (this.retiring.get(id) === retiring) this.retiring.delete(id) }
  }
  private retireForgotten(id: string, slot: Slot) {
    if (!this.forgotten.has(id) || slot.active !== 0 || this.slots.get(id) !== slot) return Promise.resolve(true)
    this.slots.delete(id); return this.retire(id, slot)
  }
  private async validateDatabase(path: string) {
    try {
      const info = await lstat(join(path, "database"))
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("invalid")
      await regularFile(join(path, "database", "PG_VERSION"))
    } catch { throw markWorkFault(new Error("作品数据库缺失或路径无效，原作品已保留"),"damaged") }
  }
  private async dataPath(path:string,assertOwner?:()=>Promise<void>){
    if(path===join(this.root,"inbox"))return path
    const storage=await workspaceStorage(path,assertOwner),state=await storage.resolve()
    return state.active.kind==='candidate'?state.active.directory.path:path
  }
  private async validateWorkDatabase(path:string){await this.validateDatabase(await this.dataPath(path))}
  private async connect(path: string, create: boolean,assertRegistration?:()=>void): Promise<Connection> {
    assertRegistration?.()
    const connectionRoot=await canonicalDirectory(path)
    const names=path===join(this.root,"inbox")?(await this.rootBrand()).names:(await readWorkBrand(connectionRoot)).names
    const held=path===join(this.root,"inbox")?this.inboxLease:undefined
    const unlock = held ?? await lockDirectory(connectionRoot.path,names,assertRegistration)
    if(held) {
      this.parkedCheck?.()
      this.inboxLease=undefined
      this.parkedCheck=undefined
    }
    const assertCurrent=()=>{assertAliasDirectory(path,connectionRoot);assertRegistration?.();assertBrandControls(connectionRoot,names)}
    const assertLease=async()=>{assertCurrent();await unlock.assertHeld();assertCurrent()}
    let engine: PGlite | undefined; let db: PrismaClient | undefined
    try {
    const storagePath=path===join(this.root,"inbox")?connectionRoot.path:await this.dataPath(path,()=>unlock.assertHeld())
    assertRegistration?.()
    let emptyDatabase=false
    if (!create) await this.validateDatabase(storagePath)
    else {
      try {
        const info = await lstat(join(storagePath, "database"))
        if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("作品数据库路径无效")
        if ((await readdir(join(storagePath, "database"))).length) {
          if(this.borrowed) throw Error("新收件箱数据库已存在")
          await this.validateDatabase(storagePath)
        }
        else emptyDatabase=true
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;emptyDatabase=true }
    }
      await unlock.assertHeld()
      assertRegistration?.()
      engine = await PGlite.create({
        dataDir: join(storagePath, "database"), relaxedDurability: false,
        // Bound each database's page cache without limiting WASM memory growth.
        startParams: [...PGlite.defaultStartParams, "-c", "shared_buffers=32MB"],
        ...(emptyDatabase&&this.databaseSeed?{loadDataDir:this.databaseSeed}:{}),
      })
      assertRegistration?.();await migrateDatabase(engine, this.migrations,assertRegistration)
      assertRegistration?.()
      db = new PrismaClient({ adapter: new LocalPGliteAdapter(engine,assertLease) })
      if (create) {assertRegistration?.();await db.user.upsert({ where: { id: LOCAL_AUTHOR_ID }, create: { id: LOCAL_AUTHOR_ID, name: "作者", email: "local-author@localhost.invalid", passwordHash: "" }, update: {} })}
      assertRegistration?.()
      return { engine, db, assets:new WorkspaceAssets(storagePath, {inbox:path===join(this.root,"inbox")}), unlock,assertCurrent,assertLease,storagePath }
    } catch (error) { await closeEngineAndRelease(db, engine, unlock).catch(() => undefined); throw error }
  }
  async run<T>(id: string, run: () => Promise<T>): Promise<T> {
    if (this.closing) throw new Error("正在关闭本地数据库，请稍后重试")
    if (this.failedRetirements.has(id)) throw new Error("数据库关闭未完成，请重试关闭后重新打开作品")
    if (this.forgotten.has(id)) throw new Error("作品不在本地目录索引中")
    let slot = this.slots.get(id)
    if (!slot) {
      const connection = (async () => {
        await this.retiring.get(id)
        if (id === "inbox") {
          const path = join(this.root, "inbox")
          let create = false
          let markerObservation=await this.rootBrand()
          const marker = markerObservation.value,assertRegistration=()=>markerObservation.assertCurrent()
          try { await this.validateDatabase(path) } catch {
            // A content-repaired inbox holds at most one empty "database"
            // directory; that is rebuildable. A ready marker or any other
            // content means real data was expected and is never rebuilt.
            const entries = await readdir(path)
            if (this.borrowed && this.inboxLease) {
              await this.inboxLease.assertHeld()
              if(entries.length!==1 || entries[0]!==CURRENT_NAMES.lock) throw Error("新收件箱目录发生变化")
              entries.pop()
            }
            const rebuildable = entries.length === 0 || (entries.length === 1 && entries[0] === "database" &&
              await lstat(join(path, "database")).then(info => info.isDirectory() && !info.isSymbolicLink(), () => false) &&
              !(await readdir(join(path, "database"))).length)
            if (marker.inboxReady || !rebuildable) throw new Error("全局收件箱数据库缺失，不能自动重建")
            create = true
          }
          assertRegistration()
          const connection = await this.connect(path, create || !marker.inboxReady,assertRegistration)
          try {
            if (!marker.inboxReady) {
              if (!await connection.db.user.findUnique({ where: { id: LOCAL_AUTHOR_ID } })) throw new Error("全局收件箱初始化未完成，请恢复数据")
              await atomicWrite(join(this.root, markerObservation.filename), JSON.stringify({ ...marker, inboxReady: true }),{beforeRename:async()=>assertRegistration()})
              markerObservation=await this.rootBrand()
              if(markerObservation.value.id!==marker.id||markerObservation.value.app!==marker.app||!markerObservation.value.inboxReady||markerObservation.value.phase!=="ready")throw Error("全局收件箱目录身份已变化")
            }
            return connection
          } catch (error) { await closeEngineAndRelease(connection.db, connection.engine, connection.unlock).catch(() => undefined); throw error }
        }
        const row = (await this.list()).find(work => work.id === id)
        if (!row) throw new Error("作品不在本地目录索引中")
        const info = await identity(row.path).catch(error => { throw ["ENOENT","ENOTDIR"].includes((error as NodeJS.ErrnoException)?.code ?? "") ? markWorkFault(error,"missing") : error })
        if (info.device !== row.identity.device || info.inode !== row.identity.inode || await realpath(row.path) !== row.path) throw markWorkFault(new Error("作品目录发生变化，请重新关联"),"changed")
        const brand=await readWorkBrand(await directoryIdentity(row.path)).catch(error => { throw error instanceof Error && /^BRAND_MARKER_(MISSING|CONFLICT)$/.test(error.message) ? markWorkFault(error,"changed") : error }),manifest=brand.value;brand.assertCurrent()
        if (manifest.id !== row.id || manifest.novelId !== row.novelId || manifest.phase !== "ready") throw markWorkFault(new Error("作品目录身份不匹配"),"changed")
        return this.connect(row.path, false,()=>brand.assertCurrent())
      })()
      slot = { connection, active: 0, lastUsed: Date.now() }; this.slots.set(id, slot)
      connection.catch(() => { if (this.slots.get(id) === slot) this.slots.delete(id) })
    }
    slot.active++
    try {
      const connection = await slot.connection
      await connection.assertLease()
      const { db,assets } = connection
      const retainedSlot = slot
      const retainTask = () => {
        connection.assertCurrent()
        if (this.closing || this.forgotten.has(id) || this.slots.get(id) !== retainedSlot || retainedSlot.active === 0) throw new Error("任务不能借用已关闭的数据库")
        retainedSlot.active++
        let released = false
        return () => { if (!released) { released = true; retainedSlot.active--; retainedSlot.lastUsed = Date.now(); void this.retireForgotten(id, retainedSlot) } }
      }
      return await runInDatabaseContext({ workspaceId: id, database: db, assets, retainTask }, run)
    }
    finally {
      slot.active--; slot.lastUsed = Date.now()
      await this.retireForgotten(id, slot)
      // Active scopes retain their connection; only idle instances can leave the LRU.
      if (this.slots.size > 4) {
        const idle = [...this.slots.entries()].filter(([, value]) => value.active === 0).sort((a,b) => a[1].lastUsed-b[1].lastUsed)[0]
        if (idle) {
          this.slots.delete(idle[0]); const retiring = this.disconnect(idle[1]); this.retiring.set(idle[0], retiring)
          try { await retiring } catch (error) { this.failedRetirements.set(idle[0], idle[1]); throw error } finally { this.retiring.delete(idle[0]) }
        }
      }
    }
  }
  async runWithGlobal<T>(id: string, run: () => Promise<T>): Promise<T> {
    return this.run("inbox", async () => {
      const globalContext = getDatabaseContext()
      const { database: globalDatabase, assets: globalAssets } = globalContext
      if (id === "inbox") return runInDatabaseContext({ ...globalContext, globalDatabase, globalAssets }, run)
      return this.run(id, () => {
        const context = getDatabaseContext()
        const retainTask = () => {
          const releaseGlobal = globalContext.retainTask!()
          try {
            const releaseWork = context.retainTask!()
            return () => { releaseWork(); releaseGlobal() }
          } catch (error) { releaseGlobal(); throw error }
        }
        return runInDatabaseContext({ ...context, globalDatabase, globalAssets, retainTask }, run)
      })
    })
  }
  private async disconnect(slot: Slot) {
    const connection = await slot.connection.catch(() => null)
    if (connection) await closeEngineAndRelease(connection.db, connection.engine, connection.unlock)
  }
  close(): Promise<void> {
    if (this.closingPromise) return this.closingPromise
    this.closing = true
    this.closingPromise = this.closeConnections().finally(() => { this.closing = false; this.closingPromise = undefined })
    return this.closingPromise
  }
  private async closeConnections(): Promise<void> {
    await this.queue
    await Promise.allSettled(this.retiring.values())
    if ([...this.slots.values()].some(slot => slot.active)) throw new Error("仍有创作任务运行，暂不能关闭数据库")
    const entries = [...this.slots.entries(), ...this.failedRetirements.entries()]
    const results = await Promise.allSettled(entries.map(async ([id, slot]) => {
      await this.disconnect(slot)
      if (this.slots.get(id) === slot) this.slots.delete(id)
      if (this.failedRetirements.get(id) === slot) this.failedRetirements.delete(id)
    }))
    const failed = results.find(result => result.status === "rejected")
    if (failed?.status === "rejected") throw failed.reason
    if(this.inboxLease){await this.inboxLease();this.inboxLease=undefined;this.parkedCheck=undefined}
  }
}
