import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { transformSync } from "esbuild"
import sharp from "sharp"
import ts from "typescript"
import { FileExports } from "../../desktop/main/file-export"
import { guardFileExportTarget } from "../../desktop/main/file-export-target"
import { PreviewImageActions } from "../../desktop/main/preview-image"
import type { DesktopBridge } from "../../desktop/shared/ipc"
import { mainFunction } from "../helpers/main-function"

const syntax = ts.createSourceFile("main.ts", readFileSync("desktop/main/index.ts", "utf8"), ts.ScriptTarget.Latest, true)
const handlers = ["trusted", "registerIpc"].map(name => {
  const node = syntax.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name)
  assert.ok(node)
  return node.getText(syntax)
}).join("\n")

const picture = () => sharp({ create: { width: 28, height: 42, channels: 4, background: "#ffd040" } })
const firstId = "10000000-0000-4000-8000-000000000001", secondId = "10000000-0000-4000-8000-000000000002"
test("680 P5 preload forwards only a preview action and its result on the preview channel", async () => {
  let bridge!: DesktopBridge
  const calls: unknown[][] = []
  const preload = transformSync(readFileSync("desktop/preload/index.ts", "utf8"), { loader: "ts", format: "cjs" }).code
  new Function("require", preload)(() => ({
    contextBridge: { exposeInMainWorld: (key: string, value: DesktopBridge) => { assert.equal(key, "desktop"); bridge = value } },
    ipcRenderer: { on() {}, invoke: async (...args: unknown[]) => { calls.push(args); return "cancelled" } },
  }))
  const input = { action: "save" as const, mime: "image/png", name: "立绘", bytes: new Uint8Array(await picture().png().toBuffer()) }
  assert.equal(await bridge.previewImageAction(input), "cancelled")
  assert.deepEqual(calls, [["desktop:preview-image", input]])
  await bridge.matchesPreviewClipboard(firstId)
  assert.deepEqual(calls[1], ["desktop:preview-clipboard-matches", firstId])
})

// Exercise the real preload and main registration, with isolated files, a fake
// native picker and in-memory ClipboardItem. Never access the host clipboard.
async function fixture(root = "") {
  const channels = new Map<string, (event: unknown, input: unknown) => Promise<unknown>>()
  const frame = { url: "shakeink://app/" }, contents = { mainFrame: frame, id: 5 }
  const event = { sender: contents, senderFrame: frame }
  const session = { ready: true, owner: 5, id: "test" }
  const state = {
    focused: true, failWrite: false, blurOnWrite: false,
    reads: 0, readPng: async (): Promise<Blob | undefined> => writes.at(-1),
    select: async (_filename: string): Promise<string | null> => null,
  }
  const writes: Blob[] = [], names: string[] = []
  const files = new FileExports({
    assertOwner(owner) { assert.equal(owner, "5:test") },
    async chooseSave(_, { filename, format }) {
      assert.equal(format, "image")
      names.push(filename)
      return state.select(filename)
    },
    guardTarget: target => guardFileExportTarget(target, { dataRoots: [join(root, "protected")], workRoots: [] }),
  })
  class ClipboardItem { constructor(readonly items: Record<string, Blob>) {} }
  const clipboard = { async read() {
    state.reads++
    const png = await state.readPng()
    return png ? [{ types: ["image/png"], async getType(type: string) { assert.equal(type, "image/png"); return png } }] : []
  }, async write(items: ClipboardItem[]) {
    if (state.failWrite) throw Error("system write failed")
    assert.deepEqual(Object.keys(items[0].items), ["image/png"])
    writes.push(items[0].items["image/png"])
    if (state.blurOnWrite) state.focused = false
  } }
  const deps = {
    ipcMain: { handle: channels.set.bind(channels), on() {} },
    window: { webContents: contents, isFocused: () => state.focused, isDestroyed: () => false },
    clipboard, ClipboardItem, closingFlow: null, draftSession: session, fileExports: files, previewImages: new PreviewImageActions(),
  }
  mainFunction(...Object.keys(deps), transformSync(handlers, { loader: "ts" }).code + "\nregisterIpc()")(...Object.values(deps))
  const handler = channels.get("desktop:preview-image")
  assert.ok(handler)
  const request = { action: "save", name: "立绘", mime: "image/png", bytes: await picture().png().toBuffer() }
  const matches = (id: unknown, source = event) => channels.get("desktop:preview-clipboard-matches")!(source, id)
  return { state, session, names, writes, event, request, files, matches, invoke: (input: unknown, source = event) => handler(source, input) }
}

test("681 V3 仅匹配已成功复制的画幅，兼容 PNG 重编码和透明像素，另存、失败或未标记复制不产生新引用", async () => {
  const f = await fixture()
  const raw = Buffer.from([0, 30, 40, 255, 39, 99, 220, 0, 127, 50, 16, 128])
  const bytes = await sharp(raw, { raw: { width: 3, height: 1, channels: 4 } }).png().toBuffer()
  const copy = { ...f.request, action: "copy", copyId: firstId, bytes, crop: { left: 1, top: 0, width: 2, height: 1 } }
  assert.equal(await f.invoke(copy), "copied")
  for (const id of [null, secondId, "", { copyId: firstId }]) assert.equal(await f.matches(id), false)
  assert.equal(f.state.reads, 0)
  assert.equal(await f.matches(firstId), true)
  const recoded = await sharp(Buffer.from([0, 0, 0, 0, 128, 50, 16, 128]), { raw: { width: 2, height: 1, channels: 4 } })
    .png({ compressionLevel: 9 }).toBuffer()
  f.state.readPng = async () => new Blob([Uint8Array.from(recoded)], { type: "image/png" })
  assert.equal(await f.matches(firstId), true)
  assert.equal(await f.invoke(f.request), "cancelled")
  assert.equal(await f.matches(firstId), true)
  assert.equal(await f.invoke({ ...f.request, copyId: secondId }), "failed")
  assert.equal(await f.invoke({ ...copy, copyId: "bad-id" }), "failed")
  f.state.failWrite = true
  assert.equal(await f.invoke({ ...copy, copyId: secondId }), "failed")
  assert.equal(await f.matches(secondId), false)
  f.state.failWrite = false
  assert.equal(await f.invoke({ ...copy, copyId: undefined }), "copied")
  assert.equal(await f.matches(firstId), false)
})

test("681 V3 剪贴板清空、读失败、非同图或非法输入均拒绝", async () => {
  const f = await fixture()
  assert.equal(await f.invoke({ ...f.request, action: "copy", copyId: firstId }), "copied")
  const make = (width: number, height: number, background: string) =>
    sharp({ create: { width, height, channels: 4, background } }).png().toBuffer()
  for (const bytes of [await make(28,42,"#ffd041"), await make(42,28,"#ffd040"), await make(8000,5001,"#000"),
    await picture().jpeg().toBuffer(), Buffer.from("bad"), f.request.bytes.subarray(0,32)]) {
    f.state.readPng = async () => new Blob([Uint8Array.from(bytes)], { type: "image/png" })
    assert.equal(await f.matches(firstId), false)
  }
  let allocated = false
  f.state.readPng = async () => ({ type: "image/png", size: 1_000_000_000, arrayBuffer() { allocated = true } } as unknown as Blob)
  assert.equal(await f.matches(firstId), false)
  assert.equal(allocated, false)
  f.state.readPng = async () => undefined
  assert.equal(await f.matches(firstId), false)
  f.state.readPng = async () => { throw new Error("private/native/message") }
  assert.equal(await f.matches(firstId), false)
})

test("681 V3 连续粘贴时旧事务失效，最后一次等待读取完成后重新核对当前剪贴板", async () => {
  const f = await fixture()
  assert.equal(await f.invoke({ ...f.request, action: "copy", copyId: firstId }), "copied")
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<Blob>()
  f.state.readPng = () => { started.resolve(); return release.promise }
  const first = f.matches(firstId)
  await started.promise
  f.state.readPng = async () => f.writes[0]
  const second = f.matches(firstId), latest = f.matches(firstId)
  release.resolve(f.writes[0])
  assert.deepEqual(await Promise.all([first, second, latest]), [false, false, true])
  assert.equal(f.state.reads, 2)
})

test("681 V3 非受信窗口、失焦、会话变化和并发新复制不能粘贴旧结果", async () => {
  const f = await fixture()
  const copy = { ...f.request, action: "copy", copyId: firstId }
  assert.equal(await f.invoke(copy), "copied")
  await assert.rejects(f.matches(firstId, { ...f.event, senderFrame: { ...f.event.senderFrame } }), /不受信/)
  f.state.focused = false
  assert.equal(await f.matches(firstId), false)
  f.state.focused = true
  f.session.id = "other"
  assert.equal(await f.matches(firstId), false)
  f.session.id = "test"
  assert.equal(f.state.reads, 0)
  for (const change of [() => { f.state.focused = false }, () => { f.session.ready = false }, () => { f.session.id = "other" },
    async () => { assert.equal(await f.invoke({ ...copy, copyId: secondId }), "copied") }]) {
    const started = Promise.withResolvers<void>(), release = Promise.withResolvers<Blob>()
    f.state.readPng = () => { started.resolve(); return release.promise }
    const pending = f.matches(firstId)
    await started.promise
    await change()
    release.resolve(f.writes[0])
    assert.equal(await pending, false)
    f.state.focused = true
    f.session.ready = true
    f.session.id = "test"
  }
  assert.equal(await f.matches(firstId), false)
  assert.equal(await f.matches(secondId), true)
  f.state.blurOnWrite = true
  assert.equal(await f.invoke(copy), "failed")
  f.state.focused = true
  assert.equal(await f.matches(firstId), false)
  assert.equal(await f.matches(secondId), false)
})

test("680 P5 copy validates and orients first frame to PNG before clipboard write, reports failures", async () => {
  const f = await fixture()
  const source = { ...f.request, action: "copy", mime: "image/jpeg", bytes: await picture().withMetadata({ orientation: 6 }).jpeg().toBuffer() }
  assert.equal(await f.invoke(source), "copied")
  assert.equal(f.writes.length, 1)
  assert.equal(f.writes[0].type, "image/png")
  const meta = await sharp(await f.writes[0].arrayBuffer()).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height, meta.exif], ["png", 42, 28, undefined])
  f.state.failWrite = true
  assert.equal(await f.invoke(source), "failed")
  assert.deepEqual(f.names, [])
})

test("680 P5 rejects untrusted frames, unfocused or stale sessions, invalid payloads and forged or oversized images", async () => {
  const f = await fixture()
  await assert.rejects(f.invoke(f.request, { ...f.event, senderFrame: { ...f.event.senderFrame } }), /不受信/)
  const tooManyPixels = await sharp({ create: { width: 8000, height: 5001, channels: 3, background: "#000" } }).png().toBuffer()
  for (const patch of [
    { action: "download" }, { path: "/tmp/export.png" }, { url: "https://invalid" }, { mime: "image/webp" },
    { mime: "image/svg+xml", bytes: Buffer.from("<svg/>") }, { bytes: [] }, { bytes: new Uint8Array() },
    { bytes: new Uint8Array(32 * 1024 * 1024 + 1) }, { bytes: tooManyPixels },
    { bytes: f.request.bytes.subarray(0, f.request.bytes.length - 30) },
  ]) assert.equal(await f.invoke({ ...f.request, ...patch }), "failed")
  f.state.focused = false
  assert.equal(await f.invoke({ ...f.request, action: "copy" }), "failed")
  f.state.focused = true
  f.session.ready = false
  assert.equal(await f.invoke(f.request), "failed")
  assert.deepEqual([f.names, f.writes], [[], []])
})

test("680 P5 save preserves original raster bytes, provides safe matching extensions and isolates the document IPC", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preview-680-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  const f = await fixture(root)
  f.state.select = async name => join(root, name)
  for (const [format, extension] of [["png", "png"], ["webp", "webp"], ["jpeg", "jpg"], ["gif", "gif"]] as const) {
    const bytes = await picture().toFormat(format).toBuffer()
    assert.equal(await f.invoke({ ...f.request, mime: "image/" + format, bytes, name: "../../CON.png" }), "saved")
    const filename = f.names.at(-1)!
    assert.doesNotMatch(filename, /[\\/:]|^con\.|^\./i)
    assert.ok(filename.endsWith("." + extension))
    assert.deepEqual(await readFile(join(root, filename)), bytes)
  }
  f.state.select = async () => join(root, "portrait.JPEG")
  const jpeg = await picture().jpeg().toBuffer()
  assert.equal(await f.invoke({ ...f.request, mime: "image/jpeg", bytes: jpeg }), "saved")
  assert.deepEqual(await readFile(join(root, "portrait.JPEG")), jpeg)
  assert.equal((await f.files.save("5:test", { ...f.request, format: "image" })).status, "failed")
  assert.deepEqual(f.writes, [])
})

test("680 P5 native cancellation, protected data, symlinks, extension mismatches and lost ownership never write", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preview-680-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  const f = await fixture(root)
  assert.equal(await f.invoke(f.request), "cancelled")
  assert.deepEqual(f.names, ["立绘.png"])
  await mkdir(join(root, "protected"))
  await symlink(join(root, "target.png"), join(root, "link.png"))
  for (const path of ["protected/secret.png", "link.png", "bad.txt"]) {
    f.state.select = async () => join(root, path)
    assert.equal(await f.invoke(f.request), "failed")
  }
  for (const revoke of [() => { f.state.focused = false }, () => { f.session.ready = false }]) {
    f.state.focused = true
    f.state.select = async () => { revoke(); return join(root, "target.png") }
    assert.notEqual(await f.invoke(f.request), "saved")
  }
  assert.deepEqual(await readdir(join(root, "protected")), [])
  assert.deepEqual((await readdir(root)).sort(), ["link.png", "protected"])
})

test("680 P5 saving an animation keeps every frame and rejects overlap until the picker returns", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preview-680-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  const f = await fixture(root)
  const raw = Buffer.alloc(32, 255)
  raw.fill(0, 0, 16)
  const bytes = await sharp(raw, { raw: { width: 2, height: 4, channels: 4, pageHeight: 2 } }).webp({ delay: [80, 80] }).toBuffer()
  assert.equal((await sharp(bytes).metadata()).pages, 2)
  const source = { ...f.request, mime: "image/webp", bytes }
  const gate = Promise.withResolvers<string>()
  f.state.select = () => gate.promise
  const pending = f.invoke(source)
  assert.equal(await f.invoke({ ...source, action: "copy" }), "failed")
  gate.resolve(join(root, "animation.webp"))
  assert.equal(await pending, "saved")
  assert.deepEqual(await readFile(join(root, "animation.webp")), bytes)
  assert.equal(await f.invoke({ ...source, action: "copy" }), "copied")
  assert.equal((await sharp(await f.writes[0].arrayBuffer()).metadata()).height, 2)
})

test("680 P5 作品可接收的 4000 万像素原图仍能打开保存选择框", async () => {
  const f = await fixture()
  const bytes = await sharp({ create: { width: 8000, height: 5000, channels: 3, background: "#000" } }).png().toBuffer()
  assert.equal(await f.invoke({ ...f.request, bytes }), "cancelled")
  assert.deepEqual(f.names, ["立绘.png"])
})

test("680 P5 主进程将原图按已保存画幅裁剪为 PNG，拒绝越界与另存携带裁剪", async () => {
  const f = await fixture()
  const crop = { left: 3, top: 8, width: 12, height: 18 }
  const input = { ...f.request, action: "copy", crop }
  assert.equal(await f.invoke(input), "copied")
  const meta = await sharp(await f.writes[0].arrayBuffer()).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height], ["png", 12, 18])
  for (const invalid of [{ left: -1 }, { left: 17 }, { top: 25 }, { width: 0 }, { height: .5 }]) {
    assert.equal(await f.invoke({ ...input, crop: { ...crop, ...invalid } }), "failed")
  }
  assert.equal(await f.invoke({ ...input, action: "save" }), "failed")
  assert.equal(f.writes.length, 1)
  assert.deepEqual(f.names, [])
})
