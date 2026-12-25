import test from "node:test"
import assert from "node:assert/strict"
import {PROJECT_ABOUT_LINK_ERROR_SCRIPT, projectAboutHtml} from '../../desktop/main/project-about'
import { chromium } from "playwright-core"

test("TS-ABOUT standalone production About document prevents selecting all UI text", async () => {
  const template = projectAboutHtml('0.synthetic','paper')
  const browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) })
  try {
    const page = await browser.newPage({ viewport: { width: 440, height: 380 } })
    await page.route("**/*", route => route.abort())
    await page.setContent(template)
    assert.equal(await page.locator("body").evaluate(el => getComputedStyle(el).userSelect), "none")
    // The failure notice is initially hidden. Exercise the same path that
    // exposes it when opening an external link fails in the main process.
    const alert = page.locator("#link-error")
    assert.equal(await alert.getAttribute("hidden"), "")
    assert.equal(await alert.isVisible(), false)
    await page.evaluate(PROJECT_ABOUT_LINK_ERROR_SCRIPT)
    assert.equal(await page.getByRole("alert").isVisible(), true)
    assert.equal(await page.locator("h1").innerText(), "玄印写作")
    assert.equal(await page.locator("p").filter({hasText:"0.synthetic"}).count(), 1)
    for (const node of await page.locator("h1,p,small").all()) {
      await node.scrollIntoViewIfNeeded()
      assert.equal(await node.evaluate(el => getComputedStyle(el).userSelect), "none")
      await page.evaluate(() => window.getSelection()?.removeAllRanges())
      const box = await node.boundingBox(); assert.ok(box)
      await page.mouse.move(box.x + 3, box.y + box.height / 2); await page.mouse.down()
      await page.mouse.move(box.x + Math.min(box.width - 3, 170), box.y + box.height / 2, { steps: 10 }); await page.mouse.up()
      assert.equal(await page.evaluate(() => window.getSelection()?.toString()), "")
      await node.dblclick(); assert.equal(await page.evaluate(() => window.getSelection()?.toString()), "")
    }
  } finally { await browser.close() }
})
