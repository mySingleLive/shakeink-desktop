import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type CDPSession, type Locator, type Page } from "playwright-core"

// docs/649 §2. Real CandidatePanel, ChapterContentPanel, MarkdownEditor, CommentablePreview,
// globals.css + desktop.css and Chromium. Only the local source API and the Electron bridge are stubbed.
// Not an Electron run.
const css = (async () => {
  const path = resolve("src/app/globals.css")
  return (await postcss([tailwindcss()]).process(await readFile(path, "utf8"), { from: path })).css + "\n" + await readFile("src/app/desktop.css", "utf8")
})()
const contents = String.raw`
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import {ThemeProvider,useTheme} from 'next-themes';import {Toaster} from 'sonner';
import {ChapterContentPanel} from './src/components/content/ChapterContentPanel';import {CandidatePanel} from './src/components/content/CandidatePanel';
import {CommentDraftAccount} from './src/components/comments/comment-drafts';
import {DesktopCommandController} from './src/components/desktop/DesktopCommandController';import {TextContextMenuHost} from './src/components/desktop/TextContextMenuHost';
import {useDesktopCommands} from './src/lib/desktop/use-command-target';
import {useDesktopStore} from './src/stores/desktop';import {defaultState} from './desktop/core/settings';
import {initializeStartupCommandCatalog} from './src/lib/desktop/startup-command-catalog';
import {installTextPreviewSelection} from './src/lib/desktop/text-selection';
import {desktopFontFamily} from './src/lib/desktop/appearance';
import {useDrawRedrawSettings} from './src/components/chat/use-draw-redraw-settings';
initializeStartupCommandCatalog('darwin');
self.MonacoEnvironment={getWorker:()=>new Worker('/monaco-worker.js',{type:'module'})};
const para=(c,n)=>c.repeat(n)+'。';
const BODY=['甲段'+para('春',40),'乙段'+para('夏',40),'丙段'+para('秋',40),'丁段'+para('冬',40)].join('\n\n');
const candidateText=(total)=>{const parts=[];let left=total;let i=0;while(left>0){const n=Math.min(300,left);const ch=String.fromCharCode(0x7532+(i%5));parts.push(ch.repeat(n-1)+'。');left-=n;i++;}return parts.join('\n\n');};
const CANDIDATE_BODY=candidateText(2580);
const HARD_CHECKS=[{code:'ENDING',hard:true,message:'候选稿缺少结尾段落'},{code:'WORD',hard:true,message:'字数低于下限'}];
const now='2026-11-28T00:00:00.000Z';
const defaultChapter={id:'c1',volumeId:'v1',index:1,title:'第一章 绯红',outline:'大纲',content:BODY,wordCount:0,status:'WRITTEN',version:1,volume:{id:'v1',novelId:'n1',index:1,title:'第一部 小丑',summary:''}};
const defaultCandidate={id:'k1',chapterId:'c1',status:'ready',content:CANDIDATE_BODY,contentHash:'h',baseVersion:1,wordCount:2580,variant:'immersive',checks:[],wordRequirement:{kind:'range',min:2400,max:3000}};
const f=window.f={requests:[],sent:[],acceptMode:'ok',acceptGate:null,chapter:{...defaultChapter},candidate:{...defaultCandidate}};
window.addEventListener('chat:send-message',e=>f.sent.push(e.detail));
f.clearSent=()=>{f.sent=[]};
f.setCandidate=patch=>Object.assign(f.candidate,patch);
f.setChapter=patch=>Object.assign(f.chapter,patch);
f.withWordCount=n=>{f.candidate.content=candidateText(n);f.candidate.wordCount=n};
f.resetCandidate=()=>{f.candidate={...defaultCandidate};f.acceptMode='ok';f.acceptGate=null};
f.resetChapter=()=>{f.chapter={...defaultChapter}};
f.setDrawMemory=(chapterId,settings)=>useDrawRedrawSettings.getState().setSettings(chapterId,settings);
f.resetDrawMemory=(chapterId)=>useDrawRedrawSettings.getState().resetSettings(chapterId);
f.drawMemory=()=>useDrawRedrawSettings.getState().byChapter;
f.setWidth=w=>{document.getElementById('panel').style.width=w+'px'};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const originalFetch=window.fetch.bind(window);
window.fetch=async(input,init={})=>{
 const url=String(input),method=(init.method||'GET').toUpperCase();
 if(!url.startsWith('/api/'))return originalFetch(input,init);
 const path=url.split('?')[0];const body=init.body?JSON.parse(init.body):null;
 f.requests.push({method,path,url,body});
 const m=path.match(/^\/api\/novels\/n1\/chapters\/(c\d)$/);
 if(m&&method==='GET')return json({chapter:f.chapter});
 if(path.endsWith('/candidates/k1/accept')&&method==='POST'){
   if(f.acceptMode==='fail')return json({error:'合成采用失败',code:'CANDIDATE_STALE'},409);
   if(f.acceptMode==='fail-hard'){f.candidate={...f.candidate,checks:HARD_CHECKS};return json({error:'合成采用失败',code:'CANDIDATE_STALE'},409);}
   if(f.acceptMode==='pending'){await new Promise(resolve=>{f.acceptGate=resolve});return json({ok:true});}
   return json({ok:true});
 }
 if(path.endsWith('/candidates/k1'))return json({candidate:f.candidate});
 if(path.endsWith('/candidates'))return json({candidates:[{id:'k1',status:f.candidate.status,wordCount:f.candidate.wordCount,createdAt:now,baseVersion:f.candidate.baseVersion}],nextCursor:null});
 if(path.endsWith('/comments')&&method==='GET')return json({threads:[]});
 if(path.endsWith('/comments')&&method==='POST')return json({comment:{id:'t1'}});
 if(path.includes('/score-report')){
   const cand=url.includes('candidateId=k1');
   return json({report:{targetType:'CHAPTER_CONTENT',targetId:'c1',candidateId:cand?'k1':null,candidate:cand?{candidateId:'k1',chapterId:'c1',chapterTitle:'第一章 绯红',variantLabel:'沉浸氛围',status:f.candidate.status}:null,targetLabel:'第一章 绯红',contentKind:'prose',supportsReaderPanel:true,score:null,scoredAt:null,stale:false,reviewing:false,contentEmpty:false,dimensions:[],agents:[],history:[],comments:[],reviewTurnIds:[]}});
 }
 if(path.endsWith('/foreshadows'))return json({foreshadows:[]});
 if(path==='/api/novels/n1')return json({novel:{id:'n1',title:'作品',volumes:[],characters:[],settings:[],theme:null},jobs:[]});
 if(path==='/api/models')return json({models:[],defaultModelId:null});
 return json({});
};
window.desktop={command:async()=>{},onEvent:()=>()=>{},readClipboardText:async()=>'',writeClipboardText:async()=>{},
 readerFonts:{list:async()=>[],install:()=>new Promise(()=>{}),cancel:async()=>{},onProgress:()=>()=>{}}};
installTextPreviewSelection(document);
const bootstrap={...defaultState,platform:'darwin',settings:{...defaultState.settings,appearance:{...defaultState.settings.appearance,bodyFontSize:16,lineHeight:1.8,bodyFont:'serif'}}};
useDesktopStore.setState({bootstrap});
const rootStyle=document.documentElement.style;
rootStyle.setProperty('--desktop-body-size','16px');rootStyle.setProperty('--desktop-body-line-height','1.8');rootStyle.setProperty('--desktop-body-font',desktopFontFamily('serif',true));rootStyle.setProperty('--font-ui',desktopFontFamily('system'));
f.setBodyFont=font=>rootStyle.setProperty('--desktop-body-font',desktopFontFamily(font,true));
function Probes(){useDesktopCommands({'ai.stop':{enabled:()=>true,run:()=>{}},'file.save':{enabled:()=>true,run:()=>{}}});return null}
function ThemeBridge(){const {setTheme}=useTheme();f.setTheme=setTheme;return null}
f.mount=(mode,width)=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity},mutations:{retry:false}}});
 const body=mode==='candidate'?<CandidatePanel novelId='n1' refId='k1' chapterId='c1'/>
  :mode==='both'?<><div hidden><ChapterContentPanel novelId='n1' refId='c1'/></div><CandidatePanel novelId='n1' refId='k1' chapterId='c1'/></>
  :<ChapterContentPanel novelId='n1' refId='c1'/>;
 const root=createRoot(document.getElementById('app'));
 flushSync(()=>root.render(<ThemeProvider attribute='class' defaultTheme='paper' themes={['paper','ink']} enableSystem={false} disableTransitionOnChange>
  <QueryClientProvider client={client}><CommentDraftAccount userId='local-author'><TextContextMenuHost/><DesktopCommandController/><Probes/><ThemeBridge/>
   <div id='panel' style={{width,height:760,display:'flex',flexDirection:'column'}}>{body}</div><Toaster/></CommentDraftAccount></QueryClientProvider></ThemeProvider>));
 f.unmount=()=>flushSync(()=>root.unmount());
};
`
const bundled = Promise.all([
  build({ stdin: { contents, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "esm", outfile: "candidate-reader-fixture.js",
    loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" }, define: { "process.env.NODE_ENV": '"development"' }, tsconfig: "tsconfig.json", minify: true }),
  build({ entryPoints: ["node_modules/monaco-editor/esm/vs/editor/editor.worker.js"], bundle: true, write: false, platform: "browser", format: "esm", minify: true }),
  css,
]).then(([main, worker, styles]) => ({ script: main.outputFiles!.find(file => file.path.endsWith(".js"))!.text, css: styles + "\n" + (main.outputFiles!.find(file => file.path.endsWith(".css"))?.text ?? ""), worker: worker.outputFiles![0].text }))

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
test.after(async () => { await browser?.close() })

type Key = (key: string, mods?: string[], code?: string, keyCode?: number) => Promise<void>
interface Ctx { page: Page; key: Key; cdp: CDPSession; remount: (mode?: string, width?: number) => Promise<void> }
async function scenario(options: { mode?: string; width?: number; setup?: string }, run: (ctx: Ctx) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }), page = await context.newPage(), pageErrors: string[] = []
  page.setDefaultTimeout(4000); page.on("pageerror", error => pageErrors.push(error.message))
  try {
    const built = await bundled
    await context.route("**/*", async route => {
      const path = new URL(route.request().url()).pathname
      if (path === "/monaco-worker.js" || path.endsWith("editor.worker.js")) { await route.fulfill({ contentType: "text/javascript", body: built.worker }); return }
      if (path.startsWith("/fonts/reader/") && path.endsWith(".woff2")) { await route.fulfill({ contentType: "font/woff2", body: await readFile(resolve("public" + path)) }); return }
      if (/^\/reader-fonts\/[a-z0-9-]+$/.test(path)) { await route.fulfill({ contentType: "font/woff2", body: await readFile(resolve("public/fonts/reader/SmileySans-Oblique.woff2")) }); return }
      if (route.request().isNavigationRequest()) { await route.fulfill({ contentType: "text/html", body: '<html lang="zh-CN"><body><div id="app"></div></body></html>' }); return }
      await route.abort()
    })
    await page.goto("http://127.0.0.1:1/candidate-reader")
    await page.addStyleTag({ content: built.css }); await page.addScriptTag({ content: built.script, type: "module" })
    await page.waitForFunction(() => !!(window as any).f?.mount)
    if (options.setup) await page.evaluate(options.setup)
    const remount = async (mode = options.mode ?? "chapter", width = options.width ?? 1200) => {
      await page.evaluate(([m, w]) => { const f = (window as any).f; f.unmount?.(); f.mount(m, w) }, [mode, width] as const)
      if (mode === "candidate" || mode === "both") {
        await page.locator('[data-testid="candidate-panel"]').waitFor()
        await page.waitForFunction(() => {
          const panel = document.querySelector('[data-testid="candidate-panel"]')
          if (!panel) return false
          const text = panel.textContent ?? ""
          if (text.includes("正在读取候选全文") || text.includes("《本章》")) return false
          return !!panel.querySelector(".desktop-markdown-editor")
        })
      } else {
        await page.locator(".markdown-body:visible").first().waitFor()
      }
    }
    await remount(); await page.bringToFront()
    const cdp = await context.newCDPSession(page)
    const modifiers = { Alt: 1, Control: 2, Meta: 4, Shift: 8 } as const
    const key: Key = async (name, mods = [], code, keyCode) => {
      const bits = mods.reduce((sum, mod) => sum | modifiers[mod as keyof typeof modifiers], 0)
      const upper = name.length === 1 ? name.toUpperCase() : name
      const c = code ?? (name.length === 1 ? `Key${upper}` : name), k = keyCode ?? (name === "Escape" ? 27 : upper.charCodeAt(0))
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code: c, windowsVirtualKeyCode: k, modifiers: bits })
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: c, windowsVirtualKeyCode: k, modifiers: bits })
      await frames(page)
    }
    await run({ page, key, cdp, remount }); assert.deepEqual(pageErrors, [])
  } finally { await page.evaluate(() => (window as any).f?.unmount?.()).catch(() => {}); await context.close() }
}
const frames = (page: Page) => page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
const f = <T,>(page: Page, expr: string) => page.evaluate(`(()=>{const f=window.f;return ${expr}})()`) as Promise<T>

// ---------- DOM contract helpers ----------
const panel = (page: Page) => page.getByTestId("candidate-panel")
const topbar = (page: Page) => page.getByTestId("candidate-topbar")
const topLabels = (page: Page) => page.getByTestId("candidate-top-label")
const topInfo = (page: Page) => page.getByTestId("candidate-top-info")
const improveTrigger = (page: Page) => page.getByTestId("candidate-improve")
const improvePopover = (page: Page) => page.getByTestId("candidate-improve-popover")
const improveInput = (page: Page) => page.getByTestId("candidate-improve-input")
const improveSubmit = (page: Page) => page.getByTestId("candidate-improve-submit")
const improveClose = (page: Page) => page.getByTestId("candidate-improve-close")
const improveNotice = (page: Page) => page.getByTestId("candidate-improve-notice")
const drawSettings = (page: Page) => page.getByTestId("candidate-draw-settings")
const drawCount = (page: Page, count: number) => page.getByTestId(`candidate-draw-count-${count}`)
const drawWordMin = (page: Page) => page.getByTestId("candidate-draw-word-min")
const drawWordMax = (page: Page) => page.getByTestId("candidate-draw-word-max")
const drawWordError = (page: Page) => page.getByTestId("candidate-draw-word-error")
const drawReset = (page: Page) => page.getByTestId("candidate-draw-reset")
const drawSubmit = (page: Page) => page.getByTestId("candidate-draw-submit")
const sent = async (page: Page) => (await f<{ text: string; novelId: string | null; answer: boolean; action?: unknown }[]>(page, "f.sent")).map(({ text, novelId, answer }) => ({ text, novelId, answer }))
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("chapter-reader-v1") ?? "{}").state ?? {})
const firstP = "[data-block] p"
const pageWidth = (page: Page) => page.locator(".chapter-reader-page").first().evaluate(el => Math.round(el.getBoundingClientRect().width))
const wheelAt = async (page: Page, cdp: CDPSession, selector: string, deltaY: number, ctrl = true) => {
  const box = (await page.locator(selector).first().boundingBox())!
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 200), deltaX: 0, deltaY, modifiers: ctrl ? 2 : 0 })
}
const settled = (page: Page) => page.waitForFunction(() => ![...document.querySelectorAll<HTMLElement>(".chapter-reader")].some(el => el.dataset.readerZooming))
const isShown = async (loc: Locator) => (await loc.count()) > 0 && await loc.first().isVisible()
const staysVisible = async (loc: Locator, timeout = 500) => {
  await assert.rejects(loc.waitFor({ state: "hidden", timeout }), "expected to stay visible")
  assert.equal(await loc.isVisible(), true)
}
const tokenColor = (page: Page, token: string) => page.evaluate((t) => {
  const el = document.createElement("span"); el.style.color = `var(${t})`; document.body.appendChild(el)
  const color = getComputedStyle(el).color; el.remove(); return color
}, token)
const colorOfText = (page: Page, scope: string, text: string) => page.evaluate(([scopeSel, needle]) => {
  const root = document.querySelector(scopeSel); if (!root || !root.textContent?.includes(needle)) return null
  const leaves = [...root.querySelectorAll("*")].filter(el => !el.children.length && el.textContent?.includes(needle))
  const target = leaves.length ? leaves[leaves.length - 1] : root
  return getComputedStyle(target).color
}, [scope, text] as const)
const openImprove = async (page: Page) => {
  await improveTrigger(page).click()
  await improvePopover(page).waitFor({ state: "visible", timeout: 1000 })
}
const openDrawSettings = async (page: Page) => {
  await improveSubmit(page).hover()
  await drawSettings(page).waitFor({ state: "visible", timeout: 500 })
}
const expectedMessage = (count: number, word?: [number, number], feedback?: string) => {
  const note = feedback?.trim() || "（无具体意见，按三个改进方向各自判断）"
  const clause = word ? `字数范围调整为 ${word[0]}～${word[1]} 字（仅本批候选，不改卷章大纲）。` : ""
  return `以《第一章 绯红》候选稿 沉浸氛围（chapterId: c1，candidateId: k1）为基础改进，再抽 ${count} 份候选。${clause}我的意见：${note}`
}
const segmentSnapshot = (page: Page) => page.locator('[data-testid^="candidate-draw-count-"]').evaluateAll(els => els.map(el => {
  const s = getComputedStyle(el)
  return JSON.stringify([el.className, el.getAttribute("aria-pressed"), el.getAttribute("data-state"), s.backgroundColor, s.color, s.fontWeight])
}))

// ---------- harness sanity (existing structure; must pass before/independently of the new layout) ----------
test("H-01: harness 基线 — 候选面板挂载、API stub 生效、正文渲染", () => scenario({ mode: "candidate" }, async ({ page }) => {
  assert.equal(await panel(page).count(), 1)
  assert.ok((await page.locator('[data-testid="candidate-panel"] .markdown-body').count()) > 0)
  assert.ok((await page.locator('[data-testid="candidate-panel"] [data-block]').count()) > 0)
  const reqs = await f<{ method: string; path: string }[]>(page, "f.requests")
  assert.ok(reqs.some(r => r.method === "GET" && r.path === "/api/novels/n1/chapters/c1/candidates/k1"))
  assert.ok(reqs.some(r => r.method === "GET" && r.path === "/api/novels/n1/chapters/c1"))
}))

// ---------- §2 browser cases ----------
test("B-01: 候选稿面板结构与顶栏顺序（无底部操作条）", () => scenario({ mode: "candidate" }, async ({ page }) => {
  assert.equal(await panel(page).count(), 1)
  assert.equal(await topbar(page).count(), 1)
  const r = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="candidate-topbar"]')
    if (!bar) return null
    const crumb = bar.querySelector(".chapter-crumb")
    const labels = [...bar.querySelectorAll('[data-testid="candidate-top-label"]')]
    const info = bar.querySelector('[data-testid="candidate-top-info"]')
    const accept = bar.querySelector('[data-testid="candidate-accept"]')
    const improve = bar.querySelector('[data-testid="candidate-improve"]')
    const root = document.querySelector('[data-testid="candidate-panel"]')!
    const actions = [...root.querySelectorAll('[data-testid="candidate-accept"],[data-testid="candidate-improve"],[data-testid="candidate-continue"]')]
    return {
      crumb: (crumb as HTMLElement | null)?.innerText?.replace(/\s+/g, " ").trim() ?? null,
      labels: labels.map(el => el.textContent?.trim() ?? ""),
      info: !!info,
      order: [
        !!crumb && !!labels[0] && (crumb.compareDocumentPosition(labels[0]) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        labels.length === 3 &&
          (labels[0].compareDocumentPosition(labels[1]) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
          (labels[1].compareDocumentPosition(labels[2]) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
          !!info && (labels[2].compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        !!info && !!accept && (info.compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        !!accept && !!improve && (accept.compareDocumentPosition(improve) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      ],
      acceptText: accept?.textContent?.trim() ?? null,
      improveText: improve?.textContent?.trim() ?? null,
      allInTopbar: actions.length >= 2 && actions.every(el => !!el.closest('[data-testid="candidate-topbar"]')),
      bottomBars: [...root.querySelectorAll("*")].filter(el => typeof el.className === "string" && el.className.includes("border-t") && !!el.querySelector('[data-testid="candidate-accept"],[data-testid="candidate-improve"],[data-testid="candidate-continue"]')).length,
    }
  })
  assert.ok(r, "candidate-topbar must exist")
  assert.equal(r.crumb, "第一部 小丑 › 第一章 绯红")
  assert.deepEqual(r.labels, ["候选稿", "沉浸氛围", "可采用"])
  assert.equal(r.info, true)
  assert.deepEqual(r.order, [true, true, true, true])
  assert.equal(r.acceptText, "采用这张")
  assert.equal(r.improveText, "以此为基础改进…")
  assert.equal(r.allInTopbar, true)
  assert.equal(r.bottomBars, 0)
}))

test("B-02: 顶栏三项与次要文本同款 12px/400/透明/无圆角，状态切换不改色", () => scenario({ mode: "candidate" }, async ({ page, remount }) => {
  const expected = await tokenColor(page, "--muted-foreground")
  for (const status of ["ready", "accepted", "incomplete"]) {
    if (status !== "ready") { await page.evaluate(st => (window as any).f.setCandidate({ status: st }), status); await remount("candidate") }
    assert.equal(await topbar(page).count(), 1)
    assert.equal(await topLabels(page).count(), 3)
    assert.equal(await topInfo(page).count(), 1)
    const styles = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="candidate-topbar"]')!
      const infoEl = bar.querySelector('[data-testid="candidate-top-info"]')!
      const si = getComputedStyle(infoEl)
      return {
        labels: [...bar.querySelectorAll('[data-testid="candidate-top-label"]')].map(el => {
          const s = getComputedStyle(el)
          return { color: s.color, fontSize: s.fontSize, fontWeight: s.fontWeight, backgroundColor: s.backgroundColor, borderRadius: s.borderTopLeftRadius }
        }),
        info: { color: si.color, fontSize: si.fontSize, fontWeight: si.fontWeight, backgroundColor: si.backgroundColor, borderRadius: si.borderTopLeftRadius },
      }
    })
    for (const l of styles.labels) {
      assert.deepEqual(l, styles.info, status)
      assert.equal(l.color, expected, status)
      assert.equal(l.fontSize, "12px", status)
      assert.equal(l.fontWeight, "400", status)
      assert.equal(l.backgroundColor, "rgba(0, 0, 0, 0)", status)
      assert.equal(l.borderRadius, "0px", status)
    }
  }
}))

test("B-03: 章首三个分色标签（六种状态）", () => scenario({ mode: "candidate" }, async ({ page, remount }) => {
  assert.equal(await page.locator(".chapter-reader-head").count(), 1)
  const fg = await tokenColor(page, "--foreground"), primary = await tokenColor(page, "--primary"), success = await tokenColor(page, "--success"), destructive = await tokenColor(page, "--destructive"), mutedFg = await tokenColor(page, "--muted-foreground")
  const cases: { status: string; label: string; cls: string[]; color: string; border?: boolean }[] = [
    { status: "ready", label: "可采用", cls: ["bg-success/12", "text-success"], color: success },
    { status: "accepted", label: "已采用", cls: ["border", "border-success/40", "text-success"], color: success, border: true },
    { status: "incomplete", label: "未通过检查", cls: ["bg-destructive/10", "text-destructive"], color: destructive },
    { status: "needs_review", label: "待检查", cls: ["bg-muted", "text-muted-foreground"], color: mutedFg },
    { status: "reviewing", label: "正在评审", cls: ["bg-muted", "text-muted-foreground"], color: mutedFg },
    { status: "discarded", label: "已丢弃", cls: ["bg-muted", "text-muted-foreground"], color: mutedFg },
  ]
  for (const c of cases) {
    await page.evaluate(st => (window as any).f.setCandidate({ status: st, checks: [] }), c.status); await remount("candidate")
    const tags = await page.evaluate(() => {
      const head = document.querySelector(".chapter-reader-head")!
      return [...head.querySelectorAll('[data-testid="candidate-head-tag"]')].map(el => {
        const s = getComputedStyle(el)
        return { tag: el.getAttribute("data-tag"), text: el.textContent?.trim(), cls: el.className, color: s.color, fontSize: s.fontSize, bg: s.backgroundColor, fontWeight: s.fontWeight, borderTopWidth: s.borderTopWidth }
      })
    })
    assert.deepEqual(tags.map(t => t.tag), ["cand", "variant", "status"], c.status)
    assert.deepEqual(tags.map(t => t.text), ["候选稿", "沉浸氛围", c.label], c.status)
    const [cand, variant, status] = tags
    for (const t of tags) {
      assert.match(t.cls, /rounded-full/, c.status)
      assert.equal(t.fontSize, "11px", c.status)
    }
    assert.ok(cand.cls.includes("bg-foreground/12") && cand.cls.includes("text-foreground") && cand.cls.includes("font-medium"), "cand classes")
    assert.equal(cand.color, fg); assert.equal(cand.fontWeight, "500"); assert.notEqual(cand.bg, "rgba(0, 0, 0, 0)")
    assert.ok(variant.cls.includes("bg-primary/10") && variant.cls.includes("text-primary"), "variant classes")
    assert.equal(variant.color, primary); assert.notEqual(variant.bg, "rgba(0, 0, 0, 0)")
    for (const cl of c.cls) assert.ok(status.cls.includes(cl), `${c.status} missing ${cl}: ${status.cls}`)
    assert.equal(status.color, c.color, c.status)
    if (c.border) assert.notEqual(status.borderTopWidth, "0px", "accepted outline")
    else assert.notEqual(status.bg, "rgba(0, 0, 0, 0)", c.status)
  }
}))

test("B-04: 超档候选的「（超档）」为 text-destructive", () => scenario({ mode: "candidate", setup: "f.withWordCount(3200)" }, async ({ page }) => {
  assert.equal(await topInfo(page).count(), 1)
  assert.equal(await page.locator(".chapter-reader-head").count(), 1)
  const infoText = await topInfo(page).innerText()
  const metaText = await page.locator(".chapter-reader-meta").innerText()
  for (const text of [infoText, metaText]) {
    assert.match(text, /3,?200\s*字/)
    assert.match(text, /档\s*2,?400\s*[–\-—~]\s*3,?000/)
    assert.match(text, /（超档）/)
  }
  const destructive = await tokenColor(page, "--destructive")
  assert.equal(await colorOfText(page, '[data-testid="candidate-top-info"]', "（超档）"), destructive)
  assert.equal(await colorOfText(page, ".chapter-reader-meta", "（超档）"), destructive)
}))

test("B-05: 阅读器章节头/结尾标记/工具条阅读设置", () => scenario({ mode: "candidate" }, async ({ page }) => {
  assert.equal(await page.locator('[data-testid="candidate-panel"] .chapter-reader').count(), 1)
  assert.equal(await page.locator('[data-testid="candidate-panel"] .chapter-reader-page').count(), 1)
  const head = page.locator(".chapter-reader-head")
  assert.equal(await head.count(), 1)
  assert.equal(await head.locator(".chapter-reader-volume").innerText(), "第一部 小丑")
  assert.equal(await head.locator(".chapter-reader-number").innerText(), "第一章")
  assert.equal(await head.locator(".chapter-reader-title").innerText(), "绯红")
  assert.match(await head.locator(".chapter-reader-meta").innerText(), /2,?580\s*字/)
  assert.match(await head.locator(".chapter-reader-meta").innerText(), /档\s*2,?400\s*[–\-—~]\s*3,?000/)
  const end = page.locator(".chapter-reader-end")
  assert.equal(await end.count(), 1)
  assert.equal(await end.locator("> span").innerText(), "候选稿完")
  assert.equal(await end.locator("small").innerText(), "2,580 字")
  assert.equal(await page.locator(".chapter-reader-trigger").count(), 1)
  assert.equal(await page.locator(".chapter-reader-trigger").isVisible(), true)
  assert.equal(await page.locator(".desktop-markdown-editor span.font-mono").first().innerText(), "字数 2,580")
}))

test("B-06: 评审档不显示阅读设置，预览档显示", () => scenario({ mode: "candidate" }, async ({ page }) => {
  const modeBtn = (name: string) => page.locator('[data-testid="candidate-panel"] .desktop-markdown-editor').getByRole("button", { name, exact: true })
  assert.equal(await page.locator(".chapter-reader-trigger").count(), 1)
  await modeBtn("评审").click()
  await page.locator(".chapter-reader-trigger").waitFor({ state: "hidden", timeout: 1000 })
  assert.equal(await page.locator(".chapter-reader-trigger").count(), 0)
  await modeBtn("预览").click()
  await page.locator(".chapter-reader-trigger").waitFor({ state: "visible", timeout: 1000 })
  assert.equal(await page.locator(".chapter-reader-trigger").count(), 1)
}))

test("B-07: 编辑器状态栏无行列，显示 Markdown 与主题名", () => scenario({ mode: "candidate" }, async ({ page }) => {
  const info = await page.evaluate(() => {
    const ed = document.querySelector('[data-testid="candidate-panel"] .desktop-markdown-editor')
    if (!ed) return null
    const bars = [...ed.querySelectorAll("div")].filter(el => /(^|\s)h-\[26px\](\s|$)/.test(String(el.className)))
    return { text: (ed as HTMLElement).innerText, status: bars.map(el => (el as HTMLElement).innerText) }
  })
  assert.ok(info)
  assert.equal(/行\s*\d+\s*[，,]\s*列\s*\d+/.test(info.text), false)
  assert.equal(/\b行\s*\d+\b/.test(info.text), false)
  assert.ok(info.text.includes("Markdown"))
  assert.ok(info.text.includes("宣纸"))
  if (info.status.length) assert.ok(info.status.some(t => t.includes("Markdown") && t.includes("宣纸")))
}))

test("B-08: 硬检查与采用失败横幅位于顶栏下、编辑器上，硬检查仍为 <p> 位于 bg-warning/6", () => scenario({ mode: "candidate", setup: "f.acceptMode='fail-hard'" }, async ({ page }) => {
  assert.equal(await topbar(page).count(), 1)
  assert.equal(await page.getByTestId("candidate-accept").isEnabled(), true)
  await page.getByTestId("candidate-accept").click()
  await page.getByTestId("candidate-hard-checks").waitFor({ state: "visible", timeout: 2000 })
  await page.getByTestId("candidate-action-error").waitFor({ state: "visible", timeout: 2000 })
  const geo = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="candidate-topbar"]') as HTMLElement | null
    const hard = document.querySelector('[data-testid="candidate-hard-checks"]') as HTMLElement | null
    const err = document.querySelector('[data-testid="candidate-action-error"]') as HTMLElement | null
    const ed = document.querySelector('[data-testid="candidate-panel"] .desktop-markdown-editor') as HTMLElement | null
    if (!bar || !hard || !err || !ed) return null
    const ps = [...hard.querySelectorAll("p")]
    const warnProbe = document.createElement("div"); warnProbe.className = "bg-warning/6"; document.body.appendChild(warnProbe)
    const destProbe = document.createElement("div"); destProbe.className = "bg-destructive/6"; document.body.appendChild(destProbe)
    const warnTextProbe = document.createElement("div"); warnTextProbe.className = "text-warning"; document.body.appendChild(warnTextProbe)
    const rb = bar.getBoundingClientRect(), rh = hard.getBoundingClientRect(), re = err.getBoundingClientRect(), rd = ed.getBoundingClientRect()
    const result = {
      order: [
        (bar.compareDocumentPosition(hard) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        (hard.compareDocumentPosition(err) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        (err.compareDocumentPosition(ed) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      ],
      g: [rb, rh, re, rd].map(r => ({ top: r.top, bottom: r.bottom })),
      tags: ps.map(p => p.tagName), texts: ps.map(p => p.textContent ?? ""),
      hardBg: getComputedStyle(hard).backgroundColor, warningBg: getComputedStyle(warnProbe).backgroundColor,
      pColors: ps.map(p => getComputedStyle(p).color), warnColor: getComputedStyle(warnTextProbe).color,
      errRole: err.getAttribute("role"), errText: err.textContent ?? "", errBg: getComputedStyle(err).backgroundColor, destBg: getComputedStyle(destProbe).backgroundColor,
    }
    warnProbe.remove(); destProbe.remove(); warnTextProbe.remove()
    return result
  })
  assert.ok(geo, "banners and editor must exist")
  assert.deepEqual(geo.order, [true, true, true])
  assert.ok(geo.g[1].top >= geo.g[0].bottom - 1, JSON.stringify(geo.g))
  assert.ok(geo.g[2].top >= geo.g[1].bottom - 1, JSON.stringify(geo.g))
  assert.ok(geo.g[3].top >= geo.g[2].bottom - 1, JSON.stringify(geo.g))
  assert.deepEqual(geo.tags, ["P", "P"])
  assert.ok(geo.texts.every(t => t.includes("⚠")))
  assert.ok(geo.texts[0].includes("候选稿缺少结尾段落"))
  assert.equal(geo.hardBg, geo.warningBg)
  assert.ok(geo.pColors.every(c => c === geo.warnColor))
  assert.equal(geo.errRole, "alert")
  assert.ok(geo.errText.includes("合成采用失败"))
  assert.equal(geo.errBg, geo.destBg)
}))

test("B-09: 改进浮层结构/尺寸与开合", () => scenario({ mode: "candidate" }, async ({ page }) => {
  const trigger = improveTrigger(page)
  assert.equal(await trigger.count(), 1)
  await openImprove(page)
  assert.equal(await trigger.getAttribute("aria-expanded"), "true")
  const pop = await page.evaluate(() => {
    const popup = document.querySelector('[data-testid="candidate-improve-popover"]') as HTMLElement
    const s = getComputedStyle(popup)
    const input = popup.querySelector('[data-testid="candidate-improve-input"]') as HTMLTextAreaElement | null
    const submit = popup.querySelector('[data-testid="candidate-improve-submit"]') as HTMLElement | null
    const close = popup.querySelector('[data-testid="candidate-improve-close"]') as HTMLElement | null
    const r = popup.getBoundingClientRect(), sr = submit?.getBoundingClientRect()
    return { width: r.width, padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft], maxWidth: s.maxWidth,
      textarea: input ? { placeholder: input.placeholder, rows: input.getAttribute("rows"), fontSize: getComputedStyle(input).fontSize } : null,
      submit: submit ? { text: submit.textContent?.trim(), height: sr?.height } : null, close: close?.textContent?.trim() ?? null }
  })
  assert.ok(Math.abs(pop.width - 420) <= 1, String(pop.width))
  assert.ok(Math.abs(parseFloat(pop.maxWidth) - 480) <= 1, pop.maxWidth)
  assert.deepEqual(pop.padding, ["16px", "16px", "16px", "16px"])
  assert.deepEqual(pop.textarea, { placeholder: "说说要改什么，如：加强验尸细节、放慢节奏…（可留空）", rows: "5", fontSize: "14px" })
  assert.equal(pop.submit?.text, "生成 3 张新候选")
  assert.ok(Math.abs((pop.submit?.height ?? 0) - 32) <= 1, String(pop.submit?.height))
  assert.equal(pop.close, "收起")
  // 收起
  await improveClose(page).click(); await improvePopover(page).waitFor({ state: "hidden", timeout: 500 })
  assert.equal(await trigger.getAttribute("aria-expanded"), "false")
  // Esc
  await openImprove(page); await improveInput(page).click(); await page.keyboard.press("Escape")
  await improvePopover(page).waitFor({ state: "hidden", timeout: 500 })
  // outside click
  await openImprove(page); await page.mouse.click(20, 700)
  await improvePopover(page).waitFor({ state: "hidden", timeout: 500 })
  // send closes
  await openImprove(page); await improveInput(page).fill("加强验尸细节"); await improveSubmit(page).click()
  await improvePopover(page).waitFor({ state: "hidden", timeout: 500 })
  assert.deepEqual(await sent(page), [{ text: expectedMessage(3, undefined, "加强验尸细节"), novelId: "n1", answer: false }])
}))

test("B-10: 抽卡设置浮层悬停时序与关闭语义", () => scenario({ mode: "candidate" }, async ({ page }) => {
  await openImprove(page)
  const submit = improveSubmit(page)
  // ① 悬停 120ms 内打开（等待至多 500ms）
  await submit.hover()
  await drawSettings(page).waitFor({ state: "visible", timeout: 500 })
  // ② 移出 250ms 内关闭
  await page.mouse.move(1270, 890)
  await drawSettings(page).waitFor({ state: "hidden", timeout: 500 })
  // ③ 移入设置浮层不关闭
  await submit.hover()
  await drawSettings(page).waitFor({ state: "visible", timeout: 500 })
  await drawSettings(page).hover()
  await staysVisible(drawSettings(page), 500)
  // ④ 框内交互后移出：钉住不关闭
  await drawCount(page, 4).click()
  await page.mouse.move(1270, 890)
  await staysVisible(drawSettings(page), 500)
  // ⑤a 点击改进浮层内、设置浮层外：只关设置浮层
  await improveInput(page).click()
  await drawSettings(page).waitFor({ state: "hidden", timeout: 500 })
  assert.equal(await improvePopover(page).isVisible(), true)
  // ⑤b 点击两浮层之外：两者皆关
  await submit.hover()
  await drawSettings(page).waitFor({ state: "visible", timeout: 500 })
  await page.mouse.click(20, 700)
  await drawSettings(page).waitFor({ state: "hidden", timeout: 500 })
  await improvePopover(page).waitFor({ state: "hidden", timeout: 500 })
  // ⑥ Esc：只关设置浮层、改进浮层保持打开
  await openImprove(page)
  await submit.hover()
  await drawSettings(page).waitFor({ state: "visible", timeout: 500 })
  await drawCount(page, 4).click()
  await page.keyboard.press("Escape")
  await drawSettings(page).waitFor({ state: "hidden", timeout: 500 })
  await staysVisible(improvePopover(page), 500)
}))

test("B-11: 抽卡设置浮层内容与默认值", () => scenario({ mode: "candidate" }, async ({ page }) => {
  await openImprove(page); await openDrawSettings(page)
  const box = await drawSettings(page).boundingBox(); assert.ok(box); assert.ok(Math.abs(box.width - 248) <= 1, String(box.width))
  assert.ok(await drawSettings(page).getByText("抽卡设置", { exact: true }).isVisible())
  for (let c = 1; c <= 5; c++) assert.equal(await drawCount(page, c).innerText(), String(c))
  assert.equal(await drawWordMin(page).inputValue(), "2400")
  assert.equal(await drawWordMax(page).inputValue(), "3000")
  const text = await drawSettings(page).innerText()
  assert.ok(text.includes("字"))
  assert.ok(text.includes("仅作用本批候选，不改卷章大纲；默认取本章当前规划档"))
  assert.equal(await drawReset(page).innerText(), "重置")
  assert.equal(await drawSubmit(page).innerText(), "生成新候选")
  assert.equal((await drawSubmit(page).innerText()).includes("换一批"), false)
  const segs = await segmentSnapshot(page)
  assert.equal(segs.length, 5)
  assert.notEqual(segs[2], segs[1], "default count 3 is selected")
  assert.equal(segs[0], segs[1], "1 and 2 share the unselected look")
  assert.equal(segs[3], segs[4], "4 and 5 share the unselected look")
}))

test("B-12: 设置数量 5 点生成新候选 → 发送、记忆与主按钮文案", () => scenario({ mode: "candidate" }, async ({ page }) => {
  await openImprove(page); await openDrawSettings(page)
  await drawCount(page, 5).click()
  await drawSubmit(page).click()
  await improvePopover(page).waitFor({ state: "hidden", timeout: 1000 })
  assert.deepEqual(await sent(page), [{ text: expectedMessage(5), novelId: "n1", answer: false }])
  const memory = await f<Record<string, { count?: number }>>(page, "f.drawMemory()")
  assert.equal(memory.c1?.count, 5)
  assert.equal(await drawSettings(page).count(), 0)
  await openImprove(page)
  assert.equal(await improveSubmit(page).innerText(), "生成 5 张新候选")
}))

test("B-12b: 设置数量 5 不提交直接关闭：不落记忆、主按钮仍 3、发送仍默认", () => scenario({ mode: "candidate" }, async ({ page }) => {
  await openImprove(page); await openDrawSettings(page)
  await drawCount(page, 5).click()
  await page.keyboard.press("Escape")
  await drawSettings(page).waitFor({ state: "hidden", timeout: 500 })
  assert.equal(await improvePopover(page).isVisible(), true)
  assert.equal(await improveSubmit(page).innerText(), "生成 3 张新候选")
  const memory = await f<Record<string, unknown>>(page, "f.drawMemory()")
  assert.equal(memory.c1, undefined)
  await improveSubmit(page).click()
  await improvePopover(page).waitFor({ state: "hidden", timeout: 1000 })
  assert.deepEqual(await sent(page), [{ text: expectedMessage(3), novelId: "n1", answer: false }])
}))

test("B-13: 四种发送口径与无效预填说明行", () => scenario({ mode: "candidate", setup: "f.setDrawMemory('c1',{count:2,wordMin:1800,wordBudget:2200})" }, async ({ page, remount }) => {
  // ① 注入合法记忆后直接点主按钮
  await openImprove(page)
  assert.equal(await improveSubmit(page).innerText(), "生成 2 张新候选")
  assert.equal(await isShown(improveNotice(page)), false)
  await improveSubmit(page).click()
  await improvePopover(page).waitFor({ state: "hidden", timeout: 1000 })
  assert.deepEqual(await sent(page), [{ text: expectedMessage(2, [1800, 2200]), novelId: "n1", answer: false }])
  // ② 无记忆直接点主按钮
  await page.evaluate(() => { const f = (window as any).f; f.resetDrawMemory("c1"); f.clearSent() })
  await remount("candidate")
  await openImprove(page)
  assert.equal(await improveSubmit(page).innerText(), "生成 3 张新候选")
  await improveSubmit(page).click()
  await improvePopover(page).waitFor({ state: "hidden", timeout: 1000 })
  assert.deepEqual(await sent(page), [{ text: expectedMessage(3), novelId: "n1", answer: false }])
  // ③ 无记忆、改动数字后点「生成新候选」
  await page.evaluate(() => { const f = (window as any).f; f.resetDrawMemory("c1"); f.clearSent() })
  await remount("candidate")
  await openImprove(page); await openDrawSettings(page)
  await drawWordMin(page).fill("2000"); await drawWordMax(page).fill("2600")
  assert.equal(await drawSubmit(page).isDisabled(), false)
  await drawSubmit(page).click()
  await improvePopover(page).waitFor({ state: "hidden", timeout: 1000 })
  assert.deepEqual(await sent(page), [{ text: expectedMessage(3, [2000, 2600]), novelId: "n1", answer: false }])
  // ④ 预填无效且无记忆：说明行显示，主按钮仍可发送且不带字数句
  await page.evaluate(() => { const f = (window as any).f; f.resetDrawMemory("c1"); f.clearSent(); f.resetCandidate(); f.setCandidate({ wordRequirement: { kind: "minimum", min: 2000 } }) })
  await remount("candidate")
  await openImprove(page)
  assert.equal(await isShown(improveNotice(page)), true)
  assert.equal(await improveNotice(page).innerText(), "当前字数范围无效，本批不指定字数范围（按本章规划档）")
  assert.equal(await improveSubmit(page).isDisabled(), false)
  await improveSubmit(page).click()
  await improvePopover(page).waitFor({ state: "hidden", timeout: 1000 })
  assert.deepEqual(await sent(page), [{ text: expectedMessage(3), novelId: "n1", answer: false }])
}))

test("B-14: 预填无效（越界/minimum/缺失）且无记忆：设置留空+提示+禁用，改进主按钮可用", () => scenario({ mode: "candidate" }, async ({ page, remount }) => {
  const cases: [string, unknown][] = [["range > 20000", { kind: "range", min: 30000, max: 40000 }], ["minimum", { kind: "minimum", min: 2000 }], ["missing", null]]
  for (const [name, wr] of cases) {
    await page.evaluate((value) => { const f = (window as any).f; f.resetCandidate(); f.resetDrawMemory("c1"); f.setCandidate({ wordRequirement: value }) }, wr)
    await remount("candidate")
    await openImprove(page); await openDrawSettings(page)
    assert.equal(await drawWordMin(page).inputValue(), "", name)
    assert.equal(await drawWordMax(page).inputValue(), "", name)
    assert.equal(await isShown(drawWordError(page)), true, name)
    assert.ok((await drawWordError(page).innerText()).trim().length > 0, name)
    assert.equal(await drawSubmit(page).isDisabled(), true, name)
    assert.equal(await improveSubmit(page).isDisabled(), false, name)
    assert.equal(await isShown(improveNotice(page)), true, name)
    assert.equal(await improveNotice(page).innerText(), "当前字数范围无效，本批不指定字数范围（按本章规划档）", name)
  }
}))

test("B-15: 设置浮层字数校验", () => scenario({ mode: "candidate" }, async ({ page }) => {
  await openImprove(page); await openDrawSettings(page)
  const expectError = async (min: string, max: string, pattern: RegExp) => {
    await drawWordMin(page).fill(min); await drawWordMax(page).fill(max)
    await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('[data-testid="candidate-draw-word-error"]')?.textContent ?? ""), pattern.source, { timeout: 500 })
    assert.equal(await isShown(drawWordError(page)), true)
    assert.match(await drawWordError(page).innerText(), pattern)
    assert.equal(await drawSubmit(page).isDisabled(), true)
  }
  await expectError("4000", "3000", /下限不能大于上限/)
  await expectError("1000", "25000", /上限不能超过/)
  await expectError("2000.5", "3000", /整数/)
  await drawWordMin(page).fill("2000"); await drawWordMax(page).fill("2600")
  await drawWordError(page).waitFor({ state: "hidden", timeout: 500 })
  assert.equal(await isShown(drawWordError(page)), false)
  assert.equal(await drawSubmit(page).isDisabled(), false)
}))

test("B-16: 重置回默认并清除记忆（含无效预填）", () => scenario({ mode: "candidate", setup: "f.setDrawMemory('c1',{count:5,wordMin:2000,wordBudget:2500})" }, async ({ page, remount }) => {
  await openImprove(page); await openDrawSettings(page)
  assert.equal(await drawWordMin(page).inputValue(), "2000"); assert.equal(await drawWordMax(page).inputValue(), "2500")
  assert.equal(await improveSubmit(page).innerText(), "生成 5 张新候选")
  await drawReset(page).click()
  assert.equal(await drawWordMin(page).inputValue(), "2400"); assert.equal(await drawWordMax(page).inputValue(), "3000")
  assert.equal(await improveSubmit(page).innerText(), "生成 3 张新候选")
  assert.equal((await f<Record<string, unknown>>(page, "f.drawMemory()")).c1, undefined)
  const segs = await segmentSnapshot(page)
  assert.notEqual(segs[2], segs[1], "count resets to 3")
  assert.equal(segs[0], segs[1])
  // 预填无效时重置：回到留空 + 提示 + 主按钮禁用
  await page.evaluate(() => { const f = (window as any).f; f.resetCandidate(); f.resetDrawMemory("c1"); f.setCandidate({ wordRequirement: { kind: "minimum", min: 2000 } }) })
  await remount("candidate")
  await openImprove(page); await openDrawSettings(page)
  assert.equal(await drawWordMin(page).inputValue(), ""); assert.equal(await drawWordMax(page).inputValue(), "")
  assert.equal(await isShown(drawWordError(page)), true); assert.equal(await drawSubmit(page).isDisabled(), true)
  await drawWordMin(page).fill("2000"); await drawWordMax(page).fill("3000")
  await drawWordError(page).waitFor({ state: "hidden", timeout: 500 })
  assert.equal(await drawSubmit(page).isDisabled(), false)
  await drawReset(page).click()
  assert.equal(await drawWordMin(page).inputValue(), ""); assert.equal(await drawWordMax(page).inputValue(), "")
  assert.equal(await isShown(drawWordError(page)), true); assert.equal(await drawSubmit(page).isDisabled(), true)
  assert.equal((await f<Record<string, unknown>>(page, "f.drawMemory()")).c1, undefined)
}))

test("B-17: 面板宽度 ≤560 时次要文本隐藏、书页铺满、阅读设置只显示 Aa", () => scenario({ mode: "candidate", width: 560 }, async ({ page }) => {
  assert.equal(await topInfo(page).count(), 1)
  assert.equal(await topInfo(page).isVisible(), false)
  assert.equal(await page.locator(".chapter-reader").count(), 1)
  const geo = await page.evaluate(() => {
    const reader = document.querySelector(".chapter-reader") as HTMLElement, pageEl = document.querySelector(".chapter-reader-page") as HTMLElement
    const s = getComputedStyle(pageEl)
    return { room: reader.clientWidth, width: pageEl.getBoundingClientRect().width, shadow: s.boxShadow, margin: s.marginTop, radius: s.borderTopLeftRadius }
  })
  assert.ok(Math.abs(geo.width - geo.room) <= 1, JSON.stringify(geo))
  assert.equal(geo.shadow, "none"); assert.equal(geo.margin, "0px"); assert.equal(geo.radius, "0px")
  const trigger = page.locator(".chapter-reader-trigger")
  assert.equal(await trigger.count(), 1)
  assert.ok((await trigger.innerText()).trim().startsWith("Aa"))
  const textWidth = await trigger.locator(".chapter-reader-trigger-text").evaluate(el => el.getBoundingClientRect().width)
  assert.ok(textWidth <= 1, String(textWidth))
}))

test("B-17b: 顶栏容器 640 隐藏 / 641 显示次要文本", () => scenario({ mode: "candidate" }, async ({ page }) => {
  assert.equal(await topInfo(page).count(), 1)
  // The @container query measures the topbar query container's content box; set it to 641 then 640 explicitly.
  const setContainerWidth = (width: number) => page.evaluate((w) => {
    const bar = document.querySelector('[data-testid="candidate-topbar"]') as HTMLElement
    bar.style.boxSizing = "content-box"
    bar.style.width = w + "px"
  }, width)
  await setContainerWidth(641)
  await topInfo(page).waitFor({ state: "visible", timeout: 500 })
  assert.equal(await topInfo(page).isVisible(), true)
  await setContainerWidth(640)
  await topInfo(page).waitFor({ state: "hidden", timeout: 500 })
  assert.equal(await topInfo(page).isVisible(), false)
  await setContainerWidth(641)
  await topInfo(page).waitFor({ state: "visible", timeout: 500 })
  assert.equal(await topInfo(page).isVisible(), true)
}))

test("B-18: 已丢弃候选只读、无评论按钮、结尾仍显示", () => scenario({ mode: "candidate", setup: "f.setCandidate({ status: 'discarded' })" }, async ({ page }) => {
  assert.equal(await page.locator(".chapter-reader").count(), 1)
  assert.equal(await page.locator(".chapter-reader-page").isVisible(), true)
  const end = page.locator(".chapter-reader-end")
  assert.equal(await end.count(), 1)
  assert.ok((await end.innerText()).includes("候选稿完"))
  const p = page.locator(".chapter-reader-page [data-block] p").first()
  assert.ok((await p.count()) > 0)
  await p.hover(); await frames(page)
  assert.equal(await page.getByTestId("text-comment-block-add").count(), 0)
  await page.evaluate(() => {
    const target = document.querySelector(".chapter-reader-page [data-block] p") as HTMLElement
    const range = document.createRange(); range.selectNodeContents(target)
    const sel = window.getSelection()!; sel.removeAllRanges(); sel.addRange(range)
    target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }))
  })
  await frames(page)
  assert.equal(await page.locator('.text-comment-add-btn, [data-testid="text-comment-block-add"]').count(), 0)
  assert.equal(await page.locator("[data-comment-composer]").count(), 0)
}))

test("B-19: 空稿不显示结尾标记", () => scenario({ mode: "candidate", setup: "f.setCandidate({ content: '', wordCount: 0 })" }, async ({ page }) => {
  assert.equal(await page.locator('[data-testid="candidate-panel"] .chapter-reader').count(), 1)
  assert.equal(await page.locator('[data-testid="candidate-panel"] .chapter-reader-page').count(), 1)
  assert.equal(await page.locator(".chapter-reader-end").count(), 0)
}))

test("B-20: 关闭字数开关隐藏章首字数/档与结尾字数，标签不变", () => scenario({ mode: "candidate" }, async ({ page }) => {
  assert.equal(await page.locator(".chapter-reader-head").count(), 1)
  const meta = page.locator(".chapter-reader-meta")
  assert.match(await meta.innerText(), /2,?580\s*字/)
  assert.match(await meta.innerText(), /档\s*2,?400/)
  assert.equal(await page.locator('[data-testid="candidate-head-tag"]').count(), 3)
  await page.locator(".chapter-reader-trigger").click()
  const popup = page.getByRole("dialog", { name: "阅读设置" })
  await popup.waitFor({ state: "visible", timeout: 1000 })
  await popup.getByRole("switch", { name: "显示字数", exact: true }).click()
  await page.waitForFunction(() => {
    const m = document.querySelector(".chapter-reader-meta")?.textContent ?? ""
    const end = document.querySelector(".chapter-reader-end")?.textContent ?? ""
    return !/2,?580/.test(m) && !m.includes("档") && !/2,?580/.test(end)
  }, null, { timeout: 500 })
  const metaText = await meta.innerText()
  assert.equal(/2,?580\s*字/.test(metaText), false)
  assert.equal(metaText.includes("档"), false)
  assert.equal(await page.locator('[data-testid="candidate-head-tag"]').count(), 3)
  assert.deepEqual(await page.locator('[data-testid="candidate-head-tag"]').allInnerTexts(), ["候选稿", "沉浸氛围", "可采用"])
  assert.equal(await page.locator(".chapter-reader-end > span").innerText(), "候选稿完")
  assert.equal(await page.locator(".chapter-reader-end small").count(), 0)
  assert.equal(await page.locator(".chapter-reader-volume").innerText(), "第一部 小丑")
  assert.equal(await page.locator(".chapter-reader-number").innerText(), "第一章")
  assert.equal(await page.locator(".chapter-reader-title").innerText(), "绯红")
}))

test("B-21: 候选章首不显示章节状态", () => scenario({ mode: "candidate", setup: "f.setChapter({ status: 'FINAL' })" }, async ({ page }) => {
  assert.equal(await page.locator(".chapter-reader-head").count(), 1)
  const text = await page.locator(".chapter-reader-head").innerText()
  assert.equal(text.includes("已定稿"), false)
  assert.equal(/大纲待评审|评审通过|正文已评审/.test(text), false)
  assert.equal(await page.locator('[data-testid="candidate-head-tag"]').count(), 3)
  assert.deepEqual(await page.locator('[data-testid="candidate-head-tag"]').evaluateAll(els => els.map(e => e.getAttribute("data-tag"))), ["cand", "variant", "status"])
}))

test("B-22: 正文与候选同时挂载时缩放单步且共用 pageWidth", () => scenario({ mode: "both" }, async ({ page, cdp, remount }) => {
  assert.equal(await page.locator('[data-testid="candidate-panel"] .chapter-reader').count(), 1)
  await page.waitForFunction(() => document.querySelectorAll(".chapter-reader").length >= 2, null, { timeout: 3000 })
  const cPage = page.locator('[data-testid="candidate-panel"] .chapter-reader-page')
  const cWidth = () => cPage.evaluate(el => Math.round(el.getBoundingClientRect().width))
  assert.ok(Math.abs((await cWidth()) - 900) <= 1, String(await cWidth()))
  await wheelAt(page, cdp, '[data-testid="candidate-panel"] .chapter-reader-page [data-block] p', -100)
  await settled(page)
  const w1 = await cWidth()
  assert.ok(Math.abs(w1 - 900 * Math.exp(0.12)) <= 2, String(w1))
  const st1 = await stored(page)
  assert.equal(st1.pageWidth, w1)
  // 切回正文 tab：同一 pageWidth，不叠加第二次缩放
  await remount("chapter", 1200)
  const bodyPage = page.locator(".chapter-reader-page")
  await bodyPage.waitFor()
  const bodyW = await bodyPage.evaluate(el => Math.round(el.getBoundingClientRect().width))
  assert.equal(bodyW, st1.pageWidth)
  await wheelAt(page, cdp, ".chapter-reader-page [data-block] p", -100)
  await settled(page)
  const bodyW2 = await bodyPage.evaluate(el => Math.round(el.getBoundingClientRect().width))
  assert.ok(Math.abs(bodyW2 - bodyW * Math.exp(0.12)) <= 2, `${bodyW} -> ${bodyW2}`)
  assert.equal((await stored(page)).pageWidth, bodyW2)
}))

test("B-22b: 仅正文时一次 Ctrl+滚轮仍为单步 ≈12.7%", () => scenario({ mode: "chapter" }, async ({ page, cdp }) => {
  const w0 = await pageWidth(page)
  assert.equal(w0, 900)
  await wheelAt(page, cdp, firstP, -100); await settled(page)
  const w1 = await pageWidth(page)
  assert.ok(Math.abs(w1 - w0 * Math.exp(0.12)) <= 2, String(w1))
  assert.equal((await stored(page)).pageWidth, w1)
}))

test("B-23: 正文页最小结构回归", () => scenario({ mode: "chapter" }, async ({ page }) => {
  assert.equal(await page.locator(".chapter-crumb").count(), 1)
  assert.match((await page.locator(".chapter-crumb").innerText()).replace(/\s+/g, " "), /第一部 小丑\s*›\s*第一章 绯红/)
  assert.equal(await page.getByRole("button", { name: "正文功能菜单", exact: true }).count(), 1)
  assert.equal(await page.locator(".desktop-markdown-editor").count(), 1)
  assert.equal(await page.locator(".chapter-reader").count(), 1)
  assert.equal(await page.locator(".chapter-reader-page").count(), 1)
  assert.equal(await page.locator(".chapter-reader-head .chapter-reader-volume").innerText(), "第一部 小丑")
  assert.equal(await page.locator(".chapter-reader-head .chapter-reader-number").innerText(), "第一章")
  assert.equal(await page.locator(".chapter-reader-head .chapter-reader-title").innerText(), "绯红")
  assert.equal(await page.locator(".chapter-reader-trigger").count(), 1)
  assert.equal(await page.locator(".score-float").count(), 1)
  assert.equal(await page.locator(".chapter-reader-end > span").innerText(), "本章完")
  const text = await page.locator(".desktop-markdown-editor").innerText()
  assert.ok(text.includes("Markdown")); assert.ok(text.includes("宣纸"))
}))

test("B-24: 采用三形态、禁用提示与加载文案（顶栏右侧）", () => scenario({ mode: "candidate" }, async ({ page, remount }) => {
  assert.equal(await topbar(page).count(), 1)
  const inTopbar = (sel: string) => page.locator(sel).evaluate(el => !!el.closest('[data-testid="candidate-topbar"]'))
  // 普通采用
  assert.equal(await page.getByTestId("candidate-accept").innerText(), "采用这张")
  assert.equal(await page.getByTestId("candidate-accept").isEnabled(), true)
  assert.equal(await inTopbar('[data-testid="candidate-accept"]'), true)
  // 换用
  await page.evaluate(() => (window as any).f.setCandidate({ baseVersion: 2 }))
  await remount("candidate")
  assert.equal(await page.getByTestId("candidate-accept").innerText(), "替换当前正文，采用这张")
  assert.equal(await inTopbar('[data-testid="candidate-accept"]'), true)
  // 已采用态
  await page.evaluate(() => { const f = (window as any).f; f.resetCandidate(); f.setCandidate({ status: "accepted" }) })
  await remount("candidate")
  assert.equal(await page.getByTestId("candidate-continue").innerText(), "已采用 · 让参谋继续推进")
  assert.equal(await inTopbar('[data-testid="candidate-continue"]'), true)
  assert.equal(await page.getByTestId("candidate-accept").count(), 0)
  // 不可采用：硬检查
  await page.evaluate(() => { const f = (window as any).f; f.resetCandidate(); f.setCandidate({ status: "incomplete", checks: [{ code: "ENDING", hard: true, message: "候选稿缺少结尾段落" }] }) })
  await remount("candidate")
  assert.equal(await page.getByTestId("candidate-accept").isDisabled(), true)
  let title = await page.getByTestId("candidate-accept").evaluate(el => el.closest("span[title]")?.getAttribute("title") ?? null)
  assert.ok(title && title.includes("候选稿缺少结尾段落"), String(title))
  // 不可采用：状态原因
  await page.evaluate(() => { const f = (window as any).f; f.resetCandidate(); f.setCandidate({ status: "reviewing" }) })
  await remount("candidate")
  assert.equal(await page.getByTestId("candidate-accept").isDisabled(), true)
  title = await page.getByTestId("candidate-accept").evaluate(el => el.closest("span[title]")?.getAttribute("title") ?? null)
  assert.ok(title && title.includes("正在评审") && title.includes("不可采用"), String(title))
  // 采用中加载文案
  await page.evaluate(() => { const f = (window as any).f; f.resetCandidate(); f.clearSent(); f.acceptMode = "pending" })
  await remount("candidate")
  await page.getByTestId("candidate-accept").click()
  await page.waitForFunction(() => document.querySelector('[data-testid="candidate-accept"]')?.textContent?.includes("正在采用…"), null, { timeout: 1000 })
  assert.equal(await page.getByTestId("candidate-accept").isDisabled(), true)
  await page.evaluate(() => (window as any).f.acceptGate?.())
  await page.waitForFunction(() => (window as any).f.sent.length > 0, null, { timeout: 3000 })
  const messages = await sent(page)
  assert.ok(messages.some(m => m.text.includes("我已采用《第一章 绯红》候选稿「沉浸氛围」（2,580 字）")), JSON.stringify(messages))
  await page.waitForFunction(() => document.querySelector('[data-testid="candidate-accept"]')?.textContent?.trim() === "采用这张", null, { timeout: 3000 })
}))

test("B-25: 评审视图跨关闭重开恢复（按 tab.id 记忆）", () => scenario({ mode: "candidate" }, async ({ page, remount }) => {
  assert.equal(await page.locator(".chapter-reader").count(), 1)
  const modeBtn = (name: string) => page.locator('[data-testid="candidate-panel"] .desktop-markdown-editor').getByRole("button", { name, exact: true })
  await modeBtn("评审").click()
  await page.locator(".chapter-reader").waitFor({ state: "detached", timeout: 1000 })
  assert.equal(await modeBtn("评审").evaluate(el => el.className.includes("bg-card")), true)
  await remount("candidate")
  assert.equal(await page.locator(".chapter-reader").count(), 0)
  assert.equal(await modeBtn("评审").evaluate(el => el.className.includes("bg-card")), true)
  assert.equal(await modeBtn("预览").evaluate(el => el.className.includes("bg-card")), false)
  await modeBtn("预览").click()
  await page.locator(".chapter-reader").waitFor({ state: "visible", timeout: 1000 })
  assert.equal(await page.locator(".chapter-reader").count(), 1)
}))

test("B-26: 评论目标 CANDIDATE_CONTENT；评分/评审请求带 candidateId 隔离", () => scenario({ mode: "candidate" }, async ({ page }) => {
  await page.waitForFunction(() => (window as any).f.requests.some((r: any) => r.path === "/api/novels/n1/comments"), null, { timeout: 3000 })
  const reqs = await f<{ method: string; path: string; url: string; body: any }[]>(page, "f.requests")
  assert.ok(reqs.some(r => r.method === "GET" && r.path === "/api/novels/n1/comments" && r.url.includes("targetType=CANDIDATE_CONTENT") && r.url.includes("targetId=k1")), JSON.stringify(reqs))
  assert.ok(reqs.some(r => r.path === "/api/novels/n1/score-report" && r.url.includes("candidateId=k1") && r.url.includes("targetId=c1")), JSON.stringify(reqs.filter(r => r.path.includes("score-report"))))
  const p = page.locator('[data-testid="candidate-panel"] [data-block] p').first()
  assert.ok((await p.count()) > 0)
  await p.hover()
  const addBtn = page.getByTestId("text-comment-block-add")
  await addBtn.waitFor({ state: "visible", timeout: 1500 })
  await addBtn.click()
  const composer = page.locator("[data-comment-composer]").last()
  await composer.waitFor({ state: "visible", timeout: 1500 })
  await page.waitForFunction(() => { const t = document.querySelector("[data-comment-composer] textarea") as HTMLTextAreaElement | null; return !!t && !t.disabled }, null, { timeout: 1500 })
  await composer.locator("textarea").fill("候选维度合成评论")
  await composer.getByRole("button", { name: "发表评论", exact: true }).click()
  await page.waitForFunction(() => (window as any).f.requests.some((r: any) => r.method === "POST" && r.path === "/api/novels/n1/comments" && r.body?.targetType === "CANDIDATE_CONTENT" && r.body?.targetId === "k1"), null, { timeout: 2000 })
}))

test("B-27: 评分指示器位于面板根右下（bottom-24 right-4），点击切评审", () => scenario({ mode: "candidate" }, async ({ page }) => {
  const indicator = page.locator(".score-float")
  assert.equal(await indicator.count(), 1)
  const info = await page.evaluate(() => {
    const panelEl = document.querySelector('[data-testid="candidate-panel"]') as HTMLElement
    const btn = panelEl.querySelector(".score-float") as HTMLElement | null
    if (!btn) return null
    const wrap = btn.parentElement as HTMLElement
    const cs = getComputedStyle(wrap), pb = panelEl.getBoundingClientRect(), bb = btn.getBoundingClientRect()
    return { parentIsPanel: wrap.parentElement === panelEl, offsetParentIsPanel: wrap.offsetParent === panelEl, cls: wrap.className, position: cs.position, gapRight: pb.right - bb.right, gapBottom: pb.bottom - bb.bottom }
  })
  assert.ok(info)
  assert.equal(info.parentIsPanel, true)
  assert.equal(info.offsetParentIsPanel, true)
  assert.equal(info.position, "absolute")
  assert.match(info.cls, /bottom-24/)
  assert.match(info.cls, /right-4/)
  assert.ok(Math.abs(info.gapRight - 16) <= 1, String(info.gapRight))
  assert.ok(Math.abs(info.gapBottom - 96) <= 2, String(info.gapBottom))
  await indicator.click()
  const modeBtn = page.locator('[data-testid="candidate-panel"] .desktop-markdown-editor').getByRole("button", { name: "评审", exact: true })
  await page.waitForFunction(() => {
    const btn = [...document.querySelectorAll('[data-testid="candidate-panel"] .desktop-markdown-editor button')].find(b => b.textContent?.trim() === "评审")
    return !!btn && btn.className.includes("bg-card")
  }, null, { timeout: 1000 })
  assert.equal(await modeBtn.evaluate(el => el.className.includes("bg-card")), true)
}))
