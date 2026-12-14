import assert from "node:assert/strict"
import { test } from "node:test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"
import { expect } from "@playwright/test"

/* docs/639 EB-01..EB-05: the real panel and root error boundaries with an injected throwing child. React, the boundary
 * components and the tabs store are real; only the panel body is a stand-in. Synthetic data only. */
const THROW_MARK = "PANEL_FIXTURE_THROW"

const stylesheet = (async () => {
  const path = resolve("src/app/globals.css")
  const [globals, desktop] = await Promise.all([readFile(path, "utf8"), readFile(resolve("src/app/desktop.css"), "utf8")])
  return (await postcss([tailwindcss()]).process(`${globals}\n${desktop}`, { from: path })).css
})()

const bundle = build({
  stdin: { loader: "tsx", resolveDir: process.cwd(), sourcefile: "panel-error-boundary-fixture.tsx", contents: `
import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {PanelErrorBoundary} from './src/components/layout/PanelErrorBoundary';
import {RootErrorBoundary} from './src/components/layout/RootErrorBoundary';
import {useTabsStore} from './src/stores/tabs';
const MARK='${THROW_MARK}';
let serial=0;
function Panel({id,fault}){const instance=useRef(++serial);if(fault)throw new Error(MARK+': 作品内容不应出现');return <section data-panel={id} data-instance={instance.current}>面板内容 {id}</section>}
globalThis.mountPanelBoundary=()=>{
  useTabsStore.setState({tabs:[{id:'tab-a',type:'worldline',novelId:'isolated',title:'世界线'}],activeTabId:'tab-a',activationNonce:1,previousTabIds:[],subTabs:{},panelFocus:null});
  function App(){
    const[fault,setFault]=useState(false),[clicks,setClicks]=useState(0);
    globalThis.setFault=v=>flushSync(()=>setFault(v));
    return <div>
      <PanelErrorBoundary tabId='tab-a'><Panel id='guarded' fault={fault}/></PanelErrorBoundary>
      <Panel id='sibling' fault={false}/>
      <button aria-label='兄弟按钮' onClick={()=>setClicks(c=>c+1)}>兄弟按钮</button>
      <output data-clicks>{clicks}</output>
    </div>;
  }
  const root=createRoot(document.getElementById('app'));flushSync(()=>root.render(<App/>));
  globalThis.boundaryState=()=>useTabsStore.getState();
  globalThis.unmountBoundary=()=>flushSync(()=>root.unmount());
};
globalThis.mountRootBoundary=()=>{
  globalThis.reloads=0;
  function Thrower(){throw new Error(MARK+': 顶层抛错')}
  const root=createRoot(document.getElementById('app'));
  flushSync(()=>root.render(<RootErrorBoundary onReload={()=>{globalThis.reloads++}}><Thrower/></RootErrorBoundary>));
  globalThis.unmountRoot=()=>flushSync(()=>root.unmount());
};
` },
  bundle: true, platform: "browser", format: "iife", write: false, outfile: "panel-error-boundary-fixture.js", tsconfig: "tsconfig.json",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "local-css", ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" },
}).then(result => ({
  js: result.outputFiles!.find(file => file.path.endsWith(".js"))!.text,
  css: result.outputFiles!.filter(file => file.path.endsWith(".css")).map(file => file.text).join("\n"),
}))

async function withBoundary(browser: Browser, mount: string, body: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } })
  const pageErrors: string[] = [], consoleErrors: string[] = []
  page.setDefaultTimeout(5000)
  page.on("pageerror", error => pageErrors.push(error.message))
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()) })
  try {
    await page.route("**/*", route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: "text/html", body: '<html class="paper"><body><div id="app"></div></body></html>' })
      : route.abort())
    await page.goto("http://127.0.0.1:1/panel-error-boundary")
    const compiled = await bundle
    await page.addStyleTag({ content: `${await stylesheet}\n${compiled.css}` })
    await page.addScriptTag({ content: compiled.js })
    await page.evaluate(name => (window as any)[name](), mount)
    await body(page)
    assert.deepEqual(pageErrors, [], "no uncaught page errors")
    assert.deepEqual(consoleErrors.filter(text => !text.includes(THROW_MARK)), [], "only the expected fixture throw is logged")
  } finally {
    await page.evaluate(() => { (window as any).unmountBoundary?.(); (window as any).unmountRoot?.() }).catch(() => {})
    await page.close()
  }
}

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
test.after(async () => { await browser?.close() })

test("EB-01: a panel render error shows the fallback and leaves the rest of the page interactive", () => withBoundary(browser, "mountPanelBoundary", async page => {
  const sibling = await page.locator('[data-panel="sibling"]').getAttribute("data-instance")
  await page.evaluate(() => (window as any).setFault(true))
  await expect(page.getByRole("alert")).toBeVisible()
  await expect(page.getByText("这个面板显示时出现异常")).toBeVisible()
  await expect(page.locator('[data-panel="guarded"]')).toHaveCount(0)
  await expect(page.getByRole("button", { name: "重试" })).toBeVisible()
  await expect(page.getByRole("button", { name: "关闭标签页" })).toBeVisible()
  await page.getByRole("button", { name: "兄弟按钮" }).click()
  await expect(page.locator("[data-clicks]")).toHaveText("1")
  assert.equal(await page.locator('[data-panel="sibling"]').getAttribute("data-instance"), sibling)
}))

test("EB-02: retry remounts the panel once the fault is gone", () => withBoundary(browser, "mountPanelBoundary", async page => {
  const guarded = page.locator('[data-panel="guarded"]')
  const first = await guarded.getAttribute("data-instance")
  const sibling = await page.locator('[data-panel="sibling"]').getAttribute("data-instance")
  await page.evaluate(() => (window as any).setFault(true))
  await expect(page.getByRole("alert")).toBeVisible()
  await page.evaluate(() => (window as any).setFault(false))
  await page.getByRole("button", { name: "重试" }).click()
  await expect(guarded).toBeVisible()
  assert.notEqual(await guarded.getAttribute("data-instance"), first)
  assert.equal(await page.locator('[data-panel="sibling"]').getAttribute("data-instance"), sibling)
}))

test("EB-03: closing the tab from the fallback removes it from the tab store", () => withBoundary(browser, "mountPanelBoundary", async page => {
  await page.evaluate(() => (window as any).setFault(true))
  await page.getByRole("button", { name: "关闭标签页" }).click()
  const tabs = await page.evaluate(() => (window as any).boundaryState().tabs.map((tab: { id: string }) => tab.id))
  assert.deepEqual(tabs, [])
}))

test("EB-04: the fallback never shows the thrown message", () => withBoundary(browser, "mountPanelBoundary", async page => {
  await page.evaluate(() => (window as any).setFault(true))
  await expect(page.getByRole("alert")).toBeVisible()
  const text = await page.evaluate(() => document.body.innerText)
  assert.ok(!text.includes("作品内容不应出现"), text)
  assert.ok(text.includes("这个面板显示时出现异常"), text)
}))

test("EB-05: the root fallback explains the reload and calls the injected reload", () => withBoundary(browser, "mountRootBoundary", async page => {
  await expect(page.getByRole("alert")).toBeVisible()
  await expect(page.getByText("界面出现异常")).toBeVisible()
  await expect(page.getByText(/重新载入会丢弃尚未保存的草稿/)).toBeVisible()
  await expect(page.getByText(/若反复出现，请关闭后重新打开应用。/)).toBeVisible()
  await page.getByRole("button", { name: "重新载入" }).click()
  assert.equal(await page.evaluate(() => (window as any).reloads), 1)
}))
