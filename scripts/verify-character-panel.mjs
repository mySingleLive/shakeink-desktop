// Local macOS Electron, temporary work and isolated application state.
// The image tests edit an isolated draft only. No chat or model is invoked.
import { _electron as electron } from "playwright"
import { expect } from "@playwright/test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtemp, mkdir, readFile, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const tmp = await realpath(await mkdtemp(join(tmpdir(), "shakeink-character-ui-")))
const markdown = process.argv.includes("--markdown")
const importLabels = process.argv.includes("--import-labels")
const inlineSource = "**甲。**乙<br>**她细心。**听<BR /><strong>归来</strong>。"
const portraitHover = process.argv.includes("--portrait-hover")
const chatImageImport = process.argv.includes("--chat-image-import")
const imagePaste = process.argv.includes("--image-paste")
const imagePreview = imagePaste || process.argv.includes("--image-preview")
const evidence = importLabels || process.argv.includes("--temporary-evidence") ? join(tmp, "evidence")
  : markdown ? resolve("docs/682-character-markdown-evidence")
  : chatImageImport ? resolve("docs/684-chat-image-import-evidence")
  : imagePaste ? resolve("docs/681-preview-paste-evidence")
  : imagePreview ? resolve("docs/680-image-preview-evidence")
  : resolve(portraitHover ? "docs/679-portrait-hover-evidence" : "docs/667-character-panel-evidence")
await mkdir(evidence, { recursive: true })
const errors = []
let app, page
const shot = async (name) => {
  console.log(name)
  await page.waitForTimeout(250)
  await page.screenshot({ scale: "css", path: join(evidence, name + ".png") })
}
const ui = () => page.locator(".character-panel:visible")
const relation = () => ui().getByRole("tab", { name: "人物关系" })
const ready = async () => {
  const dismiss = page.getByRole("button", { name: "暂不配置", exact: true })
  const account = page.getByRole("button", { name: "账号菜单" })
  await dismiss.or(account).first().waitFor({ timeout: 60000 })
  if (await dismiss.isVisible()) await dismiss.click()
  await account.waitFor()
  assert.equal((await page.evaluate(() => window.desktop.bootstrap())).dataRoot, join(tmp, "data"))
}
const boot = async () => {
  app = await electron.launch({
    args: [resolve(".")],
    env: { ...process.env, SHAKEINK_TEST_ROOT: join(tmp, "data") },
    timeout: 60000,
  })
  page = await app.firstWindow({ timeout: 60000 })
  page.on("pageerror", (err) => errors.push(err.message))
  page.setDefaultTimeout(12000)
  await ready()
  assert.equal(page.url(), "shakeink://app/")
}
const close = async () => {
  if (!app) return
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy())).catch(() => {})
  await app.close()
  app = null
}
const open = async (name = "夏知雨") => {
  const nav = page.locator(".sidebar-navigation")
  await nav.getByRole("tab", { name: "角色", exact: true }).click()
  for (const b of await nav.locator(".nav-group-toggle[aria-expanded=false]").all()) await b.press("Enter")
  await nav.getByText(name, { exact: true }).click()
}

async function verifyImportLabels(novelId) {
  for (const [self, outgoing, incoming, summary] of [
    ["夏知雨", "徒弟", "师父", "2 位相关人物 · 1 条关系缺少名称"],
    ["程先生", "师父", "徒弟", "1 位相关人物 · 已有关系均已命名"],
  ]) {
    await boot()
    assert.equal(await page.evaluate(async () => (await window.desktop.bootstrap()).models.length), 0)
    const people = await page.evaluate(async novelId => {
      window.assistAttempts = 0
      const localFetch = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href)
        if (url.pathname.endsWith("/characters/assist") || url.pathname === "/api/chat") {
          window.assistAttempts++
          return Promise.reject(Error("浏览导入关系时不应调用模型"))
        }
        return localFetch(input, init)
      }
      const response = await fetch("/api/novels/" + novelId + "/characters")
      return (await response.json()).characters
    }, novelId)
    assert.equal(people.length, 3)
    const owner = people.find(person => person.name === self)
    assert.deepEqual(Object.values(owner.extra.importRelationshipLabels), [outgoing])
    assert.ok(owner.relationships.every(row => !("relation" in row)))
    await open(self)
    await relation().click()
    const dialog = page.getByRole("dialog", { name: "同步人物关系？" })
    if (self === "程先生") {
      await ui().locator(".crg header").getByRole("button", { name: "同步关系", exact: true }).click()
    }
    await expect(dialog.locator(".rel-sync-summary p")).toHaveText(summary)
    await expect(dialog.getByRole("button", { name: "开始同步" })).toBeDisabled()
    await dialog.getByText("暂不同步", { exact: true }).click()
    for (const name of [outgoing, incoming]) {
      await expect(ui().locator(`[data-graph-tag="${name}"]`)).toBeVisible()
    }
    await ui().getByRole("tab", { name: "关系列表" }).click()
    const list = ui().locator(".rel-list")
    await expect(list.locator(".rel-tag[data-dir=out]").filter({ hasText: outgoing })).toBeVisible()
    await expect(list.locator(".rel-tag[data-dir=in]")).toHaveText(incoming)
    await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
    assert.equal(await page.evaluate(() => window.assistAttempts), 0)
    assert.deepEqual(errors, [])
    console.log(`Electron: ${self} 发出「${outgoing}」、收到「${incoming}」，${summary}，模型请求 0`)
    await close()
  }
}

async function verifyMarkdown() {
  const check = async (scope, count = 1, short = true) => {
    const editors = scope.locator(".md-live-shell.md-live-auto > [data-live-editor][data-live-ai=setting]")
    await expect(editors).toHaveCount(count)
    await expect(editors.locator('.md-live-grid[data-view=preview] .cm-content[contenteditable=true]')).toHaveCount(count)
    await expect(scope.locator(".character-md-count")).toHaveCount(0)
    for (const editor of await editors.all()) {
      const box = await editor.boundingBox()
      const bar = await editor.locator(".md-float-tools").boundingBox()
      const { line, padding, overflow } = await editor.evaluate(el => {
        const style = getComputedStyle(el.querySelector(".cm-content"))
        const scroller = el.querySelector(".cm-scroller")
        return {
          line: parseFloat(style.lineHeight),
          padding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
          overflow: scroller.scrollHeight - scroller.clientHeight,
        }
      })
      assert.ok(overflow <= 1, `正文溢出 ${overflow}px`)
      if (short) assert.ok(box.height >= 2 * line && box.height <= 3 * line + padding + 3 && box.height < 150,
        `短字段高度 ${box.height}px，行高 ${line}px，纵向内边距 ${padding}px`)
      assert.ok(bar.x >= box.x && bar.y >= box.y &&
        bar.x + bar.width <= box.x + box.width && bar.y + bar.height <= box.y + box.height)
    }
    return editors
  }
  const section = ui().locator('[data-character-section="人物描述"]')
  const summary = ui().locator("[data-character-summary]")
  const bio = ui().locator('[data-character-markdown="角色简介"]')
  const body = bio.locator(".cm-content")
  const name = ui().getByLabel("姓名", { exact: true })
  const next = section.locator(".cm-content")
  const inline = next.locator(".cm-line").filter({ hasText: "她细心" })
  const strong = inline.locator(".cm-md-strong")
  const checkInline = async () => {
    await expect(inline.locator(".cm-md-break")).toHaveCount(2)
    await expect(inline).not.toContainText(/<\/?(?:br|strong)\b|\*\*/i)
    await expect(strong).toHaveText(["甲。", "她细心。", "归来"])
    const marks = await strong.evaluateAll(nodes => nodes.map(node => ({
      top: node.getBoundingClientRect().top,
      weight: Number(getComputedStyle(node).fontWeight),
      line: parseFloat(getComputedStyle(node).lineHeight),
    })))
    for (const [i, mark] of marks.entries()) {
      assert.ok(mark.weight >= 600, "加粗文字应使用粗体")
      if (i) assert.ok(mark.top - marks[i - 1].top >= mark.line * .8, "br 后的正文应另起一行")
    }
  }
  await expect(summary).toBeVisible()
  const original = await summary.innerText()
  await summary.click()
  const editor = await check(bio)
  const height = () => editor.evaluate(el => el.offsetHeight)
  const initial = await height()
  await body.click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText("修复一册旧书。\n".repeat(13) + "最后一册。")
  await expect(body).toContainText("最后一册。")
  await expect.poll(height).toBeGreaterThan(320)
  const expanded = await height()
  await check(bio, 1, false)
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText(original)
  await expect.poll(height).toBe(initial)
  console.log(`Electron: 简介高度 ${initial} → ${expanded} → ${await height()} px`)
  const collapseWith = async target => {
    await expect(body).toBeVisible()
    await target.click()
    await expect(summary).toBeVisible()
    await expect(body).toBeHidden()
    await expect(summary).toHaveText(original)
  }
  await collapseWith(ui().getByText("别名", { exact: true }))
  await summary.click()
  await collapseWith(name)
  await expect(name).toBeFocused()
  await checkInline()
  await summary.click()
  await collapseWith(next.locator(".cm-line").first())
  await expect(next).toBeFocused()
  await strong.nth(1).click()
  await checkInline()
  await check(ui().locator('[data-character-section="外貌与衣着"]'), 2)
  await ui().locator("nav").getByRole("button", { name: "人物描述", exact: true }).click()
  await section.locator(".cm-content .cm-line").first().click()
  const description = await check(section, 1, false)
  await expect(description.locator(".cm-content")).toBeFocused()
  await expect(description.locator(".md-float-tools")).toHaveCSS("opacity", "1")
  assert.ok(await description.evaluate(editor => {
    for (let el = editor.parentElement; el && !el.matches("[data-character-section]"); el = el.parentElement) {
      const style = getComputedStyle(el)
      if (style.outlineStyle !== "none" || style.borderTopWidth !== "0px") return false
    }
    return true
  }))
  await section.screenshot({ scale: "css", path: join(evidence, "profile.png") })
  await page.getByRole("button", { name: "账号菜单" }).click()
  await page.getByRole("menuitem", { name: "设置", exact: true }).click()
  await page.getByRole("button", { name: "外观", exact: true }).click()
  await page.getByRole("button", { name: "玄墨", exact: true }).click()
  await page.waitForFunction(() => document.documentElement.classList.contains("ink"))
  await page.keyboard.press("Escape")
  await page.locator(".desktop-settings").waitFor({ state: "hidden" })
  const grip = await page.locator(".workspace-resize-handle:visible").last().boundingBox()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x - 380, grip.y + grip.height / 2, { steps: 12 })
  await page.mouse.up()
  await section.locator(".cm-content .cm-line").first().click()
  await expect(description.locator(".cm-content")).toHaveCSS("padding-left", "44px")
  await expect(description.locator(".md-float-tools")).toHaveCSS("opacity", "1")
  await check(section, 1, false)
  await section.screenshot({ scale: "css", path: join(evidence, "profile-ink.png") })
  for (const [name, mode] of [["代码", "edit"], ["分屏", "split"], ["预览", "preview"]]) {
    await description.getByRole("button", { name, exact: true }).click()
    await expect(description.locator(".md-live-grid")).toHaveAttribute("data-view", mode)
    if (mode !== "preview") {
      const monaco = description.locator(".monaco-editor").first()
      await expect(monaco).toBeVisible()
      await expect(monaco.locator(".view-lines")).toContainText(inlineSource)
    }
    if (mode !== "edit") {
      await expect(description.locator(".cm-content")).toBeVisible()
      await checkInline()
    }
  }
  await ui().getByRole("tab", { name: "弧线", exact: true }).click()
  await ui().getByRole("button", { name: "全部展开", exact: true }).click()
  await check(ui(), 2)
  await relation().click()
  await ui().getByRole("tab", { name: "关系列表" }).click()
  const list = ui().locator(".rel-list")
  await check(list)
  await list.getByRole("button", { name: "编辑", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "编辑关系" })
  await check(dialog)
  await dialog.getByText("双向关系", { exact: true }).click()
  await check(dialog, 2)
  assert.deepEqual(errors, [])
  console.log("Electron: character Markdown collapse, sizing, focus, inline breaks and bold, source, arc, list and relationship dialog passed.")
}
async function uploadArtwork(novelId, id, kind, framing) {
  // Use the original design artwork as a local fixture through the actual image routes.
  const png = await readFile("design/character-panel/cast.png", "base64")
  return page.evaluate(async ({ png, path, kind, framing }) => {
    const file = new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], "cast.png", { type: "image/png" })
    const form = new FormData()
    form.append("kind", kind)
    form.append("file", file)
    const upload = await fetch(path + "/images", { method: "POST", body: form })
    if (!upload.ok) throw new Error(kind + " 上传失败 " + upload.status)
    const crop = await fetch(path + "/image", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, crop: framing }),
    })
    if (!crop.ok) throw new Error(kind + " 裁剪失败 " + crop.status)
    return (await upload.json()).url
  }, { png, path: "/api/novels/" + novelId + "/characters/" + id, kind, framing })
}
async function verifyPortrait(novelId, id) {
  // The portrait occupies the left half of a 1536 × 1024 sheet.
  await uploadArtwork(novelId, id, "portrait", { x: 1 / 36, y: 0, w: 4 / 9, h: 1 })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .find(win => win.webContents.getURL() === "shakeink://app/").setSize(1560, 960))
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.reload()
  await ready()
  await open()
  const portrait = ui().getByRole("button", { name: "查看立绘" })
  const stamp = portrait.locator(".character-stamp")
  const image = portrait.getByRole("img")
  const artwork = portrait.locator(":scope > span:has(img)")
  await expect(stamp).toBeVisible()
  await image.evaluate(img => img.decode())
  await page.mouse.move(5, 200)
  await shot("rest")
  const fixed = await stamp.boundingBox()
  const measure = () => image.evaluate(img => img.getBoundingClientRect().width)
  const width = await measure()
  await portrait.hover()
  await expect(portrait).toHaveCSS("cursor", "pointer")
  await expect(image).toHaveCSS("cursor", "pointer")
  await expect(artwork).toHaveCSS("transition-property", "transform")
  await expect(artwork).toHaveCSS("transition-duration", "0.4s")
  await expect.poll(async () => (await measure()) / width).toBeCloseTo(1.02, 4)
  await stamp.hover()
  await expect(stamp).toHaveCSS("cursor", "pointer")
  assert.deepEqual(await stamp.boundingBox(), fixed)
  const enlarged = await measure()
  assert.ok(Math.abs(enlarged / width - 1.02) < .0001)
  await shot("hover")
  await page.mouse.move(5, 200)
  await expect.poll(measure).toBeCloseTo(width, 3)
  console.log("Portrait width in CSS pixels", { width, enlarged, restored: await measure() })
  await portrait.click()
  const dialog = page.getByRole("dialog", { name: "立绘 · 夏知雨" })
  await expect(dialog.getByRole("img")).toBeVisible()
  await shot("preview")
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  assert.deepEqual(errors, [])
  console.log("Electron: portrait hand cursor, 400ms zoom to 102%, fixed stamp, reset and preview passed.")
}

// Keep the actual bridge, decoder, picker options and file writer in the path.
// Only the two native endpoints are replaced, inside this disposable process.
async function isolatePreviewActions() {
  await app.evaluate(({ clipboard, ClipboardItem, dialog, nativeImage, BrowserWindow }, targets) => {
    globalThis.previewCopies = []
    const memory = globalThis.previewClipboard = { items: [], text: "", reads: 0, imageReads: 0 }
    const copy = async ([item]) => {
      const blob = await item.getType("image/png")
      const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
      // Exercise the same pixels after a second PNG encoder, as with a system clipboard.
      const png = new Blob([image.toPNG()], { type: "image/png" })
      memory.items = [new ClipboardItem({ "image/png": png })]
      memory.text = ""
      globalThis.previewCopies.push({ mime: blob.type, ...image.getSize() })
    }
    const replacements = {
      write: copy,
      read: async () => {
        memory.reads++
        if (memory.items.some(item => item.types.includes("image/png"))) memory.imageReads++
        return memory.items
      },
      has: async type => memory.items.some(item => item.types.includes(type)),
      readText: async () => memory.text,
      writeText: async text => { memory.items = [new ClipboardItem({ "text/plain": text })]; memory.text = text },
    }
    const save = async (_win, options) => {
      const path = targets[options.defaultPath]
      if (!Object.hasOwn(targets, options.defaultPath) || options.title !== "图片另存为") return { canceled: true }
      return { canceled: false, filePath: path }
    }
    Object.assign(clipboard, replacements)
    dialog.showSaveDialog = save
    if (Object.entries(replacements).some(([key, method]) => clipboard[key] !== method) ||
        dialog.showSaveDialog !== save) throw Error("未能隔离系统剪贴板和保存框")
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === "shakeink://app/")
    win.setSize(1560, 960)
    win.focus()
  }, { "头像 · 夏知雨.png": join(tmp, "avatar.png"), "立绘 · 夏知雨.png": join(tmp, "portrait.png") })
  await page.emulateMedia({ reducedMotion: "no-preference" })
}

async function guardClipboardKeys() {
  await page.bringToFront()
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
  await page.evaluate(() => {
    // Catch unhandled shortcuts before browser defaults can touch the host clipboard.
    window.addEventListener("keydown", e => {
      if ((e.metaKey || e.ctrlKey) && /^[cv]$/i.test(e.key) && !e.defaultPrevented) {
        e.preventDefault()
        throw Error("未通过应用的复制粘贴快捷键")
      }
    })
  })
}

async function blockChatSends() {
  await page.evaluate(() => {
    window.previewSends = 0
    const fetchLocal = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href)
      if (url.pathname === "/api/chat" && (init?.method ?? input.method) === "POST") {
        window.previewSends++
        return Promise.reject(Error("图片引用不应发送对话"))
      }
      return fetchLocal(input, init)
    }
  })
}

async function setClipboardFixture(text, png) {
  await app.evaluate(({ ClipboardItem }, { text, png }) => {
    const memory = globalThis.previewClipboard
    memory.text = text
    const data = { "text/plain": text }
    if (png) data["image/png"] = new Blob([Buffer.from(png, "base64")], { type: "image/png" })
    memory.items = [new ClipboardItem(data)]
  }, { text, png })
}

async function verifyChatImageImport() {
  await isolatePreviewActions()
  await guardClipboardKeys()
  await blockChatSends()
  const editor = page.getByTestId("composer-editor")
  const attachments = page.getByTestId("composer-images")
  const photos = attachments.getByRole("img")
  const importing = page.getByTestId("chat-image-importing")
  const overlay = page.getByTestId("chat-image-drop")
  const draft = "比较这些图片的构图和色彩。"
  const sources = () => photos.evaluateAll(async images => Promise.all(images.map(async img => {
    await img.decode()
    return img.getAttribute("src")
  })))
  const unsent = async () => {
    assert.equal(await page.evaluate(() => window.previewSends), 0)
    await expect(page.getByTestId("message-images")).toHaveCount(0)
    await expect(editor.locator("img")).toHaveCount(0)
    assert.equal(page.url(), "shakeink://app/")
    assert.deepEqual(errors, [])
  }
  await expect(editor).toBeEditable()
  await expect(photos).toHaveCount(0)
  await editor.fill(draft)

  // Supply a real image and a competing plain-text flavor without ever calling
  // previewImageAction. The desktop command must choose the image.
  const { default: sharp } = await import("sharp")
  const sample = genre => sharp("design/chat-empty-state/assets/theme-" + genre + "-v3.png").resize(780)
  const png = (await sample("xianxia").png().toBuffer()).toString("base64")
  await setClipboardFixture("https://example.invalid/clipboard.png", png)
  assert.equal(await app.evaluate(() => globalThis.previewCopies.length), 0)
  const reads = () => app.evaluate(() => globalThis.previewClipboard.imageReads)
  for (const pass of [1, 2]) {
    await page.bringToFront()
    await editor.focus()
    await editor.selectText()
    await expect(editor).toBeFocused()
    assert.equal(await page.evaluate(() => getSelection().toString()), draft)
    await page.keyboard.press("ControlOrMeta+v")
    await expect.poll(reads).toBe(pass)
    await expect(photos).toHaveCount(1)
    await expect(importing).toBeHidden()
    await expect(editor).toHaveText(draft)
    await expect(editor).toBeFocused()
    assert.equal(await page.evaluate(() => getSelection().toString()), draft)
  }
  const [pasted] = await sources()
  assert.match(pasted, /^\/_desktop\/chat-images\//)
  await shot("paste")
  await attachments.getByRole("button", { name: "预览粘贴的图片" }).click()
  const preview = page.getByRole("dialog").getByRole("img")
  await expect(preview).toHaveAttribute("src", pasted)
  await preview.evaluate(img => img.decode())
  await shot("preview")
  await page.keyboard.press("Escape")
  await expect(preview).toHaveCount(0)

  // A single transfer spans dragenter, dragover and drop. Observe the busy
  // indicator even when a fast local import ends before Playwright can poll it.
  const transfer = await page.evaluateHandle(files => {
    window.sawImageImport = false
    const observer = new MutationObserver(records => {
      const selector = '[data-testid="chat-image-importing"]'
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) {
          window.sawImageImport = true
          observer.disconnect()
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    const data = new DataTransfer()
    for (const [name, type, bytes] of files) {
      data.items.add(new File([Uint8Array.from(atob(bytes), ch => ch.charCodeAt(0))], name, { type }))
    }
    return data
  }, [
    ["长安.jpg", "image/jpeg", (await sample("history").jpeg().toBuffer()).toString("base64")],
    ["星港.webp", "image/webp", (await sample("scifi").webp().toBuffer()).toString("base64")],
  ])
  const panel = page.locator(".chatpane:visible")
  try {
    await panel.dispatchEvent("dragenter", { dataTransfer: transfer })
    await panel.dispatchEvent("dragover", { dataTransfer: transfer })
    await expect(overlay).toBeVisible()
    await shot("drag")
    await panel.dispatchEvent("drop", { dataTransfer: transfer })
    await expect(overlay).toBeHidden()
    await expect(photos).toHaveCount(3)
    await expect(importing).toBeHidden()
    assert.equal(await page.evaluate(() => window.sawImageImport), true)
  } finally {
    await transfer.dispose()
  }
  await expect(attachments).toContainText("长安.jpg")
  await expect(attachments).toContainText("星港.webp")
  await expect(editor).toHaveText(draft)
  const mixed = await sources()
  assert.equal(mixed[0], pasted)
  assert.equal(new Set(mixed).size, 3)
  for (const src of mixed) assert.match(src, /^\/_desktop\/chat-images\//)
  await shot("mixed")
  await attachments.getByRole("button", { name: "移除星港.webp" }).click()
  await expect(photos).toHaveCount(2)
  const remaining = await sources()
  const suffix = "重点分析光影。"
  await setClipboardFixture(suffix)
  await page.bringToFront()
  await editor.focus()
  await editor.evaluate(el => { getSelection().selectAllChildren(el); getSelection().collapseToEnd() })
  await page.keyboard.press("ControlOrMeta+v")
  await expect(editor).toHaveText(draft + suffix)
  assert.deepEqual(await sources(), remaining)
  await unsent()
  await page.reload()
  await ready()
  await blockChatSends()
  await expect(editor).toBeEditable()
  await expect(editor).toHaveText(draft + suffix)
  await expect(photos).toHaveCount(2)
  assert.deepEqual(await sources(), remaining)
  await shot("restored")
  await unsent()
  console.log("Electron: external image paste, selection, duplicate, preview, multi-file drop, text, removal and restored unsent draft passed. Clipboard in memory, file drag via DataTransfer.")
}

async function verifyImagePaste({ pictures, preview, menu, editor, draft, attachments }) {
  await guardClipboardKeys()
  const reads = () => app.evaluate(() => globalThis.previewClipboard.imageReads)
  const photos = attachments.getByRole("img")
  const focusWindow = async () => {
    await page.bringToFront()
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
  }
  const paste = async count => {
    await focusWindow()
    await editor.focus()
    await editor.selectText()
    await expect(editor).toBeFocused()
    assert.equal(await page.evaluate(() => getSelection().toString()), draft)
    const before = await reads()
    await page.keyboard.press("ControlOrMeta+v")
    await expect.poll(reads).toBe(before + 1)
    await expect(photos).toHaveCount(count)
    await expect(editor).toHaveText(draft)
    await expect(editor.locator("img")).toHaveCount(0)
    await expect(editor).toBeFocused()
    assert.equal(await page.evaluate(() => getSelection().toString()), draft)
  }
  for (const [i, picture] of pictures.entries()) {
    const { kind, label, width, height, src } = picture
    const { dialog, frame } = await preview(picture, false)
    const image = dialog.getByRole("img")
    await image.evaluate(img => img.decode())
    const crop = await image.getAttribute("style")
    assert.ok(crop)
    await focusWindow()
    if (i === 0) {
      await frame.click({ button: "right" })
      const copy = menu.getByRole("menuitem").filter({ hasText: "复制图片" })
      await expect(copy).toBeEnabled()
      await shot("copy-avatar")
      await focusWindow()
      await copy.click()
    } else {
      await dialog.getByRole("button", { name: "关闭预览" }).focus()
      await page.keyboard.press("ControlOrMeta+c")
    }
    await expect(dialog.locator(".viewer-feedback")).toHaveText("图片已复制")
    assert.deepEqual(await app.evaluate((_, index) => globalThis.previewCopies[index], i), { mime: "image/png", width, height })
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect(photos).toHaveCount(i)
    await paste(i + 1)
    await paste(i + 1)
    await shot("paste-" + kind)
    await expect(photos).toHaveCount(i + 1)
    await attachments.getByRole("button", { name: "预览" + label + " · 夏知雨" }).click()
    await expect(image).toHaveAttribute("src", src)
    await expect(image).toHaveAttribute("style", crop)
    await expect(dialog.locator("output")).toHaveText("100%")
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await attachments.getByRole("button", { name: "移除" + label + " · 夏知雨" }).click()
    await expect(photos).toHaveCount(i)
    await paste(i + 1)
  }
  await attachments.getByRole("button", { name: "移除立绘 · 夏知雨" }).click()
  const suffix = "也请留意配色。"
  await setClipboardFixture(suffix)
  const before = await reads()
  await editor.focus()
  await editor.evaluate(el => { getSelection().selectAllChildren(el); getSelection().collapseToEnd() })
  await page.keyboard.press("ControlOrMeta+v")
  await expect(editor).toHaveText(draft + suffix)
  await expect(photos).toHaveCount(1)
  await expect(photos).toHaveAttribute("src", pictures[0].src)
  assert.equal(await reads(), before)
  await shot("paste-text")
  assert.equal(await page.evaluate(() => window.previewSends), 0)
  await expect(page.getByTestId("message-images")).toHaveCount(0)
  assert.deepEqual(errors, [])
  console.log("Electron: preview menu/shortcut copy, paste, selection, crops, deduplication, removal, text replacement and unsent draft passed. Native clipboard isolated.")
}

async function verifyImagePreview(novelId, id) {
  await isolatePreviewActions()
  const pictures = [
    { kind: "avatar", label: "头像", left: 79, top: 38, width: 480, height: 480 },
    { kind: "portrait", label: "立绘", left: 43, top: 0, width: 682, height: 1023 },
  ]
  const menu = page.getByRole("menu")
  const show = async () => {
    await page.reload()
    await ready()
    await open()
    await expect(ui().getByRole("button", { name: "查看立绘" })).toBeVisible()
    await page.mouse.move(5, 200)
  }
  const preview = async ({ kind, label }, empty) => {
    const trigger = ui().getByRole("button", { name: "查看" + label })
    const artwork = trigger.locator(":scope > span").first()
    if (empty) await expect(artwork.locator("svg")).toBeVisible()
    else await artwork.locator("img").evaluate(img => img.decode())
    await trigger.hover()
    await expect(trigger).toHaveCSS("cursor", "pointer")
    if (kind === "avatar") await expect(artwork).toHaveCSS("filter", "brightness(1.12)")
    else await expect.poll(() => artwork.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(1.02, 4)
    if (empty) await shot("placeholder-hover-" + kind)
    await trigger.click()
    const dialog = page.getByRole("dialog", { name: label + " · 夏知雨" })
    await expect(dialog).toBeVisible()
    await dialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => null))
    const frame = dialog.locator(".character-image-preview")
    for (const element of [dialog, frame]) {
      const box = await element.boundingBox()
      assert.ok(Math.abs(box.width / box.height - (kind === "avatar" ? 1 : 2 / 3)) < .005)
    }
    return { dialog, frame }
  }
  if (!imagePaste) {
    await show()
    await expect(ui().locator(".character-avatar svg text")).toHaveText("夏")
    let avatarArea
    for (const picture of pictures) {
      const { dialog, frame } = await preview(picture, true)
      const box = await dialog.boundingBox()
      if (picture.kind === "avatar") avatarArea = box.width * box.height
      else assert.ok(box.width * box.height > avatarArea)
      await expect(dialog).toContainText("暂无" + picture.label)
      await expect(frame).toHaveCSS("cursor", "default")
      const before = await frame.boundingBox()
      await frame.click()
      await page.mouse.wheel(0, -100)
      await frame.click({ button: "right" })
      await page.keyboard.press("Shift+F10")
      await expect(menu).toHaveCount(0)
      await expect(dialog.locator(".viewer-tools, [aria-label=图片菜单]")).toHaveCount(0)
      assert.deepEqual(await frame.boundingBox(), before)
      await shot("placeholder-" + picture.kind)
      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
    }
  }

  for (const picture of pictures) {
    const { kind, left, top, width, height } = picture
    picture.src = await uploadArtwork(novelId, id, kind, {
      x: left / 1536, y: top / 1024, w: width / 1536, h: height / 1024,
    })
    assert.match(picture.src, /^\/_desktop\/assets\//)
  }
  await show()
  const editor = page.getByTestId("composer-editor")
  const draft = "比较头像和立绘中的服饰细节。"
  const attachments = page.getByTestId("composer-images")
  await expect(editor).toBeEditable()
  await blockChatSends()
  await editor.fill(draft)
  await expect(editor).toHaveText(draft)
  if (imagePaste) return verifyImagePaste({ pictures, preview, menu, editor, draft, attachments })
  await page.getByRole("button", { name: "进入全屏", exact: true }).click()
  await expect(page.getByRole("button", { name: "退出全屏", exact: true })).toBeVisible()
  const sheet = await readFile("design/character-panel/cast.png")
  for (const [i, picture] of pictures.entries()) {
    const { kind, label, src, width, height } = picture
    const { dialog, frame } = await preview(picture, false)
    const output = dialog.locator("output")
    await expect(output).toHaveText("100%")
    const image = dialog.getByRole("img")
    await expect(image).toHaveAttribute("src", src)
    const original = await image.evaluate(async img => {
      const response = await fetch(img.getAttribute("src"), { redirect: "error" })
      const bytes = await response.arrayBuffer()
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
      return [response.status, response.headers.get("content-type"), [...digest]]
    })
    assert.deepEqual(original, [200, "image/png", [...createHash("sha256").update(sheet).digest()]])
    await shot("preview-" + kind)
    await frame.click()
    await expect(output).toHaveText("200%")
    await frame.click()
    await expect(output).toHaveText("100%")
    await page.mouse.wheel(0, -100)
    await expect(output).toHaveText("125%")
    const layer = frame.locator(".viewer-layer")
    const start = await layer.boundingBox()
    const x = start.x + start.width / 2, y = start.y + start.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down({ button: "middle" })
    await page.mouse.move(x + 44, y + 22, { steps: 4 })
    await expect(frame).toHaveCSS("cursor", "grabbing")
    await page.mouse.up({ button: "middle" })
    await expect.poll(async () => (await layer.boundingBox()).x).toBeCloseTo(start.x + 44, 0)
    await expect.poll(async () => (await layer.boundingBox()).y).toBeCloseTo(start.y + 22, 0)
    const action = async (text, capture = false) => {
      await page.bringToFront()
      await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
      await frame.click({ button: "right" })
      const item = menu.getByRole("menuitem").filter({ hasText: text })
      await expect(item).toBeEnabled()
      if (capture) await shot("menu-" + kind)
      await item.click()
      await expect(menu).toBeHidden()
    }
    for (let copy = 0; copy < 3; copy++) {
      await action("复制图片", copy === 0)
      await expect(dialog.locator(".viewer-feedback")).toHaveText("图片已复制")
      await expect.poll(() => app.evaluate((_, n) => globalThis.previewCopies[n], 3 * i + copy)).toEqual({ mime: "image/png", width, height })
    }
    await action("另存为")
    await expect(dialog.locator(".viewer-feedback")).toHaveText("图片已保存")
    await expect.poll(async () => sheet.equals(await readFile(join(tmp, kind + ".png")).catch(() => Buffer.alloc(0)))).toBe(true)
    await action("复位")
    await expect(output).toHaveText("100%")
    await expect(layer).toHaveCSS("transform", "none")
    await action("引导到对话")
    await expect(dialog).toHaveCount(0)
    await expect(editor).toBeFocused()
    await expect(editor).toHaveText(draft)
    await expect(attachments.getByRole("img")).toHaveCount(i + 1)
    await attachments.getByRole("button", { name: "预览" + label + " · 夏知雨" }).click()
    await expect(output).toHaveText("100%")
    await expect(image).toHaveAttribute("src", src)
    await shot("draft-preview-" + kind)
    await action("引导到对话")
    await expect(dialog).toHaveCount(0)
    await expect(attachments.getByRole("img")).toHaveCount(i + 1)
  }
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText(draft)
  await shot("draft")
  await attachments.getByRole("button", { name: "移除头像 · 夏知雨" }).click()
  await expect(attachments.getByRole("img")).toHaveCount(1)
  await expect(editor).toHaveText(draft)
  assert.equal(await page.evaluate(() => window.previewSends), 0)
  await expect(page.getByTestId("message-images")).toHaveCount(0)
  assert.deepEqual(errors, [])
  console.log("Electron: image placeholders, hover, viewport, menu, original bytes, PNG crops and unsent draft references passed. Native clipboard and save dialog were isolated.")
}
async function verify() {
  const fixture = importLabels ? "tests/helpers/seed-import-relationship-labels.ts" : "scripts/seed-electron-fixture.ts"
  const seed = JSON.parse(
    execFileSync(process.execPath, ["--import", "tsx", fixture, tmp], { encoding: "utf8" })
      .trim()
      .split("\n")
      .at(-1)
  )
  if (importLabels) return verifyImportLabels(seed.novelId)
  await boot()
  if (chatImageImport) return verifyChatImageImport()
  const id = await page.evaluate(async ({ novelId, minimalCast, shortBio, inline }) => {
    const post = async (body) => {
      const r = await fetch("/api/novels/" + novelId + "/characters", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!r.ok) throw Error("本机测试角色创建失败 " + r.status)
      return (await r.json()).character
    }
    const other = await post({
      name: "程先生",
      roleType: "SUPPORTING",
      occupation: "修书人",
      bio: "掌管南馆的旧书和书院来信。",
    })
    const me = await post({
      name: "夏知雨",
      roleType: "PROTAGONIST",
      age: "十九岁",
      occupation: "修复师",
      aliases: ["阿雨"],
      gender: "女",
      bio: shortBio ??
        "夏知雨从小在旧书铺长大，最擅长补被雨水洇开的书页。十九岁那年，她在南馆收到一本没有署名的账簿。揭开封皮，里面竟缝着一封母亲写给她的信。\n\n" +
        "信上只剩半个地名和一枚水印。她循着造纸人的记号回到河边，才发现十年前沉入水底的旧纸坊，至今还有人按月给书院送纸。",
      arcStages: ["初入书院", "重回旧纸坊"].map((name, i) => ({
        id: "stage-" + i,
        name,
        markers: [],
        startChapter: null,
        description: i ? "她终于认出**水印**的来处。" : "在南馆第一次见到**程先生**。",
        changes: [],
        tags: [],
        isDebut: i === 0,
      })),
      personality:
        "## 门里与门外\n\n" + inline +
        "她能从纸张的**细纹**认出每一座城的水，却记不住离开家的路。\n\n> 先听纸张的声音，再下手。\n\n| 线索 | 来处 |\n| --- | --- |\n| 水印 | 旧纸坊 |\n| 银线 | 木盒底 |",
      relationships: [{ characterId: other.id, target: other.name, description: "**同窗** 在书院一起读过三年书。" }],
    })
    if (minimalCast) return me.id
    const names = [
      "林晚 章砚 贺清 孟溪 黎月 叶行 顾岚 方淮 赵樵",
      "唐敏 沈青 齐川 何予 许风 唐霁 谭泽 萧成 柳晴",
      "宋笙 温锦 巫白 钟桥 梁珊 秦川 孙梅 伍柳 苏桐",
      "莫垣 郑远 黄平 施语 常安 冯灯 周庭 蓝山 钱霜",
      "易石 江陵 宋音 陆新 朱雁 于瑶 卓衡 韩蓉 邹遥",
      "付锦 夏竹 吴秋 范宁 俞平 戚雨 程林 虞辞 薛蒙",
      "闻溪 陈雪 周澜 卢照 姜萤 唐舟 段涵 戴辰 季澄",
    ].join(" ").split(" ")
    for (const [i, name] of names.entries())
      await post({
        name,
        roleType: "SUPPORTING",
        relationships: [
          {
            characterId: me.id,
            target: me.name,
            description: "**" + ["知己", "故人", "旧邻", "亲友", "同僚"][i % 5] + "** 旧日相识。",
          },
        ],
      })
    return me.id
  }, {
    novelId: seed.novelId, minimalCast: portraitHover || imagePreview || markdown,
    shortBio: markdown ? "在南馆修复旧书。" : null, inline: markdown ? inlineSource + "\n\n" : "",
  })
  if (imagePreview) return verifyImagePreview(seed.novelId, id)
  if (portraitHover) return verifyPortrait(seed.novelId, id)
  await page.reload()
  await ready()
  await open()
  if (markdown) return verifyMarkdown()
  await ui().getByRole("button", { name: "展开全文", exact: true }).click()
  await expect(ui().locator('[data-character-markdown="角色简介"] .cm-content')).toBeVisible()
  await shot("profile")
  await ui().getByRole("button", { name: "查看头像" }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.mouse.click(8, 150)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await ui().getByRole("tab", { name: "弧线", exact: true }).click()
  await ui().getByRole("button", { name: "全部展开", exact: true }).click()
  await expect(ui().getByLabel("阶段名称", { exact: true })).toHaveCount(2)
  await shot("arc")
  await relation().click()
  await expect(page.locator("[data-graph-node]")).toHaveCount(64)
  await expect(page.locator("[data-graph-tag]")).toHaveCount(64)
  await expect(page.locator(".crg-lines g")).toHaveCount(64)
  await shot("overview")
  await page.getByRole("button", { name: "展开画布" }).click()
  await expect(ui().locator(".crg[data-expanded]")).toBeVisible()
  await shot("expanded")
  const canvas = page.locator("[data-graph-canvas]")
  await canvas.focus()
  await page.keyboard.press("=")
  await expect(page.getByRole("button", { name: "还原缩放与位置" })).toHaveText("120%")
  await page.keyboard.press("0")
  await page.getByRole("button", { name: "收起画布" }).click()
  await ui().getByRole("button", { name: "分组", exact: true }).click()
  await expect(page.locator("[data-graph-node]").first()).toBeVisible()
  await shot("group")
  const details = page.getByRole("dialog", { name: "关系详情", exact: true })
  const openRecord = async label => {
    await page.locator('[data-graph-tag="' + label + '"]').click()
    await expect(details).toBeVisible()
    await expect(details.locator(".rel-detail h3").first()).toHaveText("程先生")
    await expect(details.locator('.rel-record[data-selected="true"] .rel-author')).toContainText([label])
  }
  await openRecord("同窗")
  await details.getByRole("button", { name: "编辑", exact: true }).first().click()
  const modal = page.getByRole("dialog", { name: "编辑关系" })
  await modal.getByLabel("关系名称", { exact: true }).fill("师友")
  await modal.getByRole("button", { name: "保存修改" }).click()
  await expect(page.getByRole("dialog").first()).toContainText("师友")
  await page.keyboard.press("Escape")
  await openRecord("师友")
  await details.getByRole("button", { name: "编辑", exact: true }).first().click()
  await modal.getByText("双向关系", { exact: true }).click()
  await modal.getByLabel("夏知雨的关系名称").fill("徒弟")
  await modal.getByLabel("程先生的关系名称").fill("师父")
  await modal.locator(".cm-content").first().click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText("进书院第一天，她学会了**辨认水纹**。")
  await modal.locator(".cm-content").last().click()
  await page.keyboard.insertText("收下第一位弟子，教她听纸和辨水。")
  await shot("dual")
  await modal.getByLabel("夏知雨的关系名称").fill("师徒")
  await modal.getByLabel("程先生的关系名称").fill("师徒")
  await expect(modal.locator('.rel-tag[data-dir="both"]')).toHaveCount(1)
  await shot("same")
  await modal.getByLabel("夏知雨的关系名称").fill("徒弟")
  await modal.getByLabel("程先生的关系名称").fill("师父")
  await expect(modal.locator(".rel-tag")).toHaveCount(2)
  await modal.getByRole("button", { name: "保存修改" }).click()
  await expect(page.getByRole("dialog").first()).toContainText("收下第一位弟子")
  await page.keyboard.press("Escape")
  await expect(page.locator('[data-graph-tag="徒弟"]')).toBeVisible()
  await expect(page.locator('[data-graph-tag="师父"]')).toBeVisible()
  await shot("paired")
  await openRecord("师父")
  await details.getByRole("button", { name: "在列表中查看" }).click()
  await ui().getByPlaceholder("搜索人物、关系或介绍").fill("程先生")
  await expect(ui().locator(".rel-list .rel-tag")).toHaveCount(2)
  await shot("list")
  await page.getByTestId("staged-exit-button").click()
  await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
  // Both the initial rename and paired edit are part of the same manual draft.
  await expect(page.locator('[data-graph-tag="同窗"]')).toHaveCount(1)
  await expect(page.locator('[data-graph-tag="师友"]')).toHaveCount(0)
  await page.getByRole("button", { name: "账号菜单" }).click()
  await page.getByRole("menuitem", { name: "设置", exact: true }).click()
  await page.getByRole("button", { name: "外观", exact: true }).click()
  await page.getByRole("button", { name: "玄墨", exact: true }).click()
  await page.waitForFunction(() => document.documentElement.classList.contains("ink"))
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "分组", exact: true }).click()
  await shot("ink")
  await close()
  await boot()
  await open()
  await relation().click()
  await expect(page.locator('[data-graph-tag="同窗"]')).toHaveCount(1)
  await expect(page.locator('[data-graph-tag="师友"]')).toHaveCount(0)
  const records = await page.evaluate(
    async ({ novelId, id }) =>
      (await (await fetch("/api/novels/" + novelId + "/characters")).json()).characters.find((c) => c.id === id)
        .relationships,
    { novelId: seed.novelId, id }
  )
  assert.equal(records.length, 1)
  assert.equal(records[0].description, "**同窗** 在书院一起读过三年书。")
  assert.deepEqual(errors, [])
  console.log("Electron: paper, ink, 64 nodes and labels, grouping, paired edit, revert, restart passed.")
}
try {
  await verify()
} catch (err) {
  if (!importLabels && !markdown && !portraitHover && !imagePreview && !chatImageImport && !process.argv.includes("--temporary-evidence") && page && !page.isClosed())
    await page.screenshot({ scale: "css", path: join(tmpdir(), "667-electron-failure.png") }).catch(() => {})
  throw err
} finally {
  await close()
  await rm(tmp, { recursive: true, force: true })
  await rm(join(tmp, "data") + "-bootstrap", { recursive: true, force: true })
}
