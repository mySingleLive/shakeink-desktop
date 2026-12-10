import assert from "node:assert/strict"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { staticUiResponse } from "../../desktop/main/static-ui"

async function exportDirectory(files: Record<string, string> = {}) {
  const directory = await mkdtemp(join(tmpdir(), "static-ui-"))
  for (const [name, content] of Object.entries(files)) await writeFile(join(directory, name), content)
  return directory
}

test("S-01 主文档缺失返回 404 中文说明页", async () => {
  const directory = await exportDirectory()
  const response = await staticUiResponse(new Request("shakeink://app/"), directory)
  assert.equal(response.status, 404)
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8")
  assert.equal(response.headers.get("x-content-type-options"), "nosniff")
  const body = await response.text()
  assert.match(body, /工作台页面未能读取/)
  assert.equal(body.includes("<script"), false)
})

test("S-02 不存在的 .html 仍是空 404", async () => {
  const directory = await exportDirectory()
  const response = await staticUiResponse(new Request("shakeink://app/login.html"), directory)
  assert.equal(response.status, 404)
  assert.equal(await response.text(), "")
})

test("S-03 资源缺失仍是空 404", async () => {
  const directory = await exportDirectory()
  for (const path of ["/_next/static/x.js", "/_next/static/x.css", "/logo.png"]) {
    const response = await staticUiResponse(new Request("shakeink://app" + path), directory)
    assert.equal(response.status, 404, path)
    assert.equal(await response.text(), "", path)
  }
})

test("S-04 越界与反斜杠路径仍是 403", async () => {
  const directory = await exportDirectory({ "index.html": "<html>ok</html>" })
  // %2e%2e 会被 URL 规范化折叠；用 %2f 保留「解码后含 ..」的原始形态，并覆盖反斜杠分支
  for (const path of ["/a/..%2f..%2fetc/passwd", "/a%5Cb"]) {
    const response = await staticUiResponse(new Request("shakeink://app" + path), directory)
    assert.equal(response.status, 403, path)
  }
})

test("S-05 非 GET/HEAD 仍是 403", async () => {
  const directory = await exportDirectory({ "index.html": "<html>ok</html>" })
  const response = await staticUiResponse(new Request("shakeink://app/", { method: "POST" }), directory)
  assert.equal(response.status, 403)
})

test("S-06 正常文档内容与响应头不变", async () => {
  const directory = await exportDirectory({ "index.html": "<html>workbench</html>" })
  const response = await staticUiResponse(new Request("shakeink://app/"), directory)
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "<html>workbench</html>")
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8")
  assert.match(response.headers.get("content-security-policy") ?? "", /script-src 'self' 'unsafe-inline'/)
})
