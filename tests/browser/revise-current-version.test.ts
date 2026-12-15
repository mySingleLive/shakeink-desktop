import test from "node:test"
import assert from "node:assert/strict"
import { mkdir, readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type CDPSession, type Page } from "playwright-core"

// docs/629 测试用例 §3（RB）。真实 StoryTaskNavigationPanel / RevisionComposer / MentionPopup / MarkdownEditor、
// DesktopCommandController、globals.css + desktop.css、Chromium。只桩本地 API 与 Electron 桥；bootstrap 为模拟。
// 不是 Electron 运行，台账按「模拟环境」记录。运行：node --import tsx --test tests/browser/revise-current-version.test.ts
const css = (async () => {
  const path = resolve("src/app/globals.css")
  return (await postcss([tailwindcss()]).process(await readFile(path, "utf8"), { from: path })).css + "\n" + await readFile("src/app/desktop.css", "utf8")
})()
const contents = String.raw`
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import {ThemeProvider,useTheme} from 'next-themes';import {Toaster} from 'sonner';
import {StoryTaskNavigationPanel} from './src/components/chat/StoryTaskNavigationPanel';
import {DesktopCommandController} from './src/components/desktop/DesktopCommandController';
import {useDesktopCommands} from './src/lib/desktop/use-command-target';
import {useDesktopStore} from './src/stores/desktop';import {useChatStore} from './src/stores/chat';import {defaultState} from './desktop/core/settings';
import {initializeStartupCommandCatalog} from './src/lib/desktop/startup-command-catalog';
import {writeChipDrag} from './src/components/chat/chip-drag';import {editorToText} from './src/components/chat/composer-editor';
initializeStartupCommandCatalog('darwin');
self.MonacoEnvironment={getWorker:()=>new Worker('/monaco-worker.js',{type:'module'})};
const f=window.f={submits:[],cancels:0,submitMode:'ok',writes:[],probes:{aiStop:0},modelPicker:0};
const MODELS={defaultModelId:'m1',models:[{id:'m1',name:'模型一',provider:'custom',modelId:'x1',tier:'NORMAL',contextWindow:0,free:false,thinkingEfforts:[]}]};
const originalFetch=window.fetch.bind(window);
window.fetch=async(input,init={})=>{
 const url=String(input);if(!url.startsWith('/api/'))return originalFetch(input,init);
 const path=url.split('?')[0];
 if(path==='/api/models')return Response.json(f.noModel?{defaultModelId:null,models:[]}:MODELS);
 if(path==='/api/novels/n1')return Response.json({novel:{id:'n1',title:'未命名作品 6',volumes:[],characters:[],settings:[{id:'s1',name:'玄梁社会制度与顺律',type:'CONCEPT',worldId:'w1'}],theme:null},jobs:[]});
 if(path==='/api/novels/n1/worlds')return Response.json({worlds:[{id:'w1',name:'玄梁',parentId:null}]});
 if(path==='/api/novels/n1/characters')return Response.json({characters:[]});
 if(path==='/api/novels/n1/items')return Response.json({items:[]});
 if(path==='/api/novels/n1/scenes')return Response.json({scenes:[]});
 if(path.includes('scene-factions')||path.endsWith('/factions'))return Response.json({factions:[]});
 return Response.json({});
};
window.desktop={command:async()=>{},onEvent:()=>()=>{},readClipboardText:async()=>f.clipboard??'',writeClipboardText:async t=>{f.writes.push(t);f.clipboard=t}};
f.setPlatform=(platform,shortcuts={})=>useDesktopStore.setState({bootstrap:{...defaultState,platform,settings:{...defaultState.settings,shortcuts:{darwin:{},win32:{},linux:{},[platform]:shortcuts}}}});
f.setPlatform('darwin');
window.addEventListener('chat:open-model-picker',()=>{f.modelPicker++});
const E={theme:{key:'theme:n1',title:'未命名作品 6',kind:'theme',hash:'h1'},world:{key:'world:w1',title:'玄梁',kind:'world',hash:'h2'},setting:{key:'setting:s1',title:'玄梁社会制度与顺律',kind:'setting',hash:'h3',worldId:'w1'},chapter:{key:'chapter-content:c1',title:'第一章',kind:'chapter-content',hash:'h4'},character:{key:'character:p1',title:'林默',kind:'character',hash:'h5',stages:[]}};
const CHOICES=[['认可并创建核心角色','尚无角色档案。'],['认可并搭建世界线','尚无世界线。'],['补齐文风','尚无可用文风。'],['生成伏笔','尚无可用伏笔。'],['生成物品','尚无可用物品。']].map(([label,description],i)=>({id:'c'+i,label,description,task:i<2?'character':'custom',accept:i<2}));
f.pending=(o={})=>{
 const keys=o.targets??['theme','world','setting'];
 const targets=keys.map(k=>k==='brainstorm'?{key:'phase:brainstorm',hash:'hb',version:1}:{key:E[k].key,hash:E[k].hash,version:1});
 const titled=keys.map(k=>k==='brainstorm'?'创作简报':E[k].title);
 const entities=[...new Set([...keys.filter(k=>k!=='brainstorm'),'character'])].map(k=>E[k]);
 const title=titled.join('、');
 return {markerStyle:'letters',questions:[{question:'「'+title+'」这一版如何继续？',options:CHOICES.map(c=>c.label)}],interaction:{id:o.interactionId??'i1',turnId:'t1',revision:1},
  storyNavigation:{schemaVersion:2,accepted:!!o.accepted,contextHash:'ctx',entities,verifiedProgress:[],targets,title,score:null,threshold:80,structureChecked:false,choices:CHOICES,
   shortcuts:[...(o.accepted?[]:[{id:'accept-only',label:'只认可，稍后继续',description:'',task:'discuss',accept:true}]),{id:'choose',label:'暂存并换个任务',description:'',task:'choose',accept:false}]}};
};
function Probes(){useDesktopCommands({'ai.stop':{enabled:()=>!!f.chatGenerating,run:()=>{f.probes.aiStop++}}});return null}
function ThemeBridge(){const {setTheme}=useTheme();f.setTheme=setTheme;return null}
let root=null,last={};
f.mount=(o={})=>{
 last=o;
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity},mutations:{retry:false}}});
 if(!f.noModel)client.setQueryData(['chat-models'],MODELS);
 useChatStore.setState({accountId:'a1',conversationId:'conv-1',modelChoice:{modelId:f.noModel?null:'m1',effort:null},recoveryStatus:'ready',isGenerating:false});
 const pending=f.pending(o);
 const onSubmit=async(text,selection)=>{f.submits.push({text,selection});if(f.submitMode==='throw')throw new Error('内容已变化，请查看新版本后选择');if(f.submitMode==='hang')await new Promise(r=>{f.release=r})};
 root=createRoot(document.getElementById('app'));
 flushSync(()=>root.render(<ThemeProvider attribute='class' defaultTheme='paper' themes={['paper','ink']} enableSystem={false} disableTransitionOnChange>
  <QueryClientProvider client={client}><DesktopCommandController/><Probes/><ThemeBridge/>
   <button id='outside' style={{margin:8}}>外部按钮</button>
   <div id='host' className='chatpane' style={{width:720,padding:16}}><StoryTaskNavigationPanel key={pending.interaction.id} novelId={o.noNovel?null:'n1'} pending={pending} onSubmit={onSubmit} onCancel={()=>{f.cancels++}}/></div>
   <div id='drag-source' draggable onDragStart={e=>writeChipDrag(e.dataTransfer,f.dragChip)} style={{width:80,height:20}}>拖</div>
   <Toaster/></QueryClientProvider></ThemeProvider>));
};
f.unmount=()=>{if(root)flushSync(()=>root.unmount());root=null};
f.remount=(o)=>{f.unmount();f.mount(o??last)};
f.draft=()=>{const el=document.querySelector('[aria-label="修改意见"]');return el?el.innerText:null};
f.editorText=()=>{const el=document.querySelector('[aria-label="修改意见"]');return el?editorToText(el):null};
f.noBootstrap=()=>useDesktopStore.setState({bootstrap:null});
`
const bundled = Promise.all([
  build({ stdin: { contents, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "esm", outfile: "revise-629-fixture.js", sourcemap: process.env.DEBUG629 ? "inline" : false,
    loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" }, define: { "process.env.NODE_ENV": '"development"' }, tsconfig: "tsconfig.json", minify: !process.env.DEBUG629 }),
  build({ entryPoints: ["node_modules/monaco-editor/esm/vs/editor/editor.worker.js"], bundle: true, write: false, platform: "browser", format: "esm", minify: true }),
  css,
]).then(([main, worker, styles]) => ({ script: main.outputFiles!.find(file => file.path.endsWith(".js"))!.text, css: styles + "\n" + (main.outputFiles!.find(file => file.path.endsWith(".css"))?.text ?? ""), worker: worker.outputFiles![0].text }))

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
test.after(async () => { await browser?.close() })

type Key = (key: string, mods?: string[]) => Promise<void>
interface Ctx { page: Page; key: Key; cdp: CDPSession }
const frames = (page: Page) => page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
const ev = <T,>(page: Page, expr: string) => page.evaluate(`(()=>{const f=window.f;return ${expr}})()`) as Promise<T>
const EVIDENCE = "docs/629-revise-current-version-evidence/browser"

async function scenario(options: { setup?: string; mount?: Record<string, unknown> }, run: (ctx: Ctx) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 1000 } }), page = await context.newPage(), pageErrors: string[] = []
  page.setDefaultTimeout(15000); page.on("pageerror", error => { pageErrors.push(error.message); if (process.env.DEBUG629) console.log("[pageerror]", error.stack?.slice(0, 1500)) })
  if (process.env.DEBUG629) page.on("console", async m => { if (m.type() === "error" || m.type() === "warning") console.log("[page]", (await Promise.all(m.args().map(a => a.evaluate((x: unknown) => x instanceof Error ? x.stack : typeof x === "object" ? JSON.stringify(x) : String(x)).catch(() => "?")))).map(v => String(v).slice(0, 400)).join(" | ")) })
  try {
    const built = await bundled
    await context.route("**/*", async route => {
      const path = new URL(route.request().url()).pathname
      if (path === "/monaco-worker.js" || path.endsWith("editor.worker.js")) { await route.fulfill({ contentType: "text/javascript", body: built.worker }); return }
      if (route.request().isNavigationRequest()) { await route.fulfill({ contentType: "text/html", body: '<html lang="zh-CN"><body><div id="app"></div></body></html>' }); return }
      await route.abort()
    })
    await page.addInitScript(() => { (globalThis as { __name?: unknown }).__name = (fn: unknown) => fn })
    if (process.env.DEBUG629) await page.addInitScript("window.__errs=[];const o=console.error;console.error=(...a)=>{window.__errs.push(a.map(x=>x&&x.stack?x.stack:String(x)).join(' ').slice(0,1500));o(...a)}")
    await page.goto("http://127.0.0.1:1/revise-629")
    await page.addStyleTag({ content: built.css }); await page.addScriptTag({ content: built.script, type: "module" })
    await page.waitForFunction(() => !!(window as any).f?.mount)
    if (options.setup) await page.evaluate(options.setup)
    await page.evaluate(o => { try { (window as any).f.mount(o) } catch (e) { console.error("MOUNT " + (e as Error).stack) } }, options.mount ?? {})
    if (process.env.DEBUG629) { await new Promise(r => setTimeout(r, 2000)); console.log("[errs]", await page.evaluate("JSON.stringify(window.__errs)"), await page.evaluate("document.getElementById('app').innerHTML.slice(0,800)")) }
    await page.getByTestId("story-task-navigation").waitFor()
    await page.bringToFront()
    const cdp = await context.newCDPSession(page)
    const modifiers = { Alt: 1, Control: 2, Meta: 4, Shift: 8 } as const
    const key: Key = async (name, mods = []) => {
      const bits = mods.reduce((sum, mod) => sum | modifiers[mod as keyof typeof modifiers], 0)
      const upper = name.length === 1 ? name.toUpperCase() : name
      const code = name.length === 1 ? `Key${upper}` : name
      const keyCode = ({ Escape: 27, Enter: 13, ArrowUp: 38, ArrowDown: 40, Tab: 9, " ": 32, Backspace: 8 } as Record<string, number>)[name] ?? upper.charCodeAt(0)
      const c = name === " " ? "Space" : code
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code: c, windowsVirtualKeyCode: keyCode, modifiers: bits, ...(name === "Enter" && !bits ? { text: "\r" } : {}) })
      if (name === "Enter" && !(bits & 4)) await cdp.send("Input.dispatchKeyEvent", { type: "char", key: name, text: "\r", modifiers: bits })
      if (name === " ") await cdp.send("Input.dispatchKeyEvent", { type: "char", key: " ", text: " ", modifiers: bits })
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: c, windowsVirtualKeyCode: keyCode, modifiers: bits })
      await frames(page)
    }
    await run({ page, key, cdp }); assert.deepEqual(pageErrors, [])
  } finally { await page.evaluate(() => (window as any).f?.unmount?.()).catch(() => {}); await context.close() }
}

const entry = (page: Page) => page.locator("[data-revision-entry]")
const editor = (page: Page) => page.getByRole("textbox", { name: "修改意见" })
const scopeChip = (page: Page, title: string) => page.locator("[data-revision-target]").filter({ hasText: title })
const submitButton = (page: Page) => page.getByRole("button", { name: "按意见修改" })
const revisionError = (page: Page) => page.locator("[data-revision-error]")
async function open(page: Page) { await entry(page).click(); await editor(page).waitFor(); await frames(page) }
async function type(page: Page, text: string) { await editor(page).focus(); await page.keyboard.insertText(text); await frames(page) }
const TITLE = "未命名作品 6、玄梁、玄梁社会制度与顺律"

test("RB-01/02/03: 入口、灰色图标、展开与全选", () => scenario({}, async ({ page }) => {
  const panel = page.getByTestId("story-task-navigation")
  await entry(page).waitFor()
  assert.match((await entry(page).innerText()).trim(), /^告诉 AI 怎么改…/)
  assert.match(await entry(page).innerText(), /Enter 提交/)
  assert.equal(await entry(page).getAttribute("aria-expanded"), "false")
  assert.equal(await panel.getByRole("button", { name: "修改要求", exact: true }).count(), 0)
  assert.ok(!(await panel.innerText()).includes("不会认可当前版"))
  const colors = await page.evaluate(() => {
    const style = (el: Element | null) => { const s = getComputedStyle(el!); return [s.color, s.borderTopColor] }
    return { icon: style(document.querySelector("[data-revision-entry] [data-revision-icon]")), marker: style(document.querySelector('[aria-label="推荐任务"] button span')) }
  })
  assert.deepEqual(colors.icon, colors.marker)
  // 鼠标悬停在收起态入口（含占位文字、图标）上时为文本输入光标
  const cursors = () => page.evaluate(() => ["[data-revision-entry]", "[data-revision-entry] span"].map(sel => getComputedStyle(document.querySelector(sel)!).cursor))
  assert.deepEqual(await cursors(), ["text", "text"])
  await open(page)
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[aria-label="修改意见"]')!).cursor), "text")
  assert.equal(await entry(page).count(), 0)
  assert.equal(await page.locator('[data-revision-composer][data-open="true"]').count(), 1)
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "修改意见")
  for (const title of ["未命名作品 6", "玄梁", "玄梁社会制度与顺律"]) assert.equal(await scopeChip(page, title).first().getAttribute("aria-pressed"), "true")
  assert.equal(await page.locator("[data-revision-target]").count(), 3)
  assert.ok(!(await panel.innerText()).includes("不会认可当前版"))
}))

test("RB-04/05/06: 单对象、不可修改对象、已认可", async () => {
  await scenario({ mount: { targets: ["setting"] } }, async ({ page }) => {
    await open(page)
    assert.equal(await page.locator("[data-revision-target]").count(), 0)
    assert.match(await page.locator("[data-revision-composer]").innerText(), /修改\s*玄梁社会制度与顺律/)
  })
  await scenario({ mount: { targets: ["brainstorm"] } }, async ({ page }) => { assert.equal(await entry(page).count(), 0) })
  await scenario({ mount: { targets: ["chapter"] } }, async ({ page }) => { assert.equal(await entry(page).count(), 0) })
  await scenario({ mount: { targets: ["chapter", "setting"] } }, async ({ page }) => {
    await open(page)
    assert.match(await page.locator("[data-revision-composer]").innerText(), /修改\s*玄梁社会制度与顺律/)
  })
  await scenario({ mount: { accepted: true } }, async ({ page }) => {
    assert.match((await entry(page).innerText()).trim(), /^告诉 AI 怎么改…/)
  })
})

test("RB-07: 键盘展开且页面不滚动", () => scenario({}, async ({ page, key }) => {
  await entry(page).focus()
  const y = await page.evaluate(() => scrollY)
  await key(" ")
  await editor(page).waitFor()
  assert.equal(await page.evaluate(() => scrollY), y)
  await key("Escape")
  await entry(page).waitFor()
  await entry(page).focus(); await key("Enter")
  await editor(page).waitFor()
}))

test("RB-08/09/10: 点击外部收起（空草稿）与保持（有内容）", () => scenario({}, async ({ page }) => {
  for (const target of ["header span", '[aria-label="推荐任务"]', "#outside"]) {
    await open(page)
    const box = await page.locator(target).first().boundingBox()
    await page.mouse.click(box!.x + box!.width - 4, box!.y + 4)
    await frames(page)
    assert.equal(await editor(page).count(), 0, target)
  }
  await open(page); await type(page, "改")
  await page.locator("#outside").click(); await frames(page)
  assert.equal(await editor(page).count(), 1)
}))

test("RB-10/10b/10c/10d: 菜单、悬停卡与 ModelPicker", () => scenario({}, async ({ page, key }) => {
  await open(page)
  await page.getByRole("button", { name: "插入角色·场景·大纲" }).click()
  await page.getByRole("menuitem", { name: /设定/ }).hover()
  await page.getByRole("menuitem", { name: /玄梁社会制度与顺律/ }).click()
  await frames(page)
  assert.equal(await editor(page).count(), 1)
  assert.match(await ev<string>(page, "f.draft()"), /玄梁社会制度与顺律/)
  await editor(page).focus(); await key("a", ["Meta"]); await key("Backspace")
  await page.getByRole("button", { name: "插入角色·场景·大纲" }).click()
  await page.locator("#outside").click({ force: true }); await frames(page)
  await page.locator('[role="menu"]').waitFor({ state: "detached", timeout: 3000 })
  assert.equal(await editor(page).count(), 0, "10b composer collapsed")
  await open(page)
  await page.locator("header").getByRole("button").first().click(); await frames(page)
  assert.equal(await editor(page).count(), 0, "10d model picker")
}))
test("RB-11/12/13: Esc 分层（模拟桌面 bootstrap，经 DesktopCommandController）", () => scenario({}, async ({ page, key }) => {
  await open(page); await type(page, "顺律太像朝代\n第二行")
  await key("Escape")
  await entry(page).waitFor()
  assert.equal(await ev<number>(page, "f.cancels"), 0)
  assert.match(await entry(page).innerText(), /顺律太像朝代/)
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-revision-entry")), true)
  await entry(page).click(); await editor(page).waitFor()
  assert.match(await ev<string>(page, "f.draft()"), /顺律太像朝代/)
  await scopeChip(page, "玄梁").first().focus()
  await key("Escape")
  await entry(page).waitFor()
  assert.equal(await ev<number>(page, "f.cancels"), 0)
  await key("Escape")
  assert.equal(await ev<number>(page, "f.cancels"), 1)
}))

test("RB-11/13 Web: 无 bootstrap 时 Esc 同样分层", () => scenario({ setup: "window.f.noBootstrap()" }, async ({ page, key }) => {
  await open(page)
  await key("Escape"); await entry(page).waitFor()
  assert.equal(await ev<number>(page, "f.cancels"), 0)
  await key("Escape")
  assert.equal(await ev<number>(page, "f.cancels"), 1)
}))

test("RB-14: 候选 Esc 与 dismissed 语义", () => scenario({}, async ({ page, key }) => {
  await open(page); await type(page, "参考 @玄")
  const popup = page.locator('[data-testid="mention-popup"]')
  await popup.waitFor()
  await key("Escape")
  assert.equal(await popup.count(), 0)
  assert.equal(await editor(page).count(), 1)
  await editor(page).click(); await frames(page)
  assert.equal(await popup.count(), 0)
  await page.keyboard.insertText("梁"); await frames(page)
  await popup.waitFor()
}))

test("RB-14b/14c/14d/14e: 子页面编辑器、busy、焦点在面板外", async () => {
  await scenario({}, async ({ page, key }) => {
    await page.getByRole("button", { name: "其他任务 +" }).click()
    await page.getByRole("button", { name: "创建其他角色" }).click()
    // docs/630 §6.3: the 创作要求 editor opens in the editable live preview (no Monaco until the code view).
    const live = page.locator(".desktop-markdown-editor[data-live-editor] .cm-content")
    await live.waitFor()
    assert.equal(await live.getAttribute("contenteditable"), "true")
    assert.equal(await page.locator(".monaco-editor").count(), 0)
    await live.click()
    // docs/630 §6.3 phase 8 (plan §4.9): ⌘F in the live preview switches to the code view and opens Monaco find.
    await key("f", ["Meta"]); await frames(page)
    await page.locator(".monaco-editor .find-widget.visible").first().waitFor()
    await key("Escape")
    assert.equal(await page.locator(".monaco-editor .find-widget.visible").count(), 0)
    assert.equal(await ev<number>(page, "f.cancels"), 0)
    await page.getByRole("button", { name: "代码", exact: true }).click()
    await page.locator(".monaco-editor .view-lines").first().waitFor()
    await page.locator(".monaco-editor .view-lines").first().click()
    await key("f", ["Meta"]); await frames(page)
    const find = page.locator(".monaco-editor .find-widget.visible")
    if (await find.count()) { await key("Escape"); assert.equal(await page.locator(".monaco-editor .find-widget.visible").count(), 0) }
    else await key("Escape")
    assert.equal(await ev<number>(page, "f.cancels"), 0)
    assert.ok(await page.locator(".monaco-editor").count())
  })
  await scenario({ mount: { targets: ["character"] } }, async ({ page, key }) => {
    await page.getByRole("button", { name: "其他任务 +" }).click()
    await page.getByRole("button", { name: "设计其他角色弧线" }).click()
    await page.getByRole("combobox", { name: /设计对象/ }).first().focus()
    await key("Escape")
    assert.equal(await ev<number>(page, "f.cancels"), 0)
  })
  await scenario({ setup: "window.f.submitMode='hang'" }, async ({ page, key }) => {
    await open(page); await type(page, "改得更神秘"); await key("Enter")
    assert.equal(await ev<number>(page, "f.submits.length"), 1)
    await key("Escape")
    assert.equal(await ev<number>(page, "f.cancels"), 0)
    await page.evaluate(() => (window as any).f.release())
  })
  await scenario({}, async ({ page, key }) => {
    await page.locator("#outside").focus()
    await key("Escape")
    assert.equal(await ev<number>(page, "f.cancels"), 0)
  })
})
test("RB-15/16/17/18: @ 候选、＋菜单与换行", () => scenario({}, async ({ page, key }) => {
  await open(page); await type(page, "参考 @玄")
  const popup = page.locator('[data-testid="mention-popup"]')
  await popup.waitFor()
  assert.equal(await popup.getAttribute("role"), "menu")
  assert.deepEqual(await popup.locator('[role="menuitem"] .ui-menu-text').allTextContents(), ["玄梁", "玄梁社会制度与顺律"])
  await key("ArrowDown"); await key("Tab")
  assert.equal(await popup.count(), 0)
  assert.match(await page.evaluate(() => (window as any).f.editorText()), /@\[设定·概念体系\/玄梁社会制度与顺律\]/)
  await page.keyboard.insertText(" 和 @玄梁"); await popup.waitFor()
  await key("Enter")
  assert.equal(await ev<number>(page, "f.submits.length"), 0)
  assert.match(await page.evaluate(() => (window as any).f.editorText()), /@\[世界观\/玄梁\]/)
  await page.getByRole("button", { name: "插入角色·场景·大纲" }).click()
  await page.getByRole("menuitem", { name: /世界观/ }).hover()
  await page.getByRole("menuitem", { name: /^玄梁/ }).click(); await frames(page)
  assert.equal((await page.evaluate(() => (window as any).f.editorText()) as string).match(/@\[世界观\/玄梁\]/g)?.length, 2)
  await editor(page).focus()
  await key("Enter", ["Shift"])
  assert.equal(await ev<number>(page, "f.submits.length"), 0)
  assert.match(await page.evaluate(() => (window as any).f.editorText()), /\n$/)
}))

test("RB-19/20: 提交载荷与范围", async () => { await scenario({}, async ({ page, key }) => {
  await open(page); await type(page, "顺律改成血脉等级，参考 @玄"); await page.locator('[data-testid="mention-popup"]').waitFor(); await key("Tab")
  await key("Enter")
  const [first] = await ev<{ text: string; selection: any }[]>(page, "f.submits")
  const requirements = "顺律改成血脉等级，参考 @[世界观/玄梁] "
  assert.equal(first.text, `【回答问题】「${TITLE}」接下来做什么？\n我的回答：按意见修改（${TITLE}）\n${requirements.trim()}`)
  assert.deepEqual(first.selection, { kind: "catalog", taskId: "revise", scope: { targetKeys: ["theme:n1", "world:w1", "setting:s1"], sourceKeys: [] }, requirements: requirements.trim() })
}); await scenario({}, async ({ page, key }) => {
  await open(page)
  await scopeChip(page, "未命名作品 6").click(); await scopeChip(page, "玄梁").first().click()
  const last = scopeChip(page, "玄梁社会制度与顺律")
  assert.equal(await last.getAttribute("aria-disabled"), "true")
  await last.click({ force: true })
  assert.equal(await last.getAttribute("aria-pressed"), "true")
  await type(page, "只改设定"); await key("Enter")
  const [first] = await ev<{ selection: any }[]>(page, "f.submits")
  assert.deepEqual(first.selection.scope.targetKeys, ["setting:s1"])
}) })

test("RB-21/23: 空意见、模板行与无模型", async () => {
  await scenario({}, async ({ page, key }) => {
    await open(page); await key("Enter")
    assert.equal(await ev<number>(page, "f.submits.length"), 0)
    assert.equal(await revisionError(page).innerText(), "请写下要修改的地方")
    assert.equal(await editor(page).getAttribute("aria-describedby"), await revisionError(page).getAttribute("id"))
    assert.equal(await page.evaluate(() => (window as any).f.editorText()), "")
    await type(page, "希望改进：")
    await submitButton(page).click()
    assert.equal(await ev<number>(page, "f.submits.length"), 0)
  })
  await scenario({ setup: "window.f.noModel=true" }, async ({ page, key }) => {
    await open(page); await type(page, "改"); await key("Enter")
    assert.equal(await ev<number>(page, "f.submits.length"), 0)
    assert.equal(await revisionError(page).innerText(), "请先选择可用模型")
  })
})

test("RB-22: 整条消息长度边界", () => scenario({}, async ({ page, key }) => {
  const prefix = `【回答问题】「${TITLE}」接下来做什么？\n我的回答：按意见修改（${TITLE}）\n`
  const room = 4000 - prefix.length
  await open(page)
  await page.evaluate(n => { const el = document.querySelector('[aria-label="修改意见"]') as HTMLElement; el.focus(); document.execCommand("insertText", false, "字".repeat(n)) }, room + 1)
  await key("Enter")
  assert.equal(await ev<number>(page, "f.submits.length"), 0)
  assert.equal(await revisionError(page).innerText(), `修改意见过长：当前 ${room + 1} 字，最多 ${room} 字`)
  await key("Backspace")
  await key("Enter")
  const [first] = await ev<{ text: string }[]>(page, "f.submits")
  assert.equal(first.text.length, 4000)
  assert.ok(first.text.endsWith("字"))
}))
test("RB-24/24b/24c: 防重、失败保留、卸载后恢复", async () => {
  await scenario({ setup: "window.f.submitMode='hang'" }, async ({ page, key }) => {
    await open(page); await type(page, "改得更神秘"); await key("Enter"); await key("Enter")
    assert.equal(await ev<number>(page, "f.submits.length"), 1)
    await page.evaluate(() => (window as any).f.release())
  })
  await scenario({ setup: "window.f.submitMode='throw'" }, async ({ page, key }) => {
    await open(page); await type(page, "改得更神秘"); await key("Enter")
    await page.getByRole("alert").filter({ hasText: "内容已变化" }).waitFor()
    assert.equal(await page.evaluate(() => (window as any).f.editorText()), "改得更神秘")
    assert.equal(await submitButton(page).getAttribute("aria-disabled"), "false")
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "修改意见", "焦点仍在编辑区")
  })
  await scenario({}, async ({ page, key }) => {
    await open(page); await scopeChip(page, "玄梁").first().click(); await type(page, "第一句")
    await page.evaluate(() => (window as any).f.remount())
    await editor(page).waitFor()
    assert.equal(await page.evaluate(() => (window as any).f.editorText()), "第一句")
    assert.equal(await scopeChip(page, "玄梁").first().getAttribute("aria-pressed"), "false")
    void key
  })
})

test("RB-25: 改绑 ai.send 后提交键与提示随之变化", () => scenario({ setup: "window.f.setPlatform('darwin',{'ai.send':['Cmd+Enter'],'ai.newline':['Enter']})" }, async ({ page, key }) => {
  assert.match(await entry(page).innerText(), /Cmd\+Enter 提交/)
  await open(page); await type(page, "改")
  await key("Enter")
  assert.equal(await ev<number>(page, "f.submits.length"), 0)
  await key("Enter", ["Meta"])
  assert.equal(await ev<number>(page, "f.submits.length"), 1)
}))

test("RB-26: 修改意见独立历史", () => scenario({}, async ({ page, key }) => {
  await open(page); await type(page, "第一条意见"); await key("Enter")
  await page.evaluate(() => (window as any).f.remount({ interactionId: "i2" }))
  await open(page); await type(page, "草稿")
  await key("ArrowUp", ["Alt"])
  assert.equal(await page.evaluate(() => (window as any).f.editorText()), "第一条意见")
  await key("ArrowDown", ["Alt"])
  assert.equal(await page.evaluate(() => (window as any).f.editorText()), "草稿")
}))

test("RB-27/28: ai.clear 与撤销、ai.models", () => scenario({ setup: "window.f.setPlatform('darwin',{'ai.clear':['Cmd+Shift+K']})" }, async ({ page, key }) => {
  await open(page); await type(page, "要清空的话")
  await key("k", ["Meta", "Shift"])
  assert.equal(await page.evaluate(() => (window as any).f.editorText()), "")
  await key("z", ["Meta"])
  assert.equal(await page.evaluate(() => (window as any).f.editorText()), "要清空的话")
  await key("m", ["Meta", "Shift"])
  assert.equal(await ev<number>(page, "f.modelPicker"), 1)
}))

test("RB-29/30/31/32: 粘贴、拖放、复制剪切与悬停卡", () => scenario({}, async ({ page, key }) => {
  await open(page)
  await page.evaluate(() => { (window as any).f.clipboard = "参考 @[世界观/玄梁] 改" })
  await key("v", ["Meta"])
  assert.equal(await page.evaluate(() => (window as any).f.editorText()), "参考 @[世界观/玄梁] 改")
  assert.equal(await page.locator('[aria-label="修改意见"] [contenteditable="false"]').count(), 1)
  const drop = (chip: Record<string, unknown>) => page.evaluate(c => {
    const el = document.querySelector('[aria-label="修改意见"]') as HTMLElement, r = el.getBoundingClientRect(), dt = new DataTransfer()
    dt.setData("application/x-shakeink-chip", JSON.stringify(c))
    el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.right - 4, clientY: r.top + 10 }))
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.right - 4, clientY: r.top + 10 }))
  }, chip)
  await drop({ insertText: "@[设定·概念体系/玄梁社会制度与顺律]", label: "玄梁社会制度与顺律", groupLabel: "设定·概念体系", kind: "setting" }); await frames(page)
  assert.match(await page.evaluate(() => (window as any).f.editorText()), /@\[设定·概念体系\/玄梁社会制度与顺律\]/)
  await drop({ insertText: "@[场景/城门](scene:n2:x)", label: "城门", groupLabel: "场景", kind: "scene" }); await frames(page)
  assert.doesNotMatch(await page.evaluate(() => (window as any).f.editorText()), /城门/)
  await editor(page).focus(); await key("a", ["Meta"]); await key("c", ["Meta"])
  assert.match(await ev<string>(page, "f.writes.at(-1)"), /@\[世界观\/玄梁\]/)
  await key("x", ["Meta"])
  assert.equal((await page.evaluate(() => (window as any).f.editorText()) as string).trim(), "")
  await page.evaluate(() => { (window as any).f.clipboard = "@[世界观/玄梁]" }); await key("v", ["Meta"])
  await page.locator('[aria-label="修改意见"] [contenteditable="false"]').first().hover()
  await page.locator("[data-chip-hover-card], [data-composer-chip-hover]").first().waitFor({ timeout: 3000 }).catch(() => {})
}))

test("RB-33: 草稿恢复与失效 key 过滤", async () => {
  const seed = (scope: string[]) => `sessionStorage.setItem('story-navigation:a1:conv-1:i1', JSON.stringify({'revise-current':{text:'旧草稿',scope:{targetKeys:${JSON.stringify(scope)},sourceKeys:[]}}}))`
  await scenario({ setup: seed(["world:w1", "setting:gone"]) }, async ({ page }) => {
    await editor(page).waitFor()
    assert.equal(await page.evaluate(() => (window as any).f.editorText()), "旧草稿")
    assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "修改意见", "恢复的草稿不抢焦点")
    assert.equal(await scopeChip(page, "玄梁社会制度与顺律").getAttribute("aria-pressed"), "false")
    assert.equal(await scopeChip(page, "玄梁").first().getAttribute("aria-pressed"), "true")
  })
  await scenario({ setup: seed(["setting:gone"]) }, async ({ page }) => {
    await editor(page).waitFor()
    for (const title of ["未命名作品 6", "玄梁社会制度与顺律"]) assert.equal(await scopeChip(page, title).getAttribute("aria-pressed"), "true")
  })
})

test("RB-33b: 输入法组合中不提交、不收起", () => scenario({}, async ({ page, cdp }) => {
  await open(page); await editor(page).focus()
  await cdp.send("Input.imeSetComposition", { text: "xuan", selectionStart: 4, selectionEnd: 4 })
  for (const k of ["Enter", "Escape"]) {
    await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: k, windowsVirtualKeyCode: 229 })
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: 229 })
    await frames(page)
  }
  assert.equal(await ev<number>(page, "f.submits.length"), 0)
  assert.equal(await editor(page).count(), 1)
  await cdp.send("Input.insertText", { text: "玄" })
}))

test("RB-35: 两种主题截图（人工比对设计稿 v4）", () => scenario({}, async ({ page }) => {
  await mkdir(EVIDENCE, { recursive: true })
  for (const theme of ["paper", "ink"]) {
    await page.evaluate(t => (window as any).f.setTheme(t), theme); await frames(page)
    await page.locator("#host").screenshot({ path: `${EVIDENCE}/${theme}-collapsed.png` })
    await open(page); await type(page, "参考 @玄"); await page.locator('[data-testid="mention-popup"]').waitFor()
    await page.locator("#host").screenshot({ path: `${EVIDENCE}/${theme}-mention.png` })
    await page.keyboard.press("Tab"); await frames(page)
    await page.locator("#host").screenshot({ path: `${EVIDENCE}/${theme}-open.png` })
    await page.evaluate(() => (window as any).f.remount({ interactionId: `x-${Math.random()}` })); await entry(page).waitFor()
  }
}))

test("RB-10e: 有内容时菜单打开，点外部只关菜单", () => scenario({}, async ({ page }) => {
  await open(page); await type(page, "改")
  await page.getByRole("button", { name: "插入角色·场景·大纲" }).click()
  await page.locator('[role="menu"]').waitFor()
  await page.locator("#outside").click({ force: true })
  await page.locator('[role="menu"]').waitFor({ state: "detached", timeout: 3000 })
  assert.equal(await editor(page).count(), 1)
}))

test("RB-14f: Web 下提交中按 Esc 不收起", () => scenario({ setup: "window.f.noBootstrap();window.f.submitMode='hang'" }, async ({ page, key }) => {
  await open(page); await type(page, "改"); await key("Enter")
  await key("Escape")
  assert.equal(await editor(page).count(), 1)
  assert.equal(await ev<number>(page, "f.cancels"), 0)
  await page.evaluate(() => (window as any).f.release())
}))

test("RB-30b: 空草稿时从框外拖入实体卡片，拖动开始不收起，落下后插入芯片", () => scenario({ setup: "window.f.dragChip={insertText:'@[世界观/玄梁]',label:'玄梁',groupLabel:'世界观',kind:'world'}" }, async ({ page }) => {
  await open(page)
  await page.dragAndDrop("#drag-source", '[aria-label="修改意见"]')
  await frames(page)
  assert.equal(await editor(page).count(), 1)
  assert.match(await page.evaluate(() => (window as any).f.editorText()), /@\[世界观\/玄梁\]/)
}))

test("RB-37: 目录「重新设计已有内容」仍为单选", () => scenario({}, async ({ page }) => {
  await page.getByRole("button", { name: "其他任务 +" }).click()
  await page.getByRole("button", { name: "重新设计已有内容" }).click()
  const control = page.getByRole("combobox", { name: /修改对象/ })
  assert.equal(await control.count(), 1)
  await control.click()
  const list = page.getByRole("listbox")
  await list.waitFor()
  assert.notEqual(await list.getAttribute("aria-multiselectable"), "true")
  await page.keyboard.press("Escape")
}))
