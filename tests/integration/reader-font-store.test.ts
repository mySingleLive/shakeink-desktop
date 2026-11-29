import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, readdir, rm, stat, writeFile, utimes, mkdir } from "node:fs/promises"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// docs/613 §2 (RFI). Main-process downloader with a scripted network adapter — no network. The production
// adapter (net.request + in-memory partition) is only proven by the real Electron run.
import { ReaderFontStore, type FontRequest, type FontResponse } from "../../desktop/main/reader-fonts"
import type { ReaderFontDownload } from "../../desktop/shared/reader-font-downloads"
import { ownedRootDirectory, ownedRootFile } from "../../desktop/core/root-inventory-paths"
import { allowedManagedDirectory, allowedManagedFile } from "../../desktop/core/root-ownership"

const BYTES = readFileSync("public/fonts/reader/SmileySans-Oblique.woff2")
const SHA = createHash("sha256").update(BYTES).digest("hex")
const ENTRY: ReaderFontDownload = { id: "source-han-sans", url: "https://github.com/x/y/raw/release/a.otf", sha256: SHA, bytes: BYTES.length, file: "SourceHanSansCN-Regular.otf", format: "opentype", mime: "font/otf" }
const ENTRY2: ReaderFontDownload = { ...ENTRY, id: "source-han-serif", file: "SourceHanSerifCN-Regular.otf" }
const catalogue = [ENTRY, ENTRY2]

type Script = { status?: number; headers?: Record<string, string>; redirects?: string[]; chunks?: Buffer[]; fail?: Error; hang?: boolean; length?: number | null }
function adapter(scripts: Script[] | (() => Script)) {
  const calls: string[] = []
  const request: FontRequest = (url, { onRedirect, signal }) => {
    calls.push(url)
    const sc = typeof scripts === "function" ? scripts() : scripts.shift() ?? {}
    return new Promise<FontResponse>((resolve, reject) => {
      if (sc.fail) { reject(sc.fail); return }
      for (const hop of sc.redirects ?? []) { const ok = onRedirect(hop); if (!ok) { reject(Object.assign(new Error("redirect blocked"), { code: "FONT_REDIRECT_BLOCKED" })); return } }
      const chunks = sc.chunks ?? [BYTES.subarray(0, 1000), BYTES.subarray(1000, 200000), BYTES.subarray(200000)]
      const length = sc.length === undefined ? String(chunks.reduce((n, c) => n + c.length, 0)) : sc.length === null ? undefined : String(sc.length)
      async function* body() {
        if (sc.hang) { await new Promise<void>((_, rej) => signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })))) }
        for (const c of chunks) { if (signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" }); yield c; await new Promise(r => setTimeout(r, 1)) }
      }
      resolve({ status: sc.status ?? 200, headers: { ...(length ? { "content-length": length } : {}), ...(sc.headers ?? {}) }, body: body() })
    })
  }
  return { request, calls }
}
async function fresh() { return mkdtemp(join(tmpdir(), "shakeink-reader-fonts-")) }
const files = async (root: string) => (await readdir(join(root, "reader-fonts")).catch(() => [])).sort()
const run = (store: ReaderFontStore, id = ENTRY.id, owner = "w1") => new Promise<{ progress: number[]; result: unknown }>(resolve => {
  const progress: number[] = []
  store.install(id, owner, p => progress.push(p)).then(result => resolve({ progress, result }), error => resolve({ progress, result: error }))
})

test("RFI-01: success writes the file atomically with private permissions and an index", async () => {
  const root = await fresh(); const { request } = adapter([{ redirects: ["https://raw.githubusercontent.com/x/y/release/a.otf"] }])
  const store = new ReaderFontStore(root, { request, catalogue })
  const { progress, result } = await run(store)
  assert.equal((result as { id: string }).id, ENTRY.id)
  assert.ok(progress.length >= 2 && progress.at(-1) === 100); assert.ok(progress.every((v, i) => i === 0 || v >= progress[i - 1]), "progress is monotonic")
  assert.deepEqual(await files(root), ["SourceHanSansCN-Regular.otf", "index.json"])
  assert.equal((await stat(join(root, "reader-fonts"))).mode & 0o777, 0o700)
  assert.equal((await stat(join(root, "reader-fonts", ENTRY.file))).mode & 0o777, 0o600)
  assert.equal(createHash("sha256").update(await readFile(join(root, "reader-fonts", ENTRY.file))).digest("hex"), SHA)
  const index = JSON.parse(await readFile(join(root, "reader-fonts/index.json"), "utf8"))
  assert.equal(index.fonts[ENTRY.id].sha256, SHA); assert.equal(index.fonts[ENTRY.id].bytes, BYTES.length)
  assert.deepEqual(await store.list(), [ENTRY.id])
  await rm(root, { recursive: true, force: true })
})

test("RFI-02: checksum mismatch leaves nothing behind", async () => {
  const root = await fresh(); const bad = Buffer.from(BYTES); bad[100] ^= 0xff
  const store = new ReaderFontStore(root, { request: adapter([{ chunks: [bad] }]).request, catalogue })
  const { result } = await run(store)
  assert.equal((result as { code: string }).code, "FONT_CHECKSUM")
  assert.deepEqual((await files(root)).filter(f => f !== "index.json"), [])
  await rm(root, { recursive: true, force: true })
})

test("RFI-03: oversize by content-length or by streaming is refused", async () => {
  const root = await fresh()
  const a = adapter([{ length: Math.ceil(BYTES.length * 1.06) }]); let store = new ReaderFontStore(root, { request: a.request, catalogue })
  assert.equal(((await run(store)).result as { code: string }).code, "FONT_TOO_LARGE")
  const big = Buffer.concat([BYTES, Buffer.alloc(Math.ceil(BYTES.length * 0.1))])
  store = new ReaderFontStore(root, { request: adapter([{ length: null, chunks: [big.subarray(0, 500000), big.subarray(500000)] }]).request, catalogue })
  assert.equal(((await run(store)).result as { code: string }).code, "FONT_TOO_LARGE")
  assert.deepEqual((await files(root)).filter(f => f !== "index.json"), [])
  await rm(root, { recursive: true, force: true })
})

test("RFI-04: redirects are allowed only to the official hosts over https, at most 5 hops", async () => {
  const root = await fresh()
  for (const [hops, ok] of [[["https://release-assets.githubusercontent.com/x"], true], [["https://evil.example/x"], false], [["http://raw.githubusercontent.com/x"], false], [Array(6).fill("https://raw.githubusercontent.com/x"), false]] as const) {
    const store = new ReaderFontStore(root, { request: adapter([{ redirects: [...hops] }]).request, catalogue })
    const { result } = await run(store)
    if (ok) assert.equal((result as { id: string }).id, ENTRY.id, String(hops))
    else assert.equal((result as { code: string }).code, "FONT_REDIRECT_BLOCKED", String(hops))
  }
  await rm(root, { recursive: true, force: true })
})

test("RFI-05/06: timeout, HTTP errors and network failures map to codes", async () => {
  const root = await fresh()
  let store = new ReaderFontStore(root, { request: adapter([{ hang: true }]).request, catalogue, idleTimeoutMs: 40 })
  assert.equal(((await run(store)).result as { code: string }).code, "FONT_TIMEOUT")
  store = new ReaderFontStore(root, { request: adapter([{ status: 404 }]).request, catalogue })
  assert.equal(((await run(store)).result as { code: string }).code, "FONT_HTTP_404")
  store = new ReaderFontStore(root, { request: adapter([{ fail: new TypeError("net::ERR_INTERNET_DISCONNECTED") }]).request, catalogue })
  assert.equal(((await run(store)).result as { code: string }).code, "FONT_NETWORK")
  assert.deepEqual((await files(root)).filter(f => f !== "index.json"), [])
  await rm(root, { recursive: true, force: true })
})

test("RFI-07/14: cancel, owner release and cancelAll stop the download without leftovers", async () => {
  const root = await fresh()
  for (const stop of ["cancel", "release", "all"] as const) {
    const store = new ReaderFontStore(root, { request: adapter([{ hang: true }]).request, catalogue })
    const pending = run(store, ENTRY.id, "w1")
    await new Promise(r => setTimeout(r, 10))
    if (stop === "cancel") store.cancel(ENTRY.id, "w1"); else if (stop === "release") store.releaseOwner("w1"); else await store.cancelAll()
    assert.equal(((await pending).result as { code: string }).code, "FONT_CANCELLED", stop)
    assert.deepEqual((await files(root)).filter(f => f !== "index.json"), [], stop)
  }
  await rm(root, { recursive: true, force: true })
})

test("RFI-08/09: same id is idempotent, different ids queue, unknown ids are refused", async () => {
  const root = await fresh(); const a = adapter(() => ({})); const store = new ReaderFontStore(root, { request: a.request, catalogue })
  const order: string[] = []
  const p1 = store.install(ENTRY.id, "w1", () => {}).then(() => order.push("a"))
  const p1b = store.install(ENTRY.id, "w1", () => {})
  const p2 = store.install(ENTRY2.id, "w1", () => {}).then(() => order.push("b"))
  await Promise.all([p1, p1b, p2])
  assert.equal(a.calls.length, 2, "one request per id"); assert.deepEqual(order, ["a", "b"])
  for (const id of ["nope", "../x", "source-han-sans/../x"]) await assert.rejects(store.install(id, "w1", () => {}), { code: "FONT_UNKNOWN_ID" })
  assert.equal(a.calls.length, 2)
  await rm(root, { recursive: true, force: true })
})

test("RFI-10/10b/11: startup reads only the index, re-hashes on mtime change, drops tampered files, clears tmp", async () => {
  const root = await fresh(); const a = adapter(() => ({}))
  await run(new ReaderFontStore(root, { request: a.request, catalogue }))
  await writeFile(join(root, "reader-fonts", ".abc.tmp"), "x")
  const reads: string[] = []
  const store = new ReaderFontStore(root, { request: a.request, catalogue, onRead: p => reads.push(p) })
  assert.deepEqual(await store.list(), [ENTRY.id]); assert.equal(reads.length, 0, "no font bytes read at startup"); assert.equal(a.calls.length, 1)
  assert.equal((await files(root)).includes(".abc.tmp"), false, "tmp cleaned at startup")
  // mtime change (as after relocation): first list() excludes, background re-hash restores
  const file = join(root, "reader-fonts", ENTRY.file); const later = new Date(Date.now() + 60000); await utimes(file, later, later)
  const s2 = new ReaderFontStore(root, { request: a.request, catalogue })
  assert.deepEqual(await s2.list(), []); await s2.verified(); assert.deepEqual(await s2.list(), [ENTRY.id])
  // tampering: same size, different bytes → removed
  const tampered = Buffer.from(BYTES); tampered[10] ^= 1; await writeFile(file, tampered); await utimes(file, new Date(), new Date(Date.now() + 120000))
  const s3 = new ReaderFontStore(root, { request: a.request, catalogue }); assert.deepEqual(await s3.list(), []); await s3.verified()
  assert.deepEqual(await s3.list(), []); assert.equal((await files(root)).includes(ENTRY.file), false)
  await rm(root, { recursive: true, force: true })
})

test("RFI-12: the protocol response serves only downloaded catalogue fonts", async () => {
  const root = await fresh(); const store = new ReaderFontStore(root, { request: adapter(() => ({})).request, catalogue })
  assert.equal((await store.response(new URL(`shakeink://app/reader-fonts/${ENTRY.id}`), "GET")).status, 404, "not downloaded yet")
  await run(store)
  const ok = await store.response(new URL(`shakeink://app/reader-fonts/${ENTRY.id}`), "GET")
  assert.equal(ok.status, 200); assert.equal(ok.headers.get("content-type"), "font/otf"); assert.equal(ok.headers.get("x-content-type-options"), "nosniff")
  assert.equal(Buffer.from(await ok.arrayBuffer()).equals(BYTES), true)
  assert.equal((await store.response(new URL(`shakeink://app/reader-fonts/${ENTRY.id}`), "HEAD")).status, 200)
  for (const bad of [`shakeink://app/reader-fonts/${ENTRY.id}?x=1`, "shakeink://app/reader-fonts/nope", "shakeink://app/reader-fonts/..%2Fstate.json", `shakeink://u:p@app/reader-fonts/${ENTRY.id}`])
    assert.equal((await store.response(new URL(bad), "GET")).status, 404, bad)
  await rm(root, { recursive: true, force: true })
})

test("RFI-13: relocating the data root keeps downloaded fonts (owned paths + mtime re-hash)", async () => {
  const root = await fresh(); await run(new ReaderFontStore(root, { request: adapter(() => ({})).request, catalogue }))
  for (const name of await files(root)) { assert.ok(ownedRootFile(`reader-fonts/${name}`) && allowedManagedFile(`reader-fonts/${name}`), name) }
  assert.ok(ownedRootDirectory("reader-fonts") && allowedManagedDirectory("reader-fonts"))
  // copy without preserving mtime, as data-root relocation does
  const target = await fresh(); await mkdir(join(target, "reader-fonts"), { mode: 0o700 })
  for (const name of await files(root)) await writeFile(join(target, "reader-fonts", name), await readFile(join(root, "reader-fonts", name)))
  const moved = new ReaderFontStore(target, { request: adapter(() => ({})).request, catalogue }); await moved.list(); await moved.verified()
  assert.deepEqual(await moved.list(), [ENTRY.id])
  await rm(root, { recursive: true, force: true }); await rm(target, { recursive: true, force: true })
})
