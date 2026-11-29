/**
 * docs/613 §3.2: downloads OFL reader fonts into <dataRoot>/reader-fonts. Network goes through an injectable
 * adapter; the production one (`electronFontRequest`) uses net.request on an in-memory partition so it can use the
 * system proxy while the defaultSession keeps blocking every outbound request. Nothing is listened on.
 */
import { createHash, randomUUID } from "node:crypto"
import { mkdir, open, readFile, readdir, rename, stat, unlink, writeFile, lstat, realpath } from "node:fs/promises"
import { join, sep } from "node:path"
import { net, session } from "electron"
import { READER_FONT_DIRECTORY, READER_FONT_DOWNLOADS, READER_FONT_HOSTS, type ReaderFontDownload } from "../shared/reader-font-downloads"

export interface FontResponse { status: number; headers: Record<string, string | undefined>; body: AsyncIterable<Uint8Array> }
/** Each redirect hop is offered to onRedirect; returning false must abort the request. */
export type FontRequest = (url: string, options: { onRedirect(url: string): boolean; signal: AbortSignal }) => Promise<FontResponse>
export class ReaderFontError extends Error { constructor(public code: string) { super(code); this.name = "ReaderFontError" } }
const fail = (code: string): never => { throw new ReaderFontError(code) }

interface IndexEntry { sha256: string; bytes: number; mtimeMs: number }
interface Index { schemaVersion: 1; fonts: Record<string, IndexEntry> }
interface Task { id: string; owner: string; abort: AbortController; done: Promise<{ id: string }>; listeners: Set<(p: number) => void> }

export const MAX_REDIRECTS = 5
/** Any hidden *.tmp in this app-owned directory is a leftover write (ours are .<uuid>.tmp); none is ever owned data. */
const TMP = /^\.[^/]+\.tmp$/

export function allowedFontUrl(url: string) {
  try { const u = new URL(url); return u.protocol === "https:" && !u.username && !u.password && READER_FONT_HOSTS.includes(u.hostname) } catch { return false }
}

export class ReaderFontStore {
  private readonly dir: string
  private readonly catalogue: readonly ReaderFontDownload[]
  private index: Index | null = null
  private pending = new Set<string>()
  private verifying: Promise<void> = Promise.resolve()
  private tasks = new Map<string, Task>()
  private queue: Promise<unknown> = Promise.resolve()
  private started: Promise<void> | null = null

  constructor(private readonly root: string, private readonly options: { request: FontRequest; catalogue?: readonly ReaderFontDownload[]; idleTimeoutMs?: number; onRead?: (path: string) => void }) {
    this.dir = join(root, READER_FONT_DIRECTORY)
    this.catalogue = options.catalogue ?? READER_FONT_DOWNLOADS
  }

  private entry(id: string) { const e = this.catalogue.find(d => d.id === id); if (!e) fail("FONT_UNKNOWN_ID"); return e! }
  private async ensureDir() {
    try { await mkdir(this.dir, { mode: 0o700 }) } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") fail("FONT_WRITE") }
    const info = await lstat(this.dir)
    if (!info.isDirectory() || info.isSymbolicLink() || !(await realpath(this.dir)).startsWith((await realpath(this.root)) + sep)) fail("FONT_WRITE")
  }
  private async readIndex(): Promise<Index> {
    try { const v = JSON.parse(await readFile(join(this.dir, "index.json"), "utf8")); if (v?.schemaVersion === 1 && v.fonts && typeof v.fonts === "object") return v } catch { /* missing or corrupt */ }
    return { schemaVersion: 1, fonts: {} }
  }
  private async writeIndex(index: Index) {
    const temporary = join(this.dir, `.${randomUUID()}.tmp`)
    try { await writeFile(temporary, JSON.stringify(index), { mode: 0o600, flag: "wx" }); await rename(temporary, join(this.dir, "index.json")) }
    catch { await unlink(temporary).catch(() => undefined); fail("FONT_WRITE") }
  }

  /** Startup: clear temporary files, then trust entries whose size and mtime still match; re-hash moved files in the background. */
  private start() {
    return this.started ??= (async () => {
      const names = await readdir(this.dir).catch(() => [] as string[])
      await Promise.all(names.filter(n => TMP.test(n)).map(n => unlink(join(this.dir, n)).catch(() => undefined)))
      const index = await this.readIndex(); this.index = index
      const recheck: string[] = []
      for (const [id, entry] of Object.entries(index.fonts)) {
        const known = this.catalogue.find(d => d.id === id)
        const info = known ? await stat(join(this.dir, known.file)).catch(() => null) : null
        if (!known || !info || info.size !== entry.bytes || entry.sha256 !== known.sha256) { delete index.fonts[id]; continue }
        if (info.mtimeMs !== entry.mtimeMs) { recheck.push(id); this.pending.add(id) }
      }
      this.verifying = (async () => {
        for (const id of recheck) {
          const known = this.entry(id), path = join(this.dir, known.file)
          const sha = createHash("sha256").update(await readFile(path).catch(() => Buffer.alloc(0))).digest("hex")
          this.pending.delete(id)
          if (sha === known.sha256) { const info = await stat(path); index.fonts[id] = { sha256: sha, bytes: info.size, mtimeMs: info.mtimeMs } }
          else { delete index.fonts[id]; await unlink(path).catch(() => undefined) }
        }
        if (recheck.length) { await this.ensureDir().catch(() => undefined); await this.writeIndex(index).catch(() => undefined) }
      })()
    })()
  }
  /** Resolves when background re-hashing after a relocation has finished. */
  async verified() { await this.start(); await this.verifying }

  async list(): Promise<string[]> {
    await this.start()
    return Object.keys(this.index!.fonts).filter(id => !this.pending.has(id)).sort()
  }

  /** Install (or join the running install of) a catalogue font. Different ids run one after another. */
  install(id: string, owner: string, onProgress: (percent: number) => void): Promise<{ id: string }> {
    let entry: ReaderFontDownload
    try { entry = this.entry(id) } catch (e) { return Promise.reject(e) }
    const running = this.tasks.get(id)
    if (running) { running.listeners.add(onProgress); return running.done }
    const abort = new AbortController(), listeners = new Set([onProgress])
    const task: Task = { id, owner, abort, listeners, done: null as never }
    task.done = this.queue.then(() => this.download(entry, abort.signal, p => listeners.forEach(l => l(p)))).finally(() => { this.tasks.delete(id) })
    this.queue = task.done.catch(() => undefined)
    this.tasks.set(id, task)
    return task.done
  }
  cancel(id: string, owner: string) { const t = this.tasks.get(id); if (t && t.owner === owner) t.abort.abort() }
  /** A window crashed, navigated or closed (desktop/main/index.ts releaseOwner). */
  releaseOwner(owner: string) { for (const t of this.tasks.values()) if (t.owner === owner) t.abort.abort() }
  /** Before closeData / data-root relocation: stop all writes into the data root. */
  async cancelAll() { const running = [...this.tasks.values()]; running.forEach(t => t.abort.abort()); await Promise.allSettled(running.map(t => t.done)) }

  private async download(entry: ReaderFontDownload, signal: AbortSignal, progress: (p: number) => void): Promise<{ id: string }> {
    await this.start()
    if (signal.aborted) fail("FONT_CANCELLED")
    await this.ensureDir()
    const limit = Math.ceil(entry.bytes * 1.05), idle = this.options.idleTimeoutMs ?? 30000
    const temporary = join(this.dir, `.${randomUUID()}.tmp`)
    let handle: Awaited<ReturnType<typeof open>> | null = null, timedOut = false
    const local = new AbortController(); const onAbort = () => local.abort(); signal.addEventListener("abort", onAbort)
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; local.abort() }, idle) }
    try {
      arm()
      let hops = 0
      const response = await this.options.request(entry.url, { signal: local.signal, onRedirect: url => ++hops <= MAX_REDIRECTS && allowedFontUrl(url) })
        .catch(error => { throw translate(error, signal, timedOut) })
      if (response.status !== 200) fail(`FONT_HTTP_${response.status}`)
      const declared = Number(response.headers["content-length"])
      if (Number.isFinite(declared) && declared > limit) fail("FONT_TOO_LARGE")
      handle = await open(temporary, "wx", 0o600).catch(() => fail("FONT_WRITE"))
      const hash = createHash("sha256"); let received = 0, last = 0
      progress(0)
      try {
        for await (const chunk of response.body) {
          arm()
          received += chunk.length
          if (received > limit) fail("FONT_TOO_LARGE")
          hash.update(chunk); await handle!.write(chunk)
          const now = Date.now(), pct = Math.min(99, Math.floor(received / entry.bytes * 100))
          if (now - last >= 100) { last = now; progress(pct) }
        }
      } catch (error) { throw error instanceof ReaderFontError ? error : translate(error, signal, timedOut) }
      clearTimeout(timer)
      await handle!.sync(); await handle!.close(); handle = null
      if (hash.digest("hex") !== entry.sha256 || received !== entry.bytes) fail("FONT_CHECKSUM")
      const target = join(this.dir, entry.file)
      await rename(temporary, target).catch(() => fail("FONT_WRITE"))
      if (process.platform !== "win32") { const d = await open(this.dir, "r"); try { await d.sync() } finally { await d.close() } }
      const info = await stat(target)
      this.index!.fonts[entry.id] = { sha256: entry.sha256, bytes: info.size, mtimeMs: info.mtimeMs }; this.pending.delete(entry.id)
      await this.writeIndex(this.index!)
      progress(100)
      return { id: entry.id }
    } finally {
      clearTimeout(timer); signal.removeEventListener("abort", onAbort)
      if (handle) await handle.close().catch(() => undefined)
      await unlink(temporary).catch(() => undefined)
    }
  }

  /** shakeink://app/reader-fonts/<id> — only downloaded catalogue ids; the file name comes from the catalogue. */
  async response(url: URL, method: string): Promise<Response> {
    const notFound = () => new Response(null, { status: 404 })
    const match = /^\/reader-fonts\/([a-z0-9-]{1,64})$/.exec(url.pathname)
    if (!match || url.search || url.username || url.password || !["GET", "HEAD"].includes(method)) return notFound()
    const entry = this.catalogue.find(d => d.id === match[1])
    if (!entry || !(await this.list()).includes(entry.id)) return notFound()
    const path = join(this.dir, entry.file)
    try {
      this.options.onRead?.(path)
      const bytes = method === "HEAD" ? null : await readFile(path)
      return new Response(bytes ? new Uint8Array(bytes) : null, { headers: { "Content-Type": entry.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'" } })
    } catch { return notFound() }
  }
}

function translate(error: unknown, signal: AbortSignal, timedOut: boolean): ReaderFontError {
  if (error instanceof ReaderFontError) return error
  if ((error as { code?: string })?.code === "FONT_REDIRECT_BLOCKED") return new ReaderFontError("FONT_REDIRECT_BLOCKED")
  if (timedOut) return new ReaderFontError("FONT_TIMEOUT")
  if (signal.aborted) return new ReaderFontError("FONT_CANCELLED")
  return new ReaderFontError("FONT_NETWORK")
}

/**
 * Production adapter (Electron 44): net.request on an in-memory partition. Verified on 44.6.0: session.fetch with
 * redirect:"manual" rejects ("Redirect was cancelled"), while net.request's redirect event exposes each hop and the
 * partition's onBeforeRequest sees every hop too (second allow-list check). The partition has no disk path.
 */
export function electronFontRequest(): FontRequest {
  const partition = session.fromPartition("reader-fonts", { cache: false })
  partition.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !allowedFontUrl(details.url) }))
  partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  partition.setPermissionCheckHandler(() => false)
  partition.on("will-download", event => event.preventDefault())
  return (url, { onRedirect, signal }) => new Promise<FontResponse>((resolve, reject) => {
    if (!allowedFontUrl(url)) { reject(new ReaderFontError("FONT_REDIRECT_BLOCKED")); return }
    const request = net.request({ url, session: partition, redirect: "manual", useSessionCookies: false, credentials: "omit" })
    const abort = () => request.abort()
    signal.addEventListener("abort", abort)
    request.on("redirect", (_status, _method, next) => {
      if (onRedirect(next)) request.followRedirect()
      else { request.abort(); reject(new ReaderFontError("FONT_REDIRECT_BLOCKED")) }
    })
    // An authenticating proxy is not handled here; cancelling the login fails the request (FONT_NETWORK).
    request.on("login", (_info, callback) => callback())
    request.on("error", error => { signal.removeEventListener("abort", abort); reject(error) })
    request.on("abort", () => { signal.removeEventListener("abort", abort); reject(Object.assign(new Error("aborted"), { name: "AbortError" })) })
    request.on("response", response => {
      const headers: Record<string, string | undefined> = {}
      for (const [k, v] of Object.entries(response.headers)) headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v
      const queue: Uint8Array[] = []; let ended = false, failed: unknown = null, wake: (() => void) | null = null
      response.on("data", (chunk: Buffer) => { queue.push(chunk); wake?.() })
      response.on("end", () => { ended = true; signal.removeEventListener("abort", abort); wake?.() })
      response.on("error", (error: unknown) => { failed = error; wake?.() })
      resolve({ status: response.statusCode, headers, body: (async function* () {
        for (;;) {
          if (queue.length) { yield queue.shift()!; continue }
          if (failed) throw failed
          if (ended) return
          if (signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" })
          await new Promise<void>(r => { wake = () => { wake = null; r() } })
        }
      })() })
    })
    request.end()
  })
}
