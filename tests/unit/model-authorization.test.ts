import assert from "node:assert/strict"
import { test } from "node:test"
import { ModelGateway, ModelAuthorizationError, isCustomTextModel, validateModelEndpoint } from "../../desktop/core/model-authorization"

const row = { id: "local-model", authRevision: 1, endpoint: "https://model.test/v1", kind: "TEXT" as const, enabled: true, provider: "openai" }
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(yes => { resolve = yes }); return { resolve, promise } }
const blocked = (code: string) => (error: unknown) => error instanceof ModelAuthorizationError && error.code === code

test("DESK-A03/M14: missing, unselected, disabled and wrong-category selections have no fallback", () => {
  const gateway = new ModelGateway({ keyFor: async () => "fixture", fetch: async () => { throw new Error("must not send") } })
  assert.throws(() => gateway.begin("", "TEXT"), blocked("MODEL_NOT_CONFIGURED"))
  gateway.replace(row)
  assert.throws(() => gateway.begin("", "IMAGE"), blocked("MODEL_NOT_CONFIGURED"))
  assert.throws(() => gateway.begin("", "TEXT"), blocked("MODEL_NOT_SELECTED"))
  assert.throws(() => gateway.begin("absent", "TEXT"), blocked("MODEL_UNAVAILABLE"))
  assert.throws(() => gateway.begin(row.id, "IMAGE"), blocked("MODEL_KIND_MISMATCH"))
  gateway.replace({ ...row, authRevision: 2, enabled: false })
  assert.throws(() => gateway.begin(row.id, "TEXT"), blocked("MODEL_UNAVAILABLE"))
})

test("NET-01: authorization is checked after asynchronous key access, before every actual HTTP send", async () => {
  const key = deferred<string>(); const entered = deferred<void>(); let sent = 0
  const gateway = new ModelGateway({ keyFor: async () => { entered.resolve(); return key.promise }, fetch: async () => { sent++; return new Response("ok") } })
  gateway.replace(row); const lease = gateway.begin(row.id, "TEXT")
  const request = gateway.fetch(lease, "https://model.test/v1/chat/completions")
  await entered.promise
  gateway.replace({ ...row, authRevision: 2 })
  key.resolve("old-public-fixture-key")
  await assert.rejects(request, blocked("AUTHORIZATION_REVOKED"))
  assert.equal(lease.signal.aborted, true)
  assert.equal(sent, 0)
})

test("DESK-M13: failed draft save does not replace committed authorization; committed revision revokes old lease", async () => {
  const sent: string[] = []
  const gateway = new ModelGateway({ keyFor: async (_id, rev) => `fixture-${rev}`, fetch: async (_url, init) => { sent.push(new Headers(init?.headers).get("Authorization")!); return new Response("ok") } })
  gateway.replace(row); const old = gateway.begin(row.id, "TEXT")
  // Unsaved/cancelled/failed drafts never call replace. Old task stays usable.
  assert.equal(await (await gateway.fetch(old, "https://model.test/v1/chat/completions")).text(), "ok")
  gateway.replace({ ...row, authRevision: 2 })
  await assert.rejects(gateway.fetch(old, "https://model.test/v1/chat/completions"), blocked("AUTHORIZATION_REVOKED"))
  const next = gateway.begin(row.id, "TEXT")
  await gateway.fetch(next, "https://model.test/v1/chat/completions")
  assert.deepEqual(sent, ["Bearer fixture-1", "Bearer fixture-2"])
})

test("NET-01: queued retry, deleted model, cancelled draft and finished request cannot send", async () => {
  let sent = 0
  const gateway = new ModelGateway({ keyFor: async () => "fixture", fetch: async () => { sent++; return new Response("ok") } })
  gateway.replace(row); const revoked = gateway.begin(row.id, "TEXT"); gateway.remove(row.id)
  await assert.rejects(gateway.fetch(revoked, "https://model.test/v1/models"), blocked("AUTHORIZATION_REVOKED"))
  gateway.replace({ ...row, authRevision: 2 }); const finished = gateway.begin(row.id, "TEXT"); gateway.finish(finished)
  await assert.rejects(gateway.fetch(finished, "https://model.test/v1/models"), blocked("AUTHORIZATION_REVOKED"))
  assert.equal(sent, 0)
})

test("NET-02: endpoint/path/redirect escape is rejected without sending a credential elsewhere", async () => {
  const urls: string[] = []
  const gateway = new ModelGateway({ keyFor: async () => "public-fixture", fetch: async (input, init) => {
    urls.push(String(input)); assert.equal(init?.redirect, "manual")
    return new Response(null, { status: 307, headers: { Location: "https://unrelated.test/steal" } })
  } })
  gateway.replace(row); const lease = gateway.begin(row.id, "TEXT")
  for (const url of ["https://other.test/v1", "https://model.test/outside", "https://user:pass@model.test/v1/chat", "http://model.test/v1", "https://model.test/v1/../other", "https://model.test/v1/models?api_key=old-key", "https://model.test/v1/models?AccessToken=secret", "https://model.test/v1/models?%6bey=secret"]) {
    await assert.rejects(gateway.fetch(lease, url), blocked("ENDPOINT_NOT_AUTHORIZED"))
  }
  assert.equal(urls.length, 0)
  await assert.rejects(gateway.fetch(lease, "https://model.test/v1/chat/completions"), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.deepEqual(urls, ["https://model.test/v1/chat/completions"])
})

test("NET-01: a response or delayed stream chunk after revocation cannot be consumed", async () => {
  const delivery = deferred<Response>()
  const gateway = new ModelGateway({ keyFor: async () => "fixture", fetch: () => delivery.promise })
  gateway.replace(row); const lease = gateway.begin(row.id, "TEXT")
  const pending = gateway.fetch(lease, "https://model.test/v1/chat/completions")
  await new Promise(resolve => setImmediate(resolve)); gateway.remove(row.id)
  delivery.resolve(new Response("late result"))
  await assert.rejects(pending, blocked("AUTHORIZATION_REVOKED"))

  let source!: ReadableStreamDefaultController<Uint8Array>
  const streaming = new ModelGateway({ keyFor: async () => "fixture", fetch: async () => new Response(new ReadableStream({ start(c) { source = c } })) })
  streaming.replace(row); const current = streaming.begin(row.id, "TEXT")
  const response = await streaming.fetch(current, "https://model.test/v1/chat/completions")
  const reader = response.body!.getReader(); const chunk = reader.read()
  const outcome = chunk.then(value => ({ value }), error => ({ error }))
  streaming.remove(row.id)
  const immediate = await Promise.race([outcome, new Promise<null>(resolve => setTimeout(() => resolve(null), 80))])
  if (!immediate) source.close()
  await outcome
  assert.ok(immediate && "error" in immediate && blocked("AUTHORIZATION_REVOKED")(immediate.error), "revoked reader must settle without server activity")
})

test("NET-01: revocation actively ends a stalled response reader without waiting for the server", async () => {
  let cancelled = false
  let source!: ReadableStreamDefaultController<Uint8Array>
  const gateway = new ModelGateway({ keyFor: async () => "fixture", fetch: async () => new Response(new ReadableStream({ start(c) { source = c }, cancel() { cancelled = true } })) })
  gateway.replace(row); const lease = gateway.begin(row.id, "TEXT")
  const response = await gateway.fetch(lease, "https://model.test/v1/chat/completions")
  const result = response.body!.getReader().read().then(value => ({ value }), error => ({ error }))
  gateway.remove(row.id)
  const immediate = await Promise.race([result, new Promise<null>(resolve => setTimeout(() => resolve(null), 80))])
  if (!immediate) source.close()
  await result
  assert.ok(immediate && "error" in immediate && blocked("AUTHORIZATION_REVOKED")(immediate.error), "revoked stream is hanging")
  assert.equal(cancelled, true)
})

test("NET-01: revocation discards a previously prefetched response chunk", async () => {
  const gateway = new ModelGateway({ keyFor: async () => "fixture", fetch: async () => new Response("prefetched") })
  gateway.replace(row); const lease = gateway.begin(row.id, "TEXT")
  const response = await gateway.fetch(lease, "https://model.test/v1/chat/completions")
  await new Promise(resolve => setImmediate(resolve))
  gateway.remove(row.id)
  await assert.rejects(response.body!.getReader().read(), blocked("AUTHORIZATION_REVOKED"))
})

test("NET-01: abort, finish, error and consumer cancellation release the underlying stream lock", async () => {
  for (const ending of ["remove", "finish", "cancel", "error"] as const) {
    let source!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(c) { source = c } })
    const gateway = new ModelGateway({ keyFor: async () => "fixture", fetch: async () => new Response(body) })
    gateway.replace(row); const lease = gateway.begin(row.id, "TEXT")
    const response = await gateway.fetch(lease, "https://model.test/v1/chat/completions")
    if (ending === "cancel") await response.body!.cancel()
    else {
      const result = response.body!.getReader().read()
      const assertion = assert.rejects(result)
      if (ending === "error") source.error(new Error("fixture stream failure"))
      else if (ending === "finish") gateway.finish(lease)
      else gateway.remove(row.id)
      await assertion
    }
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(body.locked, false, ending)
  }
})

test("CLM-U01–U04: allowHttp accepts any http host and still rejects credentials, fragments and non-http schemes", () => {
  for (const value of ["http://192.0.2.10:11434/v1", "http://gpu-box.test:11434/v1", "http://203.0.113.30/v1", "http://[::1]:11434/v1", "https://llm.test/v1"]) assert.equal(validateModelEndpoint(value, { allowHttp: true }).href, new URL(value).href)
  for (const value of ["http://192.0.2.10:11434/v1", "http://gpu-box.test:11434/v1", "http://203.0.113.30/v1"]) assert.throws(() => validateModelEndpoint(value), blocked("ENDPOINT_NOT_AUTHORIZED"))
  for (const value of ["http://localhost:11434/v1", "http://127.0.0.1:11434/v1", "http://[::1]:11434/v1"]) assert.equal(validateModelEndpoint(value).protocol, "http:")
  for (const value of ["ftp://host/v1", "http://user:pw@host/v1", "http://host/v1#frag", "http://host/v1?api_key=x", "http://host/v1?AccessToken=x", "http://host/v1?%6bey=x", "not a url"]) assert.throws(() => validateModelEndpoint(value, { allowHttp: true }), blocked("ENDPOINT_NOT_AUTHORIZED"))
})

test("CLM-U05: only a custom text model is in the relaxed scope", () => {
  assert.equal(isCustomTextModel({ provider: "custom", kind: "TEXT" }), true)
  for (const model of [{ provider: "custom", kind: "IMAGE" as const }, { provider: "deepseek", kind: "TEXT" as const }, { provider: "openai", kind: "TEXT" as const }, { provider: "", kind: "TEXT" as const }]) assert.equal(isCustomTextModel(model), false)
})

test("CLM-U06–U10: a custom text model may use any http endpoint while presets, image models and foreign requests stay blocked", async () => {
  const urls: string[] = []
  const gateway = new ModelGateway({ keyFor: async () => "fixture", fetch: async input => { urls.push(String(input)); return new Response("ok") } })
  const custom = { id: "custom-text", authRevision: 1, endpoint: "http://192.0.2.10:11434/v1", kind: "TEXT" as const, enabled: true, provider: "custom" }
  gateway.replace(custom)
  assert.equal(await (await gateway.fetch(gateway.begin(custom.id, "TEXT"), custom.endpoint + "/chat/completions")).text(), "ok")
  assert.deepEqual(urls, [custom.endpoint + "/chat/completions"])
  const lease = gateway.begin(custom.id, "TEXT")
  for (const url of ["https://192.0.2.10:11434/v1/chat/completions", "http://other.test/v1/x", "http://192.0.2.10:11434/outside"]) await assert.rejects(gateway.fetch(lease, url), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.equal(urls.length, 1)
  for (const model of [{ ...custom, id: "custom-image", kind: "IMAGE" as const }, { ...custom, id: "preset-text", provider: "deepseek" }]) assert.throws(() => gateway.replace(model), blocked("ENDPOINT_NOT_AUTHORIZED"))
})

test("CLM-U11/U13/U14: a keyless custom text model sends no credential; presets and image models still require one", async () => {
  const seen: Headers[] = []
  const gateway = new ModelGateway({ keyFor: async () => "", fetch: async (_url, init) => { seen.push(new Headers(init?.headers)); return new Response("ok") } })
  const custom = { id: "custom-text", authRevision: 1, endpoint: "http://192.0.2.10:11434/v1", kind: "TEXT" as const, enabled: true, provider: "custom" }
  gateway.replace(custom)
  assert.equal(await (await gateway.fetch(gateway.begin(custom.id, "TEXT"), custom.endpoint + "/chat/completions", { headers: { authorization: "renderer-must-not-choose", "x-api-key": "renderer", cookie: "a=b" } })).text(), "ok")
  for (const name of ["authorization", "x-api-key", "x-goog-api-key", "cookie"]) assert.equal(seen[0].get(name), null, name)
  gateway.replace({ ...custom, id: "custom-anthropic", protocol: "anthropic" })
  await gateway.fetch(gateway.begin("custom-anthropic", "TEXT"), custom.endpoint + "/v1/messages")
  assert.equal(seen[1].get("x-api-key"), null); assert.equal(seen[1].get("authorization"), null); assert.equal(seen[1].get("anthropic-version"), "2023-06-01")
  for (const model of [{ ...custom, id: "preset", provider: "deepseek", endpoint: "https://api.deepseek.com" }, { ...custom, id: "image", kind: "IMAGE" as const, endpoint: "https://image.test/v1" }]) {
    gateway.replace(model)
    await assert.rejects(gateway.fetch(gateway.begin(model.id, model.kind), model.endpoint + "/chat/completions"), blocked("MODEL_KEY_MISSING"))
  }
  assert.equal(seen.length, 2)
})

test("CLM-U12: a keyed custom text model keeps its own credential per protocol", async () => {
  const seen: Headers[] = []
  const gateway = new ModelGateway({ keyFor: async () => "fixture-key", fetch: async (_url, init) => { seen.push(new Headers(init?.headers)); return new Response("ok") } })
  const custom = { id: "custom-text", authRevision: 1, endpoint: "https://llm.test/v1", kind: "TEXT" as const, enabled: true, provider: "custom" }
  gateway.replace(custom); await gateway.fetch(gateway.begin(custom.id, "TEXT"), custom.endpoint + "/chat/completions")
  assert.equal(seen[0].get("authorization"), "Bearer fixture-key")
  gateway.replace({ ...custom, id: "custom-anthropic", protocol: "anthropic" }); await gateway.fetch(gateway.begin("custom-anthropic", "TEXT"), custom.endpoint + "/messages")
  assert.equal(seen[1].get("x-api-key"), "fixture-key"); assert.equal(seen[1].get("authorization"), null)
})

test("CLM-U15–U17: revocation and redirect boundaries do not relax for a keyless custom text model", async () => {
  const urls: string[] = []
  let redirect: { status: number; location?: string } | undefined
  const gateway = new ModelGateway({ keyFor: async () => "", fetch: async input => { urls.push(String(input)); if (redirect) return new Response(null, { status: redirect.status, headers: redirect.location ? { location: redirect.location } : {} }); return new Response("ok") } })
  const custom = { id: "custom-text", authRevision: 1, endpoint: "http://192.0.2.10:11434/v1", kind: "TEXT" as const, enabled: true, provider: "custom" }
  gateway.replace(custom)
  const revoked = gateway.begin(custom.id, "TEXT"); gateway.replace({ ...custom, authRevision: 2 })
  await assert.rejects(gateway.fetch(revoked, custom.endpoint + "/chat/completions"), blocked("AUTHORIZATION_REVOKED"))
  redirect = { status: 307, location: "http://other.test/steal" }
  await assert.rejects(gateway.fetch(gateway.begin(custom.id, "TEXT"), custom.endpoint + "/chat/completions"), blocked("ENDPOINT_NOT_AUTHORIZED"))
  redirect = { status: 307 }
  await assert.rejects(gateway.fetch(gateway.begin(custom.id, "TEXT"), custom.endpoint + "/chat/completions"), blocked("MODEL_REDIRECT_REJECTED"))
  redirect = { status: 302, location: custom.endpoint + "/chat/completions" }
  await assert.rejects(gateway.fetch(gateway.begin(custom.id, "TEXT"), custom.endpoint + "/chat/completions"), blocked("MODEL_REDIRECT_REJECTED"))
  assert.deepEqual(urls, [custom.endpoint + "/chat/completions", custom.endpoint + "/chat/completions", custom.endpoint + "/chat/completions"])
})
