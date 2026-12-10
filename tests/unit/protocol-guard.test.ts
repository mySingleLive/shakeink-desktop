import assert from "node:assert/strict"
import { test } from "node:test"

import { documentFailurePage, guardProtocolHandler, isDocumentRequest, pathShapeOf } from "../../desktop/main/protocol-guard"

const DOC = "shakeink://app/"
const IMAGE = "shakeink://app/api/novels/n1/scenes/s1/images/00000000-0000-4000-8000-000000000000/asset?x=1#y"

test("G-01 正常响应原样返回且不记录错误", async () => {
  const errors: unknown[] = []
  const guarded = guardProtocolHandler(() => new Response("ok", { status: 200 }), error => errors.push(error))
  const response = await guarded(new Request(DOC))
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "ok")
  assert.deepEqual(errors, [])
})

test("G-02 文档请求异常返回 500 中文说明页", async () => {
  const guarded = guardProtocolHandler(() => { throw new Error("boom") }, () => {})
  const response = await guarded(new Request(DOC))
  assert.equal(response.status, 500)
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8")
  assert.equal(response.headers.get("x-content-type-options"), "nosniff")
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'none'/)
  const body = await response.text()
  assert.match(body, /工作台页面未能读取/)
  assert.equal(body.includes("<script"), false)
})

test("G-03 非文档请求异常返回空 500", async () => {
  const guarded = guardProtocolHandler(() => { throw new Error("boom") }, () => {})
  const response = await guarded(new Request("shakeink://app/_next/static/x.js"))
  assert.equal(response.status, 500)
  assert.equal(await response.text(), "")
})

test("G-04 rejected Promise 与同步抛出等价", async () => {
  const guarded = guardProtocolHandler(async () => { throw new Error("boom") }, () => {})
  const response = await guarded(new Request(DOC))
  assert.equal(response.status, 500)
  assert.match(await response.text(), /工作台页面未能读取/)
})

test("G-05 处理器返回非 Response 时返回 500 且不抛出", async () => {
  const guarded = guardProtocolHandler(() => "not-a-response" as unknown as Response, () => {})
  const response = await guarded(new Request(DOC))
  assert.equal(response.status, 500)
})

test("G-06 onError 自身抛出不影响兜底响应", async () => {
  const guarded = guardProtocolHandler(() => { throw new Error("boom") }, () => { throw new Error("record failed") })
  const response = await guarded(new Request(DOC))
  assert.equal(response.status, 500)
  assert.match(await response.text(), /工作台页面未能读取/)
})

test("G-07 onError 只收到路径形状分类，不含原始 URL", async () => {
  const seen: { error: unknown; shape: string }[] = []
  const guarded = guardProtocolHandler(() => { throw new Error("boom") }, (error, shape) => seen.push({ error, shape }))
  await guarded(new Request(IMAGE))
  assert.equal(seen.length, 1)
  assert.equal(seen[0]?.shape, "image")
  assert.equal(JSON.stringify(seen).includes("n1"), false)
  assert.equal(JSON.stringify(seen).includes("s1"), false)
  assert.equal(JSON.stringify(seen).includes("00000000-0000-4000-8000-000000000000"), false)
  assert.equal(JSON.stringify(seen).includes("x=1"), false)
})

test("G-08 isDocumentRequest 与 pathShapeOf 分类", () => {
  assert.equal(isDocumentRequest(new URL(DOC)), true)
  assert.equal(isDocumentRequest(new URL("shakeink://app/index.html")), false)
  assert.equal(isDocumentRequest(new URL("shakeink://app/login.html")), false)
  assert.equal(isDocumentRequest(new URL("shakeink://app/_next/static/x.js")), false)
  assert.equal(pathShapeOf(new URL(DOC)), "doc")
  assert.equal(pathShapeOf(new URL("shakeink://asset/global/00000000-0000-4000-8000-000000000000")), "asset")
  assert.equal(pathShapeOf(new URL("shakeink://app/reader-fonts/abc")), "font")
  assert.equal(pathShapeOf(new URL(IMAGE)), "image")
  assert.equal(pathShapeOf(new URL("shakeink://app/_next/static/x.js")), "other")
})

test("G-09 documentFailurePage 状态码可指定且正文无脚本", async () => {
  const response = documentFailurePage(404)
  assert.equal(response.status, 404)
  const body = await response.text()
  assert.equal(body.includes("<script"), false)
  assert.match(body, /工作台页面未能读取/)
})
