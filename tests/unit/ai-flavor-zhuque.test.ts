import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { ZhuqueService, mapZhuqueSegments } from "../../desktop/main/zhuque"
import type { ZhuqueReply } from "../../desktop/shared/zhuque"

const domain = "demo.ai-gateway.edgeone.link"
const key = "stub-" + randomUUID()
const protection = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
const sample = "甲😀\r\n甲😀\n乙"
const segment = (text: string, order: number, start: number, end: number, label = 0, conf: number | null = 0.56) =>
  ({ text, order, position: [start, end], label, conf })
const result = (...segment_labels: unknown[]) => ({ status: "success", segment_labels })
const save = (revision: string | null = null, apiKey = key, gateway = domain, enabled = true) =>
  ({ type: "save", revision, apiKey, gateway, confirmGateway: domain, enabled })
const detect = (revision: string | null) => ({ type: "detect", id: randomUUID(), revision, text: sample })
const status = (reply: ZhuqueReply) => {
  assert.equal(reply.ok, true)
  return reply.status
}
const failure = (reply: ZhuqueReply, message?: RegExp) => {
  assert.equal(reply.ok, false)
  assert.ok(!reply.error.includes(key) && !reply.error.includes(sample))
  if (message) assert.match(reply.error, message)
}
async function setup(t: TestContext, send: typeof fetch, timeout = 60_000) {
  const root = await mkdtemp(join(tmpdir(), "zhuque-test-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, "zhuque.json")
  const service = new ZhuqueService(path, protection, {}, send, timeout)
  return { service, path, run: (input: unknown) => service.handle("a", input) }
}

test("朱雀分段按全篇同一单位映射为 UTF16，保留重复段、换行和三类标签", () => {
  for (const [n, m, end] of [[3, 8, 10], [2, 6, 8], [7, 16, 20]]) {
    const rows = result(segment("乙", 3, m + 1, end, 1, null), segment("甲😀", 1, 0, n), segment("甲😀", 2, n + 2, m, 2, 0.9274))
    assert.deepEqual(mapZhuqueSegments(sample, rows), [
      { start: 0, end: 3, label: 0, confidence: 56 },
      { start: 5, end: 8, label: 2, confidence: 92.74 },
      { start: 9, end: 10, label: 1, confidence: null }
    ])
  }
})

test("朱雀 Makers 的 position 可以是起点和长度，含第二段比第一段长的情况", () => {
  const a = "甲".repeat(268), b = "乙".repeat(330)
  const rows = result(segment(a, 1, 0, 268), segment(b, 2, 268, 330, 1))
  assert.deepEqual(mapZhuqueSegments(a + b, rows).map(s => [s.start,s.end,s.label]),
    [[0,268,0],[268,598,1]])
})

test("朱雀多段长度采用全篇同一单位，禁止中途混用终点和长度", () => {
  for (const [n, m, end] of [[3, 8, 10], [2, 6, 8], [7, 16, 20]]) {
    const rows = (second: number, third: number) => result(
      segment("乙", 3, m+1, third, 1), segment("甲😀", 1, 0, n), segment("甲😀", 2, n+2, second, 2))
    const last = end - m - 1
    assert.deepEqual(mapZhuqueSegments(sample, rows(n,last)), mapZhuqueSegments(sample, rows(m,end)))
    assert.throws(() => mapZhuqueSegments(sample, rows(n,end)))
    assert.throws(() => mapZhuqueSegments(sample, rows(m,last)))
    assert.throws(() => mapZhuqueSegments(sample, rows(n,last+1)))
  }
})

test("朱雀空、缺段、重叠、重复序号、错引、错位和非法结果不能冒充完整报告", () => {
  const one = segment("甲", 1, 0, 1)
  for (const reply of [
    null, result(), result(one), result(segment("甲乙",1,0,2), segment("乙",2,1,2)),
    result(one, segment("乙", 1, 1, 2)), result(segment("甲丙",1,0,2)),
    result(segment("甲乙",1,0,1)), result(segment("甲乙",1,0,2,4)),
    result(segment("甲乙",1,0,2,1,1.1)), { ...result(segment("甲乙",1,0,2)), status: "failure" }
  ]) assert.throws(() => mapZhuqueSegments("甲乙", reply))
})

test("朱雀配置只保留受保护密钥，变更地址不能复用，停用、移除及冲突使旧授权失效", async t => {
  let calls = 0
  const { run, path } = await setup(t, async () => { calls++; throw Error(key) })
  assert.deepEqual(status(await run({ type: "status" })), { state: "missing", revision: null, gateway: "" })
  for (const value of ["http://" + domain, domain + ".invalid", "https://" + domain + "@localhost",
    domain + "/v1", domain + "?a", domain + "#x", domain + ":123", "127.0.0.1", "example.com"]) {
    failure(await run(save(null, key, value)))
  }
  failure(await run(save(null, key + "\n" + key)))
  const saved = status(await run(save(null, key, "https://" + domain + "/")))
  assert.equal(saved.state, "pending")
  assert.equal(saved.gateway, domain)
  assert.ok(saved.revision && !JSON.stringify(saved).includes(key))
  assert.ok(!(await readFile(path, "utf8")).includes(key))
  failure(await run(save()))
  failure(await run(save(saved.revision, "", "other." + domain)))
  const disabled = status(await run(save(saved.revision, "", domain, false)))
  assert.equal(disabled.state, "disabled")
  assert.notEqual(disabled.revision, saved.revision)
  failure(await run(detect(saved.revision)))
  failure(await run(detect(disabled.revision)))
  const enabled = status(await run(save(disabled.revision, "")))
  assert.equal(enabled.state, "pending")
  assert.equal(status(await run({ type: "remove", revision: enabled.revision })).state, "missing")
  failure(await run(detect(enabled.revision)))
  assert.equal(calls, 0)
  const locked = new ZhuqueService(path, { ...protection, isEncryptionAvailable: () => false })
  failure(await locked.handle("a", save()), /密钥/)
  const insecure = new ZhuqueService(path, { ...protection, getSelectedStorageBackend: () => "basic_text" })
  failure(await insecure.handle("a", save()), /密钥/)
})

test("朱雀 Makers 固定域名免重复输入，其他新接收方仍需确认且不能借用已存密钥", async t => {
  const host = "ai-gateway.edgeone.link"
  const urls: string[] = []
  const { run } = await setup(t, async url => {
    urls.push(String(url))
    return Response.json(result(segment(sample, 1, 0, sample.length)))
  })
  const preset = { ...save(null, key, host), confirmGateway: "" }
  failure(await run({ ...preset, apiKey: "" }), /API Key/)
  for (const gateway of ["sub." + host, host + ".other.net", "ai-gateway-edgeone.link"]) {
    failure(await run({ ...preset, gateway }), /再次输入/)
  }
  const initial = status(await run(preset))
  assert.equal(initial.gateway, host)
  assert.equal(initial.state, "pending")
  assert.deepEqual(urls, [])
  assert.equal(status(await run(detect(initial.revision))).state, "available")
  assert.deepEqual(urls, ["https://ai-gateway.edgeone.link/v1/providers/zhuque-text/classify"])
  failure(await run(save(initial.revision, "")), /API Key/)
  const custom = status(await run(save(initial.revision, key, domain, false)))
  assert.equal(custom.gateway, domain)
  assert.equal(custom.state, "disabled")
  failure(await run({ ...preset, revision: custom.revision, apiKey: "" }), /API Key/)
  assert.deepEqual(status(await run({ type: "status" })), custom)
  assert.equal(urls.length, 1)
})

test("朱雀只发选中文字、禁重定向，响应不回传密钥、原文或服务端消息", async t => {
  const requests: [string, RequestInit | undefined][] = []
  const { run } = await setup(t, async (input, init) => {
    requests.push([String(input), init])
    return Response.json({ ...result(segment(sample, 1, 0, sample.length, 2)), msg: key })
  })
  const { revision } = status(await run(save()))
  assert.equal(requests.length, 0)
  const reply = await run(detect(revision))
  assert.ok(reply.ok)
  assert.deepEqual(reply.segments, [{ start: 0, end: sample.length, label: 2, confidence: 56 }])
  assert.equal(reply.status.state, "available")
  assert.equal(status(await run({ type: "status" })).state, "available")
  assert.ok(!JSON.stringify(reply).includes(key))
  assert.equal(requests.length, 1)
  const [[url, init]] = requests
  assert.equal(url, "https://" + domain + "/v1/providers/zhuque-text/classify")
  assert.equal(init?.method, "POST")
  assert.equal(init.redirect, "error")
  assert.ok(new Headers(init.headers).get("authorization") === "Bearer " + key)
  assert.deepEqual(JSON.parse(String(init.body)), { text: sample, is_merge: false })
})

test("朱雀错误分类，不泄漏上游正文或密钥，401 后禁止再次发送旧凭证", async t => {
  const codes = [403, 429, 500, 200, 0, 401]
  const { run } = await setup(t, async () => {
    const code = codes.shift()
    if (!code) throw Error(key + sample)
    return new Response(key + sample, { status: code })
  })
  const { revision } = status(await run(save()))
  for (const msg of [/授权/, /限流/, /服务/, /结果/, /网络/, /凭证/]) failure(await run(detect(revision)), msg)
  assert.equal(status(await run({type:"status"})).state, "invalid")
  failure(await run(detect(revision)), /凭证/)
  failure(await run(save(revision, "")))
  assert.equal(status(await run(save(revision))).state, "pending")
})

test("同一检测去重，取消限于所属窗口，切换配置和窗口后丢弃迟到响应", async t => {
  for (const reason of ["stop", "release", "change", "stale"]) {
    const started = Promise.withResolvers<AbortSignal>()
    const late = Promise.withResolvers<Response>()
    let calls = 0, current = true
    const { run, service } = await setup(t, async (_, options) => {
      calls++
      started.resolve(options!.signal!)
      return late.promise
    })
    const { revision } = status(await run(save()))
    const request = detect(revision)
    const pending = service.handle("a", request, () => current)
    const signal = await started.promise
    failure(await run(request))
    failure(await run(detect(revision)))
    service.cancel("b", request.id)
    assert.equal(signal.aborted, false)
    if (reason === "stop") service.cancel("a", request.id)
    if (reason === "release") service.cancelOwner("a")
    if (reason === "change") status(await run(save(revision)))
    if (reason === "stale") current = false
    if (reason !== "stale") assert.equal(signal.aborted, true)
    late.resolve(Response.json(result(segment(sample, 1, 0, sample.length))))
    failure(await pending)
    assert.equal(calls, 1)
    assert.equal(service.activeCount, 0)
    assert.equal(status(await run({type:"status"})).state, "pending")
  }
})

test("检测在准备期间可停止，网络超时不重试", async t => {
  let calls = 0
  const { run, service } = await setup(t, async (_, options) => {
    calls++
    return new Promise<Response>((_, reject) => {
      const timer = setTimeout(() => reject(Error(key)), 1000)
      options!.signal!.addEventListener("abort", () => { clearTimeout(timer); reject(Error(sample)) })
    })
  }, 30)
  const { revision } = status(await run(save()))
  const request = detect(revision)
  const pending = run(request)
  service.cancel("a", request.id)
  failure(await pending)
  assert.equal(calls, 0)
  failure(await run(detect(revision)), /超时/)
  assert.equal(calls, 1)
})

test("仅接受用户再次完整确认的其他企业网关，域名与加密凭证不可分离", async t => {
  let called = false
  const { path, run } = await setup(t, async () => { called = true; throw Error() })
  const gateway = "test-gateway.example.net"
  failure(await run(save(null, key, gateway)))
  failure(await run({ ...save(null, key, gateway), confirmGateway: gateway + ".invalid" }))
  for (const host of ["localhost", "local.lan", "10.0.0.1", "0x7f.0x01", "a.local", "x.invalid", domain + ".invalid", "a.b.localhost"]) {
    failure(await run({ ...save(null, key, host), confirmGateway: host }))
  }
  const { revision } = status(await run({ ...save(null, key, gateway), confirmGateway: gateway }))
  const { writeFile } = await import("node:fs/promises")
  const state = JSON.parse(await readFile(path, "utf8"))
  state.value.gateway = domain
  await writeFile(path, JSON.stringify(state))
  failure(await run(detect(revision)), /密钥/)
  assert.equal(called, false)
})

test("朱雀仅使用已解析的公网地址，拒绝混合内网结果及其他域名", async () => {
  const { resolveGateway } = await import("../../desktop/main/zhuque")
  const good = [{ address: "1.1.1.1", family: 4 }]
  assert.deepEqual(await resolveGateway(domain, domain, async () => good), good)
  await assert.rejects(resolveGateway(domain, domain + ".other.com", async () => good))
  for (const address of ["::1", "fe80::1", "::ffff:127.0.0.1", "10.1.1.1", "169.254.169.254", "192.168.1.1", "0.0.0.0", "100.64.0.1"]) {
    await assert.rejects(resolveGateway(domain, domain, async () => [...good, { address, family: address.includes(":") ? 6 : 4 }]))
  }
})

test("并发字段首次检测共享同一凭证状态，不因写回可用性互相覆盖", async t => {
  const gate = Promise.withResolvers<void>()
  let sent = 0
  const { run } = await setup(t, async (_, options) => {
    const { text } = JSON.parse(String(options?.body))
    if (++sent === 2) gate.resolve()
    await gate.promise
    return Response.json(result(segment(text, 1, 0, text.length)))
  })
  const { revision } = status(await run(save()))
  const replies = await Promise.all(["一", "二"].map(text => run({ ...detect(revision), text })))
  for (const reply of replies) assert.equal(status(reply).state, "available")
  assert.equal(sent, 2)
})

test("并发字段遇到失效凭证时，旧请求不能将状态改回可用", async t => {
  const late = Promise.withResolvers<Response>()
  const started = Promise.withResolvers<void>()
  const { run } = await setup(t, async (_, options) => {
    const { text } = JSON.parse(String(options?.body))
    if (text === "拒绝") return new Response(null, { status: 401 })
    started.resolve()
    return late.promise
  })
  const { revision } = status(await run(save()))
  const pending = run(detect(revision))
  await started.promise
  failure(await run({ ...detect(revision), text: "拒绝" }), /凭证/)
  late.resolve(Response.json(result(segment(sample, 1, 0, sample.length))))
  failure(await pending)
  assert.equal(status(await run({ type: "status" })).state, "invalid")
})

test("域名初次使用需复核，授权丢失后不再宣称服务可用", async t => {
  let allowed = true
  const { run } = await setup(t, async () => allowed
    ? Response.json(result(segment(sample, 1, 0, sample.length)))
    : new Response(null, { status: 403 }))
  failure(await run({ ...save(), confirmGateway: undefined }))
  const { revision } = status(await run({ ...save(), confirmGateway: domain }))
  assert.equal(status(await run(detect(revision))).state, "available")
  allowed = false
  failure(await run(detect(revision)), /授权/)
  assert.equal(status(await run({ type: "status" })).state, "pending")
})

test("字符串分段不得拆开代理对，空白间隙和首尾缩进按 position 严格对应", () => {
  assert.throws(() => mapZhuqueSegments("😀", result(segment("\ud83d",1,0,1),segment("\ude00",2,1,2))))
  const rows = result(segment(" ",1,1,2), segment(" 甲",2,2,4))
  assert.deepEqual(mapZhuqueSegments("   甲", rows), [{ start: 2, end: 4, label: 0, confidence: 56 }])
})

test("网关忽略中止信号时，不等待迟到的响应头和正文即可释放窗口", async t => {
  for (const phase of ["headers", "body"]) {
    const late = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<void>()
    const { run, service } = await setup(t, async () => {
      if (phase === "headers") { started.resolve(); return late.promise }
      return new Response(new ReadableStream({ pull() { started.resolve() } }))
    })
    const { revision } = status(await run(save()))
    const pending = run(detect(revision))
    await started.promise
    service.cancelOwner("a")
    try {
      const outcome = await Promise.race([pending, new Promise<null>(resolve => setImmediate(() => resolve(null)))])
      assert.ok(outcome)
      failure(outcome, /停止/)
      assert.equal(service.activeCount, 0)
    } finally {
      late.resolve(new Response(null, { status: 503 }))
    }
  }
})
