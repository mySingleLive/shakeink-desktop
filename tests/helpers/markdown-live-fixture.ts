// docs/630 test cases §0: shared browser fixture for the Markdown live preview. Bundles real components with esbuild,
// runs them in playwright-core Chromium with globals.css + desktop.css, ThemeProvider (class attribute), QueryClient,
// DesktopCommandController and Toaster. Only the local API (fetch) and the Electron bridge (window.desktop) are stubbed,
// so results are browser-simulation evidence, not Electron runs.
import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type CDPSession, type Page } from "playwright-core"

/**
 * Page prelude. `window.f` holds the stubs and helpers:
 * - `f.routes`: `(method, path, body, url) => Response | undefined` handlers tried before the defaults; `f.requests` logs calls.
 * - `f.clipboard`, `f.clipboardWrites`, `f.menus` (text context menu requests), `f.chooseMenu(command)`.
 * - `f.render(element, { width, height })`: mounts inside the providers; `f.unmount()`.
 * - `f.view(i)`: the i-th CodeMirror view; `f.monaco()`: the first Monaco editor; `window.monacoType(offset, text)`.
 * - `f.setTheme`, `f.setPlatform`, `f.setBody(font, size, lineHeight)` (same CSS variables DesktopApp writes).
 */
export const PRELUDE = String.raw`
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import {ThemeProvider,useTheme} from 'next-themes';import {Toaster} from 'sonner';
import {EditorView} from '@codemirror/view';import {undo as cmUndo,undoDepth} from '@codemirror/commands';
import {DesktopCommandController} from './src/components/desktop/DesktopCommandController';
import {CommentDraftAccount} from './src/components/comments/comment-drafts';
import {useDesktopStore} from './src/stores/desktop';import {defaultState} from './desktop/core/settings';
import {desktopFontFamily} from './src/lib/desktop/appearance';
import {initializeStartupCommandCatalog} from './src/lib/desktop/startup-command-catalog';
import {installTextPreviewSelection} from './src/lib/desktop/text-selection';
import * as monacoApi from 'monaco-editor';
initializeStartupCommandCatalog('darwin');
self.MonacoEnvironment={getWorker:()=>new Worker('/monaco-worker.js',{type:'module'})};
/* Monaco's public executeEdits fires the same change events as typing (headless CDP keys do not reach its EditContext). */
window.monacoType=(offset,text)=>{const ed=monacoApi.editor.getEditors()[0],m=ed.getModel(),p=m.getPositionAt(offset);ed.focus();ed.executeEdits('test',[{range:{startLineNumber:p.lineNumber,startColumn:p.column,endLineNumber:p.lineNumber,endColumn:p.column},text}])};
const f=window.f={requests:[],routes:[],clipboard:'',clipboardWrites:[],menus:[],pendingMenus:new Map(),models:[{id:'m1',name:'模型一',provider:'custom',modelId:'x1',tier:'NORMAL',contextWindow:0,free:false,thinkingEfforts:[]}],external:[]};
f.monaco=()=>monacoApi.editor.getEditors()[0]??null;
f.views=()=>[...document.querySelectorAll('.cm-editor')].map(el=>EditorView.findFromDOM(el));
f.view=(i=0)=>f.views()[i]??null;
f.EditorView=EditorView;f.undo=cmUndo;f.undoDepth=undoDepth;
/* Every CodeMirror dispatch (view-internal ones included): duration and whether the document changed. */
f.dispatches=[];const cmDispatch=EditorView.prototype.dispatch;
EditorView.prototype.dispatch=function(...args){const before=this.state.doc,t0=performance.now();const r=cmDispatch.apply(this,args);f.dispatches.push({ms:performance.now()-t0,doc:this.state.doc!==before});return r};
const originalFetch=window.fetch.bind(window);
window.fetch=async(input,init={})=>{
 const url=String(input),method=(init.method||'GET').toUpperCase();
 if(!url.startsWith('/api/')){f.external.push(url);return originalFetch(input,init)}
 const path=url.split('?')[0];let body=null;try{body=init.body?JSON.parse(init.body):null}catch{body=init.body}
 f.requests.push({method,path,body,url});
 for(const route of f.routes){const r=await route(method,path,body,url);if(r)return r}
 if(path==='/api/models')return Response.json({defaultModelId:f.models[0]?.id??null,models:f.models});
 if(path.endsWith('/comments')&&method==='GET')return Response.json({threads:[]});
 return Response.json({});
};
window.desktop={command:async()=>{},onEvent:()=>()=>{},
 readClipboardText:async()=>f.clipboard,writeClipboardText:async t=>{f.clipboard=t;f.clipboardWrites.push(t)},
 writeClipboardContent:async c=>{f.clipboard=c.text;f.clipboardWrites.push(c)},
 showTextContextMenu:async r=>{f.menus.push(r);return await new Promise(done=>f.pendingMenus.set(r.requestId,done))},
 cancelTextContextMenu:async id=>{f.pendingMenus.get(id)?.({requestId:id,command:null});f.pendingMenus.delete(id)}};
f.chooseMenu=command=>{const r=f.menus.at(-1);f.pendingMenus.get(r.requestId)?.({requestId:r.requestId,command});f.pendingMenus.delete(r.requestId)};
installTextPreviewSelection(document);
f.setPlatform=(platform,shortcuts={})=>useDesktopStore.setState({bootstrap:{...defaultState,platform,settings:{...defaultState.settings,shortcuts:{darwin:{},win32:{},linux:{},[platform]:shortcuts}}}});
f.setPlatform('darwin');
f.setBody=(font,size,lineHeight)=>{const s=document.documentElement.style;s.setProperty('--desktop-body-size',size+'px');s.setProperty('--desktop-body-font',desktopFontFamily(font,true));s.setProperty('--desktop-body-line-height',String(lineHeight))};
function ThemeBridge(){const {setTheme}=useTheme();f.setTheme=setTheme;return null}
f.render=(element,{width=900,height=600}={})=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity},mutations:{retry:false}}});f.client=client;
 const root=createRoot(document.getElementById('app'));
 flushSync(()=>root.render(<ThemeProvider attribute='class' defaultTheme='paper' themes={['paper','ink']} enableSystem={false} disableTransitionOnChange>
  <QueryClientProvider client={client}><CommentDraftAccount userId='local-author'><DesktopCommandController/><ThemeBridge/>
   <div id='panel' style={{width,height,display:'flex',flexDirection:'column'}}>{element}</div><Toaster/></CommentDraftAccount></QueryClientProvider></ThemeProvider>));
 f.unmount=()=>flushSync(()=>root.unmount());
};
`

const css = (async () => {
  const path = resolve("src/app/globals.css")
  return (await postcss([tailwindcss()]).process(await readFile(path, "utf8"), { from: path })).css + "\n" + await readFile("src/app/desktop.css", "utf8")
})()
let worker: Promise<string> | null = null

export interface Bundle { script: string; css: string; worker: string }
/** Bundles PRELUDE + `contents` (TSX, resolved from the repo root). */
export function bundle(name: string, contents: string): Promise<Bundle> {
  worker ??= build({ entryPoints: ["node_modules/monaco-editor/esm/vs/editor/editor.worker.js"], bundle: true, write: false, platform: "browser", format: "esm", minify: true })
    .then(r => r.outputFiles![0].text)
  return Promise.all([
    build({ stdin: { contents: PRELUDE + contents, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "esm", outfile: `${name}.js`,
      loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" }, define: { "process.env.NODE_ENV": '"development"' }, tsconfig: "tsconfig.json", minify: true }),
    worker, css,
  ]).then(([main, w, styles]) => ({ script: main.outputFiles!.find(f => f.path.endsWith(".js"))!.text, css: styles + "\n" + (main.outputFiles!.find(f => f.path.endsWith(".css"))?.text ?? ""), worker: w }))
}

let browser: Browser
/** Registers the shared Chromium for this test file. `scrollbars`: keep real scrollbars (headless hides them by
 * default), so a test can measure a non-zero scrollbar width (code review 2, WB-03). */
export function useBrowser(options: { scrollbars?: boolean } = {}) {
  test.before(async () => { browser = await chromium.launch({ headless: true, ...(options.scrollbars ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {}), ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
  test.after(async () => { await browser?.close() })
}

export type Key = (key: string, mods?: string[], options?: { code?: string; keyCode?: number; text?: string }) => Promise<void>
export interface Ctx {
  page: Page; cdp: CDPSession
  /** CDP key press (rawKeyDown/char/keyUp), not keyboard.press (docs/598). */
  key: Key
  /** CDP Input.insertText. */
  insert(text: string): Promise<void>
  /** Types each character as a CDP key event carrying `text`. */
  type(text: string): Promise<void>
  ev<T>(expr: string): Promise<T>
  frames(): Promise<void>
}
export const frames = (page: Page) => page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))))

const KEY_CODES: Record<string, number> = { Escape: 27, Enter: 13, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Tab: 9, Backspace: 8, Delete: 46, Home: 36, End: 35, " ": 32 }
/**
 * Opens a page with the bundle, runs `setup` (page script), then `mount` (page script that calls f.render) and `run`.
 * Asserts no page errors, and no request leaves the page except the bundle's own (network is routed and aborted).
 */
export async function scenario(built: Promise<Bundle>, options: { setup?: string; mount: string; ready?: string; viewport?: { width: number; height: number }; allowRequests?: RegExp }, run: (ctx: Ctx) => Promise<void>) {
  const context = await browser.newContext({ viewport: options.viewport ?? { width: 1280, height: 900 } }), page = await context.newPage(), pageErrors: string[] = [], outside: string[] = []
  page.setDefaultTimeout(15000); page.on("pageerror", error => pageErrors.push(error.message))
  try {
    const b = await built
    await context.route("**/*", async route => {
      const url = route.request().url(), path = new URL(url).pathname
      if (path === "/monaco-worker.js" || path.endsWith("editor.worker.js")) { await route.fulfill({ contentType: "text/javascript", body: b.worker }); return }
      if (route.request().isNavigationRequest()) { await route.fulfill({ contentType: "text/html", body: '<!DOCTYPE html><html lang="zh-CN"><body><div id="app"></div></body></html>' }); return }
      if (!url.startsWith("data:") && !url.startsWith("blob:") && !options.allowRequests?.test(url)) outside.push(url)
      await route.abort()
    })
    await page.addInitScript(() => { (globalThis as { __name?: unknown }).__name = (fn: unknown) => fn })
    await page.goto("http://127.0.0.1:1/markdown-live")
    await page.addStyleTag({ content: b.css }); await page.addScriptTag({ content: b.script, type: "module" })
    await page.waitForFunction(() => !!(window as any).f?.render)
    if (options.setup) await page.evaluate(options.setup)
    await page.evaluate(options.mount)
    await page.waitForFunction(options.ready ?? "!!document.querySelector('.cm-editor')")
    await page.bringToFront(); await frames(page)
    const cdp = await context.newCDPSession(page)
    const modifiers = { Alt: 1, Control: 2, Meta: 4, Shift: 8 } as const
    const key: Key = async (name, mods = [], o = {}) => {
      const bits = mods.reduce((sum, mod) => sum | modifiers[mod as keyof typeof modifiers], 0)
      const upper = name.length === 1 ? name.toUpperCase() : name
      const code = o.code ?? (name === " " ? "Space" : name.length === 1 ? (/[a-z]/i.test(name) ? `Key${upper}` : /\d/.test(name) ? `Digit${name}` : "") : name)
      const keyCode = o.keyCode ?? KEY_CODES[name] ?? (/^[a-z0-9]$/i.test(name) ? upper.charCodeAt(0) : 0)
      const text = o.text ?? (name === "Enter" ? "\r" : name.length === 1 && !(bits & 6) ? name : undefined)
      await cdp.send("Input.dispatchKeyEvent", { type: text !== undefined ? "keyDown" : "rawKeyDown", key: name, code, windowsVirtualKeyCode: keyCode, modifiers: bits, ...(text !== undefined ? { text, unmodifiedText: text } : {}) })
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode, modifiers: bits })
      await frames(page)
    }
    const insert = async (text: string) => { await cdp.send("Input.insertText", { text }); await frames(page) }
    const type = async (text: string) => { for (const ch of text) await key(ch) }
    const ev = <T,>(expr: string) => page.evaluate(`(()=>{const f=window.f;return ${expr}})()`) as Promise<T>
    await run({ page, cdp, key, insert, type, ev, frames: () => frames(page) })
    assert.deepEqual(pageErrors, [])
    assert.deepEqual(outside, [], "no request leaves the page")
    assert.deepEqual(await page.evaluate(() => (window as any).f.external), [], "no non-local fetch")
  } finally { await page.evaluate(() => (window as any).f?.unmount?.()).catch(() => {}); await context.close() }
}

/** Places the CodeMirror cursor with a real mouse click at source offset `pos` of view `i` (scrolls it into view first). */
export async function clickAt(page: Page, pos: number, i = 0, side: "left" | "right" = "left") {
  const pt = await page.evaluate(([p, n, s]) => {
    const v = (window as any).f.view(n)
    const r = v.coordsAtPos(p, s === "left" ? 1 : -1) ?? v.coordsAtPos(p)
    return r ? { x: s === "left" ? r.left + 1 : r.right - 1, y: (r.top + r.bottom) / 2 } : null
  }, [pos, i, side] as const)
  assert.ok(pt, `coords for ${pos}`)
  await page.mouse.click(pt!.x, pt!.y); await frames(page)
}

export interface LineProbe { from: number; to: number; domTop: number; mapTop: number; posAtCoords: number | null; head: number | null }
/**
 * BUG-630-01: the source line that starts with `text` (the first such line) in view `i`, scrolled to the middle.
 * `domTop` is where the line is drawn, `mapTop` where CodeMirror's height map puts it; `posAtCoords` is the position the
 * height map gives the middle of the drawn line, and `head` (unless `click: false`) where a real mouse click there
 * puts the cursor. The drawn line is the `.cm-line` element that starts at the line (review: not `domAtPos(from + 1)`,
 * which is the next line for a one-character line, nor a substring match).
 */
export async function lineProbe(ctx: Ctx, text: string, o: { i?: number; click?: boolean } = {}): Promise<LineProbe> {
  const i = o.i ?? 0, find = `(()=>{const v=f.view(${i}),d=v.state.doc;let line=null;for(let n=1;n<=d.lines&&!line;n++){const l=d.line(n);if(l.text.startsWith(${JSON.stringify(text)}))line=l}
    if(!line)throw new Error('no line starts with '+${JSON.stringify(text)});return {v,line}})()`
  await ctx.ev(`(()=>{const {v,line}=${find};v.dispatch({effects:f.EditorView.scrollIntoView(line.from,{y:'center'})});return 0})()`)
  await ctx.frames(); await ctx.frames(); await ctx.frames()
  const g = await ctx.ev<Omit<LineProbe, "head"> & { x: number; y: number }>(`(()=>{const {v,line}=${find};
    const el=[...v.contentDOM.querySelectorAll(':scope > .cm-line')].find(e=>v.posAtDOM(e,0)===line.from);if(!el)throw new Error('line not drawn: '+line.from);
    const r=el.getBoundingClientRect(),x=r.left+12,y=r.top+r.height/2;
    return {from:line.from,to:line.to,domTop:r.top,mapTop:v.lineBlockAt(line.from).top+v.documentTop,x,y,posAtCoords:v.posAtCoords({x,y})}})()`)
  let head: number | null = null
  if (o.click !== false) { await ctx.page.mouse.click(g.x, g.y); await ctx.frames(); head = await ctx.ev<number>(`f.view(${i}).state.selection.main.head`) }
  return { from: g.from, to: g.to, domTop: g.domTop, mapTop: g.mapTop, posAtCoords: g.posAtCoords, head }
}
/** BUG-630-01 assertions for a probe: drawn where the height map says, and pointer positions land in the line. */
export function assertLineProbe(p: LineProbe, what: string) {
  assert.ok(Math.abs(p.domTop - p.mapTop) <= 1, `${what}: drawn at ${p.domTop}, height map ${p.mapTop}`)
  assert.ok(p.posAtCoords !== null && p.posAtCoords >= p.from && p.posAtCoords <= p.to, `${what}: posAtCoords ${p.posAtCoords} in ${p.from}–${p.to}`)
  if (p.head !== null) assert.ok(p.head >= p.from && p.head <= p.to, `${what}: click put the cursor at ${p.head}, line ${p.from}–${p.to}`)
}

/**
 * `f.harness(p)` mounts the real MarkdownEditor (`live` unless `p.live === false`) as a controlled field:
 * `f.changes` records every onChange value, `f.current` the last value, `f.setValue(v)` writes the value from the
 * parent (autosave read-back), `f.setReadOnly(r)`, `f.focusText(text)`. `p.pair` mounts a second editor below.
 * `p.commentsTarget` ({ novelId, targetType, targetId }) is passed through (docs/630 phase 6).
 */
export const HARNESS = String.raw`
import {MarkdownEditor} from './src/components/editor/MarkdownEditor';
function Field(p){
 const [value,setValue]=React.useState(p.value),[ro,setRo]=React.useState(!!p.readOnly),[focus,setFocus]=React.useState(undefined);
 if(!p.secondary){f.setValue=v=>flushSync(()=>setValue(v));f.setReadOnly=r=>flushSync(()=>setRo(r));f.focusText=text=>flushSync(()=>setFocus({text,key:Date.now()}))}
 const onChange=v=>{if(!p.secondary){f.changes.push(v);f.current=v}setValue(v)};
 return <MarkdownEditor value={value} onChange={onChange} readOnly={ro} live={p.live===false?undefined:(p.live??{})} defaultMode={p.defaultMode}
  placeholder={p.placeholder} focusText={focus} className={p.className??'h-full'} commentsTarget={p.commentsTarget}/>
}
f.harness=(p)=>{f.changes=[];f.current=p.value;
 f.render(p.pair?<div style={{display:'flex',flexDirection:'column',gap:12,height:'100%'}}><div style={{height:260,display:'flex',flexDirection:'column'}}><Field {...p}/></div><div style={{height:160,display:'flex',flexDirection:'column'}}><Field {...p} value={p.pair} secondary/></div></div>:<Field {...p}/>,{width:p.width??900,height:p.height??600})};
`
