import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import { test } from "node:test"
import ts from "typescript"
import { z } from "zod"
import { ContentError } from "../../src/lib/content-errors"

// 用例：docs/645-user-message-actions-test-cases.md（WD-H）。

const turnStateFixture = {
  turn: { id: "turn-fixture-remaining", status: "succeeded" },
  attempts: [], messages: [], estimateMs: null,
  recovery: { latest: true, canRetry: false, canResume: false, unknownExternal: false, hasEffects: false },
}

type WithdrawFn = (...args: unknown[]) => Promise<unknown>
type TurnFn = (...args: unknown[]) => Promise<unknown>

async function fixture(options: { session?: { user: { id: string } } | null | Record<string, unknown>; withdraw?: WithdrawFn; getChatTurn?: TurnFn } = {}) {
  const session = options.session === undefined ? { user: { id: "local-author" } } : options.session
  const withdrawCalls: unknown[][] = []
  const turnCalls: unknown[][] = []
  const withdraw = options.withdraw ?? (async () => ({ removed: 2, latestRemainingTurnId: "turn-fixture-remaining" }))
  const getChatTurn = options.getChatTurn ?? (async () => turnStateFixture)
  const mocks: Record<string, unknown> = {
    "next/server": { NextResponse: { json: Response.json } },
    zod: { z },
    "@/lib/auth": { auth: async () => session },
    "@/lib/content-errors": { ContentError },
    "@/lib/services/chat-withdraw": { withdrawChatMessages: async (...args: unknown[]) => { withdrawCalls.push(args); return withdraw(...args) } },
    "@/lib/services/chat-turn": { getChatTurn: async (...args: unknown[]) => { turnCalls.push(args); return getChatTurn(...args) } },
  }
  const exports = {} as { POST: (request: Request, ctx: unknown) => Promise<Response> }
  const source = await readFile(join(process.cwd(), "desktop/handlers/chat/conversations/[id]/withdraw/route.ts"), "utf8")
  runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, require: (id: string) => mocks[id] ?? {}, Response, Error,
  })
  const postRaw = (raw: string | undefined) => exports.POST(
    new Request("https://local.invalid/api/chat/conversations/c1/withdraw", { method: "POST", headers: { "content-type": "application/json" }, ...(raw === undefined ? {} : { body: raw }) }),
    { params: Promise.resolve({ id: "c1" }) },
  )
  return { withdrawCalls, turnCalls, post: (body: unknown) => postRaw(JSON.stringify(body)), postRaw }
}

test("WD-H01 未登录返回 401 且不调用服务层", async () => {
  for (const session of [null, {}]) {
    const f = await fixture({ session: session as never })
    const response = await f.post({ messageId: "m-fixture" })
    assert.equal(response.status, 401)
    assert.equal(f.withdrawCalls.length, 0)
    assert.equal(f.turnCalls.length, 0)
  }
})

test("WD-H02 会话不属于当前用户返回 404 并透传服务层错误码", async () => {
  const f = await fixture({ withdraw: async () => { throw new ContentError("CONVERSATION_NOT_FOUND", "会话不存在或无权访问", 404) } })
  const response = await f.post({ messageId: "m-fixture" })
  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { error: "会话不存在或无权访问", code: "CONVERSATION_NOT_FOUND" })
  assert.equal(f.turnCalls.length, 0)
})

test("WD-H03 请求体严格校验失败返回 400 且不调用服务层", async () => {
  const invalidBodies: unknown[] = [
    {}, { messageId: "" }, { messageId: 42 }, { messageId: "m-fixture", mode: "delete" }, { messageId: "m-fixture", extra: true }, null, [],
  ]
  for (const body of invalidBodies) {
    const f = await fixture()
    const response = await f.post(body)
    assert.equal(response.status, 400)
    assert.equal(f.withdrawCalls.length, 0)
    assert.equal(f.turnCalls.length, 0)
  }
  const malformed = await fixture()
  assert.equal((await malformed.postRaw("{")).status, 400)
  assert.equal(malformed.withdrawCalls.length, 0)
  const empty = await fixture()
  assert.equal((await empty.postRaw(undefined)).status, 400)
  assert.equal(empty.withdrawCalls.length, 0)
})

test("WD-H04 成功透传 { removed, turnState }，mode 为 edit / withdraw / 缺省时服务层收到约定值", async () => {
  const cases: Array<[unknown, string]> = [
    [{ messageId: "m-fixture", mode: "edit" }, "edit"],
    [{ messageId: "m-fixture", mode: "withdraw" }, "withdraw"],
    [{ messageId: "m-fixture" }, "withdraw"],
  ]
  for (const [body, expectedMode] of cases) {
    const f = await fixture()
    const response = await f.post(body)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { removed: 2, turnState: turnStateFixture })
    assert.deepEqual(f.withdrawCalls, [["local-author", "c1", "m-fixture", expectedMode]])
    assert.deepEqual(f.turnCalls, [["local-author", "turn-fixture-remaining"]])
  }
})

test("WD-H05 服务层抛 CONVERSATION_BUSY 时返回 409 且保留 code 与错误信息", async () => {
  const f = await fixture({ withdraw: async () => { throw new ContentError("CONVERSATION_BUSY", "请先停止当前任务", 409) } })
  const response = await f.post({ messageId: "m-fixture" })
  assert.equal(response.status, 409)
  assert.deepEqual(await response.json(), { error: "请先停止当前任务", code: "CONVERSATION_BUSY" })
  assert.equal(f.turnCalls.length, 0)
})

test("WD-H06 事务提交后 getChatTurn 抛错仍返回 200 且 turnState 为 null", async () => {
  const f = await fixture({ getChatTurn: async () => { throw new Error("fixture turn read failure") } })
  const response = await f.post({ messageId: "m-fixture", mode: "withdraw" })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { removed: 2, turnState: null })
  assert.equal(f.turnCalls.length, 1)
  assert.deepEqual(f.turnCalls[0], ["local-author", "turn-fixture-remaining"])
})

test("WD-H07 服务层无剩余回合时不调用 getChatTurn 且返回 turnState null", async () => {
  const f = await fixture({ withdraw: async () => ({ removed: 2, latestRemainingTurnId: null }) })
  const response = await f.post({ messageId: "m-fixture" })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { removed: 2, turnState: null })
  assert.equal(f.turnCalls.length, 0)
})
