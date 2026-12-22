// Offline review of the portrait mockup. No application launch or user data.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { chromium, expect } from "@playwright/test"

const browser = await chromium.launch({ executablePath: process.env.SHAKEINK_TEST_CHROMIUM || undefined })
const page = await browser.newPage({
  offline: true,
  viewport: { width: 1360, height: 850 },
  deviceScaleFactor: 1,
  reducedMotion: "no-preference",
})
page.setDefaultTimeout(5000)
const failures = []
page.on("pageerror", error => failures.push(error.message))
page.on("request", req => {
  if (!/^(file|data|blob):/.test(req.url())) failures.push("Unexpected request " + new URL(req.url()).protocol)
})

const panel = page.locator("#panel")
const avatar = panel.locator("#avatar")
const portrait = panel.locator("#portrait")
const art = portrait.locator("#art")
const stamp = portrait.locator(".stamp")
const preview = page.locator("#preview")
const viewport = preview.locator("#viewport")
const layer = preview.locator("#zoomLayer")
const menu = page.locator("#imageMenu")
const action = name => menu.locator('[role="menuitem"][data-action="' + name + '"]')
const imageScale = () => preview.evaluate(el => Number(el.dataset.scale))
const scale = () => art.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
const leave = () => page.mouse.move(1, 1)

async function settle() {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const transitions = document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime < 1200)
    await Promise.allSettled(transitions.map(a => a.finished))
  })
}

async function checkLayout() {
  const issues = await page.evaluate(() => {
    const problems = []
    if (document.documentElement.scrollWidth > innerWidth + 1) problems.push("page overflows")
    if (document.documentElement.dataset.view === "empty") {
      const svg = document.querySelector("#art svg:not(.lucide)")
      const bounds = svg?.getBoundingClientRect()
      if (!bounds?.width || !bounds.height || !svg.querySelector("path")) {
        problems.push("missing ink portrait at " + innerWidth + "px")
      }
    }
    const controls = document.querySelectorAll("button[data-view],button[data-theme],#narrow,#hover,#readonly")
    const boxes = []
    for (const button of controls) {
      const rect = button.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      const name = button.id || button.dataset.view || button.dataset.theme
      if (rect.left < -1 || rect.right > innerWidth + 1 || rect.top < -1 || rect.bottom > innerHeight + 1)
        problems.push(name + " outside viewport")
      if (button.scrollWidth > button.clientWidth + 1) problems.push(name + " clipped")
      for (const previous of boxes) {
        const other = previous.rect
        if (rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top)
          problems.push(name + " overlaps " + previous.name)
      }
      boxes.push({ name, rect })
    }
    return problems
  })
  assert.deepEqual(issues, [])
}

async function shot(name, target = page, clip) {
  await settle()
  await checkLayout()
  await target.screenshot({ path: join(import.meta.dirname, name + ".png"), scale: "css", clip })
  console.log(name)
}

async function click(selector) {
  await page.locator(selector).click()
  await leave()
  await settle()
}

async function closePreview() {
  await page.keyboard.press("Escape")
  await expect(preview).toBeHidden()
  await leave()
  await settle()
}

async function checkPointer(target) {
  await expect(target).toBeVisible()
  await target.hover()
  await expect(target).toHaveCSS("cursor", "pointer")
  const cursor = await target.evaluate(el => {
    const r = el.getBoundingClientRect()
    return getComputedStyle(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)).cursor
  })
  assert.equal(cursor, "pointer")
}

async function checkHover() {
  await leave()
  await expect.poll(scale).toBe(1)
  const box = await portrait.boundingBox()
  await checkPointer(portrait)
  await expect(art).toHaveCSS("transition-duration", /(^|, )0\.4s(,|$)/)
  await expect.poll(scale).toBeCloseTo(1.02, 4)
  assert.deepEqual(await portrait.boundingBox(), box)
  await checkLayout()
  await leave()
  await expect.poll(scale).toBe(1)
}

const dialogAreas = new Map()
async function checkPreviewFrame(kind, { filled = false, readOnly = false } = {}) {
  await expect(preview).toBeVisible()
  await expect(layer).toBeVisible()
  const { width, height } = page.viewportSize()
  const view = await page.locator("html").getAttribute("data-view")
  const context = [width + "×" + height, view, readOnly ? "readonly" : "editable"].join(" ")
  const ratio = kind === "avatar" ? 1 : 2 / 3
  const frame = await preview.boundingBox()
  const boxes = { dialog: frame, viewport: await viewport.boundingBox() }
  if (filled) boxes.image = await layer.boundingBox()
  for (const [name, box] of Object.entries(boxes)) {
    assert.ok(Math.abs(box.width - box.height * ratio) <= 1,
      context + " " + kind + " " + name + " has unexpected dimensions " + box.width + "×" + box.height)
  }
  const areas = dialogAreas.get(context) ?? {}
  areas[kind] = frame.width * frame.height
  dialogAreas.set(context, areas)
  if (areas.avatar && areas.portrait) {
    assert.ok(areas.avatar < areas.portrait, context + " avatar dialog should be smaller than portrait")
  }
  const selectors = ["#title", "#viewport", "#close", "#cancel"]
  if (!readOnly) selectors.push("#generate")
  else await expect(preview.locator("#generate")).toBeHidden()
  if (filled) selectors.push("#zoomOut", "#resetZoom", "#zoomIn", "#imageActions")
  else {
    await expect(preview.locator("#imageActions")).toBeHidden()
    await expect(preview.locator(".tools")).toBeHidden()
    await expect(viewport).not.toHaveAttribute("role", "button")
    assert.ok(await viewport.evaluate(el => el.tabIndex < 0), "placeholder is in the tab order")
    await expect(viewport).not.toHaveCSS("cursor", /^(zoom-in|zoom-out|grab|grabbing)$/)
  }
  for (const selector of selectors) {
    await expect(preview.locator(selector)).toBeInViewport({ ratio: .98 })
  }
  await expect(layer).toBeInViewport({ ratio: .98 })
}

async function rightClickImage(x = .64, y = .46) {
  const box = await viewport.boundingBox()
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y, { button: "right" })
}

async function openMenu(x, y) {
  await rightClickImage(x, y)
  await expect(menu).toBeVisible()
  await settle()
  await expect(menu).toBeInViewport({ ratio: .995 })
}

async function menuAction(name) {
  await openMenu()
  await action(name).click()
  await expect(menu).toBeHidden()
  await settle()
}

async function dismissMenu() {
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await expect(preview).toBeVisible()
}

async function checkImageMenu(kind) {
  await expect(viewport).toBeVisible()
  await expect.poll(imageScale).toBe(1)
  await openMenu()
  for (const name of ["chat", "copy", "save", "in", "out", "center", "reset"]) {
    await expect(action(name)).toBeVisible()
  }
  await action("chat").hover()
  await shot("menu-" + kind)
  if (kind === "portrait") {
    const win = await preview.boundingBox()
    const menuBox = await menu.boundingBox()
    await shot("menu-detail", page, {
      x:win.x - 24, y:win.y - 20, width:menuBox.x + menuBox.width - win.x + 48, height:win.height + 40,
    })
  }
  await dismissMenu()

  await viewport.focus()
  await page.keyboard.press("Shift+F10")
  await expect(menu).toBeVisible()
  await dismissMenu()
  await preview.locator("#imageActions").click()
  await expect(menu).toBeVisible()
  await dismissMenu()

  // Click an exposed point of the image, through the dismissal layer.
  const original = await layer.boundingBox()
  await openMenu(.96, .96)
  const box = await menu.boundingBox()
  const points = [.1, .9].flatMap(x => [.1, .9].map(y => [original.x + x * original.width, original.y + y * original.height]))
  const point = points.find(([x, y]) => x < box.x || y < box.y || x > box.x + box.width || y > box.y + box.height)
  assert.ok(point, "menu obscures the entire image")
  await page.mouse.click(...point)
  await expect(menu).toBeHidden()
  await expect(preview).toBeVisible()
  await settle()
  assert.equal(await imageScale(), 1, "dismissing the menu zoomed the image")
  assert.deepEqual(await layer.boundingBox(), original)

  await menuAction("in")
  await expect.poll(imageScale).toBeGreaterThan(1)
  await menuAction("out")
  await expect.poll(imageScale).toBe(1)
  await checkMiddlePan(kind)
  await menuAction("center")
  assert.deepEqual(await layer.boundingBox(), original, "image was not centered")
  await menuAction("in")
  await menuAction("reset")
  await expect.poll(imageScale).toBe(1)
  assert.deepEqual(await layer.boundingBox(), original, "image was not reset")
}

async function checkDraft() {
  await click("#portrait")
  await menuAction("in")
  await expect.poll(imageScale).toBeGreaterThan(1)
  await menuAction("chat")
  await expect(preview).toBeHidden()
  const draft = page.locator("#draft")
  await expect(draft).toBeVisible()
  await expect(draft.locator("#attachments img").first()).toBeVisible()
  await expect(draft.locator('textarea, [contenteditable="true"], input[type="text"]').first()).toBeEditable()
  await leave()
  await shot("draft")
}

async function checkMiddlePan(kind, { placeholder = false } = {}) {
  const scroll = () => page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll("#desk,#preview,#viewport")]
    .map(el => [el.scrollLeft, el.scrollTop]))
  const beforeScroll = await scroll()
  const before = await layer.boundingBox()
  const initialScale = placeholder ? null : await imageScale()
  const canvas = await viewport.boundingBox()
  const x = canvas.x + canvas.width / 2
  const y = canvas.y + canvas.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down({ button: "middle" })
  await page.mouse.move(x - 30, y - 23, { steps: 5 })
  await settle()
  const moved = await layer.boundingBox()
  if (!placeholder) await expect(viewport).toHaveCSS("cursor", "grabbing")
  await page.mouse.up({ button: "middle" })
  await page.mouse.move(x + 30, y + 23)
  await settle()
  if (placeholder) {
    assert.deepEqual(moved, before, kind + " placeholder moved on middle drag")
  } else {
    assert.ok(moved.x < before.x - 1 && moved.y < before.y - 1, kind + " did not pan at scale " + initialScale)
    assert.equal(await imageScale(), initialScale, kind + " middle drag changed scale")
  }
  assert.deepEqual(await layer.boundingBox(), moved, kind + " kept moving or snapped back on release")
  await expect(viewport).not.toHaveCSS("cursor", "grabbing")
  assert.deepEqual(await scroll(), beforeScroll, kind + " middle drag scrolled the page")
}

async function checkStaticPreview(kind, { screenshot, readOnly = false } = {}) {
  await click("#" + kind)
  await checkPreviewFrame(kind, { readOnly })
  if (screenshot) {
    await shot(screenshot)
    await shot("preview-static-" + kind, preview)
  }
  const initial = await layer.boundingBox()
  const x = initial.x + initial.width / 2
  const y = initial.y + initial.height / 2
  async function unchanged(action) {
    await settle()
    assert.deepEqual(await layer.boundingBox(), initial, kind + " placeholder moved or resized after " + action)
  }
  await rightClickImage()
  await unchanged("context click")
  await expect(menu).toBeHidden()
  await page.mouse.click(x, y)
  await unchanged("click")
  for (const delta of [-100, 100]) {
    await page.mouse.wheel(0, delta)
    await unchanged("wheel " + delta)
  }
  await page.mouse.down()
  await page.mouse.move(x + 32, y + 22, { steps: 5 })
  await unchanged("drag")
  await page.mouse.up()
  await unchanged("release")
  await checkMiddlePan(kind, { placeholder: true })
  for (const key of ["+", "-", "0"]) {
    await page.keyboard.press(key)
    await unchanged("key " + key)
  }
  await closePreview()
}

async function checkImagePreview(trigger, kind) {
  await checkPointer(trigger)
  await trigger.click()
  await leave()
  await checkPreviewFrame(kind, { filled: true })
  await expect.poll(imageScale).toBe(1)
  await shot("preview-" + kind)
  await shot("preview-dialog-" + kind, preview)
  await checkImageMenu(kind)
  const original = await layer.boundingBox()
  await checkMiddlePan(kind)
  await click("#resetZoom")
  assert.deepEqual(await layer.boundingBox(), original, kind + " reset did not recenter at 100%")
  const canvas = await viewport.boundingBox()
  // Stay within the pan limits when the wider dialog adds space beside the image.
  const x = canvas.x + canvas.width / 2 - Math.min(canvas.width * .12, Math.max(0, original.width - canvas.width / 2 - 1))
  const y = canvas.y + canvas.height * (kind === 'portrait' ? .22 : .4)

  await page.mouse.click(x, y)
  await expect.poll(imageScale).toBe(2)
  await leave()
  await settle()
  const enlarged = await layer.boundingBox()
  assert.ok(enlarged.width > original.width && enlarged.height > original.height, kind + " did not enlarge")
  assert.ok(Math.abs((y - enlarged.y) - 2 * (y - original.y)) < 1, kind + " zoom moved away from the pointer")
  assert.ok(Math.abs((x - enlarged.x) - 2 * (x - original.x)) < 1, kind + " zoom moved away from the pointer")
  if (kind === "portrait") await shot("preview-zoom")
  await checkMiddlePan(kind)
  if (kind === "avatar") {
    await openMenu(.72,.33)
    await expect(action("center")).toBeEnabled()
    await expect(action("reset")).toBeEnabled()
    await action("reset").hover()
    const win = await preview.boundingBox()
    const menuBox = await menu.boundingBox()
    await shot("menu-reset", page, {
      x:win.x - 24, y:win.y - 24, width:menuBox.x + menuBox.width - win.x + 48, height:win.height + 48,
    })
    await dismissMenu()
  }
  const afterMiddlePan = await layer.boundingBox()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 35, y - 23, { steps: 6 })
  await page.mouse.up()
  await settle()
  const moved = await layer.boundingBox()
  assert.ok(Math.hypot(moved.x - afterMiddlePan.x, moved.y - afterMiddlePan.y) > 1, kind + " did not pan with the left button")
  assert.equal(await imageScale(), 2, "a drag must not trigger click-to-zoom")
  await click("#recenter")
  const centered = await layer.boundingBox()
  assert.equal(await imageScale(), 2, "recenter should preserve the zoom level")
  for (const [axis, length] of [["x","width"],["y","height"]]) {
    assert.ok(Math.abs(centered[axis] + centered[length]/2 - canvas[axis] - canvas[length]/2) < 1)
  }
  await page.mouse.click(x, y)
  await expect.poll(imageScale).toBe(1)
  await settle()

  await page.mouse.wheel(0, -100)
  await expect.poll(imageScale).toBeGreaterThan(1)
  const wheelZoom = await imageScale()
  const afterWheel = await layer.boundingBox()
  assert.ok(Math.abs(y - afterWheel.y - wheelZoom * (y - original.y)) < 1)
  await page.mouse.wheel(0, 100)
  await expect.poll(imageScale).toBeLessThan(wheelZoom)
  if (await imageScale() !== 1) await click("#resetZoom")
  await click("#zoomOut")
  await expect.poll(imageScale).toBeLessThan(1)
  await checkMiddlePan(kind)
  await click("#resetZoom")
  await expect.poll(imageScale).toBe(1)
  await click("#zoomIn")
  await expect.poll(imageScale).toBeGreaterThan(1)
  if (kind === "portrait") {
    for (const [button, limit] of [["#zoomOut", .25], ["#zoomIn", 5]]) {
      for (let i = 0; i < 50 && await imageScale() !== limit; i++) {
        await preview.locator(button).click()
      }
      assert.equal(await imageScale(), limit, button + " should reach the zoom limit")
      await click("#resetZoom")
      await expect.poll(imageScale).toBe(1)
    }
    await click("#zoomIn")
  }
  await closePreview()
  await trigger.click()
  await expect(preview).toBeVisible()
  await expect.poll(imageScale).toBe(1)
  await page.keyboard.press("+")
  await expect.poll(imageScale).toBeGreaterThan(1)
  await page.keyboard.press("-")
  await expect.poll(imageScale).toBe(1)
  await page.keyboard.press("-")
  await expect.poll(imageScale).toBeLessThan(1)
  await page.keyboard.press("0")
  await expect.poll(imageScale).toBe(1)
  await closePreview()
}

try {
  await page.goto(new URL("index.html", import.meta.url).href)
  await click('button[data-view="empty"]')
  await expect(portrait).toBeVisible()
  await expect(stamp).toBeVisible()
  await shot("empty")
  await shot("card", panel.locator(".hero"))
  const frame = await panel.boundingBox()
  const hero = await panel.locator(".hero").boundingBox()
  await shot("profile", page, { ...frame, height: hero.y + hero.height - frame.y + 12 })
  await checkPointer(avatar)
  const header = await panel.locator(".head").boundingBox()
  const lastTab = await panel.locator(".tabs span").last().boundingBox()
  await shot("avatar-hover", page, { ...header, width: lastTab.x + lastTab.width - header.x + 24 })
  await checkStaticPreview("avatar", { screenshot: "preview-avatar-empty" })
  const initialStamp = await stamp.boundingBox()
  await checkHover()

  await click("#hover")
  await expect(page.locator("#hover")).toHaveAttribute("aria-pressed", "true")
  await expect.poll(scale).toBeCloseTo(1.02, 4)
  assert.deepEqual(await stamp.boundingBox(), initialStamp)
  await shot("hover")
  await shot("card-hover", panel.locator(".hero"))
  await click("#hover")
  await expect.poll(scale).toBe(1)

  await checkStaticPreview("portrait", { screenshot: "preview" })

  await click('button[data-theme="paper"]')
  await shot("paper")
  await shot("card-paper", panel.locator(".hero"))
  await checkHover()
  await click('button[data-theme="ink"]')
  await click('button[data-view="old"]')
  await shot("old")
  await checkStaticPreview("avatar")
  await checkStaticPreview("portrait")
  await click('button[data-view="filled"]')
  await shot("filled")
  await checkImagePreview(avatar, "avatar")
  await checkImagePreview(portrait, "portrait")
  await click('button[data-theme="paper"]')
  await page.locator("input#localImage").setInputFiles({
    name: "云海仙山.png", mimeType: "image/png",
    buffer: await readFile(join(import.meta.dirname, "../chat-empty-state/assets/theme-xianxia-v3.png"))
  })
  await checkImageMenu("local")
  await closePreview()
  await click('#readonly')
  for (const kind of ["avatar", "portrait"]) {
    await click("#" + kind)
    await checkPreviewFrame(kind, { filled: true, readOnly: true })
    await click('#zoomIn')
    await expect.poll(imageScale).toBeGreaterThan(1)
    if (kind === "avatar") await shot('preview-readonly', preview)
    await checkMiddlePan(kind)
    await menuAction("reset")
    await expect.poll(imageScale).toBe(1)
    await menuAction("in")
    await expect.poll(imageScale).toBeGreaterThan(1)
    await closePreview()
  }
  await click('#readonly')
  await click('button[data-theme="ink"]')
  await click('button[data-view="empty"]')
  await click("#narrow")
  await expect(page.locator("#narrow")).toHaveAttribute("aria-pressed", "true")
  await shot("narrow", panel)
  await checkPointer(avatar)
  await checkHover()
  await click("#narrow")
  await click("#readonly")
  await expect(page.locator("#readonly")).toHaveAttribute("aria-pressed", "true")
  await shot("readonly", panel.locator(".hero"))
  await checkHover()
  await checkStaticPreview("avatar", { readOnly: true })
  await checkStaticPreview("portrait", { readOnly: true })
  await click("#readonly")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await portrait.hover()
  await expect(art).toHaveCSS("transition-duration", "0s")
  await leave()
  for (const width of [920, 740, 560, 511, 375]) {
    await page.setViewportSize({ width, height: 850 })
    await settle()
    await checkLayout()
    if (width === 560) await shot("compact", panel.locator(".hero"))
    await portrait.hover()
    await expect.poll(scale).toBeCloseTo(1.02, 4)
    await checkLayout()
    await leave()
  }
  for (const size of [{ width: 375, height: 850 }, { width: 900, height: 540 },
    ...[511, 560, 740, 920].map(width => ({ width, height: 850 }))]) {
    await page.setViewportSize(size)
    for (const view of ["empty", "filled"]) {
      await click('button[data-view="' + view + '"]')
      for (const kind of ["avatar", "portrait"]) {
        await click("#" + kind)
        await checkPreviewFrame(kind, { filled: view === "filled" })
        if (view === "filled") {
          if (size.width === 375 || size.height === 540) {
            await openMenu(.96, .96)
            await dismissMenu()
          }
          await click("#zoomIn")
          await expect.poll(imageScale).toBeGreaterThan(1)
        }
        await closePreview()
      }
    }
  }
  for (const [context, areas] of dialogAreas) {
    assert.ok(areas.avatar && areas.portrait, "missing dialog comparison for " + context)
  }
  await page.setViewportSize({ width: 1360, height: 850 })
  await checkDraft()
  // Compare both native-size captures on one sheet without scaling either window.
  await page.setViewportSize({ width: 1132, height: 862 })
  await page.evaluate(async () => {
    const images = ["avatar", "portrait"].map(kind => {
      const image = new Image()
      image.src = "preview-dialog-" + kind + ".png"
      return image
    })
    await Promise.all(images.map(image => image.decode()))
    document.body.replaceChildren(...images)
    Object.assign(document.body.style, {
      flexDirection: "row", alignItems: "center", justifyContent:"center", gap:"32px",
    })
  })
  await page.screenshot({ path: join(import.meta.dirname, "preview-comparison.png"), scale: "css" })
  assert.deepEqual(failures, [])
  console.log("Offline prototype checks passed.")
} finally {
  await browser.close()
}
