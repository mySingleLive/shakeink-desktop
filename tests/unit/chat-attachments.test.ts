import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"
import { WorkspaceAssets } from "../../desktop/service/workspace-assets"
import { localImageRequest } from "../../desktop/shared/local-images"
import { allowedManagedDirectory, allowedManagedFile, directoryIdentity } from "../../desktop/core/root-ownership"
import { ownedRootFile, ownedRootDirectory } from "../../desktop/core/root-inventory-paths"
import { DataRootManager } from "../../desktop/core/data-root"
import { collectClosedRootFiles } from "../../desktop/main/owned-root-files"

const source = () => sharp({ create: { width: 9, height: 5, channels: 4, background: "#00cc8880" } })

test("684 D inbox 只收解码成功的栅格，普通原件未改，重复导入和重开只存一份", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chat-684-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  const inbox = new WorkspaceAssets(root, { inbox: true })
  const copy = new WorkspaceAssets(root, { inbox: true })
  for (const format of ["png", "jpeg", "gif", "webp"] as const) {
    const bytes = await source().toFormat(format).toBuffer()
    const [one, two] = await Promise.all([inbox.importChatImage(bytes), inbox.importChatImage(bytes)])
    assert.deepEqual(one, two)
    assert.deepEqual(one, await copy.importChatImage(bytes))
    assert.deepEqual(await inbox.read(one.filename), { bytes, mime:"image/"+format })
    assert.deepEqual(localImageRequest("/_desktop/chat-images/" + one.filename), { kind:"chat", filename:one.filename })
    assert.equal(ownedRootFile("inbox/assets/"+one.filename), true)
    assert.equal(allowedManagedFile("inbox/assets/"+one.filename), true)
  }
  assert.equal((await readdir(join(root, "assets"))).length,4)
  const png = await source().png().toBuffer()
  const stored = await inbox.importChatImage(png)
  await writeFile(join(root, "assets", stored.filename), await source().negate().png().toBuffer())
  await assert.rejects(inbox.read(stored.filename))
  await assert.rejects(inbox.importChatImage(png))
  await assert.rejects(new WorkspaceAssets(root).importChatImage(png))
})

test("684 D TIFF、AVIF 和大于 10 MiB 的合法图片会转为可预览的格式", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chat-684-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  const inbox = new WorkspaceAssets(root, { inbox: true })
  const large = await sharp({ create: { width: 2000, height: 2000, channels: 3, background:"#058" } }).png({ compressionLevel:0 }).toBuffer()
  assert.ok(large.byteLength > 10*1024*1024)
  for (const input of [await source().avif().toBuffer(), await source().tiff().toBuffer(), large]) {
    const image = await inbox.importChatImage(input)
    assert.match(image.mime,/^image\/(png|webp|jpeg)$/)
    const { bytes } = await inbox.read(image.filename)
    assert.ok(bytes.byteLength <= 10*1024*1024)
    const meta = await sharp(bytes).metadata()
    assert.equal("image/"+meta.format,image.mime)
    assert.equal(meta.width,input === large ? 2000 : 9)
  }
})

test("684 D 伪造内容、截断、超限及任意路径拒绝，根目录迁移只允许已知的聊天附件", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chat-684-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  const inbox = new WorkspaceAssets(root, { inbox:true })
  const png = await source().png().toBuffer()
  const tooLarge = await sharp({ create: { width:8001,height:5000,channels:3,background:"#a00" } }).png().toBuffer()
  for (const invalid of [new Uint8Array(), Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/>"),
    png.subarray(0, 40), Buffer.alloc(32*1024*1024 + 1), tooLarge]) await assert.rejects(inbox.importChatImage(invalid))
  assert.deepEqual(await readdir(root),[])
  assert.ok(ownedRootDirectory("inbox/assets") && allowedManagedDirectory("inbox/assets"))
  assert.ok(!ownedRootDirectory("inbox/assets/nested") && !allowedManagedDirectory("inbox/assets/nested"))
  for (const filename of ["foo.jpg", "../a.png", "9b0c17af-4ec4-865c-885a-0e077249f415.svg", "unknown/image.png"]) {
    assert.equal(localImageRequest("/_desktop/chat-images/" + filename), null)
    assert.equal(ownedRootFile("inbox/assets/" + filename),false)
    assert.equal(allowedManagedFile("inbox/assets/" + filename),false)
  }
})

test("684 D 迁移应用数据后能读原图，收件箱同目录内的其他文件留在原处", async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "chat-684-")))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base,"root"), boot = join(base,"boot"), target = join(base,"target")
  for (const dir of [join(root,"inbox","database"), boot, target]) await mkdir(dir, { recursive:true })
  await writeFile(join(root,"shakeink-app.json"),JSON.stringify({ schemaVersion:1, app:"ShakeInk", id:randomUUID(), phase:"ready", inboxReady:true }))
  await writeFile(join(root,"catalog.json"),JSON.stringify({ schemaVersion:1, revision:0, value:[] }))
  await writeFile(join(root,"inbox","database","PG_VERSION"), "17")
  const bytes = await source().png().toBuffer()
  const { filename } = await new WorkspaceAssets(join(root,"inbox"),{inbox:true}).importChatImage(bytes)
  await writeFile(join(root,"inbox","assets","unmanaged.png"),bytes)
  const manager = new DataRootManager(boot,root)
  const proof = await directoryIdentity(root)
  await manager.adopt(proof)
  const inventory = await collectClosedRootFiles(proof, () => {})
  assert.deepEqual(inventory.preserved, ["inbox/assets/unmanaged.png"])
  assert.ok(inventory.files.includes("inbox/assets/" + filename))
  const result = await manager.migrate(await directoryIdentity(target),{ quiesce: async () => ({
    source:proof, ownedFiles:inventory.files, ownedDirectories:inventory.directories, assertClosed(){}, release(){},
  }) })
  assert.equal(result.status,"complete")
  assert.deepEqual(await readdir(join(target,"inbox","assets")),[filename])
  assert.deepEqual((await new WorkspaceAssets(join(target,"inbox"),{inbox:true}).read(filename)).bytes,bytes)
})
