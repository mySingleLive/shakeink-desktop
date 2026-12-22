// Node 24 + built desktop app. No remote model, user work, or running app session is used.
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { _electron as electron } from "playwright"
import { expect } from "@playwright/test"

const tmp = await realpath(await mkdtemp(join(tmpdir(), "shakeink-relationship-canvas-")))
const root = join(tmp, "data")
const details = process.argv.includes("--details")
const evidence = resolve(details ? "docs/678-relationship-details-evidence" : "docs/676-relationship-canvas-evidence")
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(SHAKEINK_|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|DEBUG|PWDEBUG)/.test(key)))
let app, page, stage = "隔离环境", errors = 0
const center = "沈听澜"
const peer = "程见山"

async function ready() {
  const dismiss = page.getByRole("button", { name: "暂不配置", exact: true })
  const account = page.getByRole("button", { name: "账号菜单" })
  await dismiss.or(account).first().waitFor({ timeout: 60000 })
  if (await dismiss.isVisible()) await dismiss.click()
  await account.waitFor()
  expect(page.url()).toBe("shakeink://app/")
  expect(await page.evaluate(async root => {
    const boot = await window.desktop.bootstrap()
    return boot.dataRoot === root && boot.models.length === 0
  }, root)).toBe(true)
}

async function seedCharacters(novelId) {
  await page.evaluate(async ({ novelId, center, peer }) => {
    async function post(body) {
      const response = await fetch("/api/novels/" + novelId + "/characters", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      })
      if (!response.ok) throw Error("无法创建测试人物")
      return (await response.json()).character
    }
    const me = await post({ name: center, roleType: "PROTAGONIST" })
    const names = [peer, ...[..."林宋白许章姜陈苏莫夏贺叶"].flatMap(surname =>
      ["青", "远", "听雨", "司南", "如月", "锦", "云川"].map(given => surname + given))]
    for (const [i, name] of names.entries()) {
      const label = ["同窗", "同僚", "知己", "旧邻", "故人"][i % 5]
      await post({ name, roleType: "SUPPORTING", relationships: [
        { characterId: me.id, target: center, description: "**" + label + "** 两人曾在书院相识。" },
      ] })
    }
  }, { novelId, center, peer })
  await page.reload()
  await ready()
}

const button = name => page.getByRole("button", { name, exact: true })
const tab = name => page.locator(".content-tabs-caption").getByRole("tab", { name, exact: true })
const graph = () => page.locator(".character-panel:visible .crg")
const expand = () => button("展开画布").click()
const collapse = () => button("收起画布").click()
const shot = async name => {
  if (details !== name.endsWith("-detail")) return
  await mkdir(evidence, { recursive: true })
  await page.screenshot({ scale: "css", path: join(evidence, name + ".png"), animations: details ? "disabled" : "allow" })
}
const widths = () => page.evaluate(() =>
  [".workspace-sidebar", ".workspace-chat", ".workspace-content"].map(s =>
    Math.round(document.querySelector(s).getBoundingClientRect().width)))
async function resize(width, mode) {
  await app.evaluate(({ BrowserWindow }, width) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === "shakeink://app/")
    win.setSize(width, win.getSize()[1])
  }, width)
  await expect(page.locator(".dashboard-shell")).toHaveAttribute("data-drawer-mode", mode)
  await expect(page.locator(".content-drawer-viewport[inert]")).toHaveCount(0)
}
async function restored(expected) {
  await expect(page.locator(".dashboard-shell[data-canvas-expanded]")).toHaveCount(0)
  await expect.poll(widths).toEqual(expected)
  await expect(page.locator(".character-header:visible")).toBeVisible()
}

async function checkExpanded() {
  await expect(page.locator(".dashboard-shell[data-canvas-expanded]")).toBeVisible()
  await expect(graph()).toHaveAttribute("data-expanded", "true")
  await expect(page.locator(".crg-overlay")).toHaveCount(0)
  await expect(page.locator(".workspace-sidebar:visible,.workspace-chat:visible,.workspace-resize-handle:visible,.character-header:visible,.rel-bar:visible")).toHaveCount(0)
  await expect(page.locator(".content-tabs-caption")).toBeVisible()
  await expect(button("显示 / 隐藏内容面板")).toBeVisible()
  await expect(graph().getByRole("button", { name: "添加关系", exact: true })).toBeVisible()
  const caption = await page.locator(".content-tabs-caption").boundingBox()
  const canvas = await graph().boundingBox()
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  expect(caption.x).toBeLessThanOrEqual(1)
  expect(Math.abs(caption.width - width)).toBeLessThanOrEqual(1)
  expect(canvas.y).toBeGreaterThanOrEqual(caption.y + caption.height - 1)
  expect(canvas.width).toBeGreaterThanOrEqual(width - 2)
  expect(Math.abs(canvas.y + canvas.height - height)).toBeLessThanOrEqual(2)
  return { caption, canvas }
}

async function nativeCaption() {
  const native = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === "shakeink://app/")
    return { position: process.platform === "darwin" ? win.getWindowButtonPosition() : null, zoom: win.webContents.getZoomFactor() }
  })
  const restore = button("显示左侧导航栏")
  const bounds = await restore.boundingBox()
  expect(await restore.evaluate(el => getComputedStyle(el).getPropertyValue("-webkit-app-region"))).toBe("no-drag")
  if (process.platform === "darwin") {
    expect(native.position).not.toBeNull()
    expect(bounds.x * native.zoom).toBeGreaterThanOrEqual(84)
    expect(native.position.y + 14).toBeLessThanOrEqual(bounds.y * native.zoom + bounds.height * native.zoom + 2)
  }
  console.log("窗控起点、缩放与恢复按钮左边界", native, bounds.x * native.zoom)
}

try {
  const seed = execFileSync(process.execPath, ["--import", "tsx", "scripts/seed-electron-fixture.ts", tmp], { encoding: "utf8", stdio: "pipe" })
  const { novelId } = JSON.parse(seed.trim().split("\n").at(-1))
  app = await electron.launch({ args: [resolve(".")], env: { ...env, SHAKEINK_TEST_ROOT: root }, timeout: 60000 })
  page = await app.firstWindow({ timeout: 60000 })
  page.setDefaultTimeout(12000)
  page.on("pageerror", () => errors++)
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await ready()
  stage = "合成 85 人关系"
  await seedCharacters(novelId)
  const nav = page.locator(".sidebar-navigation")
  await nav.getByRole("tab", { name: "角色", exact: true }).click()
  for (const b of await nav.locator(".nav-group-toggle[aria-expanded=false]").all()) await b.press("Enter")
  for (const name of [peer, center]) {
    await nav.getByText(name, { exact: true }).click()
    await expect(tab(name)).toHaveAttribute("aria-selected", "true")
  }
  await page.locator(".character-panel:visible").getByRole("tab", { name: "人物关系" }).click()
  await expect(graph().locator("[data-graph-node]")).toHaveCount(64)
  await expect(graph().locator(".crg-pager")).toHaveText("1 / 2")

  stage = "自定义分栏"
  const initial = await widths()
  const divider = await page.locator(".workspace-resize-handle").first().boundingBox()
  const x = divider.x + divider.width / 2, y = divider.y + divider.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + (initial[0] > 260 ? -40 : 40), y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs(initial[0] - (await widths())[0])).toBeGreaterThan(25)
  const custom = await widths()
  console.log("三栏初始与调整后宽度", initial, custom)

  stage = "展开后保留 Tabs，隐藏两栏"
  await expand()
  const before = await checkExpanded()
  await nativeCaption()
  await expect(tab(peer)).toBeVisible()
  await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
  await expect(graph().locator("header")).toContainText("85 位相关人物")
  const count = await graph().getByText("85 位相关人物", { exact: true }).boundingBox()
  const pager = await graph().locator(".crg-pager").boundingBox()
  const status = await graph().locator(".rel-sync-status").boundingBox()
  const statusCenter = status.x + status.width / 2
  expect(pager.x - (count.x + count.width)).toBeLessThan(32)
  expect(Math.abs(count.y + count.height / 2 - pager.y - pager.height / 2)).toBeLessThanOrEqual(1)
  expect(Math.abs(statusCenter - (before.canvas.x + before.canvas.width / 2))).toBeLessThanOrEqual(1)
  console.log("无暂存时画布、分页与同步操作中心", before.canvas, pager, statusCenter)
  await shot("expanded")

  stage = "同步确认弹窗优先于画布响应 Escape"
  await button("同步关系").click()
  const confirm = page.getByRole("dialog", { name: "同步人物关系？" })
  await expect(confirm).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(confirm).toHaveCount(0)
  await checkExpanded()

  stage = "翻页选择、切换内容页签与返回"
  await graph().getByRole("button", { name: "下一组" }).click()
  const nodes = graph().locator("[data-graph-node]")
  await expect(nodes).toHaveCount(21)
  const selected = await nodes.first().getAttribute("data-graph-node")
  const selectedName = await nodes.first().locator("b").textContent()
  stage = "单击关联人物头像直接弹出人物详情"
  await nodes.first().click()
  const person = page.getByRole("dialog", { name: "人物详情", exact: true })
  await expect(person).toBeVisible()
  await expect(person.locator(".rel-detail h3").first()).toHaveText(selectedName)
  await expect(person.locator(".rel-record")).toHaveCount(1)
  await shot("person-detail")
  await page.keyboard.press("Escape")
  await expect(person).toHaveCount(0)
  await checkExpanded()
  stage = "关闭头像详情后保留连线选择、切换内容页签与返回"
  await page.mouse.move(80, 100)
  const pinned = graph().locator('[data-graph-node="' + selected + '"]')
  await expect(pinned).toHaveAttribute("aria-pressed", "true")
  const flow = graph().locator(".crg-flow")
  await expect(flow).toHaveAttribute("data-dir", "in")
  await expect.poll(() => flow.evaluate(el => el.getAnimations().some(a => a.playState === "running"))).toBe(true)
  await expect(button("查看详情")).toBeVisible()
  await shot("selected")
  await tab(peer).click()
  await restored(custom)
  await tab(center).click()
  await checkExpanded()
  await expect(graph().locator(".crg-pager")).toHaveText("2 / 2")
  await expect(pinned).toHaveAttribute("aria-pressed", "true")
  await collapse()
  await restored(custom)
  await expect(graph().locator(".crg-pager")).toHaveText("2 / 2")
  await expect(pinned).toHaveAttribute("aria-pressed", "true")
  await shot("restored")

  stage = "切换隔离作品至玄墨主题"
  await page.getByRole("button", { name: "账号菜单" }).click()
  await page.getByRole("menuitem", { name: "设置", exact: true }).click()
  await button("外观").click()
  await button("玄墨").click()
  await expect(page.locator("html")).toHaveClass(/\bink\b/)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  stage = "先隐藏聊天栏，再展开与还原"
  await button("进入全屏").click()
  await expect.poll(async () => (await widths())[1]).toBe(0)
  await expect(page.locator(".content-drawer-viewport[inert]")).toHaveCount(0)
  const noChat = await widths()
  await expand()
  await checkExpanded()
  await page.mouse.move(80, 130)
  await shot("ink")
  await collapse()
  await restored(noChat)
  await button("退出全屏").click()
  await restored(custom)
  console.log("聊天预先隐藏及恢复后", noChat, await widths())

  stage = "两个角色分别展开，关闭当前页签"
  await expand()
  await tab(peer).click()
  await restored(custom)
  await page.locator(".character-panel:visible").getByRole("tab", { name: "人物关系" }).click()
  await expand()
  await checkExpanded()
  await expect(nodes).toHaveCount(1)
  await tab(center).click()
  await expect(pinned).toHaveAttribute("aria-pressed", "true")
  await checkExpanded()
  await tab(peer).click()
  await expect(nodes).toHaveCount(1)
  await tab(peer).hover()
  await button("关闭 " + peer).click()
  await expect(tab(peer)).toHaveCount(0)
  await checkExpanded()
  await expect(pinned).toHaveAttribute("aria-pressed", "true")

  stage = "展开中显示侧栏与隐藏内容"
  await button("显示左侧导航栏").click()
  await restored(custom)
  await expand()
  await button("显示 / 隐藏内容面板").click()
  await expect(page.locator(".dashboard-shell[data-canvas-expanded]")).toHaveCount(0)
  await expect.poll(async () => (await widths())[2]).toBe(0)
  await button("显示内容面板").click()
  await restored(custom)
  await expand()

  stage = "单击关系标签直接弹出并定位关系详情"
  await expect(pinned).toBeVisible()
  const tag = graph().locator(".crg-pair").filter({ has: page.locator('[data-graph-node="' + selected + '"]') })
    .locator("[data-graph-tag]").first()
  const label = await tag.getAttribute("data-graph-tag")
  await tag.click()
  const record = page.getByRole("dialog", { name: "关系详情", exact: true })
  await expect(record).toBeVisible()
  await expect(record.locator(".rel-detail h3").first()).toHaveText(selectedName)
  const target = record.locator('.rel-record[data-selected="true"] [data-side="in"]')
  await expect(target.locator(".rel-author")).toContainText(selectedName + "的记录")
  await expect(target.locator(".rel-author")).toContainText(label)
  await shot("record-detail")
  stage = "在图中编辑关系，检查暂存条与窗控分行"
  await target.getByRole("button", { name: "编辑", exact: true }).click()
  const edit = page.getByRole("dialog", { name: "编辑关系" })
  await edit.locator(".cm-content").first().click()
  await page.keyboard.insertText("一同修复书院的藏书。")
  await edit.getByRole("button", { name: "保存修改" }).click()
  await expect(edit).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  const after = await checkExpanded()
  const exit = page.getByTestId("staged-exit-button")
  const staged = page.getByTestId("staged-edit-button")
  await expect(exit).toBeVisible()
  await expect(staged).toBeVisible()
  for (const action of [exit, staged]) {
    const rect = await action.boundingBox()
    expect(rect.y).toBeGreaterThanOrEqual(after.caption.y + after.caption.height)
    expect(rect.y + rect.height).toBeLessThanOrEqual(after.canvas.y)
  }
  expect(after.canvas.y).toBeGreaterThan(before.canvas.y)
  await page.mouse.move(80, 130)
  await shot("staged")
  console.log("有暂存时标题、退出、修改、画布", after.caption, await exit.boundingBox(), await staged.boundingBox(), after.canvas)
  await exit.click()
  await expect(staged).toHaveCount(0)

  stage = "宽窄窗口切换与关闭展开页签"
  if (await button("收起画布").isVisible()) await collapse()
  await nav.getByText(peer, { exact: true }).click()
  await expect(tab(peer)).toHaveAttribute("aria-selected", "true")
  await tab(center).click()
  await expand()
  stage = "已隐藏的分隔线不抢画布拖动事件"
  await expect(graph().locator(".crg-pager")).toHaveText("1 / 2")
  await page.mouse.move(80, 130)
  await shot("ink-dense")
  // Pan directly across the former sidebar boundary. The invisible resize
  // handle must not steal this gesture or silently change the stored split.
  const panX = custom[0] + divider.width / 2
  const panY = (await graph().locator("[data-graph-canvas]").boundingBox()).y + 12
  await page.mouse.move(panX, panY)
  await page.mouse.down()
  await page.mouse.move(panX + 32, panY, { steps: 5 })
  await page.mouse.up()
  const pan = await graph().locator(".crg-camera").evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41)
  console.log("在旧分隔线处横向平移 32px 后，画布实际位移", pan)
  expect(Math.abs(pan - 32)).toBeLessThan(1)
  await button("适应画布").click()

  await collapse()
  await restored(custom)
  await expand()
  stage = "跨宽窄窗口"
  const wide = await page.evaluate(() => window.innerWidth)
  await resize(820, "narrow")
  await checkExpanded()
  await expect(graph().locator(".crg-pager")).toHaveText("1 / 2")
  await graph().getByRole("button", { name: "下一组" }).click()
  await expect(graph().locator(".crg-pager")).toHaveText("2 / 2")
  await shot("narrow")
  await resize(wide, "wide")
  await checkExpanded()
  await expect(graph().locator(".crg-pager")).toHaveText("2 / 2")
  await tab(center).hover()
  await button("关闭 " + center).click()
  await expect(tab(center)).toHaveCount(0)
  await expect(tab(peer)).toHaveAttribute("aria-selected", "true")
  await expect(page.locator(".dashboard-shell[data-canvas-expanded]")).toHaveCount(0)
  await expect(nav).toBeVisible()
  await expect(page.locator(".workspace-chat")).toBeVisible()
  expect(errors).toBe(0)
  console.log("通过 85 人全景、系统标题行、暂存条、固定选择、双页签与分栏还原")
} catch (error) {
  console.error("验收失败，阶段为" + stage, error.message.slice(0, 750))
  process.exitCode = 1
} finally {
  try {
    if (app) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {})
      await app.close()
    }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}
