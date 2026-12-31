import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createWindowDiagnostics } from "../../desktop/main/window-diagnostics"
import { createLoadRecovery, type LoadFailure } from "../../desktop/main/window-load-recovery"

function harness(options: { choice?: "reopen" | "quit"; skip?: boolean; role?: LoadFailure["role"] } = {}) {
  const events: { event: string; failure: LoadFailure }[] = []
  const calls = { ask: 0, reopen: 0, quit: 0 }
  const recovery = createLoadRecovery({
    role: options.role ?? "main",
    ask: async () => { calls.ask += 1; return options.choice ?? "quit" },
    reopen: () => { calls.reopen += 1 },
    quit: () => { calls.quit += 1 },
    record: (event, failure) => { events.push({ event, failure }) },
    ...(options.skip ? { shouldSkip: () => true } : {}),
  })
  return { recovery, events, calls, names: () => events.map(entry => entry.event) }
}

const failure = (overrides: Partial<LoadFailure> = {}): LoadFailure => ({ role: "main", kind: "did-fail-load", code: -9, description: "ERR_UNEXPECTED", pathShape: "doc", ...overrides })

test("R-01 首次失败：记录并询问一次，不自动重载", async () => {
  const { recovery, calls, names } = harness()
  await recovery.fail(failure())
  assert.deepEqual(names(), ["load-failure", "dialog-asked", "quit"])
  assert.equal(calls.ask, 1)
  assert.equal(calls.reopen, 0)
  assert.equal(calls.quit, 1)
})

test("R-12 退出前等候诊断队列写入最后一项选择", async () => {
  const directory = await mkdtemp(join(tmpdir(), "shakeink-quit-log-"))
  const diagnostics = createWindowDiagnostics({ directory, appVersion: "test" })
  const recovery = createLoadRecovery({
    role: "main", ask: async () => "quit", reopen: () => assert.fail("unexpected reload"), quit: () => {},
    record: (event, detail) => { void diagnostics.record({ event, ...detail }) },
  })
  try {
    await recovery.fail(failure())
    await diagnostics.flush()
    const records = (await readFile(diagnostics.file, "utf8")).trim().split("\n")
    assert.deepEqual(records.map(line => JSON.parse(line).event), ["load-failure", "dialog-asked", "quit"])
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test("R-02 用户选择 reopen 时才重载", async () => {
  const { recovery, calls } = harness({ choice: "reopen" })
  await recovery.fail(failure())
  assert.equal(calls.reopen, 1)
  assert.equal(calls.quit, 0)
})

test("R-03 同一次导航内再次失败只记录，不重复询问", async () => {
  const { recovery, calls, names } = harness()
  await recovery.fail(failure())
  await recovery.fail(failure({ kind: "did-fail-load" }))
  assert.equal(calls.ask, 1)
  assert.deepEqual(names(), ["load-failure", "dialog-asked", "quit", "load-failure"])
})

test("R-04 arm() 之后允许再次询问", async () => {
  const { recovery, calls } = harness()
  await recovery.fail(failure())
  recovery.arm()
  await recovery.fail(failure())
  assert.equal(calls.ask, 2)
})

test("R-11 note 只记录不提示", () => {
  const { recovery, calls, names } = harness()
  recovery.note({ role: "main", kind: "did-fail-load" })
  assert.deepEqual(names(), ["load-failure"])
  assert.equal(calls.ask, 0)
})

test("R-05 shouldSkip 为真时只记录", async () => {
  const { recovery, calls, names } = harness({ skip: true })
  await recovery.fail(failure())
  assert.deepEqual(names(), ["load-failure"])
  assert.equal(calls.ask, 0)
  assert.equal(calls.reopen, 0)
  assert.equal(calls.quit, 0)
})

test("R-06 渲染进程崩溃只记录", async () => {
  const { recovery, calls, names } = harness()
  await recovery.fail(failure({ kind: "render-process-gone", reason: "crashed", exitCode: 5 }))
  assert.deepEqual(names(), ["load-failure"])
  assert.equal(calls.ask, 0)
})

test("R-07 loadURL 拒绝走同一入口", async () => {
  const { recovery, calls, events } = harness()
  await recovery.fail(failure({ kind: "load-url-rejected", code: -2, description: "LOAD_URL_REJECTED" }))
  assert.equal(calls.ask, 1)
  assert.equal(events[0]?.failure.kind, "load-url-rejected")
})

test("R-08 记录字段完整", async () => {
  const { recovery, events } = harness()
  await recovery.fail(failure({ kind: "render-process-gone", reason: "oom", exitCode: 9 }))
  assert.deepEqual(events[0]?.failure, { role: "main", kind: "render-process-gone", code: -9, description: "ERR_UNEXPECTED", pathShape: "doc", reason: "oom", exitCode: 9 })
})

test("R-10 诊断记录抛错不阻断恢复", async () => {
  const calls = { ask: 0, reopen: 0, quit: 0 }
  const recovery = createLoadRecovery({
    role: "main",
    ask: async () => { calls.ask += 1; return "reopen" },
    reopen: () => { calls.reopen += 1 },
    quit: () => { calls.quit += 1 },
    record: () => { throw new Error("diagnostics unavailable") },
  })
  await recovery.fail({ role: "main", kind: "did-fail-load" })
  assert.equal(calls.ask, 1)
  assert.equal(calls.reopen, 1)
  assert.equal(calls.quit, 0)
})

test("R-09 ask 抛出时记录 dialog-failed 且不重复询问", async () => {
  const events: string[] = []
  let askCount = 0
  const recovery = createLoadRecovery({
    role: "main",
    ask: async () => { askCount += 1; throw new Error("dialog failed") },
    reopen: () => {},
    quit: () => {},
    record: event => { events.push(event) },
  })
  await recovery.fail(failure())
  await recovery.fail(failure())
  assert.deepEqual(events, ["load-failure", "dialog-asked", "dialog-failed", "load-failure"])
  assert.equal(askCount, 1)
})
