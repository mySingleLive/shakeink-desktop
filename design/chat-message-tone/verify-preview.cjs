const { chromium } = require("playwright");
const path = require("path");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1240, height: 1000 }, deviceScaleFactor: 2 });
  await page.goto("file://" + path.resolve(__dirname, "index.html"));
  for (const theme of ["ink", "paper"]) {
    await page.click('[data-theme="' + theme + '"]');
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.resolve(__dirname, "preview-" + theme + ".png"), fullPage: true });
    await page.locator("section.case").nth(6).screenshot({ path: path.resolve(__dirname, "preview-case7-" + theme + ".png") });
  }
  await page.click('[data-theme="ink"]');
  const row = page.locator(".col.after [data-toggle]").first();
  await row.click();
  await page.waitForTimeout(120);
  const detailVisible = await row.locator("xpath=following-sibling::div[1]").isVisible();
  await page.locator("section.case").first().screenshot({ path: path.resolve(__dirname, "preview-case1-expanded.png") });
  await browser.close();
  console.log(JSON.stringify({ ok: true, detailVisible }));
})();
