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
    await page.click("#cancel");
    for (const k of ["none", "empty", "work", "novel", "other"]) { await page.click(`.chip[data-k="${k}"]`); await shot(`${theme}-${k}`) }
    await page.click("#cancel"); await page.click(".chip[data-k='empty']")
    await page.hover("#ai-btn"); await shot(`${theme}-ai-menu`)
    await page.click("#ai-brief"); await page.fill("#ai-req", "东方玄幻，主角是被逐出宗门的剑修\n四个字，带点古意"); await shot(`${theme}-ai-brief`)
    await page.click("#pop-cancel")
    await page.screenshot({ path: path.resolve(__dirname, `preview-${theme}.png`), fullPage: true });
  }
  await page.click("#cancel"); const addLabel = (await page.textContent("#add")).trim(); await page.click("#add");
  const disabledBefore = await page.locator("#go").isDisabled();
  await page.fill("#work-name", "雾港来信");
  const disabledAfter = await page.locator("#go").isDisabled();
  await page.click(".chip[data-k='novel']");
  const keptName = await page.inputValue("#work-name");
  // 快速起名
  await page.hover("#ai-btn"); await page.click("#ai-quick"); await page.waitForTimeout(1100);
  const quickName = await page.inputValue("#work-name");
  // 按要求起名：空要求不可用，⌘↩ 提交
  await page.hover("#ai-btn"); await page.click("#ai-brief");
  const briefDisabled = await page.locator("#pop-go").isDisabled();
  await page.fill("#ai-req", "剑修"); await page.keyboard.press("Meta+Enter"); await page.waitForTimeout(1100);
  const briefName = await page.inputValue("#work-name");
  await page.click(".chip[data-k='work']");
  await page.click(".chip[data-k='empty']"); await page.fill("#work-name", ""); await page.click("#ai-btn"); await page.waitForTimeout(1100); const clickName = await page.inputValue("#work-name"); await page.click(".chip[data-k='work']"); const aiHiddenOnWork = await page.locator("#ai-anchor").isHidden();
  console.log(JSON.stringify({ errors, addLabel, disabledBefore, disabledAfter, keptName, quickName, briefDisabled, briefName, aiHiddenOnWork, clickName, title: await page.textContent("#dlg-title") }));
  await browser.close();
})();
