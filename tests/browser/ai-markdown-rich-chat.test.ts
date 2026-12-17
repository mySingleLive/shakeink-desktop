/**
 * docs/647 测试用例 §3（TC-C-01、TC-C-02、TC-C-03、TC-C-04、TC-C-05、TC-C-06）：
 * 真实 ChatPanel 里的对话图表卡片；TC-C-02 / TC-C-04 经真实发送与可控 SSE 流式驱动。
 * 真实 ChatPanel / 复制按钮 / TextContextMenuHost / DesktopCommandController 与真实 tailwind 样式；
 * 仅 HTTP 响应与合成数据受控。无监听服务、无模型、无 Key。浏览器模拟证据；Electron 真机见 TC-E-01。
 */
import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { readFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"

const test = Object.assign((name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 180_000 }, run), { before: nodeTest.before, after: nodeTest.after })

const cssPath = resolve("src/app/globals.css")
const stylesheet = (async () => (await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css + "\n" + await readFile("src/app/desktop.css", "utf8"))()
const bundle = (async () => build({
  stdin: { loader: "tsx", sourcefile: "ai-markdown-rich-chat-fixture.tsx", resolveDir: process.cwd(), contents: await readFile("tests/browser/ai-markdown-rich-chat-fixture.tsx", "utf8") },
  bundle: true, platform: "browser", format: "esm", outfile: "ai-markdown-rich-chat-fixture.js", external: ["/brand/*"],
  loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" }, define: { "process.env.NODE_ENV": '"development"', process: '{"env":{"NODE_ENV":"development"}}' }, minify: true, write: false, tsconfig: "tsconfig.json",
}).then(result => ({ script: result.outputFiles!.find(file => file.path.endsWith(".js"))!.text, css: result.outputFiles!.find(file => file.path.endsWith(".css"))?.text ?? "" })))()

const now = new Date("2026-12-17T10:00:00.000Z").toISOString()
const MODEL_ID = "11111111-1111-4111-8111-111111111111"
const FLOW = "flowchart LR\n  A[开始] --> B[结束]"
const DOC = ["## 标题", "", "**加粗** 与 @[角色/甲]", "", "```mermaid", FLOW, "```", ""].join("\n")
const assistant = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: "ASSISTANT", content: DOC, createdAt: now, toolCalls: null, parts: null, ...extra })
const conversation = (id: string, messages: unknown[], modelId: string | null = null) => ({ conversation: { id, novelId: null, modelId, title: "合成会话" }, messages })

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, timeout: 60_000 }) })
test.after(async () => { await browser?.close() })

async function frames(page: Page) { await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))) }

/** 真实发送：输入草稿后按 Enter（桌面快捷键由 DesktopCommandController 派发 ai.send），等待 /api/chat 受理返回受控 SSE。 */
async function startControlledStream(page: Page, prompt: string) {
  await page.waitForFunction(() => (window as any).f.modelsLoaded())
  await page.getByTestId("composer-editor").click()
  await page.keyboard.type(prompt)
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => !!((window as any).f.streamIds() && (window as any).f.streamOpen()), undefined, { timeout: 30_000 })
  const ids = await page.evaluate(() => (window as any).f.streamIds()) as { conversationId: string; turnId: string; attemptId: string; userId: string; assistantId: string }
  const push = async (event: Record<string, unknown>) => assert.equal(await page.evaluate(e => (window as any).f.push(e), event), true, "受控 SSE 应接收事件")
  return { ids, push }
}

async function open(id: string, body: unknown, run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } })
  const page = await context.newPage()
  const errors: string[] = []
  page.setDefaultTimeout(30_000)
  page.on("pageerror", error => errors.push(error.message))
  try {
    await page.route("**/*", async route => {
      const url = new URL(route.request().url())
      if (route.request().isNavigationRequest()) { await route.fulfill({ contentType: "text/html", body: "<div id='app'></div>" }); return }
      const asset = resolve("public", "." + decodeURIComponent(url.pathname)), root = resolve("public")
      if (asset.startsWith(root + sep)) {
        try { const file = await readFile(asset); await route.fulfill({ body: file, contentType: asset.endsWith(".png") ? "image/png" : asset.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream" }); return } catch { /* 缺失资源保持失败请求 */ }
      }
      await route.abort()
    })
    await page.addInitScript(() => { (globalThis as { __name?: unknown }).__name = (fn: unknown) => fn })
    await page.goto("http://127.0.0.1:1/ai-markdown-rich-chat")
    const fixtureBundle = await bundle
    await page.addStyleTag({ content: await stylesheet })
    if (fixtureBundle.css) await page.addStyleTag({ content: fixtureBundle.css })
    await page.addScriptTag({ content: fixtureBundle.script, type: "module" })
    await page.waitForFunction(() => typeof (window as any).mountChatDiagram === "function")
    await page.evaluate(() => { (window as any).f = (window as any).mountChatDiagram() })
    await page.waitForFunction(() => (window as any).f.state().recoveryStatus === "ready")
    await page.evaluate(([cid, payload]) => { const f = (window as any).f; f.response(cid, payload); f.request(cid) }, [id, body] as const)
    await page.waitForFunction(cid => (window as any).f.state().conversationId === cid, id)
    await frames(page)
    await run(page)
    assert.deepEqual(await page.evaluate(() => (window as any).f.unexpected), [], "只允许使用已声明的本地夹具接口")
    assert.deepEqual(errors, [], "完整生产组件不得抛错")
  } finally {
    await page.evaluate(() => (window as any).f?.unmount()).catch(() => {})
    await context.close()
  }
}

test("TC-C-01: 历史普通分支消息：顶层 mermaid 渲染为卡片；html 块仍按 Markdown 渲染；图表块不走 linkifyHtml", () => open("c1", conversation("c1", [
  { id: "m-user", role: "USER", content: "合成用户消息", createdAt: now },
  assistant("m-ai"),
]), async page => {
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas svg"))
  assert.equal(await page.locator(".chat-diagram-canvas").getAttribute("aria-label"), "流程图")
  assert.equal(await page.locator(".markdown-body.chat-message h2").first().innerText(), "标题")
  assert.equal(await page.locator(".markdown-body.chat-message strong").first().innerText(), "加粗")
  assert.equal(await page.locator(".chat-diagram .entity-ref").count(), 0, "图表块不做实体芯片")
  assert.equal(await page.locator(".chat-diagram .cm-md-diagram-edit").count(), 0, "只读卡片无编辑按钮")
}))

test("TC-C-03: 加载态 ordered（parts）消息：settled 直接出图", () => open("c3", conversation("c3", [
  { id: "m-user", role: "USER", content: "合成用户消息", createdAt: now },
  assistant("m-ai", { parts: [{ id: "p1", seq: 1, type: "text", text: DOC }] }),
]), async page => {
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas svg"))
  assert.equal(await page.locator(".chat-diagram-error").count(), 0)
  assert.equal(await page.evaluate(() => (window as any).f.renders()), 1)
}))


test("TC-C-02: 可控 SSE 流式（ordered 分支）：未闭合 mermaid 只显示源码且无错误，定稿后绘制 SVG", () => open("c2", conversation("c2", [
  { id: "m-user", role: "USER", content: "合成用户消息", createdAt: now },
], MODEL_ID), async page => {
  const { ids, push } = await startControlledStream(page, "画一张流程图")
  await push({ type: "start", messageId: ids.assistantId, turnId: ids.turnId })
  await push({ type: "text-start", id: "text-1" })
  await push({ type: "text-delta", id: "text-1", delta: "```mermaid\nflowchart LR\n  A[甲] --> B[" })
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas .chat-diagram-src"))
  const readCanvas = () => page.evaluate(() => {
    const card = document.querySelector(".chat-diagram-card") as HTMLElement | null
    const canvas = document.querySelector(".chat-diagram-canvas") as HTMLElement | null
    const src = canvas?.querySelector(".chat-diagram-src") as HTMLElement | null
    const s = (window as any).f.state()
    return {
      isGenerating: s.isGenerating,
      isSrc: !!card?.classList.contains("is-src"),
      srcText: src?.textContent ?? null,
      svgs: document.querySelectorAll(".chat-diagram-canvas svg").length,
      errors: document.querySelectorAll(".chat-diagram-error").length,
      buttons: document.querySelectorAll(".chat-diagram-btn").length,
      role: canvas?.getAttribute("role") ?? null,
    }
  })
  const streaming = await readCanvas()
  assert.equal(streaming.isGenerating, true, "消息仍在流式生成")
  assert.equal(streaming.isSrc, true, "流式期间卡片为 is-src")
  assert.ok(streaming.srcText?.includes("A[甲] --> B"), "画布内先显示源码")
  assert.equal(streaming.svgs, 0, "流式期间不出现 SVG")
  assert.equal(streaming.errors, 0, "流式期间不显示错误")
  assert.equal(streaming.buttons, 0, "流式源码态无查看源码按钮")
  assert.equal(streaming.role, null, "流式源码态无 role=img")
  // 等待 > 400ms 静默窗口：未闭合源码即使绘制失败也不得出现错误提示或 SVG
  await page.waitForTimeout(600)
  const quiet = await readCanvas()
  assert.equal(quiet.isGenerating, true)
  assert.equal(quiet.isSrc, true)
  assert.ok(quiet.srcText?.includes("A[甲] --> B"))
  assert.equal(quiet.svgs, 0)
  assert.equal(quiet.errors, 0)
  assert.equal(quiet.buttons, 0)
  assert.equal(quiet.role, null)
  // 补齐闭合围栏与结尾文字，随后 text-end / finish：定稿后绘制为 SVG 且无错误
  await push({ type: "text-delta", id: "text-1", delta: "乙]\n```\n\n说明结束。" })
  await push({ type: "text-end", id: "text-1" })
  await push({ type: "finish", finishReason: "stop" })
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas svg"))
  await page.waitForFunction(() => !(window as any).f.state().isGenerating)
  const done = await page.evaluate(() => {
    const card = document.querySelector(".chat-diagram-card") as HTMLElement | null
    const canvas = document.querySelector(".chat-diagram-canvas") as HTMLElement | null
    const body = document.querySelector(".markdown-body.chat-message") as HTMLElement | null
    return {
      svgs: document.querySelectorAll(".chat-diagram-canvas svg").length,
      errors: document.querySelectorAll(".chat-diagram-error").length,
      isSrc: !!card?.classList.contains("is-src"),
      role: canvas?.getAttribute("role") ?? null,
      label: canvas?.getAttribute("aria-label") ?? null,
      carets: document.querySelectorAll(".chat-caret").length,
      text: body?.textContent ?? "",
    }
  })
  assert.equal(done.svgs, 1, "定稿后绘制 SVG")
  assert.equal(done.errors, 0, "合法源码不出现错误提示")
  assert.equal(done.isSrc, false, "绘制后卡片不再显示源码")
  assert.equal(done.role, "img", "绘制后画布带 role=img")
  assert.equal(done.label, "流程图")
  assert.equal(done.carets, 0, "流式结束后无光标")
  assert.ok(done.text.includes("说明结束。"), "结尾文字已渲染")
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "", "发送后草稿已清空")
}))

test("TC-C-04: 流式光标只作用于最后一块（图表），卡片不被光标破坏", () => open("c4", conversation("c4", [
  { id: "m-user", role: "USER", content: "合成用户消息", createdAt: now },
], MODEL_ID), async page => {
  const { ids, push } = await startControlledStream(page, "来一张图")
  await push({ type: "start", messageId: ids.assistantId, turnId: ids.turnId })
  await push({ type: "text-start", id: "text-1" })
  await push({ type: "text-delta", id: "text-1", delta: "图表前的一段说明。\n\n```mermaid\nflowchart LR\n  A[甲] --> B[" })
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas .chat-diagram-src"))
  const read = () => page.evaluate(() => {
    const body = document.querySelector(".markdown-body.chat-message") as HTMLElement | null
    const carets = [...document.querySelectorAll(".chat-caret")] as HTMLElement[]
    const diagrams = [...document.querySelectorAll(".chat-diagram")] as HTMLElement[]
    const card = document.querySelector(".chat-diagram-card") as HTMLElement | null
    const canvas = document.querySelector(".chat-diagram-canvas") as HTMLElement | null
    const last = body?.lastElementChild ?? null
    const caret = carets[0] ?? null
    return {
      count: carets.length,
      caretText: caret?.textContent ?? null,
      caretInDiagram: !!caret && !!caret.closest(".chat-diagram"),
      caretInText: !!caret && !!caret.closest("div[data-text-preview]:not(.chat-diagram)"),
      caretIsLastChild: !!caret && caret.parentElement === last && caret.previousElementSibling?.classList.contains("chat-diagram-card") === true,
      diagramIsLast: diagrams.length === 1 && diagrams[0] === last,
      cardSrc: !!card?.classList.contains("is-src"),
      buttons: document.querySelectorAll(".chat-diagram-btn").length,
      svgs: document.querySelectorAll(".chat-diagram-canvas svg").length,
      errors: document.querySelectorAll(".chat-diagram-error").length,
      srcInCanvas: !!canvas?.querySelector(".chat-diagram-src"),
      role: canvas?.getAttribute("role") ?? null,
      streaming: (window as any).f.state().isGenerating,
    }
  })
  // 流式未闭合阶段：最后一块是图表源码；等待 > 400ms 仍稳定为源码态
  await page.waitForTimeout(550)
  const srcPhase = await read()
  assert.equal(srcPhase.streaming, true, "仍处于流式态")
  assert.equal(srcPhase.count, 1, "光标只出现一次")
  assert.equal(srcPhase.caretText, "▍")
  assert.equal(srcPhase.caretInDiagram, true, "光标属于最后一块图表")
  assert.equal(srcPhase.caretInText, false, "前面的文字块不得有光标")
  assert.equal(srcPhase.caretIsLastChild, true, "光标紧随最后一块卡片")
  assert.equal(srcPhase.diagramIsLast, true, "图表为最后一块")
  assert.equal(srcPhase.cardSrc, true, "流式源码态卡片带 is-src")
  assert.equal(srcPhase.buttons, 0, "流式源码态无查看源码按钮")
  assert.equal(srcPhase.srcInCanvas, true, "画布内显示源码")
  assert.equal(srcPhase.svgs, 0)
  assert.equal(srcPhase.errors, 0)
  assert.equal(srcPhase.role, null)
  // 补齐闭合围栏：静默 400ms 后在流式态绘制 SVG，光标仍在最后一块且卡片按钮状态随之切换
  await push({ type: "text-delta", id: "text-1", delta: "乙]\n```" })
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas svg"))
  const drawn = await read()
  assert.equal(drawn.streaming, true, "绘制完成时仍处于流式态")
  assert.equal(drawn.count, 1, "绘制后光标仍只出现一次")
  assert.equal(drawn.caretInDiagram, true, "绘制后光标仍属于最后一块图表")
  assert.equal(drawn.caretInText, false)
  assert.equal(drawn.caretIsLastChild, true)
  assert.equal(drawn.diagramIsLast, true)
  assert.equal(drawn.cardSrc, false, "绘制后卡片不再是 is-src")
  assert.equal(drawn.buttons, 1, "有图后出现「查看源码」按钮")
  assert.equal(drawn.svgs, 1)
  assert.equal(drawn.errors, 0)
  assert.equal(drawn.role, "img")
  assert.equal(await page.locator(".chat-diagram-btn").innerText(), "查看源码")
  // 结束流：完成态不再显示光标，图表保持 SVG
  await push({ type: "text-end", id: "text-1" })
  await push({ type: "finish", finishReason: "stop" })
  await page.waitForFunction(() => !(window as any).f.state().isGenerating)
  await page.waitForFunction(() => document.querySelectorAll(".chat-caret").length === 0)
  const final = await read()
  assert.equal(final.count, 0)
  assert.equal(final.svgs, 1)
  assert.equal(final.errors, 0)
}))

test("TC-C-05: 复制与选区：卡片带 data-text-preview；「复制回复」复制原始 Markdown（含围栏）", () => open("c5", conversation("c5", [
  { id: "m-user", role: "USER", content: "合成用户消息", createdAt: now },
  assistant("m-ai"),
]), async page => {
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas svg"))
  assert.equal(await page.locator(".chat-diagram[data-text-preview]").count(), 1)
  await page.locator("[data-mid=\"m-ai\"]").hover()
  await page.locator('button[title="复制回复"]').click()
  const copied = await page.evaluate(() => (window as any).f.clipboard())
  assert.equal(copied, DOC, "复制的是原始 Markdown")
  assert.ok(copied.includes("```mermaid"), "含围栏")
}))

test("TC-C-06: 按钮重叠：首块为图表时「复制回复」与「查看源码」都可见且各自可点", () => open("c6", conversation("c6", [
  { id: "m-user", role: "USER", content: "合成用户消息", createdAt: now },
  assistant("m-ai", { content: ["```mermaid", FLOW, "```", ""].join("\n") }),
]), async page => {
  await page.waitForFunction(() => !!document.querySelector(".chat-diagram-canvas svg"))
  await page.locator("[data-mid=\"m-ai\"]").hover()
  await page.locator(".chat-diagram-card").hover()
  await frames(page)
  const hit = await page.evaluate(() => {
    const copy = document.querySelector('button[title="复制回复"]') as HTMLElement | null, src = document.querySelector(".chat-diagram-btn") as HTMLElement | null
    if (!copy || !src) return { copy: !!copy, src: !!src, copyHit: false, srcHit: false, srcOpacity: "0" }
    const at = (el: HTMLElement) => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && (top === el || el.contains(top)) }
    return { copy: true, src: true, copyHit: at(copy), srcHit: at(src), srcOpacity: getComputedStyle(src).opacity }
  })
  assert.equal(hit.copy, true); assert.equal(hit.src, true)
  assert.equal(hit.copyHit, true, "复制回复可点"); assert.equal(hit.srcHit, true, "查看源码可点")
  assert.notEqual(hit.srcOpacity, "0", "卡片按钮 hover 可见")
}))

test("TC-C-07: 两个 AssistantMarkdown 调用点都传 streaming（源码守卫）", async () => {
  const source = await readFile("src/components/layout/ChatPanel.tsx", "utf8")
  const calls = source.match(/<AssistantMarkdown[^>]*>/g) ?? []
  assert.equal(calls.length, 2, "普通分支与 ordered 分支各一处")
  for (const call of calls) assert.match(call, /streaming=\{streaming\}/, call)
})
