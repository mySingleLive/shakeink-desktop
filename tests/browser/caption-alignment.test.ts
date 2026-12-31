import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { test } from "node:test"
import { build } from "esbuild"
import ts from "typescript"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"
import { desktopMenu } from "../../desktop/shared/command-registry"

// Real header JSX, controls, ContentTabs and Group/Shell. Only unrelated
// business bodies, AI/recovery effects and command registration are omitted.
const source = ts.createSourceFile("ChatPanel.tsx", readFileSync("src/components/layout/ChatPanel.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
let header = ""
function visit(node: ts.Node) {
  if (ts.isJsxElement(node)) {
    const attr = node.openingElement.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(source) === "className")
    if (attr && ts.isJsxAttribute(attr) && attr.initializer && ts.isStringLiteral(attr.initializer) && /\bdesktop-drag\b/.test(attr.initializer.text) && /\bh-11\b/.test(attr.initializer.text)) header = node.getText(source)
  }
  ts.forEachChild(node, visit)
}
visit(source); assert(header)
// Keep the real caption a direct child of chatpane, as in ChatPanel. A
// display:contents wrapper changes app-region scope despite identical geometry.
assert(header.startsWith('<div ')); header = header.replace(/^<div /, '<div id="chat-header" ')
const cssPath = resolve("src/app/globals.css")
const stylesheet = postcss([tailwindcss()]).process(readFileSync(cssPath, "utf8"), { from: cssPath }).then(r => r.css + "\n" + readFileSync("src/app/desktop.css", "utf8"))
const chat = `import React from 'react';import {PanelLeft,PanelRight,MessageSquare} from 'lucide-react';import {useDesktopStore} from './src/stores/desktop';import {NavigationLabel} from './src/components/layout/NavigationLabel';
export function ChatPanel({sidebarHidden=true,contentHidden=true,onShowSidebar,onShowContent}) {
 const desktopBootstrap=useDesktopStore(s=>s.bootstrap),messages=[{id:'isolated'}],currentConversation={title:'隔离会话'};
 return <div className='chatpane flex h-full flex-col'>${header}<div data-chat-body>正文夹具</div></div>;
}`
const sidebar = `import React from 'react';import {SidebarWindowControls} from './src/components/desktop/WindowControls';
export function SidebarTree({onToggleSidebar}){return <><SidebarWindowControls onToggleSidebar={onToggleSidebar}/><div data-sidebar-body>目录夹具</div></>}`
const bundle = build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {DashboardShell} from './src/components/layout/DashboardShell';
import {ContentTabs} from './src/components/layout/ContentTabs';
import {SidebarWindowControls,WindowsMenuControl} from './src/components/desktop/WindowControls';
import {ChatPanel} from 'caption-chat';import {useDesktopStore} from './src/stores/desktop';import {useTabsStore} from './src/stores/tabs';
import {desktopWorkspaceDraftSource} from './src/lib/desktop/workspace-draft-source';
import {mountDesktopNavigation} from './src/lib/desktop/navigation-runtime';
window.mountCaption=({platform,zoom,font,count,shell})=>{
 const calls=[];window.desktop={command:id=>{calls.push(id);return Promise.resolve()}};
 document.body.dataset.platform=platform??'web';document.documentElement.style.fontSize=(16*font/14)+'px';document.documentElement.style.setProperty('--desktop-caption-zoom',String(zoom));
 useDesktopStore.setState({bootstrap:platform?{platform,settings:{appearance:{zoom}}}:null});
 const snapshot={canBack:true,canForward:true,pending:false};mountDesktopNavigation({getSnapshot:()=>snapshot,subscribe:()=>()=>{},dispose(){}});
 window.addEventListener('desktop:navigate',e=>calls.push(e.detail));
 const tabs=Array.from({length:count},(_,i)=>({id:'theme:n'+i,type:'theme',novelId:'n'+i,title:'隔离面板 '+i}));
 const layout={version:1,narrowPane:'content',contentVisible:true,sidebarVisible:true,chatVisible:true,sizes:{sidebar:20,chat:35,content:45},lastContentSize:45,lastSidebarSize:20,lastChatSize:35};
 desktopWorkspaceDraftSource.restore({version:1,tabs,activeTabId:tabs[0]?.id??null,subTabs:{},layout:shell?layout:null});
 const query=new QueryClient({defaultOptions:{queries:{retry:false}}});query.setQueryData(['novels'],{novels:[],unavailableWorks:[]});
 const root=createRoot(document.getElementById('app'));flushSync(()=>root.render(<QueryClientProvider client={query}>
 {shell?<DashboardShell user={{id:'isolated-author',name:'隔离作者',email:''}}/>:
 <div style={{display:'flex',height:500}}><div style={{width:'20%'}}><SidebarWindowControls onToggleSidebar={()=>calls.push('sidebar')}/></div>
 <div style={{width:'35%'}}><ChatPanel onShowSidebar={()=>calls.push('restore-sidebar')} onShowContent={()=>calls.push('restore-content')}/></div>
 <div style={{width:'45%'}}><ContentTabs fullscreen={false} onToggleFullscreen={()=>calls.push('fullscreen')} onToggleContent={()=>calls.push('hide-content')}/></div></div>}
 <WindowsMenuControl/></QueryClientProvider>));window.captionFixture={calls,state:()=>useTabsStore.getState()};
};` }, bundle: true, platform: "browser", format: "iife", write: false, tsconfig: "tsconfig.json", plugins: [{ name: "caption-business-boundaries", setup(api) {
  api.onResolve({ filter: /^(caption-chat|\.\/(ChatPanel|SidebarTree)|@\/lib\/desktop\/use-command-target|@\/components\/content\/(registry|StagedSaveSurface|StoryWorkflowPanel))$/ }, args => ({ path: args.path, namespace: "caption-fixture" }))
  api.onLoad({ filter: /.*/, namespace: "caption-fixture" }, args => ({ loader: "tsx", resolveDir: process.cwd(), contents: args.path === "caption-chat" || args.path === "./ChatPanel" ? chat : args.path === "./SidebarTree" ? sidebar : args.path.endsWith("use-command-target") ? "export function useDesktopCommands(){}" : `import React from 'react';export const renderTabContent=tab=><p data-panel-body>{tab.title}</p>;export const StagedSaveSurface=({children})=>children;export const StagedInterceptionBootstrap=()=>null;export const StorySources=()=>null;export const StoryActivityBanner=()=>null;export const StoryLivePreview=()=>null;` }))
} }] }).then(r => r.outputFiles![0].text)
const controllerBundle = build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {useDesktopStore} from './src/stores/desktop';
import {WindowsMenuControl} from './src/components/desktop/WindowControls';
import {DesktopCommandController} from './src/components/desktop/DesktopCommandController';
(window as any).mountController=(platform,shortcuts={})=>{
 const calls: string[]=[];(window as any).desktop={command:(id:string)=>{calls.push(id);return Promise.resolve()},readClipboardText:async()=>'',writeClipboardText:async()=>true};
 useDesktopStore.setState({bootstrap:{platform,settings:{appearance:{zoom:1},shortcuts:{darwin:shortcuts,win32:shortcuts}}} as any});
 const input=document.createElement('textarea');input.id='menu-target';input.value='abcdef';document.body.appendChild(input);
 const root=createRoot(document.getElementById('app')!);flushSync(()=>root.render(<><WindowsMenuControl/><DesktopCommandController/></>));
 input.focus();(window as any).controllerFixture={calls,input};
};` }, bundle: true, platform: "browser", format: "iife", write: false, tsconfig: "tsconfig.json" }).then(r => r.outputFiles![0].text)
let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
test.after(async () => { await browser?.close() })
async function scenario(platform: "win32" | "darwin" | null, zoom: number, font: number, count: number, shell: boolean, width: number, run: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: Math.round(width / zoom), height: 800 } }), errors: string[] = []
  page.on("pageerror", e => errors.push(e.message))
  try {
    await page.route("**/*", r => r.abort()); await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ content: await stylesheet }); await page.addScriptTag({ content: await bundle })
    await page.evaluate(args => (window as any).mountCaption(args), { platform, zoom, font, count, shell })
    await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    assert.deepEqual(errors, [], "Real caption fixture renders without page errors")
    await run(page); assert.deepEqual(errors, [])
  } finally { await page.close() }
}
async function controllerScenario(platform: "win32" | "darwin", run: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 800 } }), errors: string[] = []
  page.on("pageerror", e => errors.push(e.message))
  try {
    await page.route("**/*", r => r.abort()); await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ content: await stylesheet }); await page.addScriptTag({ content: await controllerBundle })
    await page.evaluate(platform => (window as any).mountController(platform), platform)
    await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    assert.deepEqual(errors, [], "Real command controller fixture renders without page errors")
    await run(page); assert.deepEqual(errors, [])
  } finally { await page.close() }
}
async function aligned(page: Page, zoom: number, selector: string) {
  const result = await page.locator(selector).evaluateAll(els => els.filter(el => el.getBoundingClientRect().width > 0).map(el => {
    const r = el.getBoundingClientRect(), tab = el.closest('[role="tab"]'), button = el.closest('button')
    const expectedSize = el.tagName.toLowerCase() === 'svg' ? (tab ? button ? 12 : 14 : 16) : tab ? 15 : el.closest('.content-tabs') ? 24 : 28
    return { label: el.getAttribute("aria-label") ?? el.tagName, top: r.top, center: r.top + r.height / 2, width: r.width, height: r.height, expectedSize, expectedCenter: tab ? 22 : 16 }
  }))
  assert(result.length > 0, "Expected visible real controls")
  for (const r of result) {
    assert(r.top >= -.01, `Control clips above window: ${JSON.stringify(r)}`)
    assert(Math.abs(r.center * zoom - r.expectedCenter) <= .6, `Caption center mismatch: ${JSON.stringify({ ...r, zoom, dipCenter: r.center * zoom })}`)
    assert(Math.abs(r.width * zoom - r.expectedSize) < .1 && Math.abs(r.height * zoom - r.expectedSize) < .1, `Caption size changed: ${JSON.stringify({ ...r, zoom })}`)
    assert(Math.abs(r.top * zoom - (r.expectedCenter - r.expectedSize / 2)) <= .6, `Caption position changed: ${JSON.stringify({ ...r, zoom })}`)
  }
  return result.length
}
const controls = ".desktop-sidebar-controls button,.desktop-sidebar-controls svg,#chat-header button,#chat-header svg,.content-tabs > .desktop-drag button,.content-tabs > .desktop-drag svg,[data-desktop-menu-button],[data-desktop-menu-button] svg"
test("ALIGN-01 HEIGHT-01 real Windows headers share 44 DIP while every top button keeps its native position and size across zoom/fonts/Tab states", async () => {
  for (const zoom of [.75, 1, 1.25, 1.5, 2]) for (const font of [11, 14, 24]) for (const count of [0, 1, 8])
    await scenario("win32", zoom, font, count, false, 1440, async page => {
      const total = await aligned(page, zoom, controls); assert(total >= 14)
      const heights = await page.locator(".desktop-sidebar-controls,#chat-header,.content-tabs > .desktop-drag").evaluateAll(els => els.map(el => el.getBoundingClientRect().height))
      assert.equal(heights.length, 3); assert(heights.every(h => Math.abs(h * zoom - 44) < .1), `Header height: ${JSON.stringify({ heights, zoom })}`)
      const bodyTops = await page.locator('[data-chat-body],.content-tabs > .min-h-0').evaluateAll(els => els.map(el => el.getBoundingClientRect().top))
      assert.equal(bodyTops.length, 2); assert(bodyTops.every(top => Math.abs(top * zoom - 44) < .1), `Body starts before header bottom: ${JSON.stringify({ bodyTops, zoom })}`)
      const tabGeometry = await page.locator('[role="tab"]').evaluateAll(els => els.map(el => el.getBoundingClientRect().height))
      assert.equal(tabGeometry.length, count); assert(tabGeometry.every(h => Math.abs(h * zoom - 32) < .1))
      const overflow = await page.locator('[role="tablist"] > div').evaluateAll(els => els.map(el => ({ scroll: el.scrollHeight, client: el.clientHeight })))
      assert(overflow.every(r => r.scroll <= r.client + 1), `Tab vertical overflow: ${JSON.stringify(overflow)}`)
    })
})
test("ALIGN-02 original narrow Shell switches workspaces without pushing the visible caption row down", async () => {
  for (const [width, zoom] of [[760, 1], [1440, 2]]) await scenario("win32", zoom, 14, 1, true, width, async page => {
    const nav = page.getByRole("navigation", { name: "创作工作区" })
    assert((await nav.boundingBox())!.y > 700)
    await aligned(page, zoom, controls)
    for (const [label, pane] of [["作品目录", "sidebar"], ["返回对话", "chat"], ["查看内容", "content"]]) {
      await nav.getByRole("button", { name: label, exact: true }).click()
      await page.locator(`.dashboard-shell[data-narrow-pane=${pane}]`).waitFor()
      await aligned(page, zoom, controls)
    }
  })
})
test("ALIGN-03 aligned controls retain navigation, menu, fullscreen, panel hide and Tab close handlers", () => scenario("win32", 1.5, 24, 1, false, 1440, async page => {
  for (const label of ["后退", "前进", "展开或收起左侧导航栏", "显示左侧导航栏", "显示内容面板", "进入全屏", "显示 / 隐藏内容面板"])
    await page.getByRole("button", { name: label, exact: true }).click()
  const menuButton = page.getByRole("button", { name: "应用程序菜单", exact: true })
  await menuButton.click()
  assert.equal(await page.getByRole("menu", { name: "应用程序菜单" }).count(), 1)
  assert.equal(await menuButton.getAttribute("data-desktop-menu-button"), "true")
  // Enter/Space on the focused trigger toggle the self-drawn menu; no app.menu bridge call.
  await menuButton.press("Enter")
  assert.equal(await page.locator('[data-menu-surface="true"]').count(), 0)
  await menuButton.press("Space")
  assert.equal(await page.locator('[data-menu-surface="true"]').count(), 1)
  assert.deepEqual(await page.evaluate(() => (window as any).captionFixture.calls), [-1, 1, "sidebar", "restore-sidebar", "restore-content", "fullscreen", "hide-content"])
  await page.keyboard.press("Escape")
  assert.equal(await page.locator('[data-menu-surface="true"]').count(), 0)
  await page.getByRole("button", { name: "关闭 隔离面板 0", exact: true }).click()
  assert.equal(await page.getByRole("tab").count(), 0)
  await aligned(page, 1.5, controls)
  const regions = await page.locator("button").evaluateAll(els => els.map(el => getComputedStyle(el).getPropertyValue("-webkit-app-region")))
  assert(regions.every(r => r === "no-drag"))
}))
test("ALIGN-05 Windows app menu is self-drawn from desktopMenu, matches menuTemplate fields and dispatches renderer commands", () => scenario("win32", 1, 14, 0, false, 1440, async page => {
  const expected = desktopMenu("win32", {})
  await page.evaluate(() => { (window as any).__dispatched = []; window.addEventListener("desktop:command", event => (window as any).__dispatched.push((event as CustomEvent).detail)) })
  assert.equal(await page.locator("[data-desktop-menu-button]").count(), 1)
  const button = page.getByRole("button", { name: "应用程序菜单", exact: true })
  await button.click()
  assert.deepEqual(await page.evaluate(() => (window as any).captionFixture.calls), [])
  const menu = page.getByRole("menu", { name: "应用程序菜单" })
  await menu.waitFor()
  assert.equal(await menu.getAttribute("role"), "menu")
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), expected.map(group => group.label))
  for (const group of expected) {
    await menu.getByRole("menuitem", { name: group.label, exact: true }).hover()
    await page.waitForTimeout(170)
    const submenu = page.locator('[data-menu-surface="true"][data-submenu="true"]')
    assert.equal(await submenu.count(), 1)
    await submenu.waitFor()
    const rows = await submenu.locator('[role="menuitem"]').evaluateAll(els => els.map(el => ({
      label: el.querySelector(".ui-menu-text")?.textContent ?? "",
      shortcut: el.querySelector(".ui-menu-shortcut")?.textContent ?? "",
      disabled: el.hasAttribute("data-disabled"),
    })))
    assert.deepEqual(rows, group.items.map(item => ({ label: item.label, shortcut: item.binding ?? "", disabled: !item.enabled })), `Tree mismatch for ${group.id}`)
  }
  await menu.locator('[role="menuitem"][data-menu-group="file"]').hover()
  await page.locator('[role="menuitem"][data-command-id="file.templates"]').click()
  assert.deepEqual(await page.evaluate(() => (window as any).__dispatched), ["file.templates"])
  assert.deepEqual(await page.evaluate(() => (window as any).captionFixture.calls), [])
  await button.click()
  await menu.locator('[role="menuitem"][data-menu-group="edit"]').hover()
  await page.locator('[role="menuitem"][data-command-id="text.undo"]').click()
  assert.deepEqual(await page.evaluate(() => (window as any).__dispatched), ["file.templates", "text.undo"])
  assert.deepEqual(await page.evaluate(() => (window as any).captionFixture.calls), [])
  await button.click()
  await menu.locator('[role="menuitem"][data-menu-group="window"]').hover()
  await page.locator('[role="menuitem"][data-command-id="window.minimize"]').click()
  assert.deepEqual(await page.evaluate(() => (window as any).__dispatched), ["file.templates", "text.undo", "window.minimize"])
}))
test("WH-01 Windows 标题栏帮助菜单逐项转发到桌面桥且每次只执行一次", () => controllerScenario("win32", async page => {
  const button = page.getByRole("button", { name: "应用程序菜单" })
  const menu = page.getByRole("menu", { name: "应用程序菜单" })
  const expected: string[] = []
  for (const [label, id] of [
    ["官方网站", "help.website"], ["帮助文档", "help.docs"], ["常见问题", "help.faq"],
    ["问题反馈", "help.feedback"], ["关于玄印写作", "app.about"],
  ]) {
    await button.click()
    await menu.locator('[data-menu-group="help"]').hover()
    await page.getByRole("menuitem", { name: label, exact: true }).click()
    await menu.waitFor({ state: "hidden" })
    expected.push(id)
    assert.deepEqual(await page.evaluate(() => (window as any).controllerFixture.calls), expected, label)
  }
}))
test("WH-02 用户指南可通过命令打开，未知帮助命令不透传", () => controllerScenario("win32", async page => {
  await page.evaluate(() => {
    for (const detail of ["help.guide", "help.unknown"]) window.dispatchEvent(new CustomEvent("desktop:command", { detail }))
  })
  assert.deepEqual(await page.evaluate(() => (window as any).controllerFixture.calls), ["help.guide"])
}))
test("ALIGN-06 Windows menu commands open host groups and menu items route text.* in renderer / native commands through the bridge", async () => {
  await controllerScenario("win32", async page => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("desktop:command", { detail: "menu.file" })))
    const menu = page.getByRole("menu", { name: "应用程序菜单" }); await menu.waitFor()
    assert.equal(await menu.getAttribute("data-app-menu-group"), "file")
    assert.deepEqual(await menu.locator('[role="menuitem"]').evaluateAll(els => els.map(el => el.getAttribute("data-command-id"))), desktopMenu("win32", {}).find(group => group.id === "file")!.items.map(item => item.id))
    await page.locator('[role="menuitem"][data-command-id="file.templates"]').click()
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 30)))
    assert.deepEqual(await page.evaluate(() => (window as any).controllerFixture.calls), ["file.templates"])
    // Alt+E opens the edit group; text.selectAll executes in the input, not via window.desktop.command.
    await page.evaluate(() => { const input = (window as any).controllerFixture.input; input.focus(); input.setSelectionRange(0, 0); window.dispatchEvent(new KeyboardEvent("keydown", { key: "e", code: "KeyE", altKey: true, bubbles: true, cancelable: true })) })
    const editMenu = page.getByRole("menu", { name: "应用程序菜单" }); await editMenu.waitFor()
    assert.equal(await editMenu.getAttribute("data-app-menu-group"), "edit")
    await page.locator('[role="menuitem"][data-command-id="text.selectAll"]').click()
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 30)))
    assert.deepEqual(await page.evaluate(() => { const fixture = (window as any).controllerFixture; return { sel: [fixture.input.selectionStart, fixture.input.selectionEnd], calls: fixture.calls } }), { sel: [0, 6], calls: ["file.templates"] })
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("desktop:command", { detail: "menu.window" })))
    await page.locator('[role="menuitem"][data-command-id="window.minimize"]').click()
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 30)))
    assert.deepEqual(await page.evaluate(() => (window as any).controllerFixture.calls), ["file.templates", "window.minimize"])
    await page.mouse.move(1300, 700)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("desktop:command", { detail: "app.menu" })))
    const rootMenu = page.getByRole("menu", { name: "应用程序菜单" }); await rootMenu.waitFor()
    assert.equal(await rootMenu.getAttribute("data-app-menu-group"), "all")
    await page.keyboard.press("Escape")
    assert.equal(await page.locator('[data-menu-surface="true"]').count(), 0)
  })
  await controllerScenario("darwin", async page => {
    await page.evaluate(() => { window.dispatchEvent(new CustomEvent("desktop:command", { detail: "menu.file" })); window.dispatchEvent(new CustomEvent("desktop:command", { detail: "app.menu" })) })
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 30)))
    assert.equal(await page.locator('[data-menu-surface="true"]').count(), 0)
    assert.deepEqual(await page.evaluate(() => (window as any).controllerFixture.calls), [])
  })
})
for (const platform of [null, "darwin"] as const) test(`ALIGN-04 ${platform ?? "Web"} retains original 44 CSS px rows`, () => scenario(platform, 1, 14, 0, false, 1440, async page => {
  const heights = await page.locator(".desktop-sidebar-controls,#chat-header,.content-tabs > .desktop-drag").evaluateAll(els => els.map(el => el.getBoundingClientRect().height))
  assert.deepEqual(heights, [44, 44, 44]); assert.equal(await page.locator("[data-desktop-menu-button]").count(), 0)
}))
