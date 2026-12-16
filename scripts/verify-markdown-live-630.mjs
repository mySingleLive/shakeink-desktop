// docs/630 test cases §4 (WE-01–WE-20): real-Electron driver for the Markdown live-preview editor.
// The built app (`npm run build`) runs in the isolated LotmVerification.app Electron (the copied model keys decrypt
// only there) on the synthetic root of scripts/seed-markdown-live-630.ts (~/shakeink-test-roots/markdown-630,
// reseeded at the start of every run).
//   --offline (default): offline guard as scripts/smoke-onboarding.mjs:32 and smoke-byok.mjs:52-56 (main process and
//     workers deny http(s), net.fetch and TCP; the product's own onBeforeRequest registration is wrapped and every
//     cancelled http(s) request is written to the guard report).
//   --online: no guard; renderer http(s) requests are only recorded. The real model (DeepSeek, copied from
//     position-616) serves WE-06/10/12/13 and the three-stage save of world/setting edits (WE-02/WE-20 persistence).
// Simulated parts (also written to report.simulated): window focus (BrowserWindow.prototype.isFocused stub + CDP
// Emulation.setFocusEmulationEnabled); application menu items are clicked with
// Menu.getApplicationMenu().getMenuItemById(id).click(); context menu items are chosen in the renderer's self-drawn
// DOM menu ([data-text-context-menu="true"]:not([data-submenu="true"])) with a real mouse click after a real right-click
// (no native menu, no context-menu IPC). Context-menu evidence is 「自绘菜单项经真实鼠标点击（DOM）」.
// Keys: webContents.sendInputEvent. Text: webContents.insertText.
// Mouse: Playwright CDP mouse. Wheel: sendInputEvent mouseWheel.
// Evidence: docs/630-markdown-wysiwyg-evidence/<label>/report.json + PNGs. No keys, no state.json; the clipboard is
// saved in memory before the run and restored at the end, and only the test's own strings are recorded.
// Usage: npm run build && node scripts/verify-markdown-live-630.mjs <label> [--offline|--online] [--only=WE-03,WE-04]
// WE-15 needs a HEAD build: SHAKEINK_HEAD_APP (default /tmp/wt630-head-build) with dist/ and out/ built.
import { _electron as electron, chromium } from "playwright"
import { spawnSync } from "node:child_process"
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"

const argv = process.argv.slice(2), label = argv.find(a => !a.startsWith("--"))
if (!label || !/^[\w.-]+$/.test(label)) { console.error("usage: node scripts/verify-markdown-live-630.mjs <label> [--offline|--online] [--only=WE-01,...]"); process.exit(2) }
const MODE = argv.includes("--online") ? "online" : "offline", OFFLINE = MODE === "offline"
const ONLY = argv.find(a => a.startsWith("--only="))?.slice(7).split(",") ?? null
const TR = join(homedir(), "shakeink-test-roots"), ROOT = join(TR, "markdown-630"), HEAD_ROOT = join(TR, "markdown-630-head")
const REPO = process.cwd(), APP = process.env.SHAKEINK_APP || REPO, HEAD_APP = process.env.SHAKEINK_HEAD_APP || "/tmp/wt630-head-build"
const RUNTIME = process.env.SHAKEINK_RUNTIME || join(TR, "runtime/LotmVerification.app/Contents/MacOS/Electron")
const DIR = join(REPO, "docs/630-markdown-wysiwyg-evidence", label), DESIGN = join(REPO, "design/markdown-wysiwyg/index.html")
const WIDTH = 1400, HEIGHT = 900
const TITLES = {
  "WE-01": "离线运行，打开全部范围内编辑器", "WE-02": "世界观介绍输入即渲染，保存后重开一致", "WE-03": "框选格式卡片各按钮与 ⌘B",
  "WE-04": "表格逐格编辑、插删行列、框选复制（按键与菜单）、粘贴到段落", "WE-05": "正文与单元格撤销（⌘Z 与菜单）", "WE-06": "Esc 逐层关闭（含对话生成中）",
  "WE-07": "五种图表模板与手写 gantt（CSP 下），主题重绘", "WE-08": "公式与 KaTeX 字体", "WE-09": "分屏真实滚轮同步", "WE-10": "真实模型润色、替换、撤销与保存",
  "WE-11": "世界观评论与段落评论钮，重开后仍在", "WE-12": "伏笔备注处理框位置", "WE-13": "创作要求 Enter 真实开始任务", "WE-14": "只读创作简报复制",
  "WE-15": "作品正文、候选稿、历史版本与 HEAD 基线比对", "WE-16": "系统中文输入法（手工）", "WE-17": "与设计稿 v23 同尺寸同主题对比", "WE-18": "Windows",
  "WE-19": "剪贴板矩阵", "WE-20": "文本设定、概念解释、叙事规划视角、试验场样文",
}
const PASS_OF = { offline: ["WE-01", "WE-02", "WE-03", "WE-04", "WE-05", "WE-07", "WE-08", "WE-09", "WE-11", "WE-12", "WE-14", "WE-15", "WE-17", "WE-19", "WE-20"], online: ["WE-02", "WE-06", "WE-10", "WE-12", "WE-13", "WE-20"] }
const MANUAL = { "WE-16": "系统中文输入法需要人工在真实键盘与输入法上操作；本驱动不执行，WYS-23 只能记为部分真实通过", "WE-18": "本机为 macOS，Windows 无法执行" }
const out = { label, mode: MODE, startedAt: new Date().toISOString(), app: APP === REPO ? "<repo>" : APP.replace(homedir(), "~"), runtime: RUNTIME.replace(homedir(), "~"), root: ROOT.replace(homedir(), "~"),
  window: { width: WIDTH, height: HEIGHT }, cases: {}, simulated: [], notExecuted: [], guard: null, pageErrors: [], csp: [], failedRequests: [], productBugs: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a)
const sleep = ms => new Promise(r => setTimeout(r, ms)), J = JSON.stringify
const scrub = s => String(s).replaceAll(homedir(), "~")
const C = id => (out.cases[id] ??= { id, title: TITLES[id], status: "NOT_EXECUTED", checks: [], evidence: [], notes: [] })
const check = (id, name, cond, data) => { C(id).checks.push({ name, pass: !!cond, ...(data === undefined ? {} : { data }) }); log(cond ? "PASS" : "FAIL", id, name, data === undefined ? "" : scrub(J(data)).slice(0, 300)); return !!cond }
const note = (id, text) => { C(id).notes.push(text); log("NOTE", id, text) }
const want = id => (!ONLY || ONLY.includes(id)) && PASS_OF[MODE].includes(id)
// ---- page helpers (read-only DOM / CodeMirror state; every edit goes through real input) ----
// The CodeMirror view is reached the way EditorView.findFromDOM does it (`.cm-content`.cmTile.root.view, @codemirror/view 6.44).
const PAGE = String.raw`(()=>{if(window.__we)return;const W=window.__we={};
/* Every toast text seen since the helpers were installed (sonner). */
W.toasts=[];new MutationObserver(()=>{for(const t of document.querySelectorAll('[data-sonner-toast]')){const x=(t.textContent||'').trim();if(x&&!W.toasts.includes(x))W.toasts.push(x)}}).observe(document.body,{childList:true,subtree:true,characterData:true});
W.vis=e=>!!e&&e.getClientRects().length>0&&!e.closest('[hidden]');
W.roots=()=>[...document.querySelectorAll('.desktop-markdown-editor[data-live-editor]')].filter(W.vis);
/* Editors are addressed by a stable id (data-we-id) once found; small numbers fall back to the visible order. */
W.seq=W.seq||1000;W.tag=r=>{if(!r)return -1;if(!r.dataset.weId)r.dataset.weId=String(W.seq++);return +r.dataset.weId};
W.r=i=>i>=1000?document.querySelector('[data-we-id="'+i+'"]'):W.r(i);
W.viewOf=r=>{const c=r?.querySelector?.('.cm-content');return c?.cmTile?.root?.view??null};
W.view=(i=0)=>W.viewOf(W.r(i));
W.find=t=>W.tag(W.roots().find(r=>{const v=W.viewOf(r);return !!v&&v.state.doc.toString().includes(t)}));
W.doc=(i=0)=>W.view(i)?.state.doc.toString()??null; /* LF text: indexes equal CodeMirror offsets */
W.src=(i=0)=>W.view(i)?.state.sliceDoc()??null; /* source with the document's own line separator */
W.sel=(i=0)=>{const v=W.view(i),s=v.state.selection.main;return {from:s.from,to:s.to,text:v.state.doc.sliceString(s.from,s.to),focus:v.hasFocus}};
W.pt=(i,pos,side=1)=>{const v=W.view(i),r=v.coordsAtPos(pos,side)??v.coordsAtPos(pos);return r?{x:side>0?r.left+1:r.right-1,y:(r.top+r.bottom)/2}:null};
/* Scrolling only (no document change): CodeMirror's own scrollIntoView effect, as tests/helpers/markdown-live-ai.ts drag(). */
W.scroll=(i,pos)=>{const v=W.view(i);v.dispatch({effects:v.constructor.scrollIntoView(pos,{y:'center'})});return true};
W.label=b=>(b.getAttribute('aria-label')||b.textContent||'').trim();
W.box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
W.center=e=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}};
/* The selection card as tests/helpers/markdown-live-ai.ts reads it. */
W.card=()=>{const c=document.querySelector('.selection-ai-card')??document.querySelector('.selection-ai-float.selection-ai-toolbar');if(!c||!W.vis(c))return null;
 const fmt=c.querySelector('.selection-ai-fmt'),ai=c.classList.contains('selection-ai-toolbar')?c:c.querySelector('.selection-ai-toolbar');
 const shown=row=>row?[...row.querySelectorAll(':scope > button, :scope > .contents > button')].filter(W.vis):[];const fb=shown(fmt),ab=shown(ai);
 return {box:W.box(c),variant:c.dataset.variant??null,fmt:fmt&&fb.length?{box:W.box(fmt),labels:fb.map(W.label),first:W.box(fb[0]),last:W.box(fb.at(-1)),pressed:fb.filter(b=>b.getAttribute('aria-pressed')==='true').map(W.label)}:null,
  ai:ai?{box:W.box(ai),labels:ab.map(W.label),first:ab[0]?W.box(ab[0]):null,last:ab.length?W.box(ab.at(-1)):null}:null}};
W.cardButton=n=>{const c=document.querySelector('.selection-ai-card')??document.querySelector('.selection-ai-float.selection-ai-toolbar')??document.querySelector('.selection-ai-linkbox');if(!c)return null;
 const b=[...c.querySelectorAll('button')].find(b=>W.vis(b)&&W.label(b)===n);return b?W.center(b):null};
W.menuItem=t=>{const b=[...document.querySelectorAll('.selection-ai-card .selection-ai-menu button')].find(b=>W.vis(b)&&b.textContent.trim()===t);return b?W.center(b):null};
W.linkbox=()=>W.vis(document.querySelector('.selection-ai-linkbox'));
W.headingMenu=()=>[...document.querySelectorAll('.selection-ai-card .selection-ai-menu')].some(W.vis);
W.panel=()=>{const p=document.querySelector('.selection-ai-panel');if(!p||!W.vis(p))return null;const bs=[...p.querySelectorAll('button')].filter(W.vis);const r=bs.find(b=>b.textContent.trim()==='替换');
 return {box:W.box(p),status:p.querySelector('.selection-ai-state')?.textContent??'',text:p.querySelector('.selection-ai-stream')?.textContent??'',buttons:bs.map(W.label),replace:r?!r.disabled:null}};
W.panelButton=n=>{const b=[...document.querySelectorAll('.selection-ai-panel button, .selection-ai-undo button')].find(b=>W.vis(b)&&W.label(b)===n);return b?W.center(b):null};
W.undoBar=()=>{const u=document.querySelector('.selection-ai-undo');return u&&W.vis(u)?u.textContent:null};
W.tables=(i=0)=>[...(W.r(i)?.querySelectorAll('.cm-content .cm-md-table')??[])];
W.cell=(i,t,r,c,scroll=true)=>{const e=W.tables(i)[t]?.rows[r+1]?.cells[c];if(!e)return null;if(scroll)e.scrollIntoView({block:'nearest'});return W.center(e)};
W.cellText=(i,t,r,c)=>W.tables(i)[t]?.rows[r+1]?.cells[c]?.textContent??null;
W.tableShape=(i,t)=>{const tb=W.tables(i)[t];return tb?{rows:tb.rows.length,cols:tb.rows[0]?.cells.length??0}:null};
W.active=()=>{const e=document.activeElement?.closest?.('th,td');return e?[+e.dataset.row,+e.dataset.col]:null};
W.range=(i=0,t=0)=>[...(W.tables(i)[t]?.querySelectorAll('.in-range')??[])].map(e=>e.dataset.row+','+e.dataset.col);
W.tableTool=(i,t,tool)=>{const w=W.r(i)?.querySelectorAll('.cm-md-table-wrap')[t],b=w?.querySelector('.cm-md-table-bar [data-tool="'+tool+'"]');if(!b)return null;
 const folded=!!b.closest('.cm-md-table-menu');return {folded,more:folded?W.center(w.querySelector('.cm-md-table-more')):null,at:W.center(b),disabled:!!b.disabled}};
W.tableBar=(i,t)=>{const b=W.r(i)?.querySelectorAll('.cm-md-table-wrap')[t]?.querySelector('.cm-md-table-bar');return b&&W.vis(b)?{box:W.box(b),rows:[...b.children].filter(W.vis).map(W.box),placement:b.dataset.placement??null}:null};
W.tableAi=(i,t,n)=>{const w=W.r(i)?.querySelectorAll('.cm-md-table-wrap')[t];const b=[...(w?.querySelectorAll('.cm-md-table-bar .sai-toolbar button')??[])].find(b=>W.vis(b)&&W.label(b)===n);return b?W.center(b):null};
W.selectionText=()=>String(getSelection());
W.blur=()=>{document.activeElement?.blur?.();getSelection()?.removeAllRanges();return true};
/* Monaco instance of a live root (code / split view), found through React fibers as scripts/verify-text-context-menu.mjs does. */
W.monaco=(i=0)=>{const m=W.r(i)?.querySelector('.monaco-editor');const seen=new Set();for(let n=m;n;n=n.parentElement){const k=Object.keys(n).find(k=>k.startsWith('__reactFiber$'));
 for(let f=k&&n[k];f&&!seen.has(f);f=f.return){seen.add(f);let h=f.memoizedState;for(let g=0;h&&typeof h==='object'&&g<60;g++,h=h.next){let vs=[];try{vs=[h.memoizedState,h.memoizedState?.current]}catch{}for(const v of vs)if(v&&typeof v.getVisibleRanges==='function'&&typeof v.getModel==='function')return v}}}return null};
/* Split view: top source line on each side and the scroll extents. */
W.split=(i=0)=>{const v=W.view(i),ed=W.monaco(i);if(!v||!ed)return null;const s=v.scrollDOM,r=s.getBoundingClientRect();
 const b=v.lineBlockAtHeight(r.top-v.documentTop+1),li=ed.getLayoutInfo();
 return {left:{line:ed.getVisibleRanges()[0]?.startLineNumber??null,top:ed.getScrollTop(),max:ed.getScrollHeight()-li.height},right:{line:v.state.doc.lineAt(b.from).number,top:s.scrollTop,max:s.scrollHeight-s.clientHeight}}};
W.diagrams=(i=0)=>{const r=W.r(i);if(!r)return null;const d=[...r.querySelectorAll('.cm-content .cm-md-diagram:not(.preview)')];
 return {count:d.length,svg:d.filter(x=>x.querySelector('.cm-md-diagram-canvas > svg')).length,labels:d.map(x=>x.getAttribute('aria-label')),errors:[...r.querySelectorAll('.cm-md-diagram-error')].map(e=>e.textContent.trim()),preview:!!r.querySelector('.cm-content .cm-md-diagram.preview')}};
W.fill=(i=0)=>{const n=W.r(i)?.querySelector('.cm-md-diagram .node rect, .cm-md-diagram .node polygon');return n?getComputedStyle(n).fill:null};
/* Rectangles to mask in a screenshot of el: time/date text, scrollbars (docs/630 WE-15). */
W.masks=el=>{const o=el.getBoundingClientRect(),out=[];const tw=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);for(let n=tw.nextNode();n;n=tw.nextNode()){
  if(/\d{1,2}:\d{2}|\d{4}[\/.-]\d{1,2}|\d+\s*(秒|分钟|小时|天)前|刚刚|今天|昨天/.test(n.textContent)){const r=n.parentElement.getBoundingClientRect();out.push({x:r.left-o.left,y:r.top-o.top,w:r.width,h:r.height,why:'time'})}}
 for(const e of el.querySelectorAll('*')){const cs=getComputedStyle(e);if(/(auto|scroll)/.test(cs.overflowY)&&e.scrollHeight>e.clientHeight+1){const r=e.getBoundingClientRect();out.push({x:r.right-o.left-16,y:r.top-o.top,w:16,h:r.height,why:'scrollbar'})}}
 return out};
/* Comparable metrics of a live editor (product) for WE-17. */
W.metrics=(i=0)=>{const r=W.r(i);if(!r)return null;const c=r.querySelector('.cm-content'),cs=getComputedStyle(c),ft=r.querySelector('.md-float-tools'),rb=r.getBoundingClientRect(),fb=ft?.getBoundingClientRect();
 return {paddingLeft:cs.paddingLeft,paddingRight:cs.paddingRight,fontSize:cs.fontSize,lineHeight:getComputedStyle(c.querySelector('.cm-line')??c).lineHeight,floatTop:fb?fb.top-rb.top:null,floatRight:fb?rb.right-fb.right:null,buttons:ft?[...ft.querySelectorAll('button')].map(W.label):[]}};
})()`
// ---- offline guard (copied from scripts/smoke-onboarding.mjs) and the launch harness ----
const GUARD = `const fs=require('node:fs'),net=require('node:net');
const record=value=>fs.appendFileSync(process.env.SHAKEINK_OFFLINE_GUARD_REPORT,value+'\\n');record('guard-loaded');
const denied=()=>{record('network-denied');throw Error('Offline verification forbids network access')};
const originalFetch=globalThis.fetch;globalThis.fetch=function(input,...args){const url=typeof input==='string'||input instanceof URL?String(input):input?.url;if(/^https?:/i.test(url??''))return denied();return originalFetch.call(this,input,...args)};
for(const name of ['node:http','node:https']){const api=require(name);api.request=denied;api.get=denied}
for(const [prototype,name] of [[net.Server.prototype,'listen'],[net.Socket.prototype,'connect']]){const original=prototype[name];prototype[name]=function(...args){const normalized=Array.isArray(args[0])?args[0]:net._normalizeArgs(args);if(!normalized[0]?.path)return denied();return original.apply(this,args)}};
`
/** Main entry for one launch. Offline: guard before entry (workers too), net.fetch/net.request denied, renderer http(s)
 * cancelled and recorded. Online: renderer http(s) only recorded (the product's own listener still decides). */
const harnessSource = (guard, appPath) => `${OFFLINE ? `require(${J(guard)});
const workers=require('node:worker_threads'),Worker=workers.Worker;workers.Worker=class extends Worker{constructor(file,options={}){super(file,{...options,execArgv:[...(options.execArgv??[]),'--require',${J(guard)}]})}};
` : ""}const {app,session,net}=require('electron'),fs=require('node:fs'),OFF=${OFFLINE};
const rec=v=>fs.appendFileSync(process.env.SHAKEINK_OFFLINE_GUARD_REPORT,v+'\\n');
if(OFF){const denied=()=>{rec('network-denied main-net');throw Error('Offline verification forbids network access')};net.fetch=denied;net.request=denied}
app.whenReady().then(()=>{const requests=session.defaultSession.webRequest,register=requests.onBeforeRequest.bind(requests);
 const seen=url=>{let o='?';try{o=new URL(url).origin}catch{}rec((OFF?'network-denied renderer ':'renderer-http ')+o)};
 requests.onBeforeRequest=(filter,listener)=>{const callback=typeof filter==='function'?filter:listener;if(!callback)return typeof filter==='function'?register(filter):register(filter,listener);
  const wrapped=(request,reply)=>{if(/^https?:/i.test(request.url)){seen(request.url);if(OFF){reply({cancel:true});return}}callback(request,reply)};return typeof filter==='function'?register(wrapped):register(filter,wrapped)};
 requests.onBeforeRequest({urls:['http://*/*','https://*/*']},(request,reply)=>{seen(request.url);reply(OFF?{cancel:true}:{})})});
app.setAppPath(${J(appPath)});require(${J(join(appPath, "dist/main/index.cjs"))});
`
let expectedDenials = 0
let app = null, page = null, FX = null, guardDir = null, guardReport = null, launchNo = 0, savedClipboard = null
const ev = expr => page.evaluate(`(${PAGE},(()=>{const W=window.__we;return (${expr})})())`)
// Polling from Node: page.waitForFunction(string) evaluates with eval while polling, which the app's CSP blocks.
async function waitFor(expr, what, timeout = 8000) {
  const end = Date.now() + timeout; let last = null
  for (;;) { try { if (await ev(`!!(${expr})`)) return true; last = null } catch (e) { last = String(e).split("\n")[0] } if (Date.now() >= end) break; await sleep(120) }
  throw Error(`timed out after ${timeout} ms: ${what}${last ? " — " + last : ""}`)
}
const exists = p => access(p).then(() => true, () => false)
async function shot(id, name, locator) { const file = `${id.toLowerCase()}-${name}.png`; try { await (locator ?? page).screenshot({ path: join(DIR, file) }); C(id).evidence.push(file) } catch (e) { log("shot failed", file, String(e).split("\n")[0]) } return file }

async function seed(root) {
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/seed-markdown-live-630.ts", root], { cwd: REPO, encoding: "utf8" })
  if (r.status !== 0) throw Error("seed failed: " + scrub(r.stderr).slice(-1500))
  log("seed", scrub(r.stdout.trim()))
  return JSON.parse(await readFile(`${root}-fixture.json`, "utf8"))
}
async function installHooks() {
  await app.evaluate(({ BrowserWindow }, [w, h]) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win.isMaximized()) win.unmaximize()
    win.setContentSize(w, h); win.setTitle("玄印写作 · 630 隔离验收")
    BrowserWindow.prototype.isFocused = function () { return true }
  }, [WIDTH, HEIGHT])
  const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true })
}
async function launch(root = ROOT, appPath = APP) {
  launchNo++
  // A SIGKILLed instance leaves its lock behind (memory chapter-reader/canvas drivers); only our own instance used this root.
  if (await exists(join(root, ".shakeink-lock"))) { await rm(join(root, ".shakeink-lock"), { force: true }); log("removed stale .shakeink-lock") }
  const harness = join(guardDir, `main-${launchNo}.cjs`); await writeFile(harness, harnessSource(join(guardDir, "offline-guard.cjs"), appPath))
  const env = { ...process.env, SHAKEINK_TEST_ROOT: root, SHAKEINK_OFFLINE_GUARD_REPORT: guardReport }; delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({ executablePath: RUNTIME, args: [harness], cwd: appPath, env, timeout: 90000 })
  page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(20000)
  page.on("pageerror", e => out.pageErrors.push({ launch: launchNo, message: scrub(e.message).slice(0, 300) }))
  page.on("console", m => { const t = m.text(); if (/Content.Security.Policy|Refused to (load|execute|apply|connect)/i.test(t)) out.csp.push({ launch: launchNo, text: scrub(t).slice(0, 300) }) })
  page.on("requestfailed", r => { if (!/^(data|blob):/.test(r.url())) out.failedRequests.push({ launch: launchNo, url: scrub(r.url()).slice(0, 160), error: r.failure()?.errorText ?? null }) })
  page.on("response", r => { if (r.status() >= 400 && /^shakeink:/.test(r.url()) && !/\/api\//.test(r.url())) out.failedRequests.push({ launch: launchNo, url: scrub(r.url()).slice(0, 160), status: r.status() }) })
  await installHooks()
  // A task's AI review step can open this dialog at any time (no review model chosen for the task); Playwright cancels it
  // before each action, as scripts/verify-revise-629.mjs does by hand.
  await page.addLocatorHandler(noModelDialog().first(), async d => { out.dismissed = (out.dismissed ?? 0) + 1; await d.getByRole("button", { name: "取消", exact: true }).click({ timeout: 3000 }).catch(() => {}) }, { noWaitAfter: true }).catch(e => log("addLocatorHandler failed", String(e).split("\n")[0]))
  for (let i = 0; i < 90; i++) {
    if (await page.locator(".workspace-sidebar").first().isVisible().catch(() => false)) break
    for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count().catch(() => 0)) await b.first().click().catch(() => {}) }
    await sleep(1000)
  }
  await page.locator(".workspace-sidebar").first().waitFor({ timeout: 30000 })
  await sleep(2500)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count().catch(() => 0)) await b.first().click().catch(() => {}) }
  if (!savedClipboard) savedClipboard = await app.evaluate(async ({ clipboard, ClipboardItem }) => {
    // Keep the author's clipboard in this owned main process only (as scripts/smoke-byok.mjs); never sent to the driver.
    const items = await clipboard.read(), snapshot = []
    for (const item of items) { if (!item.types.length) continue; const payload = {}; for (const t of item.types) payload[t] = await item.getType(t); snapshot.push(new ClipboardItem(payload)) }
    globalThis.__weSavedClipboard = snapshot; return true
  })
  log("launched", launchNo, appPath === APP ? "current build" : "HEAD build", scrub(root))
}
async function quit() {
  if (!app) return
  await restoreClipboard()
  const proc = app.process(), closed = new Promise(r => proc.once("exit", () => r("exit")))
  await page.evaluate(() => { void window.desktop.command("app.quit") }).catch(() => {})
  for (let i = 0; i < 40 && proc.exitCode === null; i++) {
    const d = page.getByRole("dialog").filter({ hasText: /尚未确认保存|尚不能关闭|未保存/ })
    if (await d.count().catch(() => 0)) { log("close prompt: choosing 关闭 (discard)"); await d.first().getByRole("button", { name: "关闭", exact: true }).click().catch(() => {}) }
    await sleep(500)
  }
  if (await Promise.race([closed, sleep(15000).then(() => "timeout")]) === "timeout") { log("quit timed out; SIGKILL"); try { proc.kill("SIGKILL") } catch {} await sleep(1500) }
  app = null; page = null
}
async function restoreClipboard() {
  if (!app || !savedClipboard) return
  const restored = await app.evaluate(async ({ clipboard }) => { const s = globalThis.__weSavedClipboard; if (!Array.isArray(s)) return false; if (s.length) await clipboard.write(s); else clipboard.clear(); return true }).catch(() => false)
  if (restored) savedClipboard = null
}

// ---- input: real keys (sendInputEvent), text (insertText), mouse (CDP) ----
async function key(code, mods = []) {
  await app.evaluate(({ BrowserWindow }, [k, m]) => {
    const w = BrowserWindow.getAllWindows()[0].webContents
    w.sendInputEvent({ type: "keyDown", keyCode: k, modifiers: m })
    const ch = k === "Return" ? "\r" : k === "Space" ? " " : k.length === 1 ? k : null
    if (ch && (k !== "Return" || !m.length) && !m.includes("meta") && !m.includes("control")) w.sendInputEvent({ type: "char", keyCode: ch, modifiers: m })
    w.sendInputEvent({ type: "keyUp", keyCode: k, modifiers: m })
  }, [code, mods])
  await sleep(160)
}
const cmd = (k, extra = []) => key(k, ["meta", ...extra])
const insert = async text => { await app.evaluate(({ BrowserWindow }, t) => BrowserWindow.getAllWindows()[0].webContents.insertText(t), text); await sleep(220) }
/** ASCII as key events (markdown syntax is typed key by key), everything else as one committed text. */
async function type(text) { let buf = ""; const flush = async () => { if (buf) { await insert(buf); buf = "" } }; for (const ch of text) { if (/[\x21-\x7e ]/.test(ch)) { await flush(); await key(ch === " " ? "Space" : ch) } else buf += ch } await flush() }
async function wheel(x, y, deltaY) { await app.evaluate(({ BrowserWindow }, [x, y, d]) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type: "mouseWheel", x, y, deltaX: 0, deltaY: d, wheelTicksY: d > 0 ? 1 : -1, canScroll: true }), [Math.round(x), Math.round(y), deltaY]); await sleep(60) }
const clip = () => app.evaluate(async ({ clipboard }) => { const text = await clipboard.readText(); let html = ""
  for (const item of await clipboard.read()) if (item.types.includes("text/html")) { const v = await item.getType("text/html"); html = typeof v === "string" ? v : await v.text() }
  return { text, html } })
const setClip = text => app.evaluate(async ({ clipboard }, t) => { await clipboard.writeText(t) }, text)
const SENTINEL = "SENTINEL-630"
async function appMenu(id) { const ok = await app.evaluate(({ Menu }, id) => { const item = Menu.getApplicationMenu()?.getMenuItemById(id); if (!item) return false; item.click(); return true }, id); await sleep(450); if (!ok) throw Error(`application menu item ${id} not found`) }
const TEXT_MENU_PANEL = '[data-text-context-menu="true"]:not([data-submenu="true"])'
const TEXT_MENU_LABELS = { "text.quote": "引用到对话", "text.undo": "撤销", "text.redo": "重做", "text.cut": "剪切", "text.copy": "复制", "text.paste": "粘贴", "text.pastePlain": "粘贴为纯文本", "text.delete": "删除", "text.selectAll": "全选", "editor.context": "编辑器操作" }
const TEXT_MENU_IDS = Object.fromEntries(Object.entries(TEXT_MENU_LABELS).map(([id, label]) => [label, id]))
/** Reads the self-drawn DOM menu's main panel items (submenu items live in a nested [data-submenu="true"] panel). */
async function readTextMenu() {
  return page.evaluate(() => {
    const main = document.querySelector('[data-text-context-menu="true"]:not([data-submenu="true"])')
    if (!main) return null
    const read = panel => [...panel.querySelectorAll('[role="menuitem"]')].filter(el => el.closest('[data-text-context-menu="true"]') === panel).map(el => ({ label: (el.querySelector('.ui-menu-text')?.textContent ?? el.textContent ?? '').trim(), disabled: el.hasAttribute('data-disabled') || el.getAttribute('aria-disabled') === 'true' }))
    return { main: read(main) }
  })
}
/** Right-click at (x, y), then click menu item `choose` in the self-drawn DOM menu with a real mouse click. Returns the DOM snapshot. */
async function contextMenu(x, y, choose) {
  const panel = page.locator(TEXT_MENU_PANEL)
  await page.mouse.click(x, y, { button: "right" })
  try { await panel.waitFor({ state: "visible", timeout: 8000 }) } catch { throw Error("context menu did not open") }
  const snap = await readTextMenu()
  if (!snap) { await page.keyboard.press("Escape").catch(() => {}); throw Error("context menu did not open") }
  const items = snap.main.map(row => ({ id: TEXT_MENU_IDS[row.label] ?? row.label, label: row.label, enabled: !row.disabled }))
  const label = TEXT_MENU_LABELS[choose] ?? choose, index = snap.main.findIndex(row => row.label === label)
  const target = index >= 0 ? items[index] : null
  const chosen = { id: choose, found: !!target, enabled: !!target?.enabled, clicked: false }
  if (target && target.enabled) {
    await panel.locator('[role="menuitem"]').nth(index).click()
    chosen.clicked = true
    await panel.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {})
  } else {
    await page.keyboard.press("Escape")
    await panel.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {})
  }
  await sleep(450)
  return { items, chosen, reply: null }
}
// ---- navigation in the real sidebar ----
const tabpanel = () => page.locator('[role="tabpanel"][id*="-panel-"]:not([hidden])').first()
const side = () => page.locator(".workspace-sidebar").first()
/** The AI review step of a task can open 「当前任务没有可用模型」; cancel it as scripts/verify-revise-629.mjs does. */
const noModelDialog = () => page.locator('[role="dialog"],[role="alertdialog"]').filter({ hasText: "当前任务没有可用模型" })
async function dismissNoModel() {
  if (!page) return
  const d = noModelDialog()
  if (await d.first().isVisible().catch(() => false)) { await d.first().getByRole("button", { name: "取消", exact: true }).click().catch(() => {}); await sleep(400); out.dismissed = (out.dismissed ?? 0) + 1 }
}
async function sideClick(text) {
  await dismissNoModel()
  const row = side().getByText(text, { exact: true }).first()
  if (!(await row.isVisible().catch(() => false))) { await side().getByText(FX.title, { exact: true }).first().click(); await sleep(900) }
  await row.scrollIntoViewIfNeeded().catch(() => {}); await row.click(); await sleep(1000); await applyFull()
}
/** Desired layout: true hides the chat (进入全屏). The toggle exists only while a tab is open, so sideClick reapplies it. */
let FULL = false
async function applyFull() { const b = page.locator(`button[aria-label="${FULL ? "进入全屏" : "退出全屏"}"]`); if (await b.count() && await b.first().isVisible().catch(() => false)) { await b.first().click(); await sleep(800) } }
async function fullscreen(on) { FULL = on; await applyFull() }
const rootIdx = text => ev(`W.find(${J(text)})`)
async function editorWith(text, what, timeout = 20000) { await waitFor(`W.find(${J(text)})>=0`, what, timeout); await sleep(400); return rootIdx(text) }
async function openWorld() {
  await sideClick(FX.worldName)
  if (await rootIdx("# 世界概述") < 0) { const intro = tabpanel().getByRole("button", { name: "世界观介绍" }).first(); if (await intro.isVisible().catch(() => false)) { await intro.click(); await sleep(600) } }
  return editorWith("# 世界概述", "world intro editor")
}
async function openSetting(name, text) { await openWorld(); await page.getByRole("button", { name: new RegExp(`^${name} v\\d+$`) }).first().click(); return editorWith(text, name) }
async function openForeshadow() {
  await sideClick("伏笔")
  if (await rootIdx(FX.sources.foreshadowNote.slice(0, 6)) < 0) await page.getByText(FX.foreshadowTitle, { exact: true }).first().click().catch(() => {})
  return { content: await editorWith(FX.sources.foreshadowContent.slice(0, 8), "foreshadow content"), note: await editorWith(FX.sources.foreshadowNote.slice(0, 6), "foreshadow note") }
}
async function openPlanning(needle = FX.sources.intent.slice(0, 8)) {
  await sideClick("叙事线"); const more = page.locator(`button[aria-label="${FX.cardTitle}更多操作"]`).first()
  await more.waitFor({ timeout: 20000 }); await more.click(); await page.getByRole("menuitem", { name: "编辑", exact: true }).first().click()
  return editorWith(needle, "planning intent")
}
async function openProse(needle = FX.sources.prose.slice(0, 8)) {
  await sideClick("情景试验场"); const lab = page.locator(`button[title="${FX.labTitle}"]`).first()
  if (await lab.waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false)) { await lab.click(); await sleep(1500) }
  const tab = page.getByRole("tab", { name: "样文" }).or(page.getByRole("radio", { name: "样文" })).or(page.getByRole("button", { name: "样文", exact: true }))
  await tab.first().click(); return editorWith(needle, "prose")
}
const openBrief = async () => { await sideClick("创作进度"); return editorWith("# 创作简报", "brief") }
const NAV = '[data-testid="story-task-navigation"]'
async function openTask() {
  await fullscreen(false); await sideClick(FX.conversationTitle)
  const nav = page.locator(NAV).first(); await nav.waitFor({ timeout: 20000 })
  await nav.getByRole("button", { name: "其他任务 +" }).click(); await nav.getByRole("button", { name: "创建其他角色" }).click()
  await waitFor(`!!document.querySelector('${NAV} .desktop-markdown-editor[data-live-editor]')`, "task requirement editor", 10000)
  return ev(`W.tag(document.querySelector('${NAV} .desktop-markdown-editor[data-live-editor]'))`)
}
const chat = () => page.locator(".chatpane").first()
const generating = async () => (await chat().getByRole("button", { name: /^停止/ }).count().catch(() => 0)) > 0
/** Back to the seeded world intro: wait out the 800 ms autosave, undo the staged batch, check the text. */
async function resetWorld() {
  for (let n = 0; n < 6; n++) { await revertStaged(); const wi = await openWorld(); if (await doc(wi) === FX.sources.world && !(await page.getByTestId("staged-exit-button").first().isVisible().catch(() => false))) return wi }
  throw Error("world intro did not return to the seed text")
}
async function revertStaged() { await sleep(1100); const b = page.getByTestId("staged-exit-button").first(); if (await b.isVisible().catch(() => false)) { await b.click(); await sleep(1500); return true } return false }
async function setTheme(theme) {
  await page.evaluate(async t => { const s = await window.desktop.bootstrap(); await window.desktop.settings({ type: "update", revision: s.revision, settings: { ...s.settings, appearance: { ...s.settings.appearance, theme: t } } }) }, theme)
  await waitFor(`document.documentElement.classList.contains(${J(theme)})`, `theme ${theme}`, 10000); await sleep(800)
}

// ---- editor interactions (positions are source offsets; points come from the view, input is real) ----
const doc = i => ev(`W.doc(${i})`), src = i => ev(`W.src(${i})`)
/** Scroll until the offset is drawn inside the scroller (far jumps land on estimated heights first). */
async function scrollTo(i, pos) {
  for (let n = 0; n < 4; n++) {
    await ev(`W.scroll(${i},${pos})`); await sleep(260)
    if (await ev(`(()=>{const v=W.view(${i}),r=v.coordsAtPos(${pos})??v.coordsAtPos(${pos},-1),s=v.scrollDOM.getBoundingClientRect(),vh=innerHeight;return !!r&&r.top>=Math.max(s.top,0)&&r.bottom<=Math.min(s.bottom,vh)})()`)) return
  }
}
async function pt(i, pos, s = 1) { for (let n = 0; n < 6; n++) { const p = await ev(`W.pt(${i},${pos},${s})`); if (p) return p; await ev(`W.scroll(${i},${pos})`); await sleep(400) } throw Error(`no coordinates for offset ${pos}`) }
async function clickPos(i, pos, s = 1) { await scrollTo(i, pos); const p = await pt(i, pos, s); await page.mouse.click(p.x, p.y); await sleep(260) }
async function drag(i, a, b) {
  // Hovering can add widgets (paragraph comment button, hints); points are taken again after the pointer is there.
  for (let attempt = 0; attempt < 3; attempt++) {
    await scrollTo(i, a); let p = await pt(i, a, 1); await page.mouse.move(p.x, p.y); await sleep(300)
    p = await pt(i, a, 1); const q = await pt(i, b, -1)
    await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 }); await page.mouse.move(q.x, q.y, { steps: 4 }); await page.mouse.up(); await sleep(420)
    const s = await ev(`W.sel(${i})`); if (s.from === a && s.to === b) return
    log("drag retry", attempt, J({ want: [a, b], got: [s.from, s.to] }))
  }
}
/** Caret to the end of the document with a real key (clicks below a diagram are shifted, BUG-630-01). */
async function docEnd(i) {
  await clickPos(i, 2); const len = (await doc(i)).length
  for (const k of [["End", ["meta"]], ["ArrowDown", ["meta"]]]) { await key(...k); await sleep(200); if ((await ev(`W.sel(${i})`)).from === len) return }
  throw Error(`caret did not reach the document end (head ${(await ev(`W.sel(${i})`)).from}, length ${len})`)
}
async function waitDoc(i, fn, what, timeout = 6000) { const end = Date.now() + timeout; let d; do { d = await doc(i); if (d !== null && fn(d)) return d; await sleep(120) } while (Date.now() < end); throw Error(`document condition not met: ${what}`) }
async function selectText(i, text) { const a = (await doc(i)).indexOf(text); if (a < 0) throw Error(`text not found: ${text}`); await drag(i, a, a + text.length); return a }
async function card(timeout = 3000) { return waitFor("!!W.card()", "selection card", timeout).then(() => ev("W.card()"), () => null) }
async function clickAt(p, what) { if (!p) throw Error(`not visible: ${what}`); await page.mouse.click(p.x, p.y); await sleep(380) }
const clickCard = async name => clickAt(await ev(`W.cardButton(${J(name)})`), `card button ${name}`)
const clickMenuItem = async text => clickAt(await ev(`W.menuItem(${J(text)})`), `menu item ${text}`)
const clickPanel = async name => clickAt(await ev(`W.panelButton(${J(name)})`), `panel button ${name}`)
async function cellPoint(i, t, r, c) { if (!await ev(`W.cell(${i},${t},${r},${c})`)) throw Error(`cell ${t}:${r},${c}`); await sleep(150); return ev(`W.cell(${i},${t},${r},${c})`) }
async function clickCell(i, t, r, c, end = false) { const p = await cellPoint(i, t, r, c); await page.mouse.click(p.x, p.y); await sleep(280); if (end) await key("End") }
async function dragCells(i, t, from, to) {
  const want = rect(Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1]))
  for (let attempt = 0; attempt < 3; attempt++) {
    // Scroll both cells into view first, then take both points without scrolling (a later scroll would move the first).
    await cellPoint(i, t, ...from); await cellPoint(i, t, ...to); await sleep(200)
    const a = await ev(`W.cell(${i},${t},${from[0]},${from[1]},false)`), b = await ev(`W.cell(${i},${t},${to[0]},${to[1]},false)`)
    await page.mouse.move(a.x, a.y); await sleep(150); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up(); await sleep(420)
    const got = await ev(`W.range(${i},${t})`); if (sameSet(got, want)) return
    log("dragCells retry", attempt, J({ from, to, got })); await key("Escape"); await sleep(200)
  }
}
async function tool(i, t, name) {
  const s = await ev(`W.tableTool(${i},${t},${J(name)})`); if (!s) throw Error(`table tool ${name}`)
  if (s.folded) { await page.mouse.click(s.more.x, s.more.y); await sleep(260) }
  await clickAt((await ev(`W.tableTool(${i},${t},${J(name)})`))?.at, `table tool ${name}`)
}
const rect = (r0, c0, r1, c1) => { const o = []; for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) o.push(`${r},${c}`); return o }
const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join()
const mdTable = s => { const l = s.trim().split("\n"); return l.length >= 2 && l.every(x => x.trim().startsWith("|")) && /^\|\s*:?-{3,}/.test(l[1].trim()) }

// ---- local API reads (the app's own shakeink:// service) ----
const api = path => page.evaluate(async p => { const r = await fetch(p); return r.ok ? r.json() : { status: r.status } }, path)
const worldText = async () => (await api(`/api/novels/${FX.novelId}/worlds`)).worlds?.find(w => w.id === FX.worldId)?.description ?? null
const settingContent = async id => (await api(`/api/novels/${FX.novelId}/settings?worldId=${FX.worldId}`)).settings?.find(s => s.id === id)?.content ?? null
const threadsOf = async (type, id) => (await api(`/api/novels/${FX.novelId}/comments?targetType=${type}&targetId=${encodeURIComponent(id)}`)).threads ?? []
const planningIntent = async () => { const p = await api(`/api/novels/${FX.novelId}/planning`); return (p.data ?? p.planning?.data)?.cards?.find(c => c.title === FX.cardTitle)?.tellings?.[0]?.intent ?? null }
const proseText = async () => { const p = await api(`/api/novels/${FX.novelId}/scenarios/${FX.labId}`); return p.scenario?.prose ?? p.prose ?? null }
async function newThread(type, id, known, timeout = 10000) { const end = Date.now() + timeout; while (Date.now() < end) { const t = (await threadsOf(type, id)).find(x => !known.includes(x.id)); if (t) return t; await sleep(300) } return null }
async function publishComment(text) {
  const composer = page.locator("[data-comment-composer]").first(), area = composer.locator("textarea")
  await area.waitFor({ timeout: 6000 }); await area.focus(); await insert(text)
  await composer.getByRole("button", { name: "发表评论" }).click(); await sleep(800)
}
const anchorAndBubble = tid => `!!document.querySelector('.desktop-markdown-editor[data-live-editor] .text-comment-anchor[data-thread-id="${tid}"]')&&!!document.querySelector('.desktop-markdown-editor[data-live-editor] .cm-live-comment[data-comment-key="${tid}"]')`
const later = { comments: [], settingComment: null, planning: null, prose: null, world: null, setting: null, concept: null, prose10: null }

async function run(id, fn) {
  if (!want(id)) return
  C(id).ran = true; log("CASE", id, TITLES[id]); await dismissNoModel()
  try { await fn(id) } catch (e) { C(id).error = scrub(e?.stack ?? e).slice(0, 2000); log("ERROR", id, C(id).error.split("\n")[0]); await shot(id, "error") }
}

// ---- WE-01: every in-scope editor opens as a live preview (the guard count is taken at the end of the run) ----
async function we01(id) {
  const wi = await openWorld(), src = await doc(wi), facts = {}
  // CodeMirror draws only the viewport: bring each block into view before reading it.
  await scrollTo(wi, src.indexOf("```mermaid")); facts.diagrams = await waitFor(`W.diagrams(${wi})?.svg>=1`, "seed flowchart drawn", 20000).then(() => ev(`W.diagrams(${wi})`), () => ev(`W.diagrams(${wi})`)); await shot(id, "world-diagram")
  await scrollTo(wi, src.indexOf("公式示例")); await waitFor(`!!W.r(${wi}).querySelector('.cm-content .katex')`, "formula drawn", 10000).catch(() => {}); facts.katex = await ev(`W.r(${wi}).querySelectorAll('.cm-content .katex').length`)
  await scrollTo(wi, src.indexOf("![外链图片]")); await sleep(500); await shot(id, "world-images")
  const f = await ev(`(()=>{const r=W.r(${wi}),imgs=[...r.querySelectorAll('.cm-content img')].map(i=>i.getAttribute('src')||'');
   return {tables:W.tables(${wi}).map(t=>({rows:t.rows.length,cols:t.rows[0].cells.length})),diagrams:W.diagrams(${wi}),katex:r.querySelectorAll('.cm-content .katex').length,
    dataImages:imgs.filter(s=>s.startsWith('data:')).length,httpImages:imgs.filter(s=>/^https?:/i.test(s)).length,notes:[...r.querySelectorAll('.cm-md-image-missing,.cm-md-image-note')].map(e=>e.textContent.trim()),
    monaco:r.querySelectorAll('.monaco-editor').length,editable:r.querySelector('.cm-content').getAttribute('contenteditable'),preview:r.querySelector('[aria-label="预览"]')?.getAttribute('aria-pressed')??null}})()`)
  check(id, "世界观介绍默认实时预览、可编辑、无 Monaco", f.editable === "true" && f.monaco === 0 && f.preview === "true", { editable: f.editable, monaco: f.monaco, preview: f.preview })
  check(id, "两张表格渲染为表格控件（3 列 × 2 行、4 列 × 12 行）", J(f.tables) === J([{ rows: 3, cols: 3 }, { rows: 13, cols: 4 }]), f.tables)
  check(id, "流程图渲染为 SVG、无错误提示", facts.diagrams.svg >= 1 && facts.diagrams.errors.length === 0, facts.diagrams)
  check(id, "公式经 KaTeX 渲染", facts.katex >= 1, { katex: facts.katex })
  check(id, "data: 图片显示；外链图片不建 <img>，提示无法加载", f.dataImages >= 1 && f.httpImages === 0 && f.notes.some(t => /无法加载/.test(t)), { data: f.dataImages, http: f.httpImages, notes: f.notes })
  await scrollTo(wi, 0); await shot(id, "world")
  const editors = []
  const probe = async (name, open, editable = "true") => {
    try {
      const i = await open()
      const facts = await ev(`(()=>{const r=W.r(${i});return {ai:r.getAttribute('data-live-ai'),editable:r.querySelector('.cm-content').getAttribute('contenteditable'),monaco:r.querySelectorAll('.monaco-editor').length}})()`)
      editors.push({ name, ...facts }); check(id, `${name}：默认实时预览（无 Monaco，contenteditable=${editable}）`, facts.monaco === 0 && facts.editable === editable, facts); await shot(id, name)
    } catch (e) { check(id, `${name}：打开`, false, { error: scrub(e.message).slice(0, 300) }); await shot(id, `${name}-error`) }
  }
  await probe("text-setting", () => openSetting(FX.settingName, "第一段设定文字"))
  await probe("concept", () => openSetting(FX.conceptName, FX.sources.concept.slice(0, 6)))
  await probe("foreshadow-note", async () => (await openForeshadow()).note)
  await probe("planning-intent", openPlanning)
  await probe("prose", openProse)
  await probe("brief", openBrief, "false")
  await probe("task-requirement", openTask)
  await fullscreen(true)
  C(id).editors = editors
}

// ---- WE-11 (before any world edit: a staged edit would make the comment anchor stale) ----
async function we11(id) {
  const wi = await resetWorld()
  check(id, "种子线程锚点与气泡已显示", await ok(waitFor(anchorAndBubble(FX.threadId), "seed anchor + bubble", 8000)))
  await scrollTo(wi, (await doc(wi)).length)
  check(id, "孤儿评论气泡在文末", await ok(waitFor(`!!document.querySelector('.cm-live-comment[data-comment-key="${FX.orphanId}"]')`, "orphan bubble", 5000)))
  // Product-bug probe (BUG-630-01): a real click in the middle of a line below the diagram must land in that line.
  const probe = []
  for (const text of ["公式示例", "最后一段测试文字"]) {
    const at = (await doc(wi)).indexOf(text); await scrollTo(wi, at)
    const line = await ev(`(()=>{const v=W.view(${wi}),l=v.state.doc.lineAt(${at}),el=[...v.contentDOM.querySelectorAll('.cm-line')].find(e=>e.textContent.startsWith(${J(text)}));if(!el)return null;const b=el.getBoundingClientRect(),x=b.left+40,y=b.top+Math.min(12,b.height/2);
      const blk=v.lineBlockAt(${at});return {from:l.from,to:l.to,x,y,domTop:Math.round(b.top-v.documentTop),mapTop:Math.round(blk.top),posAtCoords:v.posAtCoords({x,y})}})()`)
    if (!line) { probe.push({ text, error: "line not drawn" }); continue }
    await page.mouse.click(line.x, line.y); await sleep(250); const head = (await ev(`W.sel(${wi})`)).from
    probe.push({ text, ...line, head, inLine: head > line.from && head < line.to - 2 })
  }
  C(id).belowDiagramProbe = probe
  const probeOk = probe.every(p => p.inLine)
  check(id, "图表下方的行：真实鼠标点击落在所点的行内（BUG-630-01 探针）", probeOk, probe)
  if (!probeOk && !out.productBugs.some(b => b.id === "BUG-630-01")) out.productBugs.push({ id: "BUG-630-01", case: id, summary: "实时预览中，Mermaid 图表块之后每一行的 DOM 位置比 CodeMirror 高度图低约 20 px；行高小于偏差时（宽面板，单行段落 29 px），鼠标点击/拖选落到别的行或文末", probe })
  // The remaining WE-11 steps use text above the diagram so that the comment flow itself is verified.
  const known = (await threadsOf("WORLD", FX.worldId)).map(t => t.id)
  await clickPos(wi, 2); await selectText(wi, "检查实时预览的渲染效果")
  const c = await card(); check(id, "格式卡片下层首个按钮为「添加评论」", c?.ai?.labels?.[0] === "添加评论", { labels: c?.ai?.labels ?? null, sel: await ev(`W.sel(${wi})`) })
  await clickCard("添加评论"); await publishComment("测试评论：框选添加")
  const t1 = await newThread("WORLD", FX.worldId, known)
  check(id, "框选评论已发表：锚点为源码子串与源码偏移", t1?.quote === "检查实时预览的渲染效果" && FX.sources.world.slice(t1.startOffset, t1.endOffset) === t1.quote, t1 && { quote: t1.quote, start: t1.startOffset, end: t1.endOffset })
  if (t1) await waitFor(anchorAndBubble(t1.id), "new anchor + bubble", 8000).then(() => check(id, "新评论锚点与气泡出现", true), () => check(id, "新评论锚点与气泡出现", false))
  // Collapse the selection (no card, no composer), then hover a plain paragraph above the diagram.
  const para = (await doc(wi)).indexOf("这是一段测试用的世界观介绍文字")
  await clickPos(wi, 2); await key("Escape"); await scrollTo(wi, para); const p = await pt(wi, para + 1)
  await page.mouse.move(p.x - 30, p.y); await page.mouse.move(p.x, p.y, { steps: 3 }); await sleep(700)
  const btn = page.locator('.desktop-markdown-editor[data-live-editor] [data-testid="text-comment-block-add"]').first()
  await btn.waitFor({ state: "visible", timeout: 5000 }); await btn.click(); await publishComment("测试评论：整段")
  const t2 = await newThread("WORLD", FX.worldId, [...known, t1?.id])
  check(id, "段落评论钮对整段建评论", !!t2 && /世界观介绍文字/.test(t2.quote ?? ""), t2 && { quote: (t2.quote ?? "").slice(0, 40) })
  if (t2) await waitFor(anchorAndBubble(t2.id), "paragraph anchor + bubble", 8000).then(() => check(id, "整段评论锚点与气泡出现", true), () => check(id, "整段评论锚点与气泡出现", false))
  await shot(id, "comments")
  later.comments = [t1?.id, t2?.id].filter(Boolean)
}
// ---- WE-02: typing renders at once; persistence goes through the three-stage save (model) → online pass ----
const LINES = ["## 新增标题", "- 新增列表", "> 新增引用", "**新增粗体**", "---"]
async function we02(id) {
  const wi = await resetWorld(), before = await doc(wi)
  await docEnd(wi); await key("Return"); await key("Return")
  await type("## "); await insert("新增标题"); await key("Return")
  await type("- "); await insert("新增列表"); await key("Return"); await key("Return")
  await type("> "); await insert("新增引用"); await key("Return"); await key("Return")
  await type("**"); await insert("新增粗体"); await type("**"); await key("Return"); await key("Return")
  await type("---"); await key("Return")
  const d = await doc(wi)
  check(id, "源码依次写入标题、列表、引用、粗体、分隔线", LINES.every(l => d.split("\n").includes(l)), { added: d.slice(before.length) })
  // Leave the typed lines (the cursor on an empty last line keeps the --- line out of edit mode), keep them drawn.
  await scrollTo(wi, d.indexOf("## 新增标题"))
  const r = await ev(`(()=>{const c=W.r(${wi}).querySelector('.cm-content'),lines=[...c.querySelectorAll('.cm-line')];const has=(t,cls)=>lines.some(l=>l.textContent.includes(t)&&(l.matches(cls)||!!l.querySelector(cls)));
   return {h2:has('新增标题','.cm-md-h2'),list:has('新增列表','.cm-md-li,.cm-md-bullet'),quote:has('新增引用','.cm-md-quote'),strong:[...c.querySelectorAll('.cm-md-strong')].some(e=>e.textContent.includes('新增粗体')),hr:c.querySelectorAll('.cm-md-hr').length,
    raw:lines.filter(l=>/新增/.test(l.textContent)&&(/^(## |- |> )/.test(l.textContent)||l.textContent.includes('**'))).map(l=>l.textContent)}})()`)
  check(id, "输入即渲染：二级标题、列表、引用、粗体、分隔线，标记隐藏", r.h2 && r.list && r.quote && r.strong && r.hr >= 1 && r.raw.length === 0, r)
  check(id, "自动保存进入三阶段保存暂存（「修改」按钮出现）", await page.getByTestId("staged-edit-button").first().waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false))
  await shot(id, "typed")
  if (OFFLINE) {
    note(id, "世界观介绍的保存走三阶段保存（暂存 → 修改 → 发送 → AI commitStagedChanges 落库），需要真实模型；关闭重开比对在 --online 运行中执行")
    out.notExecuted.push({ id: "WE-02 关闭重开", reason: "离线运行无模型，三阶段保存不能落库；在 --online 运行中执行" })
    await revertStaged(); check(id, "撤回暂存后恢复已保存稿", await doc(await openWorld()) === FX.sources.world)
  } else later.world = d
}

// ---- WE-03: format card buttons and ⌘B ----
async function we03(id) {
  const wi = await resetWorld(), P = "检查实时预览的渲染效果", base = await doc(wi)
  const sel = async () => { if (!(await ev("!!W.card()&&!W.linkbox()")) || (await ev(`W.sel(${wi}).text`)) !== P) { await clickPos(wi, 2); await selectText(wi, P) } return card() }
  const c = await sel()
  const aligned = c?.fmt && c?.ai && Math.abs(c.fmt.box.width - c.ai.box.width) <= 1 && Math.abs(c.fmt.box.height - 34) <= 0.5 && Math.abs(c.ai.box.height - 34) <= 0.5 && Math.abs(c.fmt.first.left - c.ai.first.left) <= 1.5 && Math.abs(c.fmt.last.right - c.ai.last.right) <= 1.5
  check(id, "两层卡片同宽、34 px、首尾按钮对齐", aligned, c && { fmt: c.fmt?.labels, ai: c.ai?.labels, widths: [c.fmt?.box.width, c.ai?.box.width], heights: [c.fmt?.box.height, c.ai?.box.height] })
  await shot(id, "card"); later.cardShot = true
  for (const [name, wrapped] of [["粗体", `**${P}**`], ["斜体", `*${P}*`], ["下划线", `<u>${P}</u>`], ["删除线", `~~${P}~~`], ["行内代码", "`" + P + "`"], ["高亮", `==${P}==`], ["行内公式", `$${P}$`]]) {
    await sel(); await clickCard(name)
    const on = await waitDoc(wi, d => d.includes(wrapped), `${name} on`).then(() => true, () => false)
    const pressed = (await ev("W.card()?.fmt?.pressed??[]")).includes(name)
    await sel(); await clickCard(name)
    const off = await waitDoc(wi, d => d === base, `${name} off`).then(() => true, () => false)
    check(id, `${name}：写入 ${wrapped.replace(P, "…")}、按下，再点取消`, on && pressed && off, { on, pressed, off })
  }
  for (const [name, prefix] of [["引用", "> "], ["无序列表", "- "], ["有序列表", "1. "], ["待办事项", "- [ ] "]]) {
    await sel(); await clickCard(name)
    const on = await waitDoc(wi, d => d.includes(`\n${prefix}这是一段测试用的世界观介绍文字`), `${name} on`).then(() => true, () => false)
    await sel(); await clickCard(name)
    const off = await waitDoc(wi, d => d === base, `${name} off`).then(() => true, () => false)
    check(id, `${name}：行首写入「${prefix}」，再点取消`, on && off, { on, off })
  }
  await sel(); await clickCard("标题"); await clickMenuItem("标题 2")
  const h2 = await waitDoc(wi, d => d.includes("\n## 这是一段测试用的世界观介绍文字"), "heading 2").then(() => true, () => false)
  await sel(); await clickCard("标题"); await clickMenuItem("正文")
  check(id, "标题菜单：设为标题 2，再设回正文", h2 && await waitDoc(wi, d => d === base, "heading back").then(() => true, () => false))
  await sel(); await clickCard("链接")
  check(id, "链接：打开与卡片同宽的地址行", await ev("W.linkbox()"))
  await insert("https://example.com/a"); await key("Return")
  const linked = await waitDoc(wi, d => d.includes(`[${P}](https://example.com/a)`), "link written").then(() => true, () => false)
  await cmd("Z"); await sleep(300)
  check(id, "链接：Enter 写入 [文字](url)，⌘Z 恢复", linked && await waitDoc(wi, d => d === base, "link undone").then(() => true, () => false))
  await sel(); await clickCard("粗体"); await sel(); await clickCard("高亮"); await sel(); await clickCard("清除格式")
  check(id, "清除格式：去掉粗体与高亮", await waitDoc(wi, d => d === base, "cleared").then(() => true, () => false), { tail: (await doc(wi)).slice(0, 120) })
  await sel(); await cmd("B")
  const bold = await waitDoc(wi, d => d.includes(`**${P}**`), "Cmd+B").then(() => true, () => false)
  await cmd("Z")
  check(id, "⌘B（sendInputEvent）加粗，⌘Z 恢复", bold && await waitDoc(wi, d => d === base, "Cmd+B undone").then(() => true, () => false))
  await revertStaged()
}
// ---- WE-04: table editing, range copy by key and by the application menu, paste into a paragraph ----
// Targets above the diagram (BUG-630-01 shifts every line below it).
const LAST = "这是一段测试用的世界观介绍文字，用于检查实时预览的渲染效果。"
const ok = p => p.then(() => true, () => false)
async function we04(id) {
  const wi = await resetWorld()
  await clickCell(wi, 0, 0, 2, true); await insert("改")
  check(id, "逐格编辑：写回该格源码，焦点留在格内", await ok(waitDoc(wi, d => d.includes("| 第一行说明改 |"), "cell edit")) && J(await ev("W.active()")) === J([0, 2]), { active: await ev("W.active()") })
  check(id, "表格卡片出现，两层同宽、同高 34 px", await ev(`(()=>{const b=W.tableBar(${wi},0);if(!b)return false;const r=b.rows.filter(x=>x.height>4);return r.length===2&&r.every(x=>Math.abs(x.height-34)<=0.5)&&Math.abs(r[0].width-r[1].width)<=1})()`), await ev(`W.tableBar(${wi},0)`))
  await shot(id, "table-card")
  const shape = () => ev(`W.tableShape(${wi},0)`)
  await tool(wi, 0, "row-below"); const s1 = await shape(); await tool(wi, 0, "delete-row"); const s2 = await shape()
  await clickCell(wi, 0, 0, 1); await tool(wi, 0, "col-right"); const s3 = await shape(); await tool(wi, 0, "delete-col"); const s4 = await shape()
  check(id, "下方插入行、删除行、右侧插入列、删除列", s1?.rows === 4 && s2?.rows === 3 && s3?.cols === 4 && s4?.cols === 3, { s1, s2, s3, s4 })
  check(id, "插删之后表格源码复原（只多「改」）", (await doc(wi)).includes("| 名称 | 类别 | 说明 |\n| --- | --- | --- |\n| 条目甲 | 类别一 | 第一行说明改 |\n| 条目乙 | 类别二 | 第二行说明 |"))
  await dragCells(wi, 0, [-1, 0], [0, 1])
  check(id, "单元格框选 2×2（含表头）", sameSet(await ev(`W.range(${wi},0)`), rect(-1, 0, 0, 1)), await ev(`W.range(${wi},0)`))
  await shot(id, "range")
  await setClip(SENTINEL); await cmd("C"); await sleep(300); const k = await clip()
  check(id, "⌘C：readText 为独立 Markdown 表格，readHTML 为表格 HTML", mdTable(k.text) && k.text.includes("名称") && k.text.includes("条目甲") && !k.text.includes("说明") && /<table/i.test(k.html), { text: k.text, html: k.html.slice(0, 160) })
  await setClip(SENTINEL); await appMenu("text.copy"); const m = await clip()
  check(id, "「编辑 → 拷贝」（应用菜单项处理器）：结果与 ⌘C 相同", m.text === k.text && /<table/i.test(m.html), { text: m.text })
  const d0 = await doc(wi), end = d0.indexOf(LAST) + LAST.length
  await clickPos(wi, end, -1); await cmd("V")
  const d1 = await waitDoc(wi, d => d.length > d0.length, "paste").catch(() => null)
  const tables = await ev(`W.tables(${wi}).length`)
  check(id, "⌘V 粘贴到段落末尾：第二张表单独成块并立即渲染", !!d1 && d1.includes(`${LAST}\n\n${k.text.trim()}\n`) && tables === 3, { tables, pasted: d1?.slice(end, end + 90) })
  await shot(id, "pasted"); await revertStaged()
  await underTable(id)
}

// ---- WE-04 / WE-02 sub-step: type on the line right under the seeded small table (round 4, selection-based rule) ----
const TABLE_LAST = "| 条目乙 | 类别二 | 第二行说明 |"
async function underTable(id) {
  const wi = await resetWorld(), base = await doc(wi), p = base.indexOf(TABLE_LAST + "\n") + TABLE_LAST.length + 1, errors0 = out.pageErrors.length, steps = []
  const st = async tag => { const d = await doc(wi), sel = await ev(`W.sel(${wi})`); steps.push({ tag, len: d.length, head: sel.from, delta: d.length - base.length }); return { d, head: sel.from } }
  // Caret on the blank line under the table: click the heading below, then ↑ (real keys).
  await clickPos(wi, base.indexOf("## 长表") + 3); await key("Home"); await key("Up")
  let s0 = await st("caret under table")
  if (s0.head !== p) { await clickPos(wi, p); s0 = await st("caret under table (click)") }
  check(id, "（表格下一行）光标在表格下一行行首", s0.head === p, { head: s0.head, want: p })
  const T1 = "表下文字", T2 = "再次键入"
  await insert(T1); const s1 = await st("insertText 1")
  check(id, "（表格下一行）insertText 后源码只多所键入的文字", s1.d === base.slice(0, p) + T1 + base.slice(p) && s1.head === p + T1.length, { delta: s1.d.length - base.length })
  for (let n = 0; n < T1.length + 1; n++) await key("Backspace")
  const s2 = await st("Backspace ×5")
  const joined = base.slice(0, p - 1) + base.slice(p)
  check(id, "（表格下一行）退格删去文字并回到表格最后一行行末，表格不被整块删除", s2.d === joined && s2.head === p - 1 && s2.d.includes("| 名称 | 类别 | 说明 |\n| --- | --- | --- |\n| 条目甲 | 类别一 | 第一行说明 |\n" + TABLE_LAST), { head: s2.head, want: p - 1, equalJoined: s2.d === joined })
  await cmd("Z"); const s3 = await st("⌘Z")
  const okUndo = [base, base.slice(0, p) + T1 + base.slice(p), ...Array.from({ length: T1.length }, (_, k) => base.slice(0, p) + T1.slice(0, k) + base.slice(p))].includes(s3.d)
  check(id, "（表格下一行）⌘Z 回到之前出现过的状态（只与键入的文字有关）", okUndo, { delta: s3.d.length - base.length })
  await insert(T2); const s4 = await st("insertText 2")
  check(id, "（表格下一行）再次键入只在光标处多出所键入的文字", s4.d === s3.d.slice(0, s3.head) + T2 + s3.d.slice(s3.head) && s4.head === s3.head + T2.length, { head: s4.head })
  await shot(id, "under-table-typing")
  // Leave: caret to the top of the document; the table renders again (no source rows), with the typed line as its last row per GFM.
  await clickPos(wi, 2); await sleep(500)
  const r = await ev(`(()=>{const root=W.r(${wi}),t=W.tables(${wi})[0];return {tables:W.tables(${wi}).length,srcRows:root.querySelectorAll('.cm-md-table-src').length,rows:t?t.rows.length:0,lastRow:t?[...t.rows].at(-1).textContent:null}})()`)
  check(id, "（表格下一行）光标离开后表格渲染为控件、无源码行", r.tables === 2 && r.srcRows === 0 && r.rows >= 3, r)
  check(id, "（表格下一行）全程无页面错误", out.pageErrors.length === errors0, out.pageErrors.slice(errors0))
  C(id).underTable = { steps, after: r }
  await shot(id, "under-table-left"); await revertStaged()
  await splitTable(id); await tableAtStart(id)
}
/** Caret on the table's last row (↑ twice from the heading below): the rows from the caret to the table end show as
 * source (split). Returns the editor index and the seeded text. */
async function enterSplit() {
  // ↑ from the heading below lands on the blank line under the table; text typed there joins the table (GFM) and, with
  // the caret on it, shows as a source row while the rows above stay rendered (round-4 rule).
  const wi = await resetWorld(), seed = await doc(wi), p = seed.indexOf(TABLE_LAST + "\n") + TABLE_LAST.length + 1
  await clickPos(wi, seed.indexOf("## 长表") + 3); await key("Home"); await key("Up"); await sleep(200)
  if ((await ev(`W.sel(${wi})`)).from !== p) await clickPos(wi, p)
  await insert("源码行")
  // Autosave stages the edit after 800 ms and the 「修改」 bar appears above the panel, moving the editor down; wait for it.
  await page.getByTestId("staged-edit-button").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {}); await sleep(600)
  const base = await doc(wi)
  const st = await ev(`(()=>{const root=W.r(${wi});return {srcRows:root.querySelectorAll('.cm-content .cm-md-table-src').length,head:W.sel(${wi}).from,focusTd:!!document.activeElement?.closest?.('td,th'),typed:${J(p)}}})()`)
  return { wi, base, st }
}
const cellState = wi => ev(`(()=>{const a=document.activeElement,td=a?.closest?.('th,td');return {td:td?[+td.dataset.row,+td.dataset.col]:null,bar:!!W.tableBar(${wi},0),srcRows:W.r(${wi}).querySelectorAll('.cm-content .cm-md-table-src').length}})()`)
async function splitTable(id) {
  const errors0 = out.pageErrors.length, rows = []
  for (const [label, cell, token] of [["正文格（条目甲）", [0, 0], "格改"], ["表头格（类别）", [-1, 1], "头改"]]) {
    const { wi, base, st } = await enterSplit()
    const split = st.srcRows >= 1 && !st.focusTd
    // A real mouse click on a cell that is still rendered (the widget only shows the rows above the caret).
    const pt0 = await ev(`(()=>{const e=W.tables(${wi})[0]?.rows[${cell[0] + 1}]?.cells[${cell[1]}];return e?W.center(e):null})()`)
    if (!pt0) { check(id, `（切分状态）${label}：格可见`, false, { split }); continue }
    await page.mouse.click(pt0.x, pt0.y); await sleep(500)
    const c = await cellState(wi)
    await insert(token); await sleep(300)
    const d = await doc(wi), text = await ev(`W.cellText(${wi},0,${cell[0]},${cell[1]})`)
    const row = { label, split, splitState: st, after: c, cellText: text, sourceOk: d.replace(token, "") === base && d.length === base.length + token.length }
    rows.push(row)
    check(id, `（切分状态）${label}：光标在源码行时首次真实点击即聚焦该格、卡片出现`, split && J(c.td) === J(cell) && c.bar, row)
    check(id, `（切分状态）${label}：insertText 写入该格，源码只多所键入的文字`, row.sourceOk && (text ?? "").includes(token), { cellText: text, sourceOk: row.sourceOk })
  }
  { // Drag across cells while split.
    const { wi, st } = await enterSplit()
    const a = await ev(`(()=>{const e=W.tables(${wi})[0]?.rows[0]?.cells[0];return e?W.center(e):null})()`), b = await ev(`(()=>{const e=W.tables(${wi})[0]?.rows[1]?.cells[1];return e?W.center(e):null})()`)
    let got = null, anchor = null
    const geo = () => ev(`(()=>{const t=W.tables(${wi})[0];if(!t)return null;const c=(r,k)=>{const e=t.rows[r]?.cells[k];return e?Math.round(e.getBoundingClientRect().top):null};
      const wrap=t.closest('.cm-md-table-wrap'),bar=wrap?.querySelector('.cm-md-table-bar'),prev=wrap?.previousElementSibling;
      return {docTop:Math.round(W.view(${wi}).documentTop),contentTop:Math.round(W.view(${wi}).contentDOM.getBoundingClientRect().top),header:c(0,0),row1:c(1,0),scrollTop:Math.round(W.view(${wi}).scrollDOM.scrollTop),rows:t.rows.length,wrapTop:wrap?Math.round(wrap.getBoundingClientRect().top):null,
        tableOffset:wrap?Math.round(t.getBoundingClientRect().top-wrap.getBoundingClientRect().top):null,barPosition:bar?getComputedStyle(bar).position:null,barShown:!!bar&&W.vis(bar),barPlacement:bar?.dataset.placement??null,
        prev:prev?{cls:String(prev.className).slice(0,40),h:Math.round(prev.getBoundingClientRect().height)}:null}})()`)
    let geoBefore = null, geoPressed = null, b2 = null
    if (a && b) {
      geoBefore = await geo()
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await sleep(250); geoPressed = await geo()
      // Target the cell where it is drawn after the press (a user aims at what they see).
      b2 = b
      await page.mouse.move((a.x + b2.x) / 2, (a.y + b2.y) / 2, { steps: 4 }); await page.mouse.move(b2.x, b2.y, { steps: 6 }); await page.mouse.up(); await sleep(500)
      got = await ev(`W.range(${wi},0)`); anchor = (await cellState(wi)).td
    }
    const shifted = !!geoBefore && !!geoPressed && (geoBefore.header !== geoPressed.header || geoBefore.row1 !== geoPressed.row1)
    rows.push({ label: "drag", split: st.srcRows >= 1, range: got, anchor, geoBefore, geoPressed, shifted, targetBefore: b, targetAfterPress: b2 })
    if (shifted) note(id, `（切分状态）按下单元格时表格位置变化：表头 ${geoBefore.header} → ${geoPressed.header}，第 1 行 ${geoBefore.row1} → ${geoPressed.row1}（滚动 ${geoBefore.scrollTop} → ${geoPressed.scrollTop}）`)
    // Control: the same press with the whole table rendered (no split).
    let control = null
    { const w2 = await resetWorld(); await clickPos(w2, 2); await sleep(300)
      const g = () => ev(`(()=>{const t=W.tables(${w2})[0];return t?{header:Math.round(t.rows[0].cells[0].getBoundingClientRect().top)}:null})()`)
      const before2 = await g(), a2 = await ev(`(()=>{const e=W.tables(${w2})[0]?.rows[0]?.cells[0];return e?W.center(e):null})()`)
      await page.mouse.move(a2.x, a2.y); await page.mouse.down(); await sleep(250); const pressed2 = await g(); await page.mouse.up(); await sleep(300)
      control = { before: before2, pressed: pressed2 } }
    C(id).splitPressControl = control
    check(id, "（切分状态）按下单元格时表格不在指针下移动", !shifted, { geoBefore, geoPressed, controlWithoutSplit: control })

    check(id, "（切分状态）从表头左上拖到第 1 行第 2 列：一次拖选即得到 2×2 框选，焦点在锚点格", st.srcRows >= 1 && !!got && sameSet(got, rect(-1, 0, 0, 1)) && J(anchor) === J([-1, 0]), { srcRows: st.srcRows, range: got, anchor })
  }
  // Focus entering a still-rendered cell of the split table, then typing. Real Tab / Shift+Tab from the source row
  // leave the editor in the app (the next focusable element comes first), and WYS-09 only specifies Tab between
  // cells — entering a table from the text is not specified (fifth review S-b). The real keys are therefore recorded
  // as a note, and the handoff is checked with a programmatic focus(), the third entry path of that review.
  { const token = "制表"
    { const { wi, base, st } = await enterSplit()
      const focused = await ev(`(()=>{const e=W.tables(${wi})[0]?.rows[1]?.cells[0];if(!e)return false;e.focus();return true})()`)
      await sleep(450)
      const c = await cellState(wi); let text = null, sourceOk = false
      if (c?.td) { await insert(token); await sleep(300); const d = await doc(wi); text = await ev(`W.cellText(${wi},0,${c.td[0]},${c.td[1]})`); sourceOk = d.replace(token, "") === base && d.length === base.length + token.length }
      const row = { label: "focus", split: st.srcRows >= 1, focused, after: c, cellText: text, sourceOk }
      rows.push(row)
      check(id, "（切分状态）程序 focus() 单元格：焦点留在该格、整表渲染、卡片出现，键入写入该格", row.split && focused && !!c?.td && c.bar && c.srcRows === 0 && sourceOk && (text ?? "").includes(token), row)
      await revertStaged() }
    { const { wi } = await enterSplit(); let c = null, how = null
      for (const [name, mods] of [["Tab", []], ["Shift+Tab", ["shift"]]]) {
        for (let n = 0; n < 4; n++) { await key("Tab", mods); await sleep(200) }
        c = await cellState(wi); if (c.td) { how = name; break }
      }
      rows.push({ label: "tab-keys", how, after: c })
      note(id, `切分状态下从源码行按真实 Tab / Shift+Tab：焦点${c.td ? "进入单元格 " + J(c.td) : "离开编辑器（应用焦点顺序；表格整表渲染）"}；WYS-09 只规定格内 Tab 移格，从正文按键进入表格不在方案范围内（第五轮审核 S-b）`)
      await revertStaged() } }
  // ⌘A, three typed characters, one ⌘Z: in the body (unsplit) and in the split state.
  if (process.env.WE630_BISECT) { // temporary: does the end-of-document comment widget leave the trailing newline?
    const run1 = async tag => { const wi = await resetWorld(); const base = await doc(wi); await clickPos(wi, 2); await cmd("A"); await sleep(250)
      const sel = await ev(`W.sel(${wi})`); for (const ch of "abc") await key(ch); await sleep(400)
      const r = { selection: [sel.from, sel.to], length: base.length, typed: J(await doc(wi)), endWidgets: await ev(`[...W.r(${wi}).querySelectorAll('.cm-live-comment')].map(e=>e.dataset.commentKey)`) }
      log("bisect", tag, J(r)); await cmd("Z"); await sleep(300); return r }
    const res = { withOrphan: await run1("withOrphan") }
    const del = await page.evaluate(async ([n, c]) => (await fetch(`/api/novels/${n}/comments/${c}`, { method: "DELETE" })).status, [FX.novelId, FX.orphanId])
    await revertStaged(); await quit(); await launch(); await fullscreen(true)
    res.deleteStatus = del; res.withoutOrphan = await run1("withoutOrphan")
    C(id).bisect = res
  }
  // Editors: no table / table at the start / table only / CRLF text with a comment thread / prose with a table / the world intro.
  const OPEN = {
    "无表格的编辑器（伏笔内容）": async () => (await openForeshadow()).content,
    "文首表格（术语二）": () => openSetting(FX.conceptName, "表后文字"),
    "只有表格（术语三）": async () => { await openSetting(FX.conceptName, "表后文字"); return editorWith("| 甲列 |", "table-only concept") },
    "CRLF 文本设定（含评论线程）": () => openSetting(FX.settingName, "第一段设定文字"),
    "试验场样文（含表格）": () => openProse(),
    "正文": null, "切分状态": null,
  }
  for (const where of Object.keys(OPEN)) {
    let wi, base
    if (where === "正文") { wi = await resetWorld(); base = await doc(wi); await clickPos(wi, base.indexOf("这是一段测试用的世界观介绍文字") + 2) }
    else if (where === "切分状态") ({ wi, base } = await enterSplit())
    else { await revertStaged(); wi = await OPEN[where](); base = await doc(wi); const at = base.search(/[^|\s-]/); await clickPos(wi, base.indexOf("表后文字") >= 0 ? base.indexOf("表后文字") + 1 : Math.max(1, at + 1)) }
    await cmd("A"); await sleep(250); const sel = await ev(`W.sel(${wi})`)
    const perKey = []
    for (const ch of "abc") { await key(ch); await sleep(250); const d = await doc(wi); perKey.push({ ch, doc: d.length > 12 ? d.slice(0, 12) + "…(" + d.length + ")" : d }) }
    await sleep(300); const typed = await doc(wi)
    rows.push({ label: `selectAll-perKey-${where}`, perKey })
    await cmd("Z"); await sleep(400); const undone = await doc(wi)
    rows.push({ label: `selectAll-${where}`, selection: [sel.from, sel.to], length: base.length, typed, undoneEqual: undone === base })
    check(id, `（${where}）⌘A 后键入 3 个字符：整篇替换为「abc」，一次 ⌘Z 恢复原文`, sel.from === 0 && sel.to === base.length && typed === "abc" && undone === base, { selection: [sel.from, sel.to], length: base.length, typed, undoneEqual: undone === base, perKey })
    await revertStaged()
  }
  check(id, "（切分状态）全程无页面错误", out.pageErrors.length === errors0, out.pageErrors.slice(errors0))
  C(id).splitTable = rows; await shot(id, "split-table"); await revertStaged()
}
/** WE-19 sub-step: right-click a rendered cell, choose 粘贴 / 全选 / 复制 in the self-drawn DOM menu (real mouse click); split vs unsplit. */
async function splitContextMenu(id) {
  const errors0 = out.pageErrors.length, results = []
  const failToast = t => /文本菜单操作未完成|文本操作未完成/.test(t)
  for (const [cmdId, name] of [["text.paste", "粘贴"], ["text.selectAll", "全选"], ["text.copy", "复制"]]) {
    const pair = {}
    for (const mode of ["unsplit", "split"]) {
      let wi, base
      if (mode === "unsplit") { wi = await resetWorld(); base = await doc(wi); await clickPos(wi, 2) }
      else ({ wi, base } = await enterSplit())
      await setClip(cmdId === "text.paste" ? "粘贴值" : SENTINEL)
      const toasts0 = (await ev("W.toasts")).length
      // Just inside the first character's left half: the caret goes before it in both layouts (the cell centre falls
      // exactly in the middle of a character and can round either way).
      // The cell must be inside the viewport: earlier cases leave the editor scrolled elsewhere, and a point below
      // the fold clicks nothing (real-environment re-verification, offline-r9 diagnostics).
      await ev(`(()=>{const e=W.tables(${wi})[0]?.rows[1]?.cells[0];if(e)e.scrollIntoView({block:'center'});return !!e})()`); await sleep(350)
      const p = await ev(`(()=>{const e=W.tables(${wi})[0]?.rows[1]?.cells[0];if(!e)return null;const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);const t=w.nextNode();if(!t)return W.center(e);const r=document.createRange();r.setStart(t,0);r.setEnd(t,1);const b=r.getBoundingClientRect();return {x:b.left+2,y:b.top+b.height/2}})()`)
      let m
      try { m = menuSummary(await contextMenu(p.x, p.y, cmdId)) } catch (err) {
        const st = await ev(`(()=>{const e=document.elementFromPoint(${p.x},${p.y});const a=document.activeElement;return {hit:e?.tagName??null,hitCls:String(e?.className??''),inCell:!!e?.closest?.('td,th'),active:a?.tagName??null,activeCls:String(a?.className??''),dialogs:[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(d=>d.textContent.slice(0,40)),card:!!document.querySelector('.selection-ai-card,.selection-ai-toolbar'),toasts:W.toasts.slice(-3)}})()`).catch(e => ({ err: String(e) }))
        log("splitContextMenu FAIL", cmdId, mode, J({ p, st, err: String(err) })); throw err
      }
      await sleep(500)
      const c = await cellState(wi), d = await doc(wi), k = await clip(), toasts = (await ev("W.toasts")).slice(toasts0)
      pair[mode] = { kind: m.kind, chosen: m.chosen, command: m.command, enabled: m.enabled.includes(cmdId), cell: c.td, srcRows: c.srcRows, cellText: await ev(`W.cellText(${wi},0,0,0)`),
        selection: await ev("W.selectionText()"), clipboard: k.text === SENTINEL ? "(unchanged)" : k.text, docDelta: d.length - base.length, failToast: toasts.some(failToast), toasts }
    }
    const u = pair.unsplit, sp = pair.split
    const same = u.kind === sp.kind && u.enabled === sp.enabled && J(u.cell) === J(sp.cell) && u.cellText === sp.cellText && u.selection === sp.selection && u.clipboard === sp.clipboard && u.docDelta === sp.docDelta
    results.push({ command: cmdId, ...pair })
    check(id, `（切分状态右键）「${name}」：与不切分时结果相同（kind、启用、焦点格、格内文字、选区、剪贴板、源码变化）`, same, pair)
    check(id, `（切分状态右键）「${name}」：无「文本菜单操作未完成」提示`, !u.failToast && !sp.failToast, { unsplit: u.toasts, split: sp.toasts })
  }
  check(id, "（切分状态右键）全程无页面错误", out.pageErrors.length === errors0, out.pageErrors.slice(errors0))
  C(id).splitContextMenu = results; await shot(id, "split-context-menu"); await revertStaged()
}
/** Seeded concept explanations: one starts with a table, one holds only a table (scripts/seed-markdown-live-630.ts). */
async function tableAtStart(id) {
  const errors0 = out.pageErrors.length, res = {}
  { // Table at the document start: ⌘↑, then type.
    const ei = await openSetting(FX.conceptName, "表后文字"), d0 = await doc(ei)
    await clickPos(ei, d0.indexOf("表后文字") + 2); await cmd("Up"); await sleep(300)
    const h = (await ev(`W.sel(${ei})`)).from; await insert("首"); await sleep(300)
    const d1 = await doc(ei), h1 = (await ev(`W.sel(${ei})`)).from
    res.start = { caretAfterCmdUp: h, lengthDelta: d1.length - d0.length, head: h1, firstBodyRow: d0.indexOf("| 值一") }
    check(id, "（文首表格）⌘↑ 后键入：文字写在光标处，源码只多这一个字", d1 === d0.slice(0, h) + "首" + d0.slice(h) && h1 === h + 1, res.start)
    await shot(id, "table-at-start")
  }
  { // Table-only editor: caret into the text (not a cell), ⌘A, then type.
    const ei = await editorWith("| 甲列 |", "table-only concept"), d0 = await doc(ei)
    await ev(`(W.view(${ei}).focus(),true)`); await key("Escape"); await sleep(200)
    const inCell = await ev("!!document.activeElement?.closest?.('td,th')")
    if (inCell) await key("Escape")
    await cmd("A"); await sleep(300); const sel = await ev(`W.sel(${ei})`)
    await insert("全选替换"); await sleep(400); const d1 = await doc(ei)
    res.only = { before: d0, selection: [sel.from, sel.to], after: d1, focusInCell: inCell }
    if (sel.from === 0 && sel.to === d0.length) check(id, "（只有表格的编辑器）⌘A 后键入：整篇被所键入的文字替换", d1 === "全选替换", res.only)
    else { out.notExecuted.push({ id: "WE-04 只有表格 ⌘A", reason: `焦点无法放进正文（⌘A 选区 ${sel.from}–${sel.to}，文档长 ${d0.length}）` }); note(id, "只有表格的编辑器：⌘A 未选中全文，该项记为未执行") }
    await shot(id, "table-only-select-all")
  }
  check(id, "（文首表格、只有表格）全程无页面错误", out.pageErrors.length === errors0, out.pageErrors.slice(errors0))
  C(id).tableAtStart = res; await revertStaged()
}

// ---- WE-05: undo in the body and in cells, by key and by the application menu ----
async function we05(id) {
  const wi = await resetWorld(), base = await doc(wi), end = base.indexOf(LAST) + LAST.length
  await clickPos(wi, end, -1); await insert("甲"); await cmd("Z")
  check(id, "正文 ⌘Z 撤销 CodeMirror 历史", await ok(waitDoc(wi, d => d === base, "body Cmd+Z")))
  await clickPos(wi, end, -1); await insert("乙"); await appMenu("text.undo")
  check(id, "正文「编辑 → 撤销」", await ok(waitDoc(wi, d => d === base, "body menu undo")))
  await clickCell(wi, 0, 1, 0, true); await insert("丙"); const typed = await ev(`W.cellText(${wi},0,1,0)`); await cmd("Z")
  check(id, "单元格内 ⌘Z", typed === "条目乙丙" && await ok(waitDoc(wi, d => d === base, "cell Cmd+Z")), { typed, after: await ev(`W.cellText(${wi},0,1,0)`) })
  await clickCell(wi, 0, 1, 0, true); await insert("丁"); await appMenu("text.undo")
  check(id, "单元格内「编辑 → 撤销」", await ok(waitDoc(wi, d => d === base, "cell menu undo")), { after: await ev(`W.cellText(${wi},0,1,0)`) })
  for (const [how, undo] of [["⌘Z", () => cmd("Z")], ["「编辑 → 撤销」", () => appMenu("text.undo")]]) {
    await clickCell(wi, 0, 0, 0, true); await insert("戊"); await dragCells(wi, 0, [0, 0], [1, 1])
    const r1 = (await ev(`W.range(${wi},0)`)).length; await undo(); await sleep(300)
    const r2 = (await ev(`W.range(${wi},0)`)).length
    // WB-109 (design v12): one press cancels the range first and then runs the undo.
    check(id, `框选态 ${how}：先取消框选再撤销（一次按键）`, r1 === 4 && r2 === 0 && await ok(waitDoc(wi, d => d === base, "range undo")), { r1, r2, doc: (await doc(wi)) === base })
  }
  await revertStaged()
}
// ---- WE-07: five templates + a hand-written gantt under the app's CSP, theme redraw ----
const GANTT = "\n\n```mermaid\ngantt\n  title 测试甘特图\n  dateFormat YYYY-MM-DD\n  section 阶段一\n  任务甲 :a1, 2026-01-01, 3d\n  任务乙 :after a1, 2d\n```\n"
async function we07(id) {
  const wi = await resetWorld(), errors0 = out.pageErrors.length, csp0 = out.csp.length, before = await ev(`W.diagrams(${wi})`)
  const root = page.locator(`[data-we-id="${wi}"]`)
  // As WB-161: caret once at the end, then the five templates one after another without moving it.
  await docEnd(wi); const carets = []
  for (const name of ["流程图", "时序图", "线框图", "思维导图", "时间线"]) {
    carets.push((await ev(`W.sel(${wi})`)).from); await root.hover({ position: { x: 300, y: 120 } }); await sleep(250)
    await root.getByRole("button", { name: "插入图表" }).click(); await page.getByRole("menu").getByRole("menuitem", { name: new RegExp(name) }).first().click(); await sleep(700)
    const d = await doc(wi), h = (await ev(`W.sel(${wi})`)).from; carets.push({ after: name, len: d.length, head: h, tail: d.slice(-6) })
  }
  const junctions = async tag => { const d = await doc(wi); const k = "```mermaid"; const o = []; for (let a = d.indexOf(k); a >= 0; a = d.indexOf(k, a + 1)) o.push(J(d.slice(a - 5, a))); carets.push({ tag, junctions: o.join(" ") }) }
  await junctions("after templates"); await docEnd(wi)
  // The gantt goes in by a real paste (⌘V). A multi-line webContents.insertText here removed blank lines between the earlier
  // diagram blocks in development runs (BUG-630-03); that probe runs separately below.
  await setClip(GANTT); await cmd("V"); await sleep(600); await junctions("after gantt paste"); await clickPos(wi, 3); await junctions("after click")
  // CodeMirror draws only the viewport: visit every mermaid block and read the widget drawn for it.
  const src = await doc(wi), starts = [...src.matchAll(/```mermaid\n/g)].map(m => m.index), blocks = []
  check(id, "五种模板与 gantt 各自单独成块（前后空行）", starts.length === 7 && starts.every(a => src.slice(a - 2, a) === "\n\n") && starts.every(a => { const e = src.indexOf("\n```", a + 3) + 4; return src.slice(e, e + 2) === "\n\n" || e >= src.length - 1 }), { blocks: starts.length, around: starts.map(a => src.slice(a - 8, a + 11)) })
  for (const at of starts) {
    await scrollTo(wi, at)
    const w = await waitFor(`(()=>{const v=W.view(${wi});return [...W.r(${wi}).querySelectorAll('.cm-content .cm-md-diagram:not(.preview)')].some(d=>{try{return Math.abs(v.posAtDOM(d)-${at})<=12&&(d.querySelector('.cm-md-diagram-canvas > svg')||d.querySelector('.cm-md-diagram-error'))}catch{return false}})})()`, `diagram at ${at}`, 30000).then(() => true, () => false)
    const info = await ev(`(()=>{const v=W.view(${wi});const d=[...W.r(${wi}).querySelectorAll('.cm-content .cm-md-diagram:not(.preview)')].find(d=>{try{return Math.abs(v.posAtDOM(d)-${at})<=12}catch{return false}});return d?{label:d.getAttribute('aria-label'),svg:!!d.querySelector('.cm-md-diagram-canvas > svg'),error:d.querySelector('.cm-md-diagram-error')?.textContent.trim()??null}:null})()`)
    blocks.push({ at, drawn: w, kind: src.slice(at + 11, src.indexOf("\n", at + 11)).trim(), ...info })
  }
  C(id).blocks = blocks; C(id).carets = carets
  const tpl = blocks.slice(1, 6), gantt = blocks[6]
  check(id, "五种模板渲染为 SVG（流程图、时序图、线框图、思维导图、时间线）", tpl.length === 5 && tpl.every(b => b.svg), tpl)
  const failedBlock = tpl.find(b => b.kind === "block" && !b.svg)
  if (failedBlock && !out.productBugs.some(b => b.id === "BUG-630-02")) out.productBugs.push({ id: "BUG-630-02", case: id, summary: "安装形态（Next 生产构建）中「线框图」模板不能渲染，显示「图表语法有误：Converting circular structure to JSON」；浏览器层（esbuild 打包）WB-161/162 通过", block: failedBlock })
  check(id, "手写 gantt 渲染或给出错误提示，无崩溃", !!gantt && (gantt.svg || !!gantt.error), gantt)
  check(id, "无页面错误、无 CSP 违规", out.pageErrors.length === errors0 && out.csp.length === csp0, { pageErrors: out.pageErrors.slice(errors0), csp: out.csp.slice(csp0) })
  check(id, "图表与公式分块请求无失败", !out.failedRequests.some(r => /_next\/static\/chunks/.test(r.url)), out.failedRequests.filter(r => /_next/.test(r.url)))
  await setTheme("paper"); await scrollTo(wi, starts[1]); await sleep(800); const fill0 = await ev(`W.fill(${wi})`); await shot(id, "diagrams-paper")
  await setTheme("ink"); const inkOk = await ok(waitFor(`W.fill(${wi})!==${J(fill0)}`, "ink redraw", 10000)); const fill1 = await ev(`W.fill(${wi})`); await shot(id, "diagrams-ink")
  await setTheme("paper"); const back = await ok(waitFor(`W.fill(${wi})===${J(fill0)}`, "paper redraw", 10000))
  check(id, "切换玄墨重绘、切回宣纸恢复（节点填充色）", inkOk && back, { paper: fill0, ink: fill1 })
  // BUG-630-03 probe: commit a multi-line text (as an input method commit, webContents.insertText) at the end of the document.
  const before3 = await doc(wi); await docEnd(wi); await insert("\n\n探针一行\n探针二行"); await sleep(400)
  const after3 = await doc(wi), expected3 = before3 + "\n\n探针一行\n探针二行"
  const keptPrefix = after3.startsWith(before3)
  check(id, "（探针）文末提交多行文字（insertText）只追加文字，不改动前文", after3 === expected3, { keptPrefix, lengthDelta: after3.length - before3.length, expectedDelta: expected3.length - before3.length })
  if (after3 !== expected3 && !out.productBugs.some(b => b.id === "BUG-630-03")) {
    let at = 0; while (at < before3.length && before3[at] === after3[at]) at++
    out.productBugs.push({ id: "BUG-630-03", case: id, summary: "在含多个图表块的文档末尾经 webContents.insertText 提交多行文字时，前文图表块之间的空行被删掉（文档在插入点之前就被改动）", firstDiff: at, before: before3.slice(Math.max(0, at - 20), at + 20), after: after3.slice(Math.max(0, at - 20), at + 20) })
  }
  await revertStaged()
}

// ---- WE-08: KaTeX fonts actually used are loaded through the protocol handler ----
async function we08(id) {
  const wi = await openWorld(); await clickPos(wi, 3)
  await scrollTo(wi, (await doc(wi)).indexOf("公式示例"))
  check(id, "公式经 KaTeX 渲染（光标在外）", await ev(`W.r(${wi}).querySelectorAll('.cm-content .katex').length`) >= 1)
  const fonts = await page.evaluate(async () => { await document.fonts.ready; await new Promise(r => setTimeout(r, 500)); return [...document.fonts].filter(f => /KaTeX/.test(f.family)).map(f => ({ family: f.family.replace(/["']/g, ""), weight: f.weight, style: f.style, status: f.status })) })
  check(id, "KaTeX_Main、KaTeX_Math 为 loaded", ["KaTeX_Main", "KaTeX_Math"].every(n => fonts.some(f => f.family === n && f.status === "loaded")), fonts.filter(f => f.status !== "unloaded"))
  check(id, "没有任何 KaTeX_* 为 error", !fonts.some(f => f.status === "error"), fonts.filter(f => f.status === "error"))
  check(id, "协议处理器无失败的字体请求", !out.failedRequests.some(r => /katex|\.woff2?|\.ttf/i.test(r.url)), out.failedRequests.filter(r => /katex|woff|ttf/i.test(r.url)))
  await shot(id, "formula")
}

// ---- WE-09: split view, real wheel on both sides; the top line of both sides stays in the same source block ----
function blocksOf(text) { const lines = text.split("\n"), out2 = []; let fence = false, start = 0
  lines.forEach((l, i) => { const n = i + 1, f = /^\s*(```|~~~)/.test(l); if (!start && l.trim()) start = n; if (f) fence = !fence; if (start && !fence && (!l.trim() || i === lines.length - 1)) { out2.push([start, l.trim() ? n : n - 1]); start = 0 } }); return out2 }
const blockSet = (blocks, line) => { const at = blocks.findIndex(([a, b]) => line >= a && line <= b); if (at >= 0) return [at]; const next = blocks.findIndex(([a]) => a > line); return [next - 1, next].filter(x => x >= 0) }
async function we09(id) {
  const wi = await resetWorld(), root = page.locator(`[data-we-id="${wi}"]`)
  await root.hover({ position: { x: 300, y: 120 } }); await root.getByRole("button", { name: "分屏", exact: true }).click()
  await waitFor(`!!W.split(${wi})`, "split view with Monaco", 20000); await sleep(1200)
  const blocks = blocksOf(await doc(wi)), L = await ev(`W.box(W.r(${wi}).querySelector('.md-live-code'))`), R = await ev(`W.box(W.r(${wi}).querySelector('.md-live-preview'))`)
  const same = s => { const a = blockSet(blocks, s.left.line), b = blockSet(blocks, s.right.line); return a.some(x => b.includes(x)) }
  const samples = []
  for (let i = 0; i < 80 && (await ev(`W.split(${wi})`)).left.top > 0; i++) await wheel(L.left + L.width / 2, L.top + L.height / 2, 400)
  await sleep(800)
  for (let i = 0; i < 60; i++) { await wheel(L.left + L.width / 2, L.top + L.height / 2, -200); await sleep(500); const s = await ev(`W.split(${wi})`); samples.push({ lead: "left", ...s, same: same(s) }); if (i === 3) await shot(id, "split-mid"); if (s.left.top >= s.left.max - 1) break }
  const bottom = samples.at(-1)
  for (let i = 0; i < 60; i++) { await wheel(R.left + R.width / 2, R.top + R.height / 2, 200); await sleep(500); const s = await ev(`W.split(${wi})`); samples.push({ lead: "right", ...s, same: same(s) }); if (s.right.top <= 0) break }
  await sleep(600); const top = await ev(`W.split(${wi})`)
  C(id).samples = samples
  // At the very bottom both sides sit at their own maximum (checked next), so block alignment is checked above it.
  const mid = s => s.left.top < s.left.max - 2 && s.right.top < s.right.max - 2
  check(id, "左侧逐步下滚：每次停下两侧顶边在同一源码块", samples.filter(s => s.lead === "left" && mid(s)).length >= 3 && samples.filter(s => s.lead === "left" && mid(s)).every(s => s.same), { samples: samples.filter(s => s.lead === "left").length, mismatches: samples.filter(s => s.lead === "left" && mid(s) && !s.same).slice(0, 5) })
  check(id, "左侧到底时右侧也到底（≤ 2 px）", bottom && bottom.right.top >= bottom.right.max - 2, bottom)
  check(id, "右侧逐步上滚：左侧顶边在同一源码块", samples.filter(s => s.lead === "right" && mid(s)).length >= 3 && samples.filter(s => s.lead === "right" && mid(s)).every(s => s.same), { samples: samples.filter(s => s.lead === "right").length, mismatches: samples.filter(s => s.lead === "right" && mid(s) && !s.same).slice(0, 5) })
  check(id, "回到顶部两侧都为 0（≤ 2 px）", top.left.top <= 2 && top.right.top <= 2, top)
  await root.getByRole("button", { name: "预览", exact: true }).click(); await sleep(500)
}
// ---- WE-14: read-only brief, ⌘C and context-menu 复制 give the Markdown source ----
/** Summarizes the self-drawn DOM menu snapshot. No IPC kind/command remains, so kind is inferred: preview source omits 撤销/重做. */
const menuSummary = m => ({ kind: m.items.some(i => i.id === "text.undo" || i.id === "text.redo") ? "editable" : "preview", chosen: m.chosen, command: null, enabled: m.items.filter(i => i.id !== "separator" && i.enabled).map(i => i.id), items: m.items })
async function we14(id) {
  const bi = await openBrief(), line = "这是一段测试用的创作简报，带有 **粗体** 与 `代码` 标记。", a = (await doc(bi)).indexOf(line)
  await drag(bi, a, a + line.length); const s = await ev(`W.sel(${bi})`)
  await setClip(SENTINEL); await cmd("C"); await sleep(300); const k = await clip()
  check(id, "⌘C：剪贴板为所选范围的 Markdown 源码（含隐藏标记）", s.text.length > 0 && k.text === s.text && k.text.includes("**粗体**"), { selection: s.text, clipboard: k.text })
  await setClip(SENTINEL); const p = await pt(bi, a + 4), m = await contextMenu(p.x, p.y, "text.copy"), k2 = await clip(), sum = menuSummary(m)
  check(id, "右键「复制」（自绘菜单项经真实鼠标点击，DOM）：剪贴板为 Markdown 源码", k2.text === s.text && m.chosen?.clicked === true, { clipboard: k2.text, ...sum })
  const ids = m.items.map(i => i.id)
  check(id, "右键菜单（自绘 DOM，preview 来源无撤销/重做）：复制、全选启用，剪切、粘贴、删除不启用", sum.kind === "preview" && !ids.includes("text.undo") && !ids.includes("text.redo") && ["text.copy", "text.selectAll"].every(x => sum.enabled.includes(x)) && !["text.cut", "text.paste", "text.delete", "text.undo"].some(x => sum.enabled.includes(x)), { ...sum, ids })
  await shot(id, "brief")
}

// ---- WE-19: {正文, 单格, 框选} × {复制, 剪切, 粘贴, 全选, 撤销} × {按键, 应用菜单, 右键菜单} ----
const KEYS = { copy: "C", cut: "X", paste: "V", selectAll: "A", undo: "Z" }, IDS = { copy: "text.copy", cut: "text.cut", paste: "text.paste", selectAll: "text.selectAll", undo: "text.undo" }
const PASTE_TABLE = "| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |"
async function we19(id) {
  const P = "测试用的引用文字", matrix = []
  for (const target of ["body", "cell", "range"]) for (const op of ["copy", "cut", "paste", "selectAll", "undo"]) for (const path of ["key", "menu", "context"]) {
    const row = { target, op, path }
    try {
      const wi = await resetWorld(), base = await doc(wi), a = base.indexOf(P)
      let where
      if (target === "body") {
        if (op === "paste" || op === "undo") { await clickPos(wi, a + P.length, -1); if (op === "undo") await insert("撤"); where = await pt(wi, a + P.length, -1) }
        else if (op === "selectAll") { await clickPos(wi, a + 2); where = await pt(wi, a + 2) }
        else { await drag(wi, a, a + P.length); where = await pt(wi, a + 3) }
      } else if (target === "cell") {
        await clickCell(wi, 0, 0, 1, true)
        if (op === "copy" || op === "cut") { await key("Home"); await key("End", ["shift"]) }
        if (op === "undo") await insert("撤")
        const b = await ev(`W.box(W.tables(${wi})[0].rows[1].cells[1])`); where = { x: b.right - 6, y: b.top + b.height / 2 }
      } else {
        if (op === "undo") { await clickCell(wi, 0, 0, 0, true); await insert("撤") }
        await dragCells(wi, 0, [0, 0], [1, 1]); where = await cellPoint(wi, 0, 0, 0)
      }
      const before = await doc(wi)
      await setClip(op === "paste" ? (target === "range" ? PASTE_TABLE : "粘贴文字") : SENTINEL)
      if (path === "key") await cmd(KEYS[op]); else if (path === "menu") await appMenu(IDS[op]); else row.menu = menuSummary(await contextMenu(where.x, where.y, IDS[op]))
      await sleep(500)
      const after = await doc(wi), k = await clip(), range = await ev(`W.range(${wi},0)`), native = await ev("W.selectionText()"), cm = await ev(`W.sel(${wi})`), cell = r => ev(`W.cellText(${wi},0,${r[0]},${r[1]})`)
      let pass
      if (target === "body") pass = { copy: k.text === P && after === before, cut: k.text === P && after === base.replace(P, ""), paste: after === base.slice(0, a + P.length) + "粘贴文字" + base.slice(a + P.length),
        selectAll: cm.from === 0 && cm.to === after.length, undo: after === base }[op]
      else if (target === "cell") pass = { copy: k.text === "类别一" && after === before, cut: k.text === "类别一" && await cell([0, 1]) === "", paste: await cell([0, 1]) === "类别一粘贴文字",
        selectAll: native === "类别一", undo: after === base }[op]
      else pass = { copy: mdTable(k.text) && ["条目甲", "类别一", "条目乙", "类别二"].every(x => k.text.includes(x)) && /<table/i.test(k.html) && after === before,
        cut: mdTable(k.text) && /<table/i.test(k.html) && (await Promise.all([[0, 0], [0, 1], [1, 0], [1, 1]].map(cell))).every(x => x === ""),
        paste: J(await Promise.all([[0, 0], [0, 1], [1, 0], [1, 1]].map(cell))) === J(["甲", "乙", "丙", "丁"]),
        selectAll: sameSet(range, rect(-1, 0, 1, 2)), undo: range.length === 0 && after === base }[op]
      Object.assign(row, { pass: !!pass, clipboard: op === "paste" ? undefined : k.text === SENTINEL ? "(unchanged)" : k.text.slice(0, 120), html: /<table/i.test(k.html), range: range.length, selection: target === "body" ? [cm.from, cm.to] : native.slice(0, 40) })
    } catch (e) { Object.assign(row, { pass: false, error: scrub(e.message).slice(0, 300) }) }
    matrix.push(row); check(id, `${target} × ${op} × ${path}`, row.pass, row)
  }
  C(id).matrix = matrix; await revertStaged()
  await splitContextMenu(id)
}
// ---- WE-20: text setting (+ comment), concept, planning viewpoint, prose ----
async function editSetting(id) {
  const si = await openSetting(FX.settingName, "第一段设定文字"), s0 = await doc(si)
  await clickPos(si, s0.length, -1); await insert("新增设定"); await selectText(si, "第二段设定文字"); await card(); await clickCard("粗体")
  await waitDoc(si, d => d.includes("**第二段设定文字**") && d.endsWith("新增设定"), "setting typed + bold"); const s1 = await src(si)
  check(id, "文本设定：默认实时预览，键入与粗体写入源码，CRLF 行尾保留", s1.includes("\r\n") && !/[^\r]\n/.test(s1) && s1.includes("**第二段设定文字**"), { tail: J(s1.slice(-40)) })
  const ci = await openSetting(FX.conceptName, FX.sources.concept.slice(0, 6)), c0 = await doc(ci)
  await clickPos(ci, c0.length, -1); await insert("补充"); await selectText(ci, "术语一的解释文字"); await card(); await clickCard("斜体")
  const c1 = await waitDoc(ci, d => d.includes("*术语一的解释文字*") && d.endsWith("补充"), "concept typed + italic")
  check(id, "概念解释：键入与斜体写入源码", !!c1)
  check(id, "文本设定与概念解释的自动保存进入三阶段保存暂存", await page.getByTestId("staged-edit-button").first().waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false))
  await shot(id, "setting-staged")
  return { setting: s1, concept: c1 }
}
async function we20offline(id) {
  await revertStaged(); const si = await openSetting(FX.settingName, "第一段设定文字")
  check(id, "文本设定（CRLF）种子评论锚点与气泡显示", await ev(anchorAndBubble(FX.settingThreadId)))
  const known = (await threadsOf("SETTING", FX.settingId)).map(t => t.id)
  await selectText(si, "第一段设定文字"); await card(); await clickCard("添加评论"); await publishComment("测试评论：文本设定")
  const t = await newThread("SETTING", FX.settingId, known)
  check(id, "文本设定评论已发表：CRLF 源码偏移与源码子串", t?.quote === "第一段设定文字" && FX.sources.setting.slice(t.startOffset, t.endOffset) === t.quote, t && { quote: t.quote, start: t.startOffset, end: t.endOffset })
  later.settingComment = t?.id ?? null
  await editSetting(id)
  note(id, "文本设定与概念解释的保存走三阶段保存，需要真实模型；关闭重开比对在 --online 运行中执行")
  out.notExecuted.push({ id: "WE-20 文本设定/概念解释关闭重开", reason: "离线运行无模型，三阶段保存不能落库；在 --online 运行中执行" })
  await revertStaged()
  const pi = await openPlanning(), p0 = await doc(pi)
  await clickPos(pi, p0.length, -1); await insert("补充意图"); await selectText(pi, "视角讲述意图"); await card(); await clickCard("粗体")
  const p1 = await waitDoc(pi, d => d.includes("**视角讲述意图**") && d.endsWith("补充意图"), "planning typed + bold")
  await page.getByRole("button", { name: "保存卡片" }).first().click()
  const saved = await ok((async () => { for (let i = 0; i < 40; i++) { if (await planningIntent() === p1) return; await sleep(300) } throw Error("planning not saved") })())
  check(id, "叙事规划视角：实时预览中键入、加粗、保存卡片落库", saved, { intent: await planningIntent() }); later.planning = p1
  const ri = await openProse(), r0 = await doc(ri)
  await clickPos(ri, r0.length, -1); await insert("补充样文"); await selectText(ri, "第二段测试文字"); await card(); await clickCard("下划线")
  const r1 = await waitDoc(ri, d => d.includes("<u>第二段测试文字</u>") && d.endsWith("补充样文"), "prose typed + underline")
  await tabpanel().getByRole("button", { name: "保存", exact: true }).first().click()
  const pSaved = await ok((async () => { for (let i = 0; i < 40; i++) { if (await proseText() === r1) return; await sleep(300) } throw Error("prose not saved") })())
  check(id, "试验场样文：实时预览中键入、加下划线、保存落库", pSaved); later.prose = r1
  await shot(id, "prose-saved")
}
async function verifyReopenOffline() {
  if (later.comments.length && want("WE-11")) { const wi = await openWorld(); await sleep(1500); const all = []; for (const t of later.comments) all.push(await ok(waitFor(anchorAndBubble(t), `comment ${t}`, 10000)))
    check("WE-11", "关闭重开后新评论的锚点与气泡仍在", all.length === 2 && all.every(Boolean), { threads: later.comments.length }); await shot("WE-11", "reopened"); void wi }
  if (!want("WE-20")) return
  if (later.settingComment) { await openSetting(FX.settingName, "第一段设定文字"); check("WE-20", "关闭重开后文本设定评论锚点与气泡仍在", await ok(waitFor(anchorAndBubble(later.settingComment), "setting comment", 10000))) }
  if (later.planning) { const pi = await openPlanning(later.planning.trim().slice(-8)); check("WE-20", "关闭重开后叙事规划视角源码一致", await doc(pi) === later.planning) }
  if (later.prose) { const ri = await openProse(later.prose.trim().slice(-8)); check("WE-20", "关闭重开后试验场样文源码一致", await doc(ri) === later.prose); await shot("WE-20", "reopened-prose") }
}
// ---- WE-15: chapter content / candidate / history against a HEAD build on the same seed, size and theme ----
async function diffPng(a, b, masks, dpr) {
  const A = sharp(join(DIR, a)), B = sharp(join(DIR, b)), [ma, mb] = await Promise.all([A.metadata(), B.metadata()])
  if (ma.width !== mb.width || ma.height !== mb.height) return { sameSize: false, current: [ma.width, ma.height], head: [mb.width, mb.height] }
  const [ra, rb] = await Promise.all([A.ensureAlpha().raw().toBuffer(), B.ensureAlpha().raw().toBuffer()]), w = ma.width, h = ma.height
  const masked = new Uint8Array(w * h)
  for (const m of masks) for (let y = Math.max(0, Math.floor(m.y * dpr)); y < Math.min(h, Math.ceil((m.y + m.h) * dpr)); y++) for (let x = Math.max(0, Math.floor(m.x * dpr)); x < Math.min(w, Math.ceil((m.x + m.w) * dpr)); x++) masked[y * w + x] = 1
  let diff = 0, strict = 0, counted = 0
  for (let p = 0; p < w * h; p++) { if (masked[p]) continue; counted++; const o = p * 4, d = Math.max(Math.abs(ra[o] - rb[o]), Math.abs(ra[o + 1] - rb[o + 1]), Math.abs(ra[o + 2] - rb[o + 2])); if (d > 0) strict++; if (d > 32) diff++ }
  return { sameSize: true, size: [w, h], counted, ratio: diff / counted, strictRatio: strict / counted, masked: masks.length }
}
async function chapterViews(id, build) {
  const res = {}
  // The sidebar row reads 「第 1 章 第一章 测试章节」 or similar; match by the title text.
  const row = side().getByText(FX.chapterTitle.replace(/^第一章\s*/, ""), { exact: false }).first()
  if (!(await row.isVisible().catch(() => false))) { await side().getByText(FX.volumeTitle, { exact: true }).first().click().catch(() => {}); await sleep(800) }
  await row.scrollIntoViewIfNeeded().catch(() => {}); await row.click(); await sleep(1200); await applyFull()
  await page.getByText("第二段正文测试文字", { exact: false }).first().waitFor({ timeout: 20000 }); await sleep(1200)
  const grab = async view => {
    await ev("W.blur()"); await page.mouse.move(2, 2); await sleep(700)
    // Whole window (the candidate comparison is a dialog outside the tab panel); masks are relative to the body.
    await ev("1"); const masks = await page.evaluate(() => window.__we.masks(document.body)), cm = await tabpanel().evaluate(el => el.querySelectorAll(".cm-content").length)
    res[view] = { file: await shot(id, `${build}-${view}`), masks, cm }
  }
  await grab("chapter")
  for (const [view, item, list] of [["candidate", /候选稿/, '[aria-label="稿件记录"] button'], ["history", /版本历史/, '[aria-label="正文版本列表"] button']]) {
    try {
      await tabpanel().getByRole("button", { name: "正文功能菜单" }).first().click(); await sleep(400)
      await page.getByRole("menuitem", { name: item }).first().click(); await sleep(1500)
      const first = page.locator(list).first(); if (await first.isVisible().catch(() => false)) { await first.click(); await sleep(1500) }
      await grab(view)
      const close = tabpanel().getByRole("button", { name: /^(关闭|返回|收起)/ }).first(); if (await close.isVisible().catch(() => false)) { await close.click(); await sleep(600) } else await key("Escape")
    } catch (e) { res[view] = { error: scrub(e.message).slice(0, 200) } }
  }
  return res
}
async function we15(id) {
  if (!(await exists(join(HEAD_APP, "dist/main/index.cjs"))) || !(await exists(join(HEAD_APP, "out")))) {
    C(id).reason = `HEAD 基线构建不存在（${HEAD_APP.replace(homedir(), "~")} 缺 dist/ 或 out/）`; out.notExecuted.push({ id, reason: C(id).reason }); return
  }
  const keep = FX, views = {}
  try {
    for (const [build, appPath] of [["current", APP], ["head", HEAD_APP]]) {
      FX = await seed(HEAD_ROOT); await launch(HEAD_ROOT, appPath); await setTheme("paper"); await fullscreen(true)
      views[build] = await chapterViews(id, build); views[build].dpr = await page.evaluate(() => devicePixelRatio); await quit()
    }
  } finally { FX = keep; if (app) await quit() }
  for (const view of ["chapter", "candidate", "history"]) {
    const c = views.current?.[view], h = views.head?.[view]
    if (!c?.file || !h?.file) { check(id, `${view}：两次构建都截到图`, false, { current: c?.error, head: h?.error }); continue }
    const r = await diffPng(c.file, h.file, [...c.masks, ...h.masks], views.current.dpr)
    check(id, `${view}：与 HEAD 基线像素差异 ≤ 0.5%（遮盖时间与滚动条）`, r.sameSize && r.ratio <= 0.005, r)
    check(id, `${view}：DOM 中无 .cm-content`, c.cm === 0, { current: c.cm, head: h.cm })
  }
  C(id).views = views
}
// ---- WE-17: same size and theme as design v23 (design/markdown-wysiwyg/index.html, the .window mock) ----
const DESIGN_METRICS = String.raw`(()=>{const e=document.querySelector('.md-editor'),c=e?.querySelector('.cm-live .cm-content'),ft=e?.querySelector('.md-float-tools');if(!e||!c)return null;const cs=getComputedStyle(c),eb=e.getBoundingClientRect(),fb=ft?.getBoundingClientRect();
 const rows=s=>[...document.querySelectorAll(s)].filter(x=>x.getClientRects().length).map(x=>{const r=x.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height)}});
 return {paddingLeft:cs.paddingLeft,paddingRight:cs.paddingRight,fontSize:cs.fontSize,lineHeight:getComputedStyle(c.querySelector('.cm-line')??c).lineHeight,floatTop:fb?Math.round(fb.top-eb.top):null,floatRight:fb?Math.round(eb.right-fb.right):null,
  buttons:ft?[...ft.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.title||'').trim()):[],cardRows:rows('.sai-fmt, .sai-stack .sai-toolbar, .sai-toolbar'),tableBar:rows('.cm-md-table-bar > *').filter(r=>r.h>4)}})()`
const productMetrics = i => ev(`(()=>{const m=W.metrics(${i});const rows=s=>[...document.querySelectorAll(s)].filter(W.vis).map(x=>{const r=x.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height)}});
 return {...m,floatTop:m.floatTop==null?null:Math.round(m.floatTop),floatRight:m.floatRight==null?null:Math.round(m.floatRight),cardRows:rows('.selection-ai-card .selection-ai-fmt, .selection-ai-card .selection-ai-toolbar, .cm-md-table-bar .sai-toolbar'),tableBar:rows('.cm-md-table-bar > *').filter(r=>r.h>4)}})()`)
async function we17(id) {
  const dpr = await page.evaluate(() => devicePixelRatio), browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) })
  const states = ["world-paper", "world-ink", "format-card", "table-card", "cell-range", "diagram", "split"], design = {}, product = {}, blocked = []
  try {
    const ctx = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: dpr }), dp = await ctx.newPage()
    await ctx.route("**/*", r => (r.request().url().startsWith("file:") || r.request().url().startsWith("data:") ? r.continue() : (blocked.push(r.request().url().slice(0, 120)), r.abort())))
    await dp.goto("file://" + DESIGN); await dp.waitForTimeout(1500)
    const box = await dp.locator(".window").boundingBox(); C(id).designWindow = box
    const dshot = async name => { const file = `we17-design-${name}.png`; await dp.locator(".window").screenshot({ path: join(DIR, file) }); C(id).evidence.push(file); design[name] = { file, metrics: await dp.evaluate(DESIGN_METRICS) } }
    const reset = async () => { await dp.keyboard.press("Escape").catch(() => {}); await dp.mouse.click(5, 5); await dp.locator("[data-scene=world]").click(); await dp.locator(".md-mode[data-mode=preview]").first().click(); await dp.waitForTimeout(300) }
    const setDesignTheme = t => dp.evaluate(t => { document.body.classList.remove("paper", "ink"); document.body.classList.add(t) }, t)
    const dhover = async () => { const b = await dp.locator(".md-editor").first().boundingBox(); await dp.mouse.move(b.x + b.width / 2, b.y + 80); await dp.waitForTimeout(400) }
    await reset(); await dhover(); await dshot("world-paper"); await setDesignTheme("ink"); await dhover(); await dshot("world-ink"); await setDesignTheme("paper"); await dp.waitForTimeout(300)
    { const l = await dp.locator(".md-editor .cm-live .cm-line").nth(2).boundingBox(); await dp.mouse.move(l.x + 8, l.y + l.height / 2); await dp.mouse.down(); await dp.mouse.move(l.x + 160, l.y + l.height / 2, { steps: 6 }); await dp.mouse.up(); await dp.waitForTimeout(500); await dshot("format-card") }
    await reset(); { const td = dp.locator(".md-editor .cm-md-table td").first(); if (await td.count()) { await td.click(); await dp.waitForTimeout(400); await dshot("table-card") } }
    await reset(); { const a = await dp.locator(".md-editor .cm-md-table th").first().boundingBox(), b = await dp.locator(".md-editor .cm-md-table td").nth(1).boundingBox()
      if (a && b) { await dp.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await dp.mouse.down(); await dp.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); await dp.mouse.up(); await dp.waitForTimeout(400); await dshot("cell-range") } }
    // The mock's world scene has no diagram: insert a flowchart through its own menu (as check-flow.mjs does).
    await reset(); { const l = dp.locator(".md-editor .cm-live .cm-line").last(); await l.scrollIntoViewIfNeeded(); await l.click(); await dp.keyboard.press("End")
      await dp.locator(".md-editor .md-insert").first().click(); await dp.locator(".md-insert-menu [data-diagram=flowchart]").click()
      const d = dp.locator('.cm-live .cm-md-diagram:not(.preview)[aria-label="流程图"]').first()
      if (await d.locator(".cm-md-diagram-canvas svg").waitFor({ timeout: 8000 }).then(() => true, () => false)) { await dp.mouse.click(5, 5); await d.scrollIntoViewIfNeeded(); await dp.waitForTimeout(600); await dshot("diagram") } }
    await reset(); await dp.locator(".md-mode[data-mode=split]").first().click(); await dp.waitForTimeout(800); await dshot("split")
    // Product at the design window's size: sidebar + content (进入全屏 hides the chat, as the mock has none).
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [Math.round(box.width), Math.round(box.height)]); await sleep(800)
    await revertStaged(); await fullscreen(true)
    const pshot = async (name, i) => { const file = `we17-product-${name}.png`; await page.screenshot({ path: join(DIR, file) }); C(id).evidence.push(file); product[name] = { file, metrics: await productMetrics(i) } }
    await setTheme("paper"); let wi = await openWorld(); await clickPos(wi, 3); await ev("W.blur()")
    // Pointer over the editor so the floating view buttons show, as in the design's screenshot.
    const hoverEditor = async () => { const b = await ev(`W.box(W.r(${wi}))`); await page.mouse.move(b.left + b.width / 2, b.top + 80); await sleep(500) }
    await hoverEditor(); await pshot("world-paper", wi); await setTheme("ink"); await hoverEditor(); await pshot("world-ink", wi); await setTheme("paper")
    await selectText(wi, "检查实时预览的渲染效果"); await card(); await pshot("format-card", wi)
    await clickCell(wi, 0, 0, 0); await pshot("table-card", wi)
    await dragCells(wi, 0, [-1, 0], [0, 1]); await pshot("cell-range", wi); await key("Escape"); await key("Escape")
    await scrollTo(wi, (await doc(wi)).indexOf("```mermaid")); await ev("W.blur()"); await sleep(600); await pshot("diagram", wi)
    const root = page.locator(`[data-we-id="${wi}"]`); await root.hover({ position: { x: 300, y: 120 } }); await root.getByRole("button", { name: "分屏", exact: true }).click(); await sleep(1500); await pshot("split", wi)
    await root.getByRole("button", { name: "预览", exact: true }).click(); await sleep(400)
  } finally { await browser.close(); await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [WIDTH, HEIGHT]).catch(() => {}) }
  const differences = []
  for (const s of states) {
    const d = design[s]?.metrics, p = product[s]?.metrics
    if (!design[s] || !product[s]) { differences.push({ state: s, item: "截图", design: !!design[s], product: !!product[s] }); continue }
    if (d && p) for (const k of ["paddingLeft", "paddingRight", "fontSize", "lineHeight", "floatTop", "floatRight"]) if (J(d[k]) !== J(p[k])) differences.push({ state: s, item: k, design: d[k], product: p[k] })
    if (d && p && J(d.buttons) !== J(p.buttons)) differences.push({ state: s, item: "悬浮按钮", design: d.buttons, product: p.buttons })
    if (d && p && (d.cardRows.length || p.cardRows.length) && J(d.cardRows.map(r => r.h)) !== J(p.cardRows.map(r => r.h))) differences.push({ state: s, item: "卡片行高", design: d.cardRows, product: p.cardRows })
    if (d && p && (d.tableBar.length || p.tableBar.length) && J(d.tableBar.map(r => r.h)) !== J(p.tableBar.map(r => r.h))) differences.push({ state: s, item: "表格卡片行高", design: d.tableBar, product: p.tableBar })
  }
  C(id).pairs = states.map(s => ({ state: s, design: design[s]?.file ?? null, product: product[s]?.file ?? null }))
  C(id).differences = differences; C(id).blockedDesignRequests = blocked
  check(id, "七种状态在设计稿与产品中都截到同尺寸（设计稿 .window 大小）同主题的图", states.every(s => design[s] && product[s]), C(id).pairs)
  note(id, `登记差异 ${differences.length} 项（度量见 differences）；示例文字不同（设计稿示例内容与合成种子），逐图视觉差异需人工复核并列入验证报告`)
}
// ---- online: WE-06 Esc layers (idle, then while the real model generates), WE-13 创作要求 Enter ----
async function escLayers(wi) {
  const P = "检查实时预览的渲染效果", r = {}, gen = [await generating()]
  const fresh = async () => { await clickPos(wi, 2); await selectText(wi, P); return !!(await card()) }
  await fresh(); await clickCard("链接"); const link = await ev("W.linkbox()"); await key("Escape")
  const linkClosed = !(await ev("W.linkbox()")), cardBack = !!(await ev("W.card()")); await key("Escape")
  r.link = { opened: link, closed: linkClosed, cardBack, cardClosed: !(await ev("W.card()")) }; gen.push(await generating())
  if (!(await fresh())) await fresh(); await clickCard("标题"); const menu = await ev("W.headingMenu()"); await key("Escape")
  const menuClosed = !(await ev("W.headingMenu()")), cardKept = !!(await ev("W.card()")); await key("Escape")
  r.menu = { opened: menu, closed: menuClosed, cardKept, cardClosed: !(await ev("W.card()")) }; gen.push(await generating())
  r.card = { opened: await fresh() }; await key("Escape"); r.card.closed = !(await ev("W.card()")); gen.push(await generating())
  await dragCells(wi, 0, [0, 0], [1, 1]); const cells = (await ev(`W.range(${wi},0)`)).length; await key("Escape")
  const cleared = (await ev(`W.range(${wi},0)`)).length === 0, editing = !!(await ev("W.active()")); await key("Escape")
  r.range = { opened: cells === 4, cleared, editing, left: !(await ev("W.active()")) }; gen.push(await generating())
  await scrollTo(wi, (await doc(wi)).indexOf("```mermaid")); const dg = page.locator(`[data-we-id="${wi}"] .cm-content .cm-md-diagram:not(.preview)`).first()
  // WB-163: hover → 「编辑××」, or a double-click on the drawing.
  await dg.hover(); await sleep(300)
  const opened = await page.locator(`[data-we-id="${wi}"] .cm-md-diagram-edit`).first().click({ timeout: 4000 }).then(() => "button", () => null)
  if (!opened) await dg.dblclick({ timeout: 4000 }).catch(() => {})
  r.diagramOpenedBy = opened ?? "dblclick"; await sleep(700)
  const open = (await ev(`W.diagrams(${wi})`)).preview, genBefore = await generating(), stopped0 = await chat().getByText(/作者已停止执行/).count().catch(() => 0)
  await key("Escape"); await sleep(500)
  const stopped1 = await chat().getByText(/作者已停止执行/).count().catch(() => 0)
  r.diagram = { opened: open, closed: !(await ev(`W.diagrams(${wi})`)).preview, generatingBefore: genBefore, generatingAfter: await generating(), userStoppedMarks: [stopped0, stopped1] }; gen.push(r.diagram.generatingAfter)
  if (!r.diagram.closed) { await clickPos(wi, 2); await sleep(400) } // leave the source so later steps start clean
  return { ...r, generating: gen }
}
const LAYER_CHECKS = [["链接地址行 → 卡片 → 关闭", r => r.link.opened && r.link.closed && r.link.cardBack && r.link.cardClosed], ["标题菜单 → 卡片 → 关闭", r => r.menu.opened && r.menu.closed && r.menu.cardKept && r.menu.cardClosed],
  ["格式卡片", r => r.card.opened && r.card.closed], ["单元格框选 → 格内编辑 → 离开表格", r => r.range.opened && r.range.cleared && r.range.editing && r.range.left], ["图表源码", r => r.diagram.opened && r.diagram.closed]]
function layerChecks(id, when, r) {
  for (const [name, fn] of LAYER_CHECKS) check(id, `${when}：Esc 关闭${name}`, fn(r), name === "图表源码" ? r.diagram : undefined)
  const stoppedByEsc = r.diagram.generatingBefore && !r.diagram.generatingAfter && r.diagram.userStoppedMarks[1] > r.diagram.userStoppedMarks[0]
  if (stoppedByEsc) note(id, `${when}：图表源码中按 Esc 未关闭源码，却停止了对话生成（回复中断并显示「作者已停止执行，已提交的改动保留」，即 ai.stop 执行）`)
  const bug = out.productBugs.find(b => b.id === "BUG-630-04"); if (bug && stoppedByEsc) bug.stopsGeneration = true
  if (r.diagram.opened && !r.diagram.closed && !bug) out.productBugs.push({ stopsGeneration: stoppedByEsc, id: "BUG-630-04", case: id, summary: "图表源码打开时按 Esc 不关闭：live-escape 层栈中没有任何 kind 为 diagram 的层（registerLiveLayer 只在表格控件与框选 AI 中调用），keymap 的 escapeLayer 返回 false；方案 §4.9 与用例 WE-06 要求 Esc 关闭图表源码（光标移到块后）", when })
}
async function we06idle(id) {
  await fullscreen(false); const wi = await openWorld(), r = await escLayers(wi); C(id).idle = r
  layerChecks(id, "无生成时", r)
}
/** A conversation whose composer is available: the seeded one waits on a navigation question (the question panel
 * replaces the composer), so start 新建对话 bound to the work (sidebar button, as an author would). */
async function freshChat() {
  await fullscreen(false); await dismissNoModel()
  if (await page.getByTestId("composer-editor").first().isVisible().catch(() => false)) return true
  await page.locator(".create-actions").getByRole("button", { name: /新建对话/ }).first().click().catch(() => {}); await sleep(1500)
  const ok2 = await page.getByTestId("composer-editor").first().waitFor({ state: "visible", timeout: 15000 }).then(() => true, () => false)
  out.freshChats = (out.freshChats ?? 0) + 1; return ok2
}
async function ensureGenerating() {
  await fullscreen(false); await sideClick(FX.conversationTitle)
  // A running task writes through tools and keeps switching the content tab; let it finish, then generate plain text.
  if (!(await waitChatIdle(300000))) { await chat().getByRole("button", { name: /^停止/ }).first().click().catch(() => {}); for (let i = 0; i < 30 && await generating(); i++) await sleep(500) }
  C("WE-06").chatState = { recheck: await chat().getByRole("button", { name: "核对上次发送" }).count().catch(() => 0), composer: await page.getByTestId("composer-editor").count().catch(() => 0) }
  if (!(await freshChat())) return null
  await dismissNoModel()
  await page.getByTestId("composer-editor").click(); await insert("请用大约三千字、分十个小节描述这部作品可能的世界观，只输出文字，不调用任何工具，不要提问。")
  await chat().getByRole("button", { name: "发送", exact: true }).click()
  for (let i = 0; i < 60; i++) { if (await generating()) return "chat"; await sleep(500) }
  return null
}
async function we06busy(id) {
  const source = await ensureGenerating(); if (!check(id, "对话（真实模型）生成中", !!source)) return
  note(id, "生成来源：对话框发送的一条只要文字的消息（真实模型）")
  const marks = () => chat().getByText(/作者已停止执行/).count().catch(() => 0), m0 = await marks()
  await fullscreen(false); const wi = await openWorld(), r = await escLayers(wi); C(id).busy = r
  const m1 = await marks(), stillGenerating = await generating()
  layerChecks(id, "生成中", r)
  // A reply that simply finishes is not a stop: only a new 「作者已停止执行」 mark counts as stopped.
  const before = r.diagram.userStoppedMarks[0]
  check(id, "生成中：链接行、菜单、卡片、单元格各层的 Esc 不停止生成", before === m0, { stopMarksBeforeDiagram: before, start: m0 })
  check(id, "生成中：图表源码中的 Esc 不停止生成", r.diagram.userStoppedMarks[1] === before && m1 === m0, { stopMarks: r.diagram.userStoppedMarks, generatingPerLayer: r.generating })
  if (!stillGenerating) { note(id, "各层检查结束时回复已自然完成；「Esc 停止生成」改用新发的一条消息验证"); await ensureGenerating() }
  const wj = await openWorld(); await clickPos(wj, 2); await key("Escape")
  const stopped = await ok((async () => { for (let i = 0; i < 40; i++) { if (!(await generating())) return; await sleep(500) } throw Error("still generating") })())
  check(id, "各层关闭后 Esc 停止生成（ai.stop，出现「作者已停止执行」）", stopped && await marks() > m1, { stopMarks: await marks() }); await shot(id, "after-stop")
}
async function freshSessionProbe(id) {
  await fullscreen(true); const ri = await openProse(); await clickPos(ri, 2); await selectText(ri, "这是试验场样文的第一段测试文字"); const c = await card()
  const ai = await ev(`(()=>{const c=document.querySelector('.selection-ai-card');const b=[...(c?.querySelectorAll('.selection-ai-toolbar button')??[])].find(b=>W.label(b)==='润色');return b?{disabled:b.disabled||b.getAttribute('aria-disabled')==='true',title:b.title||b.closest('[title]')?.title||null}:null})()`)
  const models = await page.evaluate(async () => { const r = await fetch("/api/models"); const j = await r.json(); return { count: j.models?.length ?? 0, hasDefault: !!j.defaultModelId } })
  C(id).freshSession = { card: !!c, polish: ai, models }
  note(id, `观察（新会话、未打开任何对话）：模型 ${models.count} 个、默认模型${models.hasDefault ? "有" : "无"}；「润色」${ai?.disabled ? "禁用" : "可用"}${ai?.title ? `，提示「${ai.title}」` : ""}`)
  await shot(id, "fresh-session-card"); await key("Escape")
}
async function we13(id) {
  const ti = await openTask(), d0 = await doc(ti), req = "请创建一名测试角色：名字叫测试甲，一句话简介即可。"
  await clickPos(ti, d0.length, -1); await insert(req); const typed = await doc(ti); await shot(id, "before-enter")
  await key("Return")
  let started = false; for (let i = 0; i < 60 && !started; i++) { started = await generating(); if (!started) await sleep(500) }
  const sent = await chat().getByText(req.slice(0, 10), { exact: false }).count().catch(() => 0)
  check(id, "创作要求为实时预览，键入写入源码", typed.endsWith(req), { tail: typed.slice(-40) })
  check(id, "Enter 真实开始任务（消息已发送，真实模型开始生成）", started && sent > 0, { started, sent }); await shot(id, "started")
}
// ---- online: WE-10 real-model polish on the prose (a directly saved editor with a table), WE-12 small editor panel ----
async function waitPanel(what, timeout = 240000) {
  await waitFor("!!W.panel()", `${what}: processing panel`, 20000)
  const end = Date.now() + timeout; let p = null
  while (Date.now() < end) { p = await ev("W.panel()"); if (p && (p.replace === true || /失败|错误|不可用|无法/.test(p.status))) break; await sleep(1000) }
  return p
}
async function aiRound(id, name, ri, start, changed) {
  const before = await doc(ri); await start()
  const p = await waitPanel(name), row = { panelStatus: p?.status, received: p?.text?.length ?? 0, replaceEnabled: p?.replace ?? null }
  if (p?.replace) {
    await clickPanel("替换"); const after = await doc(ri); row.changed = after !== before && changed(after, before)
    row.undoBar = !!(await ev("W.undoBar()")); await clickPanel("撤销"); row.restored = await ok(waitDoc(ri, d => d === before, `${name} undo bar`))
  }
  check(id, `${name}：真实模型返回文字 → 替换 → 撤销条撤销`, row.received > 0 && row.replaceEnabled && row.changed && row.undoBar && row.restored, row)
  return row
}
const tableOf = d => d.split("\n").filter(l => l.startsWith("|")).join("\n")
/** Wait until the chat turn ends by itself (stopping a task turn midway leaves 「上次发送结果待确认」 and hides the composer). */
async function waitChatIdle(limit = 300000) {
  const end = Date.now() + limit
  while (Date.now() < end) { await dismissNoModel(); if (!(await generating())) { await sleep(2000); if (!(await generating())) return true } await sleep(2000) }
  return false
}
/** Before a selection AI case: no chat turn running (a task turn keeps opening its own content tab). */
async function settleChat() {
  if (await waitChatIdle(240000)) { await sleep(1000); return }
  for (let i = 0; i < 3 && await generating(); i++) { await chat().getByRole("button", { name: /^停止/ }).first().click().catch(() => {}); for (let n = 0; n < 30 && await generating(); n++) await sleep(500) }
  await dismissNoModel(); await sleep(1500)
}
async function we10(id) {
  await settleChat(); await fullscreen(true); const ri = await openProse(), http0 = await guardLines("renderer-http")
  const para = "这是试验场样文的第一段测试文字"
  await aiRound(id, "普通选区", ri, async () => { await clickPos(ri, 2); await selectText(ri, para); await card(); await clickCard("润色") }, (a, b) => tableOf(a) === tableOf(b))
  await aiRound(id, "单元格文字", ri, async () => { await clickCell(ri, 0, 0, 1, true); await key("Home"); await key("End", ["shift"]); await card(); await clickCard("润色") }, (a, b) => a.split("\n").filter(l => !l.startsWith("|")).join() === b.split("\n").filter(l => !l.startsWith("|")).join())
  await aiRound(id, "单元格框选", ri, async () => { await dragCells(ri, 0, [0, 1], [1, 1]); await sleep(300); await clickAt(await ev(`W.tableAi(${ri},0,"润色")`), "range AI 润色") }, (a, b) => tableOf(a).split("\n").length === tableOf(b).split("\n").length)
  await aiRound(id, "整表", ri, async () => { await clickCell(ri, 0, 0, 0); await sleep(300); await clickAt(await ev(`W.tableAi(${ri},0,"润色")`), "table AI 润色") }, (a, b) => tableOf(a) !== tableOf(b))
  const before = await doc(ri); await clickPos(ri, 2); await selectText(ri, para); await card(); await clickCard("润色")
  const p = await waitPanel("保存前替换"); if (p?.replace) await clickPanel("替换")
  const final = await doc(ri)
  await tabpanel().getByRole("button", { name: "保存", exact: true }).first().click()
  const saved = await ok((async () => { for (let i = 0; i < 40; i++) { if (await proseText() === final) return; await sleep(300) } throw Error("prose not saved") })())
  check(id, "再替换一次后保存：落库内容等于编辑器源码", final !== before && saved); later.prose10 = saved ? final : null
  const http = (await guardLines("renderer-http")) - http0
  check(id, "渲染层 http(s) 请求为 0（模型请求只经主进程网关）", http === 0, { rendererHttp: http }); await shot(id, "saved")
}
/** The processing panel of editor `ei`, measured where it is (no scrolling): boxes, viewport fit, hit tests of the panel
 * and of each visible button, and the top of the first element below (`belowText`). */
const panelLayout = (ei, belowText) => ev(`(()=>{const p=document.querySelector('.selection-ai-panel');if(!p||!W.vis(p))return null;const pb=W.box(p),e=W.box(W.r(${ei})),vh=innerHeight,vw=innerWidth;
  const below=${J(belowText)}?[...document.querySelectorAll('[role="tabpanel"][id*="-panel-"]:not([hidden]) *')].find(x=>x.childElementCount===0&&x.textContent.trim()===${J(belowText)})??null:null;
  const hit=(x,y)=>{const t=document.elementFromPoint(x,y);return !!t&&p.contains(t)};
  const buttons=[...p.querySelectorAll('button')].filter(W.vis).map(b=>{const c=W.center(b),t=document.elementFromPoint(c.x,c.y);return {label:W.label(b),inView:c.y>=0&&c.y<=vh,hit:!!t&&(t===b||b.contains(t)),disabled:b.disabled}});
  return {panel:pb,editor:e,below:below?W.box(below):null,outside:!!p.closest('.md-live-outside'),inView:pb.top>=-1&&pb.bottom<=vh+1&&pb.left>=-1&&pb.right<=vw+1, /* 1 px for sub-pixel layout */
   hits:[hit(pb.left+pb.width/2,pb.top+4),hit(pb.left+pb.width/2,pb.top+pb.height/2),hit(pb.left+pb.width/2,pb.bottom-4)],buttons,viewport:{width:vw,height:vh}}})()`)
async function panelChecks(id, where, ei, before, belowText) {
  // The product scrolls the outside slot into view on the next frame (LiveEditorChrome); the driver does not scroll.
  await sleep(900); const g = await panelLayout(ei, belowText); C(id)[`${where}Open`] = { before, ...g }
  if (!check(id, `${where}：处理框出现`, !!g)) return null
  if (g.outside) check(id, `${where}：处理框打开期间编辑器保持原高度`, Math.abs(g.editor.height - before.height) <= 2, { before: before.height, during: g.editor.height })
  check(id, `${where}：处理框在编辑器下方（外侧插槽）或编辑器内`, g.outside ? g.panel.top >= g.editor.bottom - 1 : g.panel.bottom <= g.editor.bottom + 1, { outside: g.outside, panel: g.panel, editor: g.editor })
  if (belowText) check(id, `${where}：处理框在「${belowText}」之上，不盖住下方字段`, !!g.below && g.below.top >= g.panel.bottom - 1, { below: g.below, panelBottom: g.panel.bottom })
  check(id, `${where}：打开后处理框完整在视口内（驱动未滚动）`, g.inView, { panel: g.panel, viewport: g.viewport })
  check(id, `${where}：处理框上、中、下三点都是处理框本身`, g.hits.every(Boolean), { hits: g.hits })
  return g
}
async function panelDone(id, where, ei, belowText, timeout) {
  const p = await waitPanel(where, timeout); await sleep(900)
  const g = await panelLayout(ei, belowText); C(id)[`${where}Done`] = { status: p?.status ?? null, ...g }
  if (!g) return { p, g }
  check(id, `${where}：处理完成（处理框变高）后仍完整在视口内（驱动未滚动）`, g.inView, { panel: g.panel, viewport: g.viewport, status: (p?.status ?? "").slice(0, 40) })
  check(id, `${where}：处理框按钮都可见且可点（按钮中心命中按钮本身）`, g.buttons.length > 0 && g.buttons.every(b => b.inView && b.hit), g.buttons)
  return { p, g }
}
async function we12(id) {
  await settleChat(); await fullscreen(true)
  const denied0 = OFFLINE ? await guardLines("network-denied") : 0
  // 1. 伏笔备注 (h-40 shell, grow mode)
  const { note: ni } = await openForeshadow(), before = await ev(`W.box(W.r(${ni}))`)
  await selectText(ni, "伏笔备注的测试文字"); await card(); await clickCard("润色")
  await waitFor("!!W.panel()", "processing panel", 20000)
  await panelChecks(id, "伏笔备注", ni, before, "状态："); await shot(id, "panel")
  const fs = await panelDone(id, "伏笔备注", ni, "状态：", OFFLINE ? 20000 : 180000); await shot(id, "panel-done")
  if (OFFLINE) note(id, `离线运行只验证布局：模型请求被离线守卫拒绝，处理框状态「${(fs.p?.status ?? "").slice(0, 40)}」`)
  const discard = await ev("W.panelButton('放弃')"); if (discard) await clickAt(discard, "放弃"); await sleep(600)
  const after = await ev(`W.box(W.r(${ni}))`)
  check(id, "伏笔备注：处理框关闭后布局复原", Math.abs(after.height - before.height) <= 2 && !(await ev("!!W.panel()")), { after: after.height })
  // 2. 叙事规划视角 (PlanningWorkspace card editor)
  const pi = await openPlanning("的测试文字"), pb0 = await ev(`W.box(W.r(${pi}))`), src0 = await doc(pi)
  check(id, "叙事规划视角：编辑器高 218 px", Math.abs(pb0.height - 218) <= 2, { height: pb0.height })
  await selectText(pi, "的测试文字"); await card(); await clickCard("润色")
  await waitFor("!!W.panel()", "planning processing panel", 20000)
  await panelChecks(id, "叙事规划视角", pi, pb0, "引用与讲述设置"); await shot(id, "planning-panel")
  const pl = await panelDone(id, "叙事规划视角", pi, "引用与讲述设置", OFFLINE ? 20000 : 180000); await shot(id, "planning-panel-done")
  if (!OFFLINE && pl.p?.replace) {
    await clickPanel("替换"); const replaced = await doc(pi)
    check(id, "叙事规划视角：「替换」可点并写入编辑器", replaced !== src0, { changed: replaced !== src0 })
    if (await ev("!!W.undoBar()")) { await clickPanel("撤销"); check(id, "叙事规划视角：撤销条恢复原文", await ok(waitDoc(pi, d => d === src0, "planning undo"))) }
  } else if (!OFFLINE) check(id, "叙事规划视角：真实模型完成且可替换", false, { status: pl.p?.status ?? null })
  else { const d2 = await ev("W.panelButton('放弃')"); if (d2) await clickAt(d2, "放弃"); await sleep(600) }
  check(id, "叙事规划视角：处理框关闭后编辑器复原", Math.abs((await ev(`W.box(W.r(${pi}))`)).height - pb0.height) <= 2 && !(await ev("!!W.panel()")))
  if (OFFLINE) { await sleep(500); expectedDenials += (await guardLines("network-denied")) - denied0; C(id).deniedModelRequests = expectedDenials }
}
const guardLines = async prefix => (await readFile(guardReport, "utf8").catch(() => "")).split("\n").filter(l => l.startsWith(prefix)).length
/** Three-stage save of the world tab: 修改 → 发送, then the real model's commitStagedChanges. Stops the turn once committed. */
async function stagedCommit(ids, committed) {
  const edit = page.getByTestId("staged-edit-button").first()
  if (!(await edit.isVisible().catch(() => false))) { for (const id of ids) check(id, "三阶段保存：有暂存修改", false); return false }
  await waitChatIdle(300000)
  await freshChat(); out.simulated.includes(FRESH_NOTE) || out.simulated.push(FRESH_NOTE)
  await fullscreen(false); await edit.click(); await sleep(800); await page.getByTestId("staged-send-button").first().click()
  const end = Date.now() + 20 * 60000; let done = false, answers = 0
  while (Date.now() < end && !done) {
    done = await committed().catch(() => false); if (done) break
    const ask = page.getByTestId("ask-user-panel")
    if (await ask.isVisible().catch(() => false)) {
      const options = ask.locator('[data-testid^="ask-option-0-"]'), texts = await options.allInnerTexts()
      const at = Math.max(0, texts.findIndex(t => /强制继续|继续|确认|保存/.test(t)) )
      await options.nth(at).click().catch(() => {}); await sleep(500); await ask.getByTestId("ask-submit").click().catch(() => {}); answers++; await sleep(2000)
    }
    await sleep(3000)
  }
  if (await generating()) { await chat().getByRole("button", { name: /^停止/ }).first().click().catch(() => {}); await sleep(2500) }
  for (const id of ids) { check(id, "三阶段保存：修改 → 发送 → 真实模型落库（commitStagedChanges）", done, { answers }); note(id, "落库后停止该轮（不等待评审与自愈），避免 AI 再次改写作者内容") }
  return done
}
const FRESH_NOTE = "WE-06 生成中轮次与三阶段保存的发送在侧栏「新建对话」中进行（种子会话停在任务导航问题上，问题面板取代了输入框）"
async function onlineEdits() {
  if (want("WE-02")) await run("WE-02", we02)
  if (want("WE-20")) await run("WE-20", async id => { const r = await editSetting(id); later.setting = r.setting; later.concept = r.concept })
  const ids = ["WE-02", "WE-20"].filter(want)
  if (!ids.length) return
  await openWorld()
  await stagedCommit(ids, async () => (!later.world || await worldText() === later.world) && (!later.setting || (await settingContent(FX.settingId))?.text === later.setting) && (!later.concept || (await settingContent(FX.conceptId))?.concepts?.[0]?.explanation === later.concept))
}
async function verifyReopenOnline() {
  if (later.world) { const wi = await openWorld(); const d = await doc(wi); check("WE-02", "关闭重开后世界观介绍源码与保存前编辑器一致", d === later.world && await worldText() === later.world, { equal: d === later.world }); await shot("WE-02", "reopened") }
  if (later.setting) { const si = await openSetting(FX.settingName, "第一段设定文字"); check("WE-20", "关闭重开后文本设定源码一致（CRLF）", await src(si) === later.setting && (await settingContent(FX.settingId))?.text === later.setting) }
  if (later.concept) { const ci = await openSetting(FX.conceptName, "术语一"); check("WE-20", "关闭重开后概念解释源码一致", await doc(ci) === later.concept) }
  if (later.prose10) { const ri = await openProse(later.prose10.trim().slice(-8)); check("WE-10", "关闭重开后保存的样文一致", await doc(ri) === later.prose10); await shot("WE-10", "reopened") }
}
// ---- main ----
// A rejection from a Playwright handler must not end the run before report.json is written.
process.on("unhandledRejection", e => { out.unhandled = [...(out.unhandled ?? []), scrub(e?.stack ?? e).slice(0, 400)]; log("unhandled rejection (kept running)", String(e).split("\n")[0]) })
await rm(DIR, { recursive: true, force: true }); await mkdir(DIR, { recursive: true })
guardDir = await mkdtemp(join(tmpdir(), "shakeink-630-guard-")); guardReport = join(guardDir, "guard-report.txt")
await writeFile(join(guardDir, "offline-guard.cjs"), GUARD); await writeFile(guardReport, "")
out.simulated.push(
  "窗口焦点为模拟：BrowserWindow.prototype.isFocused 恒为 true，并开启 CDP Emulation.setFocusEmulationEnabled（无界面会话不能激活窗口，原生编辑键需要焦点；按键本身为真实 sendInputEvent）",
  "应用菜单：Menu.getApplicationMenu().getMenuItemById(id).click() —— 主进程应用菜单由 API 触发（非操作系统点击）",
  "右键菜单：真实右键后在渲染层自绘 DOM 菜单（[data-text-context-menu=\"true\"]:not([data-submenu=\"true\"])）读取菜单项快照，并按标签用真实鼠标点击目标菜单项 —— 自绘菜单项经真实鼠标点击（DOM）；旧主进程右键菜单及其 IPC 已物理删除、不参与；kind 由菜单项推断（无撤销/重做即 preview）",
  "鼠标为 Playwright CDP 鼠标事件；滚轮为 webContents.sendInputEvent mouseWheel；文字为 webContents.insertText（无输入法组合）",
)
if (OFFLINE) out.simulated.push("离线守卫（照 smoke-onboarding/smoke-byok）：主进程与工作线程拒绝 http(s)/net.fetch/TCP，渲染层 http(s) 由包装后的产品 onBeforeRequest 取消并记录")
for (const id of Object.keys(TITLES)) C(id)
for (const [id, reason] of Object.entries(MANUAL)) { C(id).reason = reason; out.notExecuted.push({ id, reason }) }
for (const id of Object.keys(TITLES)) if (!MANUAL[id] && !PASS_OF[MODE].includes(id)) C(id).reason = `属于 ${OFFLINE ? "--online" : "--offline"} 运行`
try {
  if (!(await exists(RUNTIME))) throw Error(`isolated runtime missing: ${scrub(RUNTIME)}`)
  if (!(await exists(join(APP, "dist/main/index.cjs"))) || !(await exists(join(APP, "out")))) throw Error("build missing: run `npm run build` first")
  FX = await seed(ROOT); await launch()
  out.listeningServers = await app.evaluate(() => process._getActiveHandles().filter(h => h.constructor.name === "Server" && h.listening).length)
  if (OFFLINE) {
    if (want("WE-01")) check("WE-01", "主进程无 HTTP 监听服务", out.listeningServers === 0, { listeningServers: out.listeningServers })
    await fullscreen(true)
    await run("WE-01", we01); await run("WE-11", we11)
    await run("WE-20", we20offline)
    for (const [id, fn] of [["WE-12", we12], ["WE-02", we02], ["WE-03", we03], ["WE-04", we04], ["WE-05", we05], ["WE-07", we07], ["WE-08", we08], ["WE-09", we09], ["WE-19", we19], ["WE-14", we14]]) { await fullscreen(true); await run(id, fn) }
    await revertStaged(); await quit(); await launch(); await fullscreen(true)
    await verifyReopenOffline().catch(e => { out.errors = [...(out.errors ?? []), "reopen: " + scrub(e.message).slice(0, 300)]; for (const id of ["WE-11", "WE-20"]) if (C(id).ran) check(id, "关闭重开核对", false, { error: scrub(e.message).slice(0, 200) }) })
    await run("WE-17", we17)
    await restoreClipboard(); await quit()
    await run("WE-15", we15)
  } else {
    // Observation: in a fresh session (no conversation opened) the chat has no model choice; record what the selection AI shows.
    await run("WE-10", freshSessionProbe)
    // The selection AI uses the model of the conversation shown in the chat (useSelectionAiLayer.tsx:135-144); open it.
    await fullscreen(false); await sideClick(FX.conversationTitle); await sleep(1500)
    out.simulated.push("联网运行先在对话栏打开种子会话「测试会话」（其 modelId 为默认文本模型，同真实会话创建时的记录），框选 AI 与对话都使用该会话的模型")
    await run("WE-06", we06idle); await run("WE-13", we13); await run("WE-06", we06busy)
    await run("WE-10", we10); await run("WE-12", we12)
    await onlineEdits()
    await quit(); await launch(); await fullscreen(true)
    await verifyReopenOnline().catch(e => { out.errors = [...(out.errors ?? []), "reopen: " + scrub(e.message).slice(0, 300)]; for (const id of ["WE-02", "WE-10", "WE-20"]) if (C(id).ran) check(id, "关闭重开核对", false, { error: scrub(e.message).slice(0, 200) }) })
    await restoreClipboard(); await quit()
  }
} catch (e) { out.error = scrub(e?.stack ?? e).slice(0, 3000); console.error(e); if (page) await shot("run", "error") }
finally {
  if (app) { await restoreClipboard(); await quit() }
  const lines = (await readFile(guardReport, "utf8").catch(() => "")).split("\n").filter(Boolean)
  const denied = lines.filter(l => l.startsWith("network-denied"))
  out.guard = { mode: MODE, launches: launchNo, guardLoaded: lines.filter(l => l === "guard-loaded").length, denied: denied.length, deniedBy: [...new Set(denied)], rendererHttp: lines.filter(l => l.startsWith("renderer-http")).length, rendererHttpOrigins: [...new Set(lines.filter(l => l.startsWith("renderer-http")))] }
  if (OFFLINE && C("WE-01").ran) {
    out.guard.expectedDenials = expectedDenials
    check("WE-01", "守卫报告：被取消 / 被拒的网络请求为 0（含外链图片，全程所有启动；WE-12 离线布局检查主动发起、被拒的模型请求除外）", denied.length - expectedDenials === 0, out.guard)
    check("WE-01", "守卫在每次启动的主进程与服务线程中加载", out.guard.guardLoaded >= 2 * launchNo, { guardLoaded: out.guard.guardLoaded, launches: launchNo })
    check("WE-01", "全程无页面错误", out.pageErrors.length === 0, out.pageErrors.slice(0, 5))
  }
  for (const c of Object.values(out.cases)) {
    if (c.error || c.checks.some(x => !x.pass)) c.status = "FAIL"
    else if (c.checks.length) c.status = "PASS"
    else { c.status = "NOT_EXECUTED"; c.reason ??= ONLY && !ONLY.includes(c.id) ? "未选中（--only）" : c.ran ? "未记录任何检查" : "未运行" }
  }
  out.summary = Object.fromEntries(["PASS", "FAIL", "NOT_EXECUTED"].map(s => [s, Object.values(out.cases).filter(c => c.status === s).map(c => c.id).sort()]))
  out.finishedAt = new Date().toISOString()
  await writeFile(join(DIR, "report.json"), JSON.stringify(out, null, 2) + "\n")
  await rm(guardDir, { recursive: true, force: true })
  log("done", J(out.summary))
}
