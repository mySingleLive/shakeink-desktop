import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { _electron as electron, type Page } from "playwright-core"

// 真实 Electron + 真实主进程与渲染层；数据根、userData、单实例锁与日志目录全部隔离在临时目录。
// 不触碰用户数据，不使用真实模型与 Key。覆盖 docs/644 用例 MU-100/103/105 的可自动化部分。
const test = (name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 300_000 }, run)
const evidence = resolve("docs/evidence/menu-unification/electron")

async function launch() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "shakeink-menu-unification-")))
  const app = await electron.launch({
    args: [resolve(".")],
    cwd: process.cwd(),
    env: { ...process.env, SHAKEINK_TEST_ROOT: root },
    timeout: 150_000,
  })
  return { app, root }
}

async function openProfile(page:Page, ink = false) {
  // The first painted text can precede the onboarding dialog. Wait for the
  // real controls and the persisted selection before advancing the workflow.
  const dialog = page.getByRole("dialog", { name: "选择主题", exact: true })
  await dialog.waitFor({ state: "visible", timeout: 30_000 })
  if (ink) {
    const radio = dialog.getByRole("radio", { name: "玄墨", exact: true })
    await dialog.locator("label").filter({ has: page.getByRole("radio", { name: "玄墨", exact: true }) }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains("ink"), undefined, { timeout: 30_000 })
    assert.equal(await radio.isChecked(), true)
  }
  await dialog.getByRole("button", { name: "继续", exact: true }).click()
  const penName = page.getByRole("dialog", { name: "填写用户信息", exact: true }).locator('[aria-label="笔名"]')
  await penName.waitFor({ state: "visible", timeout: 30_000 })
  return penName
}

test("E-MU-01 真实 Electron：无原生下拉、文本右键为自绘统一菜单、主进程不弹原生菜单", async () => {
  const { app, root } = await launch()
  try {
    const page = await app.firstWindow({ timeout: 150_000 })
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    await page.waitForFunction(() => (document.body?.innerText ?? "").length > 0, undefined, { timeout: 120_000 })
    await mkdir(evidence, { recursive: true })

    // 主进程侧统计窗口内 Menu.popup 调用（系统菜单栏与辅助窗口不在本用例范围）。
    // 用 new Function 生成补丁，避免打包器给函数表达式注入 __name 辅助调用。
    await app.evaluate(({ Menu }) => {
      const scope = globalThis as unknown as { __menuPopups?: number }
      scope.__menuPopups = 0
      const original = Menu.prototype.popup as unknown as (...values: unknown[]) => unknown
      const patched = new Function('original', 'scope', 'return function () { scope.__menuPopups = (scope.__menuPopups || 0) + 1; return original.apply(this, arguments) }')(original, scope) as (...values: unknown[]) => unknown
      Menu.prototype.popup = patched as unknown as typeof Menu.prototype.popup
    })

    // 首启引导：进入含「笔名」输入框的一步。
    const penName = await openProfile(page)

    assert.equal(await page.evaluate(() => document.querySelectorAll("select, datalist").length), 0, "真实界面不得存在原生下拉")

    await penName.click({ button: "right" })
    await page.waitForSelector('[data-text-context-menu="true"]', { timeout: 10_000 })
    const menu = await page.evaluate(() => {
      const element = document.querySelector('[data-text-context-menu="true"]') as HTMLElement
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      return {
        role: element.getAttribute("role"),
        radius: style.borderRadius,
        padding: style.padding,
        zIndex: style.zIndex,
        items: element.querySelectorAll(".ui-menu-item").length,
        labels: [...element.querySelectorAll(".ui-menu-item .ui-menu-text")].map(node => node.textContent ?? ""),
        box: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      }
    })
    assert.equal(menu.role, "menu")
    assert.equal(menu.radius, "6px", "容器圆角必须是图一规格")
    assert.equal(menu.padding, "4px", "容器内边距必须是图一规格")
    assert.equal(menu.zIndex, "3100", "菜单层级令牌")
    assert.ok(menu.items >= 5, "文本菜单应包含引用/历史/剪贴板/选区分组")
    assert.ok(menu.labels.includes("复制") && menu.labels.includes("全选"), "菜单项文案必须来自真实命令表")
    assert.ok(menu.box.width > 0 && menu.box.height > 0, "菜单必须有可见尺寸")
    assert.ok(menu.box.left >= 0 && menu.box.top >= 0 && menu.box.left + menu.box.width <= menu.viewport.width && menu.box.top + menu.box.height <= menu.viewport.height, `菜单必须落在视口内（${JSON.stringify(menu.box)} / ${JSON.stringify(menu.viewport)}）`)
    // Playwright 的 page.screenshot 会触发窗口失焦，菜单按契约取消；用 CDP 直接抓图保留证据。
    const cdp = await page.context().newCDPSession(page)
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" })
    await writeFile(join(evidence, "text-context-menu.png"), Buffer.from(shot.data, "base64"))
    assert.equal(await page.locator('[data-text-context-menu="true"]').count(), 1, "抓图不得取消菜单")

    await page.keyboard.press("Escape")
    await page.waitForSelector('[data-text-context-menu="true"]', { state: "detached", timeout: 10_000 })

    // 非文本区域右键：不得回落系统原生菜单，也不得弹任何菜单。
    const prevented = await page.evaluate(() => {
      const target = document.querySelector(".desktop-dialog-overlay") ?? document.body
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
      target.dispatchEvent(event)
      return { prevented: event.defaultPrevented, menus: document.querySelectorAll('[data-text-context-menu="true"]').length }
    })
    assert.equal(prevented.prevented, true, "非文本区域右键必须被抑制")
    assert.equal(prevented.menus, 0, "非文本区域不得弹出菜单")

    assert.equal(await app.evaluate(() => (globalThis as unknown as { __menuPopups?: number }).__menuPopups ?? 0), 0, "窗口内不得出现原生菜单弹出")
    assert.deepEqual(errors, [], "真实运行不得有页面错误")
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true }).catch(() => {})
  }
})

test("E-MU-02 真实 Electron · 玄墨主题：同一菜单使用玄墨令牌", async () => {
  const { app, root } = await launch()
  try {
    const page = await app.firstWindow({ timeout: 150_000 })
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    await page.waitForFunction(() => (document.body?.innerText ?? "").length > 0, undefined, { timeout: 120_000 })
    await mkdir(evidence, { recursive: true })

    const penName = await openProfile(page, true)

    await penName.click({ button: "right" })
    await page.waitForSelector('[data-text-context-menu="true"]', { timeout: 10_000 })
    const menu = await page.evaluate(() => {
      const element = document.querySelector('[data-text-context-menu="true"]') as HTMLElement
      const style = getComputedStyle(element)
      return {
        theme: document.documentElement.className,
        background: style.backgroundColor,
        color: style.color,
        radius: style.borderRadius,
        padding: style.padding,
      }
    })
    assert.ok(menu.theme.includes("ink"), `应处于玄墨主题（当前 ${menu.theme}）`)
    assert.equal(menu.background, "rgb(23, 19, 18)", "玄墨菜单底色必须取 --popover")
    assert.equal(menu.color, "rgb(236, 231, 225)", "玄墨菜单文字必须取 --popover-foreground")
    assert.equal(menu.radius, "6px")
    assert.equal(menu.padding, "4px")

    const cdp = await page.context().newCDPSession(page)
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" })
    await writeFile(join(evidence, "text-context-menu-ink.png"), Buffer.from(shot.data, "base64"))
    assert.deepEqual(errors, [], "真实运行不得有页面错误")
  } finally {
    await app.close().catch(() => {})
    await rm(root, { recursive: true, force: true }).catch(() => {})
  }
})
