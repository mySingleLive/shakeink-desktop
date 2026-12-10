import assert from "node:assert/strict"
import { test } from "node:test"

import { WorkEntryController, WORK_ENTRY_LIMITS, type FolderIdentity } from "../../desktop/main/work-entry"
import { workEntryActionSchema, type WorkFolderProbe } from "../../desktop/shared/work-entry"
import type { ImportSourceGrant } from "../../desktop/main/novel-import-files"

const probeOf = (kind: WorkFolderProbe["kind"], extra: Partial<WorkFolderProbe> = {}): WorkFolderProbe => ({ kind, folderName: "f", displayPath: "~/f", ...extra })

function fixture(options: { selected?: string | null; probes?: WorkFolderProbe[]; ids?: Record<string, FolderIdentity>; openFails?: boolean; verifyFails?: boolean } = {}) {
  let now = 1_000
  const ids: Record<string, FolderIdentity> = options.ids ?? { "/w": { path: "/w", device: "1", inode: "10" } }
  const probes = [...(options.probes ?? [probeOf("empty"), probeOf("empty")])]
  const calls = { dialog: 0, open: [] as FolderIdentity[], capture: [] as string[], verify: 0 }
  const controller = new WorkEntryController({
    showDialog: async () => { calls.dialog++; return options.selected === undefined ? "/w" : options.selected },
    probe: async () => probes.length > 1 ? probes.shift()! : probes[0],
    captureGrant: async path => { calls.capture.push(path); const id = ids[path]; return { path, proof: { device: id.device, inode: id.inode, size: "0", mtime: "0" }, directory: true, ancestors: [] } as unknown as ImportSourceGrant },
    verifyGrant: async () => { calls.verify++; if (options.verifyFails) throw new Error("changed") },
    openWork: async folder => { calls.open.push(folder); if (options.openFails) throw new Error("作品目录与数据库不匹配"); return "novel-1" },
    identity: async path => { const id = ids[path]; if (!id) throw new Error("missing"); return { ...id } },
    clock: () => now,
  })
  return { controller, calls, ids, advance: (ms: number) => { now += ms } }
}

test("WE-21 cancelled dialog leaves nothing", async () => {
  const { controller } = fixture({ selected: null })
  assert.equal(await controller.choose("1"), null)
  await assert.rejects(controller.confirm("1", "00000000-0000-4000-8000-000000000000"), /失效/)
})

test("WE-22/36 IPC schema only takes opaque ids and a bounded title", () => {
  assert.equal(workEntryActionSchema.safeParse({ type: "choose" }).success, true)
  assert.equal(workEntryActionSchema.safeParse({ type: "choose", path: "/etc" }).success, false)
  assert.equal(workEntryActionSchema.safeParse({ type: "confirm", id: "not-a-uuid" }).success, false)
  assert.equal(workEntryActionSchema.safeParse({ type: "confirm", id: crypto.randomUUID(), path: "/x" }).success, false)
  assert.equal(workEntryActionSchema.safeParse({ type: "revoke", target: crypto.randomUUID() }).success, true)
  assert.equal(workEntryActionSchema.safeParse({ type: "release", id: crypto.randomUUID() }).success, true)
})

test("concurrent choose calls share one native dialog", async () => {
  const { controller, calls } = fixture()
  const [a, b] = await Promise.all([controller.choose("1"), controller.choose("1")])
  assert.equal(calls.dialog, 1)
  assert.equal(a?.id, b?.id)
})

test("WE-23/24 owner and expiry", async () => {
  const { controller, advance } = fixture({ probes: [probeOf("empty")] })
  const choice = (await controller.choose("1"))!
  await assert.rejects(controller.confirm("2", choice.id), /失效/)
  advance(WORK_ENTRY_LIMITS.entryMs + 1)
  await assert.rejects(controller.confirm("1", choice.id), /失效/)
})

test("WE-25 replaced folder is reported as changed", async () => {
  const { controller, ids } = fixture()
  const choice = (await controller.choose("1"))!
  ids["/w"] = { path: "/w", device: "1", inode: "99" }
  await assert.rejects(controller.confirm("1", choice.id), (error: { code?: string }) => error.code === "WORK_ENTRY_CHANGED")
})

test("WE-26 a folder that stopped being empty is reported as changed", async () => {
  const { controller } = fixture({ probes: [probeOf("empty"), probeOf("other")] })
  const choice = (await controller.choose("1"))!
  await assert.rejects(controller.confirm("1", choice.id), (error: { code?: string }) => error.code === "WORK_ENTRY_CHANGED")
})

test("WE-27/28/29 empty confirm issues a target bound to the first creation request", async () => {
  const { controller, ids, advance } = fixture()
  const choice = (await controller.choose("1"))!
  const confirmed = await controller.confirm("1", choice.id)
  assert.equal(confirmed.kind, "empty")
  const token = (confirmed as { target: string }).target
  await assert.rejects(controller.confirm("1", choice.id), /失效/)
  assert.equal(await controller.useTarget("2", token, "req-a"), null)
  assert.deepEqual(await controller.useTarget("1", token, "req-a"), { path: "/w", device: "1", inode: "10" })
  // A failed creation retries with the same request and folder.
  assert.deepEqual(await controller.useTarget("1", token, "req-a"), { path: "/w", device: "1", inode: "10" })
  assert.equal(await controller.useTarget("1", token, "req-b"), null)
  controller.completeTarget("1", token)
  assert.equal(await controller.useTarget("1", token, "req-a"), null)
  // Identity drift and expiry invalidate.
  const second = (await controller.confirm("1", (await controller.choose("1"))!.id)) as { target: string }
  ids["/w"] = { path: "/w", device: "1", inode: "11" }
  assert.equal(await controller.useTarget("1", second.target, "req-c"), null)
  ids["/w"] = { path: "/w", device: "1", inode: "10" }
  const third = (await controller.confirm("1", (await controller.choose("1"))!.id)) as { target: string }
  advance(WORK_ENTRY_LIMITS.targetMs + 1)
  assert.equal(await controller.useTarget("1", third.target, "req-d"), null)
})

test("R2-1 a failed creation keeps the folder only while the outcome is unknown", async () => {
  const { controller } = fixture({ probes: [probeOf("empty"), probeOf("empty"), probeOf("empty"), probeOf("other")] })
  const token = ((await controller.confirm("1", (await controller.choose("1"))!.id)) as { target: string }).target
  assert.ok(await controller.useTarget("1", token, "req"))
  await controller.failedTarget("1", token, "req")
  assert.ok(await controller.useTarget("1", token, "req"), "still empty: kept for retry")
  await controller.failedTarget("1", token, "req")
  assert.equal(await controller.useTarget("1", token, "req"), null, "files were added: invalidated")
})

test("R2-2 an entry handed to the import survives the dialog closing", async () => {
  const novel = probeOf("novel", { novel: { count: 1, formats: ["txt"], samples: ["a.txt"], suggestedTitle: "a", unsupported: 0, truncated: false } })
  const { controller } = fixture({ probes: [novel] })
  const choice = (await controller.choose("1"))!
  await controller.confirm("1", choice.id)
  controller.release("1", choice.id)
  assert.equal((await controller.source("1", choice.id)).path, "/w")
  controller.drop("1", choice.id)
  await assert.rejects(controller.source("1", choice.id), /失效/)
})

test("R2-4 revoke and release are silent for unknown ids", () => {
  const { controller } = fixture()
  controller.release("1", crypto.randomUUID()); controller.revokeTarget("1", crypto.randomUUID()); controller.drop("1", crypto.randomUUID())
})

test("WE-30/31 work confirm opens the identity-checked folder", async () => {
  const work = probeOf("work", { work: { title: "长夜灯", novelId: "novel-1" } })
  const ok = fixture({ probes: [work] })
  const choice = (await ok.controller.choose("1"))!
  assert.deepEqual(await ok.controller.confirm("1", choice.id), { kind: "work", novelId: "novel-1" })
  assert.deepEqual(ok.calls.open, [{ path: "/w", device: "1", inode: "10" }])
  const failing = fixture({ probes: [work], openFails: true })
  const failed = (await failing.controller.choose("1"))!
  await assert.rejects(failing.controller.confirm("1", failed.id), /不匹配/)
  // The entry survives a failed open so the author can retry.
  await assert.rejects(failing.controller.confirm("1", failed.id), /不匹配/)
})

test("work confirm rejects a different work in the same folder", async () => {
  const { controller } = fixture({ probes: [probeOf("work", { work: { title: "a", novelId: "n1" } }), probeOf("work", { work: { title: "b", novelId: "n2" } })] })
  const choice = (await controller.choose("1"))!
  await assert.rejects(controller.confirm("1", choice.id), (error: { code?: string }) => error.code === "WORK_ENTRY_CHANGED")
})

test("WE-32 novel confirm keeps the entry until the import consumes it; grant captured at selection", async () => {
  const novel = probeOf("novel", { novel: { count: 1, formats: ["txt"], samples: ["a.txt"], suggestedTitle: "a", unsupported: 0, truncated: false } })
  const { controller, calls } = fixture({ probes: [novel] })
  const choice = (await controller.choose("1"))!
  assert.deepEqual(calls.capture, ["/w"])
  assert.deepEqual(await controller.confirm("1", choice.id), { kind: "novel", source: choice.id })
  const grant = await controller.source("1", choice.id)
  assert.equal(grant.path, "/w")
  assert.equal(calls.verify, 1)
  await assert.rejects(controller.source("2", choice.id), /失效/)
  controller.consumeSource("1", choice.id)
  await assert.rejects(controller.source("1", choice.id), /失效/)
})

test("novel source with a changed grant is reported as changed", async () => {
  const novel = probeOf("novel", { novel: { count: 1, formats: ["txt"], samples: ["a.txt"], suggestedTitle: "a", unsupported: 0, truncated: false } })
  const { controller } = fixture({ probes: [novel], verifyFails: true })
  const choice = (await controller.choose("1"))!
  await assert.rejects(controller.source("1", choice.id), (error: { code?: string }) => error.code === "WORK_ENTRY_CHANGED")
})

test("WE-33 unusable folders cannot be confirmed", async () => {
  for (const kind of ["other", "unsupported-only", "protected", "work-incomplete"] as const) {
    const { controller } = fixture({ probes: [probeOf(kind)] })
    const choice = (await controller.choose("1"))!
    await assert.rejects(controller.confirm("1", choice.id), /不能使用/)
  }
})

test("WE-34 release, revoke and window release", async () => {
  const { controller } = fixture()
  const a = (await controller.choose("1"))!
  controller.release("2", a.id)
  controller.release("1", a.id)
  await assert.rejects(controller.confirm("1", a.id), /失效/)
  const target = ((await controller.confirm("1", (await controller.choose("1"))!.id)) as { target: string }).target
  controller.revokeTarget("1", target)
  assert.equal(await controller.useTarget("1", target, "r"), null)
  const kept = (await controller.choose("1"))!
  const token = ((await controller.confirm("1", (await controller.choose("1"))!.id)) as { target: string }).target
  controller.revokeOwner("1")
  await assert.rejects(controller.confirm("1", kept.id), /失效/)
  assert.equal(await controller.useTarget("1", token, "r"), null)
})

test("WE-35 per-owner entry cap evicts the oldest", async () => {
  const { controller } = fixture()
  const ids: string[] = []
  for (let i = 0; i < WORK_ENTRY_LIMITS.entriesPerOwner + 1; i++) ids.push((await controller.choose("1"))!.id)
  await assert.rejects(controller.confirm("1", ids[0]), /失效/)
  assert.equal((await controller.confirm("1", ids.at(-1)!)).kind, "empty")
})

test("code review 625 #1: file-system failures become one Chinese message, never English or paths", async () => {
  const eacces = Object.assign(new Error("EACCES: permission denied, scandir '/Users/x/私密'"), { code: "EACCES" })
  const c = new WorkEntryController({ showDialog: async () => "/w", probe: async () => { throw eacces }, captureGrant: async () => { throw eacces }, verifyGrant: async () => {}, openWork: async () => "n", identity: async () => ({ path: "/w", device: "1", inode: "1" }) })
  await assert.rejects(c.choose("1"), (error: Error & { code?: string }) => error.code === "UNREADABLE" && /无法读取这个文件夹/.test(error.message) && !/EACCES|Users/.test(error.message))
  const gone = new WorkEntryController({ showDialog: async () => "/w", probe: async () => probeOf("empty"), captureGrant: async () => { throw eacces }, verifyGrant: async () => {}, openWork: async () => "n", identity: async () => { throw eacces } })
  await assert.rejects(gone.choose("1"), (error: Error & { code?: string }) => error.code === "UNREADABLE")
})

test("assertCurrent after the native dialog stops a stale window", async () => {
  const { controller } = fixture()
  await assert.rejects(controller.choose("1", () => { throw new Error("窗口已变化") }), /窗口已变化/)
})
