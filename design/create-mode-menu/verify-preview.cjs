const { chromium } = require("playwright");
const path = require("path");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1240, height: 1000 }, deviceScaleFactor: 2 });
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto("file://" + path.resolve(__dirname, "index.html"));
  const shot = name => page.locator(".stage").screenshot({ path: path.resolve(__dirname, `preview-${name}.png`) });
  for (const theme of ["ink", "paper"]) {
    await page.click(theme === "ink" ? "#t-ink" : "#t-paper");
    for (const k of ["empty", "hover", "noname", "novel", "work"]) { await page.click(`.chip[data-k="${k}"]`); await shot(`${theme}-${k}`) }
    await page.click(".chip[data-k='empty']"); await page.hover("#go"); await page.click("[data-m='chat']"); await shot(`${theme}-chat`)
    await page.click(".chip[data-k='empty']"); await page.click("#go"); await shot(`${theme}-wizard`)
    await page.click("#opt-draft"); await page.hover("#go"); await page.click("[data-m='chat']"); await shot(`${theme}-confirm`); await page.click("#opt-draft")
    await page.screenshot({ path: path.resolve(__dirname, `preview-${theme}.png`), fullPage: true });
  }
  await page.click(".chip[data-k='noname']");
  const noMenu = await page.locator("#go-menu").count();
  const disabled = await page.locator("#go").isDisabled();
  await page.click(".chip[data-k='empty']"); await page.focus("#go"); await page.keyboard.press("ArrowDown");
  const focused = await page.evaluate(() => document.activeElement?.dataset.m);
  await page.keyboard.press("Escape"); const closed = await page.locator("#go-menu").isHidden();
  console.log(JSON.stringify({ errors, noMenu, disabled, focused, closed }));
  await browser.close();
})();
