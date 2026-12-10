import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises"
import { tmpdir, homedir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { probeWorkFolder, WORK_FOLDER_LIMITS } from "../../desktop/main/work-entry-probe"

const manifest = (over: Record<string, unknown> = {}) => JSON.stringify({ schemaVersion: 1, id: "8f9c2a41-3b6e-4c1d-9a7e-2f5b8d3c1e60", phase: "ready", novelId: "novel-1", title: "长夜灯", requestId: "req-12345678", requestHash: "h", createdAt: "2026-12-09T00:00:00.000Z", ...over })

async function folder(files: Record<string, string> = {}) {
  const root = await mkdtemp(join(tmpdir(), "we-probe-"))
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name)
    await mkdir(join(path, ".."), { recursive: true })
    await writeFile(path, content)
  }
  return root
}

test("WE-01/02 empty folder matches the service rule: only .DS_Store is ignored", async () => {
  assert.equal((await probeWorkFolder(await folder())).kind, "empty")
  assert.equal((await probeWorkFolder(await folder({ ".DS_Store": "x" }))).kind, "empty")
  // workspaces.ts create() rejects any other entry, so the dialog must not offer 创建作品 here.
  assert.equal((await probeWorkFolder(await folder({ "Thumbs.db": "x" }))).kind, "other")
})

test("WE-03/04 work manifest (current and legacy brand)", async () => {
  const current = await probeWorkFolder(await folder({ "shakeink-work.json": manifest() }))
  assert.equal(current.kind, "work")
  assert.deepEqual(current.work, { title: "长夜灯", novelId: "novel-1" })
  const legacy = await probeWorkFolder(await folder({ "xuanxiang-work.json": manifest({ title: "旧书" }) }))
  assert.equal(legacy.kind, "work")
  assert.equal(legacy.work?.title, "旧书")
})

test("WE-05/06 incomplete and broken manifests", async () => {
  assert.equal((await probeWorkFolder(await folder({ "shakeink-work.json": manifest({ phase: "creating", novelId: null }) }))).kind, "work-incomplete")
  assert.equal((await probeWorkFolder(await folder({ "shakeink-work.json": "{not json" }))).kind, "other")
})

test("WE-07 work manifest wins over novel files", async () => {
  assert.equal((await probeWorkFolder(await folder({ "shakeink-work.json": manifest(), "a.txt": "正文" }))).kind, "work")
})

test("WE-08 single file uses the file name as suggested title", async () => {
  const probe = await probeWorkFolder(await folder({ "青崖剑录.txt": "第一章" }))
  assert.equal(probe.kind, "novel")
  assert.equal(probe.novel?.count, 1)
  assert.equal(probe.novel?.suggestedTitle, "青崖剑录")
})

test("WE-09/10 nested files, folder name title, relative samples, case-insensitive extensions", async () => {
  const root = await folder({ "正文/第001章.TXT": "a", "正文/第002章.txt": "b", "人物设定.docx": "c", "世界观.Md": "d", "大纲.pdf": "e", "附录.html": "f", "x.htm": "g", "y.doc": "h" })
  const probe = await probeWorkFolder(root)
  assert.equal(probe.kind, "novel")
  assert.equal(probe.novel?.count, 8)
  assert.equal(probe.novel?.suggestedTitle, probe.folderName)
  assert.ok((probe.novel?.samples.length ?? 0) <= 6)
  for (const sample of probe.novel?.samples ?? []) assert.ok(!sample.startsWith("/") && !sample.includes(root), sample)
  assert.deepEqual([...(probe.novel?.formats ?? [])].sort(), ["doc", "docx", "htm", "html", "md", "pdf", "txt"])
})

test("WE-11/12 epub and mobi are counted as unsupported", async () => {
  const only = await probeWorkFolder(await folder({ "a.epub": "x", "b.mobi": "y" }))
  assert.equal(only.kind, "unsupported-only")
  assert.equal(only.unsupported, 2)
  const mixed = await probeWorkFolder(await folder({ "a.txt": "x", "b.epub": "y" }))
  assert.equal(mixed.kind, "novel")
  assert.equal(mixed.unsupported, 1)
})

test("WE-13 unrelated content is other", async () => {
  assert.equal((await probeWorkFolder(await folder({ "a.png": "x", "b.jpg": "y" }))).kind, "other")
})

test("WE-14 depth limit", async () => {
  const deep = await probeWorkFolder(await folder({ "1/2/3/4/5/deep.txt": "x" }))
  assert.equal(deep.kind, "other")
  assert.equal(deep.limited, true)
  assert.equal((await probeWorkFolder(await folder({ "a.png": "x" }))).limited, undefined)
  assert.equal((await probeWorkFolder(await folder({ "1/2/3/4/ok.txt": "x" }))).kind, "novel")
})

test("WE-15 entry limit stops the walk", async () => {
  const files: Record<string, string> = {}
  for (let i = 0; i < WORK_FOLDER_LIMITS.entries + 50; i++) files[`img-${String(i).padStart(5, "0")}.png`] = ""
  files["zzz.txt"] = "x"
  const probe = await probeWorkFolder(await folder(files))
  assert.equal(probe.truncated, true)
  assert.equal(probe.limited, true)
})

test("WE-16 symbolic links are not followed", async () => {
  const outside = await folder({ "real.txt": "x" })
  const root = await folder()
  await symlink(outside, join(root, "linked-dir"))
  await symlink(join(outside, "real.txt"), join(root, "linked.txt"))
  assert.equal((await probeWorkFolder(root)).kind, "other")
})

test("WE-17 hidden files and folders are skipped", async () => {
  assert.equal((await probeWorkFolder(await folder({ ".notes.txt": "x", ".hidden/a.txt": "y" }))).kind, "other")
})

test("WE-18 protected roots", async () => {
  const appRoot = await folder({ "a.txt": "x" })
  await mkdir(join(appRoot, "inner"))
  assert.equal((await probeWorkFolder(appRoot, { protectedRoots: [appRoot] })).kind, "protected")
  assert.equal((await probeWorkFolder(join(appRoot, "inner"), { protectedRoots: [appRoot] })).kind, "protected")
  assert.equal((await probeWorkFolder(join(appRoot, ".."), { protectedRoots: [appRoot] })).kind, "protected")
})

test("WE-18b registered works are not protected; nested work folders are skipped, not fatal", async () => {
  const parent = await folder({ "书A/shakeink-work.json": manifest(), "书A/正文.txt": "x", "草稿.txt": "y" })
  const probe = await probeWorkFolder(parent, { protectedRoots: [] })
  assert.equal(probe.kind, "novel")
  assert.deepEqual(probe.novel?.samples, ["草稿.txt"])
  const inside = join(parent, "书A", "assets")
  await mkdir(inside)
  const insideProbe = await probeWorkFolder(inside, { workRoots: [join(parent, "书A")] })
  assert.equal(insideProbe.kind, "protected")
  assert.equal(insideProbe.inWork, true)
  assert.equal((await probeWorkFolder(join(parent, "书A"), { workRoots: [join(parent, "书A")] })).kind, "work")
  assert.equal((await probeWorkFolder(parent, { workRoots: [join(parent, "书A")] })).kind, "novel")
  const onlyWorks = await probeWorkFolder(await folder({ "书A/shakeink-work.json": manifest(), "书A/正文.txt": "x" }))
  assert.equal(onlyWorks.kind, "other")
})

test("WE-19 excerpt from the first UTF-8 txt/md file only", async () => {
  const long = "雾".repeat(2000)
  const probe = await probeWorkFolder(await folder({ "a.txt": long }))
  assert.equal(probe.excerpt?.length, 800)
  const binary = await folder()
  await writeFile(join(binary, "b.txt"), Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0xff, 0xfe]))
  assert.equal((await probeWorkFolder(binary)).excerpt, undefined)
  assert.equal((await probeWorkFolder(await folder({ "c.docx": "PK" }))).excerpt, undefined)
})

test("WE-20 display path abbreviates home", async () => {
  const root = await mkdtemp(join(homedir(), ".we-probe-"))
  try {
    const probe = await probeWorkFolder(root)
    assert.ok(probe.displayPath.startsWith("~/"), probe.displayPath)
  } finally { await rm(root, { recursive: true, force: true }) }
})
