// 设计稿自检：离线打开 index.html，采集两主题整页截图与一个打开态截图，并报告页面错误。
// 用法：node design/menu-unification/capture-preview.mjs
// 仅检查设计产物，不启动 HTTP 服务、不接触产品代码与真实数据。
import { chromium } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const url = pathToFileURL(path.join(dir, "index.html")).href;
const errors = [];

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const page = await context.newPage();
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });

await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(dir, "preview-ink.png"), fullPage: true });
await page.locator(".ref").screenshot({ path: path.join(dir, "preview-ref.png") });

await page.click('#themeSeg button[data-theme="paper"]');
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(dir, "preview-paper.png"), fullPage: true });

await page.click('#themeSeg button[data-theme="ink"]');
// 先滚动到位再点击：弹层按契约在页面滚动时关闭，滚动事件可能晚于点击到达
const trigger = page.locator('[data-open="menu-event"]');
await trigger.scrollIntoViewIfNeeded();
await page.waitForTimeout(250);
await trigger.click();
await page.waitForTimeout(200);
await page.hover('#menu-event .m-item[data-sub]');
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(dir, "preview-open.png") });

const checks = {
  refMenuItems: await page.locator("#menu-ref .m-item").count(),
  refSeparators: await page.locator("#menu-ref .m-sep").count(),
  openMenus: await page.locator(".m:not([hidden])").count(),
  submenuOpen: await page.locator("#menu-event-sub:not([hidden])").count(),
  externalResources: await page.evaluate(() =>
    [...document.querySelectorAll("script[src],link[href],img[src]")].map((el) => el.getAttribute("src") || el.getAttribute("href")).filter(Boolean)),
};

await browser.close();
const report = { url, checks, errors };
fs.writeFileSync(path.join(dir, "preview-checks.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (errors.length) process.exitCode = 1;
