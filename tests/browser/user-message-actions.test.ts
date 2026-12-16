import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { readFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"

// 真实 ChatPanel / UserMessage / MessageEditor / DesktopCommandController / TextContextMenuHost 与真实样式；
// 仅 HTTP 响应与合成账号数据受控。无监听服务、无模型、无 Key。
const test = Object.assign((name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 180_000 }, run), { before: nodeTest.before, after: nodeTest.after })

const cssPath = resolve("src/app/globals.css")
const stylesheet = (async () => (await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css + "\n" + await readFile("src/app/desktop.css", "utf8"))()
const bundle = build({ stdin: { loader: "tsx", sourcefile: "user-message-actions-browser-fixture.tsx", resolveDir: process.cwd(), contents: `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ThemeProvider} from 'next-themes';
import {Toaster} from 'sonner';
import {ChatPanel} from './src/components/layout/ChatPanel';
import {DesktopCommandController} from './src/components/desktop/DesktopCommandController';
import {TextContextMenuHost} from './src/components/desktop/TextContextMenuHost';
import {editorToText} from './src/components/chat/composer-editor';
import {useChatStore} from './src/stores/chat';
import {useDesktopStore} from './src/stores/desktop';
import {useTabsStore} from './src/stores/tabs';
import {useCardSelection} from './src/components/chat/use-card-selection';
import {useStagedChangesStore} from './src/stores/staged-changes';
import {defaultState} from './desktop/core/settings';
globalThis.mountUserMessageActions=(options={})=>{
 sessionStorage.clear();localStorage.clear();
 const model={id:'11111111-1111-4111-8111-111111111111',name:'合成组件模型',provider:'openai',modelId:'fixture',tier:'NORMAL',contextWindow:0,free:false,thinkingEfforts:[]};
 const state=structuredClone(defaultState);state.settings.agent.textModelId=null;
 const bootstrap={...state,revision:1,platform:'win32',systemDark:options.theme==='ink',version:'fixture',draftSessionId:'fixture-session'};
 const bridgeCalls=[],unexpected=[];
 let clipboardText='';
 window.desktop=Object.freeze({
  readClipboardText:async()=>{bridgeCalls.push('readClipboardText');return clipboardText},
  writeClipboardText:async text=>{bridgeCalls.push(['writeClipboardText',text]);clipboardText=text},
  command:async id=>{bridgeCalls.push(['command',id])},
  novelImport:async action=>{bridgeCalls.push(['novelImport',action.type]);return {view:null}},
 });
 useDesktopStore.setState({bootstrap,saving:0,error:null});useTabsStore.setState({tabs:[],activeTabId:null});useCardSelection.setState({selection:null});
 useStagedChangesStore.setState({batches:{},chips:[]});
 useChatStore.setState({accountId:null,recoveryStatus:'restoring',recoveryNotice:null,storageNotice:null,conversationId:null,requestedConversationId:null,
  newConversationRequested:false,newConversationPayload:null,draft:'',draftNovelId:null,pendingNovelTitle:null,pendingNovelPosition:null,novelCreationRequestId:null,
  creatingNovel:false,isGenerating:false,suspendedExecution:false,pendingQuestion:null,pendingPlan:null,pendingRequest:null,queuedMessages:[],queuePaused:false,
  modelChoice:{modelId:null,effort:null},modelChoiceExplicit:false,mode:'standard',modeExplicit:false});
 const calls=[],loads=new Map();
 let models=options.models===false?[]:[model];
 let chatConfig={mode:'ok'};
 let chatGate=null;
 let novelGate=null;
 let loadGate=null;
 let withdrawConfig={status:200,removed:undefined,turnState:undefined,error:'',code:'',autoTruncate:true,gate:null};
 let turnStatus='succeeded';
 let sopPlan={active:null,recent:[]};
 let sopPlanRequests=0;
 const acceptedTurns=new Map();
 let acceptedSeq=0;
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:0},mutations:{retry:false}}});
 const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
 const detail=(id,extra={})=>({conversation:{id,novelId:null,modelId:null,title:'合成会话'},messages:[],...extra});
 const nowIso=()=>new Date().toISOString();
 window.fetch=async(input,init={})=>{
  const path=String(input),method=init.method||'GET';
  let body=null;try{body=init.body?JSON.parse(init.body):null}catch{body=init.body}
  calls.push({path,method,body});
  if(path==='/api/models'&&method==='GET')return json({models,defaultModelId:null});
  if(path==='/api/novels'&&method==='GET')return json({novels:[],unavailableWorks:[]});
  if(path==='/api/novels'&&method==='POST'){if(novelGate)await novelGate.promise;return json({novel:{id:'fixture-created-work',title:body&&body.title||'合成作品'}},201);}
  if(path==='/api/chat/conversations'&&method==='GET')return json({conversations:[]});
  if(path.startsWith('/api/templates/wizard')&&method==='GET')return json({templates:[],revision:1});
  if(path==='/api/chat'&&method==='POST'){
   if(chatGate)await chatGate.promise;
   if(chatConfig.mode==='network')throw new Error('合成网络故障');
   if(chatConfig.mode==='http')return json(chatConfig.body||{error:'未选择模型',code:'MODEL_NOT_SELECTED'},chatConfig.status||400);
   const seq=++acceptedSeq;
   const conversationId=useChatStore.getState().conversationId||'fixture-new-conversation';
   const turnId='turn-accepted-'+seq,attemptId='attempt-accepted-'+seq,userId='user-accepted-'+seq,assistantId='assistant-accepted-'+seq;
   const message=body&&typeof body.message==='string'?body.message:'';const now=nowIso();
   const attempt={id:attemptId,assistantMessageId:assistantId,status:'succeeded',createdAt:now,endedAt:now,errorCode:null,errorMessage:null,hasWriteEffects:false,lastEventAt:now,lastProgressAt:now,stage:'done',tools:[]};
   const messages=[
    {id:userId,role:'USER',content:message,createdAt:now,turnId,attemptId:null,attempt:null,interaction:null,stagedBatches:null,toolCalls:null,parts:null},
    {id:assistantId,role:'ASSISTANT',content:'受控组件响应',createdAt:now,turnId,attemptId:attemptId,attempt:attempt,interaction:null,stagedBatches:null,toolCalls:null,parts:null},
   ];
   acceptedTurns.set(turnId,{turn:{id:turnId,conversationId:conversationId,latestAttemptId:attemptId,status:turnStatus,interaction:null,defaultsSnapshot:null},attempts:[attempt],messages:messages,estimateMs:null,recovery:{latest:true,canRetry:false,canResume:false,hasEffects:false,unknownExternal:false}});
   const events=[
    {type:'start',messageId:assistantId,turnId:turnId},
    {type:'text-start',id:'text-1'},
    {type:'text-delta',id:'text-1',delta:'受控组件响应'},
    {type:'text-end',id:'text-1'},
    {type:'finish',finishReason:'stop'},
   ];
   return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\\n\\n').join(''),{headers:{'content-type':'text/event-stream','X-Conversation-Id':conversationId,'X-Turn-Id':turnId,'X-Attempt-Id':attemptId,'X-User-Message-Id':userId,'X-Assistant-Message-Id':assistantId}});
  }
  const parts=path.split('/');
  if(parts.length===6&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='conversations'&&parts[5]==='withdraw'&&method==='POST'){
   const id=parts[4],cfg={...withdrawConfig};
   if(cfg.gate)await cfg.gate.promise;
   if(cfg.status&&cfg.status!==200)return json({error:cfg.error||'撤回失败',...(cfg.code?{code:cfg.code}:{})},cfg.status);
   let computedRemoved=0;
   if(cfg.autoTruncate!==false){
    const current=loads.get(id);
    if(current&&current.body&&current.body.messages&&body&&body.messageId){
     const idx=current.body.messages.findIndex(m=>m.id===body.messageId);
     if(idx>=0){computedRemoved=current.body.messages.length-idx;loads.set(id,{...current,body:{...current.body,messages:current.body.messages.slice(0,idx)}})}
    }
   }
   const removed=typeof cfg.removed==='number'?cfg.removed:computedRemoved;
   const turnState=cfg.turnState==='keep'?{turn:{id:'turn-noop-'+Date.now(),conversationId:id,latestAttemptId:'attempt-noop',status:'succeeded',interaction:null},attempts:[],messages:[],estimateMs:null,recovery:{latest:false,canRetry:false,canResume:false,hasEffects:false,unknownExternal:false}}:(cfg.turnState||null);
   return json({removed:removed,turnState:turnState});
  }
  if(parts.length===5&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='conversations'&&method==='GET'){
   if(loadGate)await loadGate.promise;
   const id=parts[4],value=loads.get(id);
   if(value&&value.reject)throw new Error(value.reject);
   return json(value&&value.body?value.body:detail(id),value&&value.status?value.status:200);
  }
  if(parts.length===5&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='conversations'&&method==='PATCH')return json({conversation:{id:parts[4],...(body||{})}});
  if(parts.length===6&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='conversations'&&parts[5]==='title'&&method==='POST')return json({changed:false,reason:'not-default'});
  if(parts.length===6&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='conversations'&&parts[5]==='sop-plan'){sopPlanRequests++;return json(sopPlan)}
  if(parts.length===6&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='turns'&&parts[5]==='interaction'&&method==='POST')return json({turn:{id:parts[4],conversationId:useChatStore.getState().conversationId,latestAttemptId:'fixture-attempt',status:'succeeded',interaction:null},attempts:[],messages:[],estimateMs:null,recovery:{latest:false,canRetry:false,canResume:false,hasEffects:false,unknownExternal:false}});
  if(parts.length===6&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='turns'&&parts[5]==='cancel'&&method==='POST')return json({turn:{id:parts[4],conversationId:useChatStore.getState().conversationId,latestAttemptId:'fixture-attempt',status:'interrupted',interaction:null},attempts:[],messages:[],estimateMs:null,recovery:{latest:true,canRetry:false,canResume:false,hasEffects:false,unknownExternal:false}});
  if(parts.length===5&&parts[1]==='api'&&parts[2]==='chat'&&parts[3]==='turns'&&method==='GET'){
   const saved=acceptedTurns.get(parts[4]);
   if(saved)return json(saved);
   return json({turn:{id:parts[4],conversationId:useChatStore.getState().conversationId,latestAttemptId:'fixture-attempt',status:turnStatus,interaction:null},attempts:[],messages:[],estimateMs:null,recovery:{latest:true,canRetry:false,canResume:false,hasEffects:false,unknownExternal:false}});
  }
  if(parts.length>=4&&parts[1]==='api'&&parts[2]==='novels'&&method==='GET'){
   const id=parts[3],part=parts.slice(4).join('/');
   if(!part)return json({novel:{id:id,title:'合成关联作品',characters:[{id:'fixture-char-mention',name:'合成角色',roleType:'SUPPORTING',avatarUrl:null}],settings:[],volumes:[]}});
   if(part==='story-workflow')return json({workflow:null});
   if(part==='scenes/factions')return json({factions:[]});
   if(part==='attributes')return json({definitions:[]});
   if(part==='scenes')return json({scenes:[]});
   if(part==='worlds'||part==='characters'||part==='items'||part==='settings')return json({[part]:[]});
   if(part.startsWith('chapters/')){
    const seg=part.split('/');
    if(seg.length===4&&seg[2]==='candidates')return json({candidate:{id:seg[3],chapterId:seg[1],status:'ready',content:'合成候选正文',contentHash:'a'.repeat(64),baseVersion:1,wordCount:6,checks:[]}});
    if(seg.length===2)return json({chapter:{id:seg[1],title:'合成章',index:1,content:'合成正文',wordCount:4,status:'DRAFT',version:1}});
   }
  }
  unexpected.push({path,method});return json({error:'未声明的夹具接口'},404);
 };
 const root=createRoot(document.getElementById('app'));
 function App(){return <ThemeProvider attribute='class' themes={['paper','ink']} enableSystem={false} forcedTheme={options.theme||'paper'}><QueryClientProvider client={client}><TextContextMenuHost/><DesktopCommandController/><div id='fixture-panel' style={{width:1000,height:900,position:'relative'}}><ChatPanel userId='fixture-author'/></div><Toaster/></QueryClientProvider></ThemeProvider>}
 document.documentElement.classList.toggle('ink',options.theme==='ink');document.documentElement.classList.toggle('paper',options.theme!=='ink');
 flushSync(()=>root.render(<App/>));
 return {calls,unexpected,bridgeCalls,client,
  response:(id,body,status=200)=>loads.set(id,{status,body}),
  request:id=>useChatStore.getState().requestConversation(id),
  state:()=>{const s=useChatStore.getState();return {conversationId:s.conversationId,draftId:s.draftId,draft:s.draft,requestedConversationId:s.requestedConversationId,newConversationRequested:s.newConversationRequested,recoveryStatus:s.recoveryStatus,isGenerating:s.isGenerating,modelChoice:s.modelChoice,pendingQuestion:s.pendingQuestion,pendingPlan:s.pendingPlan,suspendedExecution:s.suspendedExecution,pendingRequest:s.pendingRequest,queuedMessages:s.queuedMessages,selection:useCardSelection.getState().selection}},
  patch:value=>flushSync(()=>useChatStore.setState(value)),
  cardSelection:value=>flushSync(()=>useCardSelection.setState({selection:value})),
  staged:()=>{const s=useStagedChangesStore.getState();return {chips:s.chips.map(c=>c.batchKey),batches:Object.keys(s.batches)}},
  composerText:()=>{const el=document.querySelector('[data-testid="composer-editor"]');return el?editorToText(el):null},
  messageEditorText:()=>{const el=document.querySelector('[data-message-editor]');return el?editorToText(el):null},
  setModels:available=>{models=available?[model]:[];flushSync(()=>client.setQueryData(['chat-models'],{models,defaultModelId:null}))},
  setWithdraw:cfg=>{withdrawConfig={...withdrawConfig,...cfg}},
  resetWithdraw:()=>{withdrawConfig={status:200,removed:undefined,turnState:undefined,error:'',code:'',autoTruncate:true,gate:null}},
  deferWithdraw:()=>{let release;const promise=new Promise(r=>release=r);withdrawConfig.gate={promise,release}},
  releaseWithdraw:()=>{const g=withdrawConfig.gate;withdrawConfig.gate=null;if(g)g.release()},
  setChat:cfg=>{chatConfig={...chatConfig,...cfg}},
  deferChat:()=>{let release;const promise=new Promise(r=>release=r);chatGate={promise,release}},
  releaseChat:()=>{const g=chatGate;chatGate=null;if(g)g.release()},
  deferNovelCreate:()=>{let release;const promise=new Promise(r=>release=r);novelGate={promise,release}},
  releaseNovelCreate:()=>{const g=novelGate;novelGate=null;if(g)g.release()},
  deferLoad:()=>{let release;const promise=new Promise(r=>release=r);loadGate={promise,release}},
  releaseLoad:()=>{const g=loadGate;loadGate=null;if(g)g.release()},
  setTurnStatus:status=>{turnStatus=status},
  setSopPlan:value=>{sopPlan=value},
  sopPlanRequests:()=>sopPlanRequests,
  unmount:()=>{root.unmount();client.clear()},
 };
};` }, bundle: true, platform: "browser", format: "esm", outfile: "user-message-actions-fixture.js", external: ["/brand/*"], loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" }, define: { "process.env.NODE_ENV": '"development"', "process.env": '"{}"' }, minify: true, write: false, tsconfig: "tsconfig.json" }).then(result => ({ script: result.outputFiles!.find(file => file.path.endsWith(".js"))!.text, css: result.outputFiles!.find(file => file.path.endsWith(".css"))?.text ?? "" }))

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, timeout: 60_000 }) })
test.after(async () => { await browser?.close() })
async function frames(page: Page) { await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))) }

const MODEL_ID = "11111111-1111-4111-8111-111111111111"
const SUCCESS_INK = "rgb(124, 176, 131)"
const MUTED_INK = "rgb(154, 145, 138)"

const dayAt = (daysBack: number, h: number, m: number) => { const d = new Date(); d.setDate(d.getDate() - daysBack); d.setHours(h, m, 0, 0); return d }
const today = (h = 9, m = 5) => dayAt(0, h, m)
const yesterday = (h = 8, m = 7) => dayAt(1, h, m)
const earlier = (h = 7, m = 3) => dayAt(4, h, m)
const iso = (d: Date) => d.toISOString()
const attemptOf = (id: string, messageId: string, extra: Record<string, unknown> = {}) => { const now = new Date().toISOString(); return { id, assistantMessageId: messageId, status: "succeeded", createdAt: now, endedAt: now, errorCode: null, errorMessage: null, hasWriteEffects: false, lastEventAt: now, lastProgressAt: now, stage: "done", ...extra } }
const user = (id: string, content: string, extra: Record<string, unknown> = {}) => ({ id, role: "USER", content, createdAt: iso(today()), turnId: "turn-" + id, attemptId: null, attempt: null, interaction: null, stagedBatches: null, toolCalls: null, parts: null, ...extra })
const assistant = (id: string, content: string, extra: Record<string, unknown> = {}) => ({ id, role: "ASSISTANT", content, createdAt: iso(today()), turnId: "turn-" + id, attemptId: null, attempt: null, interaction: null, stagedBatches: null, toolCalls: [], parts: null, ...extra })
const conv = (id: string, messages: unknown[], extra: Record<string, unknown> = {}) => ({ conversation: { id, novelId: extra.novelId ?? null, modelId: extra.modelId ?? null, thinkingEffort: null, title: "合成会话" }, messages, ...(extra.turnState !== undefined ? { turnState: extra.turnState } : {}) })
const stagedBatch = (key = "batch-1") => ({ batchKey: key, novelId: "fixture-novel", label: "合成作品", changes: [{ targetKind: "CHARACTER", targetId: "fixture-char-1", targetLabel: "合成角色", novelId: "fixture-novel", op: "modify", request: { url: "/api/novels/fixture-novel/characters/fixture-char-1", method: "PATCH", body: { name: "合成角色改" } }, items: [{ key: "CHARACTER:fixture-char-1:name", field: "name", fieldLabel: "名称", summary: "合成角色改" }, { key: "CHARACTER:fixture-char-1:bio", field: "bio", fieldLabel: "简介", summary: "合成简介改" }], updatedAt: 1700000000000 }] })
const STAGED_CONTENT = "【修改】「合成作品」2 处\n合成用户输入"

async function scenario(run: (page: Page) => Promise<void>, options: { theme?: "ink" | "paper" } = {}) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ["clipboard-read", "clipboard-write"] })
  const page = await context.newPage()
  const errors: string[] = []
  page.setDefaultTimeout(20_000)
  page.on("pageerror", error => errors.push(error.message))
  try {
    await page.route("**/*", async route => {
      const url = new URL(route.request().url())
      if (route.request().isNavigationRequest()) { await route.fulfill({ contentType: "text/html", body: "<div id='app'></div>" }); return }
      const asset = resolve("public", "." + decodeURIComponent(url.pathname)), root = resolve("public")
      if (asset.startsWith(root + sep)) {
        try { const body = await readFile(asset); await route.fulfill({ body, contentType: asset.endsWith(".png") ? "image/png" : asset.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream" }); return } catch { /* 缺失资源保持失败请求 */ }
      }
      await route.abort()
    })
    await page.goto("http://127.0.0.1:1/user-message-actions-component")
    const compiled = await bundle
    await page.addStyleTag({ content: await stylesheet })
    if (compiled.css) await page.addStyleTag({ content: compiled.css })
    await page.addScriptTag({ content: compiled.script, type: "module" })
    await page.waitForFunction(() => typeof (window as any).mountUserMessageActions === "function")
    await page.evaluate(theme => { (window as any).f = (window as any).mountUserMessageActions({ theme }) }, options.theme || "ink")
    await page.waitForFunction(() => (window as any).f.state().recoveryStatus === "ready")
    await run(page)
    assert.deepEqual(await page.evaluate(() => (window as any).f.unexpected), [], "只允许使用已声明的本地夹具接口")
    assert.deepEqual(errors, [], "完整生产组件不得抛错")
  } finally {
    await page.evaluate(() => (window as any).f?.unmount()).catch(() => {})
    await context.close()
  }
}

async function openConv(page: Page, id: string, body: unknown) {
  await page.evaluate(([id, body]) => { const f = (window as any).f; f.response(id, body); f.request(id) }, [id, body] as const)
  await page.waitForFunction(id => { const s = (window as any).f.state(); return s.conversationId === id && s.requestedConversationId === null && s.recoveryStatus === "ready" }, id)
  await frames(page)
}
async function reloadConv(page: Page, id: string) {
  await page.evaluate(id => { (window as any).f.request(id) }, id)
  await frames(page)
  await page.waitForFunction(id => { const s = (window as any).f.state(); return s.conversationId === id && s.requestedConversationId === null && s.recoveryStatus === "ready" }, id)
  await frames(page)
}
const msg = (page: Page, id: string) => page.locator(`[data-mid="${id}"]`)
const actionBtn = (page: Page, id: string, action: string) => page.locator(`[data-mid="${id}"] [data-action="${action}"]`)
const editor = (page: Page) => page.locator("[data-message-editor]")
const composer = (page: Page) => page.getByTestId("composer-editor")
const withdrawCalls = (page: Page) => page.evaluate(() => (window as any).f.calls.filter((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
const chatCalls = (page: Page) => page.evaluate(() => (window as any).f.calls.filter((c: any) => c.method === "POST" && c.path === "/api/chat"))
const getCalls = (page: Page, path: string) => page.evaluate((path: string) => (window as any).f.calls.filter((c: any) => c.method === "GET" && c.path === path), path)
const toastTexts = (page: Page) => page.locator("[data-sonner-toast]").allInnerTexts()
async function hoverVisible(page: Page, id: string) {
  await msg(page, id).hover()
  await page.waitForFunction(id => { const el = document.querySelector(`[data-mid="${id}"] [data-message-actions]`) as HTMLElement | null; return !!el && getComputedStyle(el).opacity === "1" && getComputedStyle(el).pointerEvents !== "none" }, id)
}
async function setDraft(page: Page, value: string) {
  await page.evaluate(v => { (window as any).f.patch({ draft: v }) }, value)
  await frames(page)
}
async function startEdit(page: Page, id: string) {
  await hoverVisible(page, id)
  await actionBtn(page, id, "edit").click()
  await editor(page).waitFor()
  await frames(page)
}
async function setEditorText(page: Page, value: string) {
  await page.evaluate(v => { const el = document.querySelector("[data-message-editor]") as HTMLElement; el.focus(); el.textContent = v; el.dispatchEvent(new InputEvent("input", { bubbles: true })) }, value)
  await frames(page)
}
const editSend = (page: Page) => page.locator('[data-editor-action="send"]')
const editCancel = (page: Page) => page.locator('[data-editor-action="cancel"]')
const editorValue = (page: Page) => page.evaluate(() => (window as any).f.messageEditorText() as string | null)
const mainEditorValue = (page: Page) => page.evaluate(() => (window as any).f.composerText() as string | null)
async function pasteDraft(page: Page, value: string) {
  await setDraft(page, value)
  await page.waitForFunction(v => (window as any).f.composerText() === v, value)
}

const B01_BASE = conv("actions-a", [user("m-user", "合成短消息"), assistant("m-assistant", "合成助手回复")])

test("WD-B01/B02 操作行默认隐藏、悬停与聚焦显示、贴右对齐且不撑宽气泡（玄墨气泡样式）", () => scenario(async page => {
  await openConv(page, "actions-a", B01_BASE)
  const row = page.locator('[data-mid="m-user"] [data-message-actions]')
  await row.waitFor()
  const initial = await row.evaluate(el => { const s = getComputedStyle(el); return { opacity: s.opacity, pointerEvents: s.pointerEvents } })
  assert.equal(initial.opacity, "0")
  assert.equal(initial.pointerEvents, "none")
  const bubble = page.locator('[data-mid="m-user"] .chat-user-bubble')
  const before = await bubble.boundingBox()
  assert.ok(before)
  await hoverVisible(page, "m-user")
  const after = await bubble.boundingBox()
  const rowBox = await row.boundingBox()
  assert.ok(after && rowBox)
  assert.ok(Math.abs(after.width - before.width) <= 0.5, "操作行不得撑宽短气泡")
  assert.ok(Math.abs(rowBox.x + rowBox.width - (after.x + after.width)) <= 1.5, "操作行右缘应贴气泡右缘")
  await page.mouse.move(4, 4)
  await page.waitForFunction(() => { const el = document.querySelector('[data-mid="m-user"] [data-message-actions]') as HTMLElement; return getComputedStyle(el).opacity === "0" && getComputedStyle(el).pointerEvents === "none" })
  await actionBtn(page, "m-user", "withdraw").evaluate(el => (el as HTMLElement).focus())
  await page.waitForFunction(() => { const el = document.querySelector('[data-mid="m-user"] [data-message-actions]') as HTMLElement; return getComputedStyle(el).opacity === "1" && getComputedStyle(el).pointerEvents === "auto" })
  const style = await bubble.evaluate(el => { const s = getComputedStyle(el); return { bg: s.backgroundColor, radius: s.borderRadius, pt: s.paddingTop, pr: s.paddingRight, pb: s.paddingBottom, pl: s.paddingLeft, font: s.fontSize, line: parseFloat(s.lineHeight), border: s.borderTopColor, borderWidth: s.borderTopWidth } })
  assert.equal(style.bg, "rgb(34, 30, 27)")
  assert.equal(style.radius, "16px")
  assert.deepEqual([style.pt, style.pr, style.pb, style.pl], ["10px", "14px", "10px", "14px"])
  assert.equal(style.font, "13.5px")
  assert.ok(Math.abs(style.line - 13.5 * 1.7) <= 0.5, "行高应为 1.7 倍字号")
  assert.ok(style.border === "rgba(0, 0, 0, 0)" || style.border === "transparent" || style.borderWidth === "0px", "玄墨气泡无描边")
}))

test("WD-B01 宣纸主题气泡保持 --chat-surface 与细边", () => scenario(async page => {
  await openConv(page, "actions-a", B01_BASE)
  const style = await page.locator('[data-mid="m-user"] .chat-user-bubble').evaluate(el => { const s = getComputedStyle(el); return { bg: s.backgroundColor, border: s.borderTopColor, width: s.borderTopWidth } })
  assert.equal(style.bg, "rgb(249, 244, 228)")
  assert.equal(style.width, "1px")
  assert.ok(style.border !== "rgba(0, 0, 0, 0)" && style.border !== "transparent")
}, { theme: "paper" }))

test("WD-B03/B06 按钮顺序、编辑仅最后一条用户消息、旧复制钮移除、助手复制钮保留", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "第一条用户消息"), assistant("a1", "第一条助手回复"), user("u2", "第二条用户消息"), assistant("a2", "第二条助手回复")])
  await openConv(page, "actions-a", body)
  assert.deepEqual(await page.locator('[data-mid="u1"] [data-action]').evaluateAll(els => els.map(el => el.getAttribute("data-action"))), ["withdraw", "copy"])
  assert.deepEqual(await page.locator('[data-mid="u2"] [data-action]').evaluateAll(els => els.map(el => el.getAttribute("data-action"))), ["withdraw", "edit", "copy"])
  assert.equal(await page.locator('[data-mid="u1"] [data-message-time]').count(), 1)
  const timeLeft = await page.locator('[data-mid="u1"] [data-message-time]').boundingBox()
  const actsLeft = await page.locator('[data-mid="u1"] [data-message-actions] > :last-child').boundingBox()
  assert.ok(timeLeft && actsLeft && timeLeft.x < actsLeft.x, "时间应在操作按钮之前")
  assert.equal(await page.locator('[data-mid="u1"]').evaluate(el => el.querySelectorAll(":scope > button").length), 0, "气泡上方不再有旧复制钮")
  assert.equal(await page.locator('[data-mid="u1"] button[title="复制消息"]').evaluate(el => !!el.closest("[data-message-actions]")), true)
  assert.equal(await page.locator('[data-mid="a1"] button[title="复制回复"]').count(), 1)
  assert.equal(await page.locator('[data-mid="a1"] [data-message-actions]').count(), 0)
}))

test("WD-B04 时间显示：当天 HH:mm、昨天、跨天日期与完整本地时间 title", () => scenario(async page => {
  const tToday = today(9, 5), tYest = yesterday(8, 7), tOld = earlier(7, 3)
  const body = conv("actions-a", [user("u-today", "今天消息", { createdAt: iso(tToday), turnId: "t1" }), user("u-yest", "昨天消息", { createdAt: iso(tYest), turnId: "t2" }), user("u-old", "跨天消息", { createdAt: iso(tOld), turnId: "t3" })])
  await openConv(page, "actions-a", body)
  const title = (d: Date) => `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
  const read = async (id: string) => page.locator(`[data-mid="${id}"] [data-message-time]`).evaluate(el => ({ text: (el.textContent ?? "").trim(), title: el.getAttribute("title") }))
  assert.deepEqual(await read("u-today"), { text: "09:05", title: title(tToday) })
  assert.deepEqual(await read("u-yest"), { text: "昨天 08:07", title: title(tYest) })
  assert.deepEqual(await read("u-old"), { text: `${tOld.getMonth() + 1}月${tOld.getDate()}日 07:03`, title: title(tOld) })
}))

test("WD-B05 复制反馈：对勾不变绿、1.2s 恢复且反馈期间整行保持可见", () => scenario(async page => {
  await openConv(page, "actions-a", conv("actions-a", [user("u1", "合成复制内容")]))
  await hoverVisible(page, "u1")
  const copy = actionBtn(page, "u1", "copy")
  const beforeColor = await copy.locator("svg").evaluate(el => getComputedStyle(el).color)
  await copy.click()
  await page.waitForFunction(() => document.querySelector('[data-mid="u1"] [data-action="copy"]')?.getAttribute("data-copied") === "true")
  await page.mouse.move(4, 4)
  await frames(page)
  const copied = await copy.locator("svg").evaluate(el => ({ color: getComputedStyle(el).color, cls: el.getAttribute("class") ?? "", parentCls: el.closest("button")?.className ?? "" }))
  assert.notEqual(copied.color, SUCCESS_INK)
  assert.equal(copied.cls.includes("text-success"), false)
  assert.equal(copied.parentCls.includes("text-success"), false)
  assert.equal(copied.color, beforeColor, "对勾保持复制图标原颜色")
  const pinned = await page.locator('[data-mid="u1"] [data-message-actions]').evaluate(el => ({ opacity: getComputedStyle(el).opacity, pointer: getComputedStyle(el).pointerEvents }))
  assert.equal(pinned.opacity, "1")
  assert.equal(pinned.pointer, "auto")
  const afterColor = await copy.locator("svg").evaluate(el => getComputedStyle(el).color)
  assert.equal(afterColor, MUTED_INK)
  await page.waitForFunction(() => document.querySelector('[data-mid="u1"] [data-action="copy"]')?.getAttribute("data-copied") === "false", undefined, { timeout: 4000 })
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-mid="u1"] [data-message-actions]') as HTMLElement).opacity === "0")
}))

test("WD-B05/B24 共享复制钮成功态保持绿色（助手回复与错误详情），用户操作行保持原图标颜色", () => scenario(async page => {
  const errorAttempt = attemptOf("attempt-err", "a2", { status: "failed", errorMessage: "合成错误详情", errorCode: "INTERNAL_ERROR" })
  const body = conv("actions-a", [
    user("u1", "合成用户消息"),
    assistant("a1", "合成助手回复"),
    assistant("a2", "合成失败回复", { attempt: errorAttempt, attemptId: "attempt-err" }),
  ], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  const assistantCopy = page.locator('[data-mid="a1"] button[title="复制回复"]')
  await assistantCopy.waitFor()
  await assistantCopy.click()
  await page.waitForFunction(() => { const btn = document.querySelector('[data-mid="a1"] button[title="复制回复"]'); return !!btn && btn.querySelector("svg.lucide-check") !== null }, undefined, { timeout: 5000 })
  const bridgeWrites = async () => page.evaluate(() => (window as any).f.bridgeCalls.filter((c: any) => Array.isArray(c) && c[0] === "writeClipboardText").map((c: any) => c[1]))
  const assistantColor = await assistantCopy.locator("svg").evaluate(el => ({ color: getComputedStyle(el).color, cls: el.getAttribute("class") ?? "" }))
  assert.equal(assistantColor.color, SUCCESS_INK, "助手复制成功态保持 text-success 绿色")
  assert.ok(assistantColor.cls.includes("text-success"))
  const assistantWrites = await bridgeWrites()
  assert.equal(assistantWrites.length, 1, "助手复制应调用一次桌面桥")
  assert.equal(assistantWrites[0], "合成助手回复", "助手复制应优先走桌面桥并写入回复原文")
  const errorCopy = page.locator('button[title="复制错误详情"]')
  await errorCopy.waitFor()
  await errorCopy.click()
  await page.waitForFunction(() => { const btn = document.querySelector('button[title="复制错误详情"]'); return !!btn && btn.querySelector("svg.lucide-check") !== null }, undefined, { timeout: 5000 })
  const errorColor = await errorCopy.locator("svg").evaluate(el => ({ color: getComputedStyle(el).color, cls: el.getAttribute("class") ?? "" }))
  assert.equal(errorColor.color, SUCCESS_INK, "错误详情复制成功态保持 text-success 绿色")
  assert.ok(errorColor.cls.includes("text-success"))
  const afterErrorWrites = await bridgeWrites()
  assert.equal(afterErrorWrites.length, 2, "错误详情复制也应调用桌面桥")
  assert.equal(afterErrorWrites[1], "合成错误详情", "错误详情复制应优先走桌面桥并写入错误原文")
  await hoverVisible(page, "u1")
  const userCopy = actionBtn(page, "u1", "copy")
  await userCopy.click()
  await page.waitForFunction(() => document.querySelector('[data-mid="u1"] [data-action="copy"]')?.getAttribute("data-copied") === "true")
  const userColor = await userCopy.locator("svg").evaluate(el => ({ color: getComputedStyle(el).color, cls: el.getAttribute("class") ?? "" }))
  assert.notEqual(userColor.color, SUCCESS_INK)
  assert.equal(userColor.cls.includes("text-success"), false)
  const afterUserWrites = await bridgeWrites()
  assert.equal(afterUserWrites.length, 3, "用户消息复制也应调用桌面桥")
  assert.equal(afterUserWrites[2], "合成用户消息", "用户消息复制应写入 displayContent 原文")
}))

test("WD-B07 撤回成功：移除该消息及其后消息、空草稿直接回填/非空按 D6 追加、光标置末尾", async () => {
  const body = conv("actions-a", [user("u1", "第一条用户输入"), assistant("a1", "第一条助手回复"), user("u2", "第二条用户输入"), assistant("a2", "第二条助手回复")])
  await scenario(async page => {
    await openConv(page, "actions-a", body)
    await page.evaluate(() => { (window as any).f.setWithdraw({ removed: 2 }) })
    await hoverVisible(page, "u2")
    await actionBtn(page, "u2", "withdraw").click()
    await page.waitForFunction(() => !document.querySelector('[data-mid="u2"]') && !document.querySelector('[data-mid="a2"]'))
    assert.equal(await msg(page, "u1").count(), 1)
    assert.equal(await msg(page, "a1").count(), 1)
    await page.waitForFunction(() => (window as any).f.state().draft === "第二条用户输入")
    await frames(page)
    assert.equal(await page.evaluate(() => (window as any).f.composerText()), "第二条用户输入")
    const calls = await withdrawCalls(page)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].body, { messageId: "u2", mode: "withdraw" })
    await page.waitForFunction(() => document.activeElement === document.querySelector('[data-testid="composer-editor"]'))
    const atEnd = await page.evaluate(() => { const el = document.querySelector('[data-testid="composer-editor"]') as HTMLElement; const sel = document.getSelection(); if (!sel || sel.rangeCount !== 1 || !sel.isCollapsed) return false; const end = document.createRange(); end.selectNodeContents(el); end.collapse(false); return sel.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START, end) === 0 })
    assert.equal(atEnd, true, "光标应位于草稿末尾")
  })
  await scenario(async page => {
    await openConv(page, "actions-a", body)
    await page.evaluate(() => { (window as any).f.setWithdraw({ removed: 2 }) })
    await setDraft(page, "已有草稿")
    await hoverVisible(page, "u2")
    await actionBtn(page, "u2", "withdraw").click()
    await page.waitForFunction(() => (window as any).f.state().draft === "已有草稿\n第二条用户输入")
    await frames(page)
    assert.equal(await page.evaluate(() => (window as any).f.composerText()), "已有草稿\n第二条用户输入")
  })
})

test("WD-B08 撤回反馈与 D1 提示：N 取响应 removed，写副作用文案二选一", async () => {
  const noEffects = conv("actions-a", [user("u1", "第一条用户输入"), assistant("a1", "第一条助手回复"), user("u2", "第二条用户输入"), assistant("a2", "第二条助手回复")])
  const withEffects = conv("actions-a", [user("u1", "第一条用户输入"), assistant("a1", "第一条助手回复"), user("u2", "第二条用户输入"), assistant("a2", "第二条助手回复", { attempt: attemptOf("attempt-a2", "a2", { hasWriteEffects: true }), attemptId: "attempt-a2" })])
  await scenario(async page => {
    await openConv(page, "actions-a", noEffects)
    await page.evaluate(() => { (window as any).f.setWithdraw({ removed: 2 }) })
    await hoverVisible(page, "u2")
    await actionBtn(page, "u2", "withdraw").click()
    await page.waitForFunction(() => (window as any).f.state().draft === "第二条用户输入")
    await frames(page)
    const texts = await toastTexts(page)
    assert.deepEqual(texts, ["已撤回 2 条消息"])
  })
  await scenario(async page => {
    await openConv(page, "actions-a", withEffects)
    await page.evaluate(() => { (window as any).f.setWithdraw({ removed: 2 }) })
    await hoverVisible(page, "u2")
    await actionBtn(page, "u2", "withdraw").click()
    await page.waitForFunction(() => (window as any).f.state().draft === "第二条用户输入")
    await frames(page)
    assert.deepEqual(await toastTexts(page), ["已撤回 2 条消息；已写入的正文修改保留"])
  })
  await scenario(async page => {
    await openConv(page, "actions-a", noEffects)
    await page.evaluate(() => { (window as any).f.setWithdraw({ removed: 5 }) })
    await hoverVisible(page, "u2")
    await actionBtn(page, "u2", "withdraw").click()
    await page.waitForFunction(() => (window as any).f.state().draft === "第二条用户输入")
    await frames(page)
    assert.deepEqual(await toastTexts(page), ["已撤回 5 条消息"], "N 必须取响应中的 removed")
  })
})

test("WD-B09 忙状态禁用（7 项参数化）：disabled/aria-disabled/说明性 aria-label 且不发送撤回请求", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "第一条用户输入"), assistant("a1", "第一条助手回复"), user("u2", "第二条用户输入")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  const checkDisabled = async (id: string, needle: RegExp) => {
    await page.waitForFunction(([id]) => { const w = document.querySelector(`[data-mid="${id}"] [data-action="withdraw"]`) as HTMLButtonElement | null; const e = document.querySelector(`[data-mid="${id}"] [data-action="edit"]`) as HTMLButtonElement | null; return !!w && !!e && w.disabled && e.disabled }, [id])
    const info = await page.evaluate(id => { const w = document.querySelector(`[data-mid="${id}"] [data-action="withdraw"]`) as HTMLButtonElement; const e = document.querySelector(`[data-mid="${id}"] [data-action="edit"]`) as HTMLButtonElement; const withdraw = { disabled: w.disabled, ariaDisabled: w.getAttribute("aria-disabled"), label: w.getAttribute("aria-label") ?? "", title: w.getAttribute("title") ?? "" }; const edit = { disabled: e.disabled, ariaDisabled: e.getAttribute("aria-disabled"), label: e.getAttribute("aria-label") ?? "", title: e.getAttribute("title") ?? "" }; return { withdraw, edit } }, id)
    for (const item of [info.withdraw, info.edit]) {
      assert.equal(item.disabled, true)
      assert.equal(item.ariaDisabled, "true")
      assert.ok(item.label.length > 0, "禁用态必须有说明性 aria-label")
      assert.match(item.label, needle)
    }
    await page.evaluate(id => { (document.querySelector(`[data-mid="${id}"] [data-action="withdraw"]`) as HTMLButtonElement).click() }, id)
    await frames(page)
    assert.equal((await withdrawCalls(page)).length, 0, "禁用态点击不得发出撤回请求")
  }
  const baseline = { isGenerating: false, queuedMessages: [], pendingQuestion: null, pendingPlan: null, suspendedExecution: false, pendingRequest: null, queuePaused: false, recoveryStatus: "ready", creatingNovel: false }
  const states: Array<{ name: string; patch: Record<string, unknown>; needle: RegExp }> = [
    { name: "isGenerating", patch: { isGenerating: true }, needle: /生成/ },
    { name: "queuedMessages", patch: { queuedMessages: [{ id: "q1", text: "合成排队消息" }], queuePaused: true }, needle: /排队/ },
    { name: "pendingQuestion", patch: { pendingQuestion: { questions: [{ question: "合成问题？", options: ["合成选项甲", "合成选项乙"] }], markerStyle: "letters", interaction: { turnId: "turn-q", id: "question-1", revision: 1, action: "answer" } } }, needle: /问题/ },
    { name: "pendingPlan", patch: { pendingPlan: { turnId: "turn-p", id: "plan-1", revision: 1, kind: "planApproval", state: "pending", payload: { title: "合成计划", summary: "合成摘要", steps: [] } } }, needle: /计划/ },
    { name: "suspendedExecution", patch: { suspendedExecution: true }, needle: /核对|执行/ },
    { name: "pendingRequest", patch: { pendingRequest: { clientRequestId: "client-1", body: JSON.stringify({ message: "合成待核对" }) } }, needle: /核对|发送/ },
    { name: "recoveryStatus", patch: { recoveryStatus: "restoring" }, needle: /恢复/ },
    { name: "creatingNovel", patch: { creatingNovel: true }, needle: /创建/ },
  ]
  for (const state of states) {
    await page.evaluate(([patch]) => { (window as any).f.patch(patch) }, [state.patch] as const)
    await frames(page)
    await hoverVisible(page, "u2")
    await checkDisabled("u2", state.needle)
    await page.evaluate(([base]) => { (window as any).f.patch(base) }, [baseline] as const)
    await frames(page)
  }
  // isLoadingConversation：挂起会话详情 GET，加载期间撤回/编辑禁用并给出加载说明
  await page.evaluate(() => { const f = (window as any).f; f.deferLoad(); f.request("actions-a") })
  await page.waitForFunction(() => { const w = document.querySelector('[data-mid="u2"] [data-action="withdraw"]') as HTMLButtonElement | null; return !!w && w.disabled }, undefined, { timeout: 10_000 })
  await hoverVisible(page, "u2")
  await checkDisabled("u2", /加载/)
  await page.evaluate(() => (window as any).f.releaseLoad())
  await page.waitForFunction(() => { const s = (window as any).f.state(); return s.recoveryStatus === "ready" && s.requestedConversationId === null }, undefined, { timeout: 20_000 })
  await frames(page)
  // following：真实发送得到已受理回合，/api/chat/turns/:id 返回 running 触发后台跟随
  await page.evaluate(() => { (window as any).f.setTurnStatus("running") })
  await composer(page).click()
  await page.keyboard.type("合成测试消息")
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => { const calls = (window as any).f.calls; const m = [...document.querySelectorAll("[data-mid]")].find(el => (el.textContent ?? "").includes("合成测试消息")); const w = m?.querySelector('[data-action="withdraw"]') as HTMLButtonElement | null; const e = m?.querySelector('[data-action="edit"]') as HTMLButtonElement | null; return !!w && !!e && w.disabled && e.disabled && (w.getAttribute("aria-label") ?? "").includes("后台") }, undefined, { timeout: 30_000 })
  const newId = await page.evaluate(() => { const m = [...document.querySelectorAll("[data-mid]")].find(el => (el.textContent ?? "").includes("合成测试消息")); return m?.getAttribute("data-mid") })
  assert.ok(newId)
  await checkDisabled(newId!, /后台/)
  assert.equal((await chatCalls(page)).length, 1)
}))

test("WD-B19 暂存批次（D5/D12）：撤回回填与编辑发送只处理用户输入文字且不恢复批次", async () => {
  const makeBody = () => conv("actions-a", [user("u-staged", STAGED_CONTENT, { stagedBatches: [stagedBatch()], turnId: "turn-staged" }), assistant("a-after", "合成助手回复")], { novelId: "fixture-novel", modelId: MODEL_ID })
  await scenario(async page => {
    await openConv(page, "actions-a", makeBody())
    await page.evaluate(() => { (window as any).f.setWithdraw({ removed: 2 }) })
    await hoverVisible(page, "u-staged")
    await actionBtn(page, "u-staged", "withdraw").click()
    await page.waitForFunction(() => (window as any).f.state().draft === "合成用户输入")
    await frames(page)
    assert.equal(await page.evaluate(() => (window as any).f.composerText()), "合成用户输入")
    assert.equal((await page.evaluate(() => (window as any).f.state().draft)).includes("【修改】"), false)
    const staged = await page.evaluate(() => (window as any).f.staged())
    assert.deepEqual(staged.chips, [])
    assert.deepEqual(staged.batches, [])
  })
  await scenario(async page => {
    await openConv(page, "actions-a", makeBody())
    await page.evaluate(() => { (window as any).f.setWithdraw({ removed: 2 }) })
    await startEdit(page, "u-staged")
    assert.equal(await editor(page).innerText(), "合成用户输入")
    await page.locator('[data-editor-action="send"]').click()
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
    const wCalls = await withdrawCalls(page)
    const cCalls = await chatCalls(page)
    assert.equal(wCalls.length, 1)
    assert.deepEqual(wCalls[0].body, { messageId: "u-staged", mode: "edit" })
    assert.equal(cCalls.length, 1)
    assert.equal(cCalls[0].body.message, "合成用户输入")
    assert.equal("stagedChanges" in cCalls[0].body && Array.isArray(cCalls[0].body.stagedChanges) && cCalls[0].body.stagedChanges.length > 0, false)
    const staged = await page.evaluate(() => (window as any).f.staged())
    assert.deepEqual(staged.chips, [])
    assert.deepEqual(staged.batches, [])
  })
})

async function waitToast(page: Page, needle: string) {
  await page.waitForFunction(text => [...document.querySelectorAll("[data-sonner-toast]")].some(el => ((el as HTMLElement).innerText || "").includes(text)), needle, { timeout: 30_000 })
}
async function toastList(page: Page) {
  return page.locator("[data-sonner-toast]").allInnerTexts()
}

test("WD-B10 进入编辑态：类名/回填/光标末尾/等宽对齐/操作行隐藏/高度增长", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "合成原始内容"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await startEdit(page, "u1")
  const attrs = await editor(page).evaluate(el => ({ hasInput: el.hasAttribute("data-text-input"), cls: el.classList.contains("chat-composer-editable"), editable: (el as HTMLElement).isContentEditable }))
  assert.deepEqual(attrs, { hasInput: true, cls: true, editable: true })
  assert.equal(await editorValue(page), "合成原始内容")
  const caretAtEnd = await editor(page).evaluate(el => { const sel = document.getSelection(); if (!sel || sel.rangeCount !== 1 || !sel.isCollapsed) return false; if (document.activeElement !== el) return false; const end = document.createRange(); end.selectNodeContents(el); end.collapse(false); return sel.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START, end) === 0 })
  assert.equal(caretAtEnd, true, "进入编辑态光标应位于末尾")
  assert.equal(await msg(page, "u1").locator("[data-message-actions]").count(), 0, "编辑态操作行隐藏")
  const boxes = await page.evaluate(() => { const bubble = document.querySelector('[data-mid="u1"] .chat-user-bubble') as HTMLElement; const shell = document.querySelector('[data-testid="composer-shell"]') as HTMLElement; const ed = document.querySelector("[data-message-editor]") as HTMLElement; const b = bubble.getBoundingClientRect(); const s = shell ? shell.getBoundingClientRect() : null; return { left: b.left, right: b.right, shellLeft: s ? s.left : NaN, shellRight: s ? s.right : NaN, height: ed.getBoundingClientRect().height } })
  assert.ok(Math.abs(boxes.left - boxes.shellLeft) <= 1.5, "编辑气泡左缘应与 AI 输入框对齐")
  assert.ok(Math.abs(boxes.right - boxes.shellRight) <= 1.5, "编辑气泡右缘应与 AI 输入框对齐")
  assert.ok(boxes.height >= 60, "编辑器最小高度约 3 行")
  const initialHeight = boxes.height
  await setEditorText(page, Array.from({ length: 10 }, (_, i) => "第" + (i + 1) + "行内容").join("\n"))
  const grown = await editor(page).evaluate(el => el.getBoundingClientRect().height)
  assert.ok(grown > initialHeight + 30, "编辑器应随输入增高")
}))

test("WD-B11 取消编辑：恢复气泡原文本与样式，不产生任何请求", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "合成原始内容"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await startEdit(page, "u1")
  await setEditorText(page, "被取消的编辑文本")
  await editCancel(page).click()
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
  await frames(page)
  assert.equal(await msg(page, "u1").locator(".chat-user-bubble").innerText(), "合成原始内容")
  assert.equal((await withdrawCalls(page)).length, 0)
  assert.equal((await chatCalls(page)).length, 0)
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "")
}))

test("WD-B12 编辑内容为空时发送按钮禁用且点击不撤回", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "合成原始内容"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await startEdit(page, "u1")
  await setEditorText(page, "")
  await page.waitForFunction(() => { const b = document.querySelector('[data-editor-action="send"]') as HTMLButtonElement | null; return !!b && b.disabled && b.getAttribute("aria-disabled") === "true" })
  await page.evaluate(() => (document.querySelector('[data-editor-action="send"]') as HTMLButtonElement).click())
  await frames(page)
  assert.equal((await withdrawCalls(page)).length, 0)
  await setEditorText(page, "   ")
  await page.waitForFunction(() => { const b = document.querySelector('[data-editor-action="send"]') as HTMLButtonElement | null; return !!b && b.disabled && b.getAttribute("aria-disabled") === "true" })
  await page.evaluate(() => (document.querySelector('[data-editor-action="send"]') as HTMLButtonElement).click())
  await frames(page)
  assert.equal((await withdrawCalls(page)).length, 0)
}))

test("WD-B13 编辑态快捷键：Shift+Enter 换行不发送、Enter 发送且主输入框文本不变", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "原始用户输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await pasteDraft(page, "主输入框草稿")
  await page.evaluate(() => (window as any).f.setWithdraw({ removed: 2, turnState: "keep" }))
  await startEdit(page, "u1")
  await page.keyboard.press("Shift+Enter")
  await frames(page)
  await page.keyboard.type("追加行")
  await frames(page)
  const val = await editorValue(page)
  assert.ok(val && val.startsWith("原始用户输入\n"), "Shift+Enter 应插入换行: " + JSON.stringify(val))
  assert.ok(val.includes("追加行"))
  assert.equal((await withdrawCalls(page)).length, 0, "Shift+Enter 不得发送")
  assert.equal((await chatCalls(page)).length, 0)
  assert.equal(await mainEditorValue(page), "主输入框草稿")
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
  const w = await withdrawCalls(page)
  assert.equal(w.length, 1)
  assert.deepEqual(w[0].body, { messageId: "u1", mode: "edit" })
  const c = await chatCalls(page)
  assert.equal(c.length, 1, "只允许一次编辑发送请求")
  assert.equal(c[0].body.message, val)
  assert.equal(await mainEditorValue(page), "主输入框草稿")
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "主输入框草稿")
}))

test("WD-B13 编辑态让出 ai.clear / ai.historyPrev / ai.historyNext：不操作主输入框", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "原始用户输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await pasteDraft(page, "主输入框草稿")
  await startEdit(page, "u1")
  await setEditorText(page, "编辑中的内容")
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("desktop:command", { detail: "ai.clear" })))
  await page.waitForFunction(() => (window as any).f.messageEditorText() === "", undefined, { timeout: 10_000 })
  await frames(page)
  assert.equal(await mainEditorValue(page), "主输入框草稿", "ai.clear 不得清空主输入框")
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "主输入框草稿")
  await setEditorText(page, "编辑中的内容")
  await editor(page).evaluate(el => (el as HTMLElement).focus())
  await page.keyboard.press("Alt+ArrowUp")
  await frames(page)
  await page.keyboard.press("Alt+ArrowDown")
  await frames(page)
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "主输入框草稿", "ai.historyPrev / ai.historyNext 不得改动主输入框草稿")
  assert.equal(await mainEditorValue(page), "主输入框草稿")
  assert.equal(await editorValue(page), "编辑中的内容", "编辑框文本保持")
  assert.equal((await withdrawCalls(page)).length, 0)
  assert.equal((await chatCalls(page)).length, 0)
}))

test("WD-B13 编辑发送成功后记住新输入：按上一条取回编辑后的文本", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "原始用户输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await page.evaluate(() => (window as any).f.setWithdraw({ removed: 2, turnState: "keep" }))
  await startEdit(page, "u1")
  await setEditorText(page, "编辑后发送文本")
  await editSend(page).click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
  await page.waitForFunction(() => [...document.querySelectorAll("[data-mid]")].some(el => (el.textContent ?? "").includes("编辑后发送文本") && !(el.getAttribute("data-mid") ?? "").startsWith("local-")), undefined, { timeout: 30_000 })
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
  await frames(page)
  await page.evaluate(() => (document.querySelector('[data-testid="composer-editor"]') as HTMLElement).focus())
  await frames(page)
  await page.keyboard.press("Alt+ArrowUp")
  await page.waitForFunction(() => (window as any).f.state().draft === "编辑后发送文本", undefined, { timeout: 8000 })
  await frames(page)
  assert.equal(await mainEditorValue(page), "编辑后发送文本")
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "编辑后发送文本")
}))

test("WD-B14 编辑发送顺序与载荷：先 withdraw(mode edit) 后 /api/chat，全程无 interaction", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "原始输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await page.evaluate(() => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferWithdraw() })
  await startEdit(page, "u1")
  await setEditorText(page, "编辑后的文本")
  await page.evaluate(() => (window as any).f.patch({ pendingQuestion: { questions: [{ question: "合成问题？", options: ["合成选项甲", "合成选项乙"] }], markerStyle: "letters", interaction: { turnId: "turn-q", id: "question-1", revision: 1, action: "answer" } } }))
  await frames(page)
  await editSend(page).click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
  await frames(page)
  assert.equal((await chatCalls(page)).length, 0, "撤回请求期间不得并发 /api/chat")
  const w0 = await withdrawCalls(page)
  assert.deepEqual(w0[0].body, { messageId: "u1", mode: "edit" })
  await page.evaluate(() => (window as any).f.releaseWithdraw())
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
  const w = await withdrawCalls(page), c = await chatCalls(page)
  assert.equal(w.length, 1)
  assert.equal(c.length, 1)
  assert.equal(c[0].body.message, "编辑后的文本")
  assert.equal("interaction" in c[0].body, false, "编辑发送不得携带 interaction")
  assert.equal("pendingQuestion" in c[0].body, false)
  assert.equal(await page.evaluate(() => (window as any).f.state().pendingQuestion), null)
}))

const B15_EDIT = "编辑文本"
async function editFailureSafeCell(page: Page, trigger: "early" | "early-restoring" | "http" | "network", beforeDraft: string) {
  const body = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  if (beforeDraft) await pasteDraft(page, beforeDraft)
  await page.evaluate(trigger => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); if (trigger === "early" || trigger === "early-restoring") f.deferWithdraw(); if (trigger === "http") f.setChat({ mode: "http", status: 400, body: { code: "MODEL_NOT_SELECTED", error: "未选择模型" } }); if (trigger === "network") f.setChat({ mode: "network" }) }, trigger)
  await startEdit(page, "u2")
  await setEditorText(page, B15_EDIT)
  await editSend(page).click()
  if (trigger === "early" || trigger === "early-restoring") {
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
    await page.evaluate(trigger => { const f = (window as any).f; if (trigger === "early") f.patch({ modelChoice: { modelId: null, effort: null } }); else f.patch({ recoveryStatus: "restoring" }); f.releaseWithdraw() }, trigger)
  }
  const expected = beforeDraft ? beforeDraft + "\n" + B15_EDIT : B15_EDIT
  await page.waitForFunction(v => (window as any).f.state().draft === v, expected, { timeout: 30_000 })
  await waitToast(page, "原消息已撤回，编辑内容已放回输入框")
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
  await frames(page)
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), expected)
  assert.equal((await page.evaluate(() => (window as any).f.state().draft)).split(B15_EDIT).length - 1, 1, "编辑文本只出现一次（无 text\\ntext）")
  assert.equal(await mainEditorValue(page), expected)
  const w = await withdrawCalls(page), c = await chatCalls(page)
  assert.equal(w.length, 1)
  assert.deepEqual(w[0].body, { messageId: "u2", mode: "edit" })
  assert.equal(c.length, trigger === "early" || trigger === "early-restoring" ? 0 : 1)
  assert.ok(c.every((x: any) => x.body.message === B15_EDIT))
}
async function editFailureSwitchCell(page: Page, trigger: "early" | "early-restoring" | "http" | "network") {
  const bodyB = conv("conversation-b", [user("ub-1", "B会话消息")], { modelId: MODEL_ID })
  await openConv(page, "conversation-b", bodyB)
  await pasteDraft(page, "B会话草稿")
  await frames(page)
  const bodyA = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", bodyA)
  const bLoadsBefore = (await getCalls(page, "/api/chat/conversations/conversation-b")).length
  await page.evaluate(trigger => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferWithdraw(); if (trigger === "http") f.setChat({ mode: "http", status: 400, body: { code: "MODEL_NOT_SELECTED", error: "未选择模型" } }); else if (trigger === "network") f.setChat({ mode: "network" }); else f.setChat({ mode: "ok" }) }, trigger)
  await startEdit(page, "u2")
  await setEditorText(page, B15_EDIT)
  await editSend(page).click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
  await page.evaluate(() => (window as any).f.request("conversation-b"))
  await frames(page)
  assert.equal((await getCalls(page, "/api/chat/conversations/conversation-b")).length, bLoadsBefore, "挂起期间不得加载会话 B")
  if (trigger === "early") await page.evaluate(() => (window as any).f.patch({ modelChoice: { modelId: null, effort: null } }))
  else if (trigger === "early-restoring") await page.evaluate(() => (window as any).f.patch({ recoveryStatus: "restoring" }))
  await page.evaluate(() => (window as any).f.releaseWithdraw())
  await page.waitForFunction(() => { const s = (window as any).f.state(); return s.conversationId === "conversation-b" && s.requestedConversationId === null && s.recoveryStatus === "ready" }, undefined, { timeout: 30_000 })
  await waitToast(page, "会话已切换")
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
  await frames(page)
  assert.equal(await editor(page).count(), 0, "编辑态应退出")
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "B会话草稿")
  assert.equal(await mainEditorValue(page), "B会话草稿")
  assert.equal((await page.evaluate(() => (window as any).f.state().draft)).includes(B15_EDIT), false, "不得把编辑文本泄漏到新会话")
  assert.equal((await chatCalls(page)).length, 0, "会话已切走不得把编辑内容发给任何会话")
  const toasts = await toastList(page)
  assert.ok(toasts.some(t => t.includes("会话已切换")), "toast 应提示会话已切换")
  assert.equal(toasts.some(t => t.includes("原消息已撤回，编辑内容已放回输入框")), false)
  assert.equal((await getCalls(page, "/api/chat/conversations/conversation-b")).length, bLoadsBefore + 1, "释放后应按最新请求加载会话 B")
}

test("WD-B15 编辑发送未受理矩阵·早退（模型不可用）", async () => {
  await scenario(page => editFailureSafeCell(page, "early", ""))
  await scenario(page => editFailureSafeCell(page, "early", "已有草稿"))
  await scenario(page => editFailureSwitchCell(page, "early"))
})
test("WD-B15 编辑发送未受理矩阵·早退（recoveryStatus=restoring）", async () => {
  await scenario(page => editFailureSafeCell(page, "early-restoring", ""))
  await scenario(page => editFailureSafeCell(page, "early-restoring", "已有草稿"))
  await scenario(page => editFailureSwitchCell(page, "early-restoring"))
})
test("WD-B15 编辑发送未受理矩阵·send 返回 false（/api/chat 4xx）", async () => {
  await scenario(page => editFailureSafeCell(page, "http", ""))
  await scenario(page => editFailureSafeCell(page, "http", "已有草稿"))
  await scenario(page => editFailureSwitchCell(page, "http"))
})
test("WD-B15 编辑发送未受理矩阵·网络异常", async () => {
  await scenario(page => editFailureSafeCell(page, "network", ""))
  await scenario(page => editFailureSafeCell(page, "network", "已有草稿"))
  await scenario(page => editFailureSwitchCell(page, "network"))
})

test("WD-B15/P1-1 sendText 忙时编辑发送仍统一回填输入框且不误报", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "原始输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await page.evaluate(() => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferWithdraw(); f.deferNovelCreate(); f.patch({ pendingNovelTitle: "合成作品", pendingNovelTitleResolved: false, draftNovelId: null, draft: "另一个发送" }) })
  await startEdit(page, "u1")
  await setEditorText(page, "编辑文本")
  await editSend(page).click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
  await composer(page).click()
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/novels"), undefined, { timeout: 10_000 })
  await frames(page)
  await page.evaluate(() => (window as any).f.releaseWithdraw())
  await page.waitForFunction(() => (window as any).f.state().draft === "另一个发送\n编辑文本", undefined, { timeout: 30_000 })
  await waitToast(page, "原消息已撤回，编辑内容已放回输入框")
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
  await frames(page)
  const s = await page.evaluate(() => (window as any).f.state())
  assert.equal(s.draft, "另一个发送\n编辑文本", "编辑文本必须统一回填且不覆盖已有草稿")
  assert.equal(s.draft.split("编辑文本").length - 1, 1, "编辑文本只出现一次")
  assert.equal(await mainEditorValue(page), "另一个发送\n编辑文本")
  assert.equal((await chatCalls(page)).length, 0, "忙时不得发出 /api/chat")
}))

test("WD-B16 编辑态右键菜单：阻止默认、9 项分 3 组", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "合成原始内容"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await startEdit(page, "u1")
  const prevented = await editor(page).evaluate(el => {
    const range = document.createRange(); range.selectNodeContents(el)
    const sel = document.getSelection(); sel?.removeAllRanges(); sel?.addRange(range)
    const box = el.getBoundingClientRect()
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 8, clientY: box.top + 8, button: 2 })
    el.dispatchEvent(ev)
    return ev.defaultPrevented
  })
  assert.equal(prevented, true, "contextmenu 默认行为必须被阻止")
  const menu = page.locator('[data-text-context-menu="true"]')
  await menu.waitFor()
  const labels = await menu.locator(".ui-menu-item .ui-menu-text").allTextContents()
  assert.deepEqual(labels, ["引用到对话", "撤销", "重做", "剪切", "复制", "粘贴", "粘贴为纯文本", "删除", "全选"])
  assert.equal(await menu.locator(".ui-menu-separator:visible").count(), 2, "菜单应分 3 组")
}))

test("WD-B17 在途锁：withdraw 挂起期间切换会话被延后，结束后加载会话 B", () => scenario(async page => {
  const bodyA = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
  await page.evaluate(() => (window as any).f.setWithdraw({ removed: 2, turnState: "keep" }))
  await openConv(page, "actions-a", bodyA)
  await page.evaluate(() => (window as any).f.deferWithdraw())
  await hoverVisible(page, "u2")
  await actionBtn(page, "u2", "withdraw").click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
  const bodyB = conv("conversation-b", [user("ub-1", "B会话消息")], { modelId: MODEL_ID })
  await page.evaluate(b => { const f = (window as any).f; f.response("conversation-b", b); f.request("conversation-b") }, bodyB)
  await frames(page)
  assert.equal((await getCalls(page, "/api/chat/conversations/conversation-b")).length, 0, "挂起期间不得 GET 会话 B")
  assert.equal(await page.evaluate(() => (window as any).f.state().requestedConversationId), "conversation-b", "切换请求应保持待处理")
  await page.evaluate(() => (window as any).f.releaseWithdraw())
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "GET" && c.path === "/api/chat/conversations/conversation-b"), undefined, { timeout: 30_000 })
  await page.waitForFunction(() => { const s = (window as any).f.state(); return s.conversationId === "conversation-b" && s.requestedConversationId === null && s.recoveryStatus === "ready" }, undefined, { timeout: 30_000 })
}))

test("WD-B17/P0-1 编辑发送进行中切换会话与新建会话：请求结束后处理延后导航", async () => {
  const bodyB = conv("conversation-b", [user("ub-1", "B会话消息")], { modelId: MODEL_ID })
  await scenario(async page => {
    const bodyA = conv("actions-a", [user("u1", "原始输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", bodyA)
    await page.evaluate(b => { const f = (window as any).f; f.response("conversation-b", b); f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferChat() }, bodyB)
    await startEdit(page, "u1")
    await setEditorText(page, "编辑文本")
    await editSend(page).click()
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
    await page.evaluate(() => (window as any).f.request("conversation-b"))
    await frames(page)
    assert.equal((await getCalls(page, "/api/chat/conversations/conversation-b")).length, 0, "生成中不得加载会话 B")
    assert.equal(await page.evaluate(() => (window as any).f.state().requestedConversationId), "conversation-b")
    await page.evaluate(() => (window as any).f.releaseChat())
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "GET" && c.path === "/api/chat/conversations/conversation-b"), undefined, { timeout: 30_000 })
    await page.waitForFunction(() => { const s = (window as any).f.state(); return s.conversationId === "conversation-b" && s.requestedConversationId === null && s.recoveryStatus === "ready" }, undefined, { timeout: 30_000 })
  })
  await scenario(async page => {
    const bodyA = conv("actions-a", [user("u1", "原始输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", bodyA)
    await page.evaluate(() => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferChat(); f.setChat({ mode: "http", status: 400, body: { code: "MODEL_NOT_SELECTED", error: "未选择模型" } }) })
    await startEdit(page, "u1")
    await setEditorText(page, "编辑文本")
    await editSend(page).click()
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
    await page.evaluate(() => (window as any).f.patch({ newConversationRequested: true }))
    await frames(page)
    assert.equal(await page.evaluate(() => (window as any).f.state().conversationId), "actions-a", "新建会话请求应被延后")
    assert.equal(await page.evaluate(() => (window as any).f.state().newConversationRequested), true)
    await page.evaluate(() => (window as any).f.releaseChat())
    await page.waitForFunction(() => { const s = (window as any).f.state(); return s.conversationId === null && s.newConversationRequested === false }, undefined, { timeout: 30_000 })
    await frames(page)
    assert.equal(await editor(page).count(), 0, "编辑态应退出")
  })
})

test("WD-B18 失败路径：409/500 保持列表、编辑态与草稿，toast 显示服务端错误且不发 /api/chat", async () => {
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await pasteDraft(page, "已有草稿")
    await page.evaluate(() => (window as any).f.setWithdraw({ status: 409, error: "请先停止当前任务", code: "CONVERSATION_BUSY" }))
    await hoverVisible(page, "u2")
    await actionBtn(page, "u2", "withdraw").click()
    await waitToast(page, "请先停止当前任务")
    await frames(page)
    assert.equal(await msg(page, "u2").count(), 1, "失败不得本地假截断")
    assert.equal(await msg(page, "a2").count(), 1)
    assert.equal(await page.evaluate(() => (window as any).f.state().draft), "已有草稿")
    assert.equal(await mainEditorValue(page), "已有草稿")
    assert.equal((await chatCalls(page)).length, 0)
  })
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await pasteDraft(page, "已有草稿")
    await page.evaluate(() => (window as any).f.setWithdraw({ status: 500, error: "合成服务故障" }))
    await startEdit(page, "u2")
    await setEditorText(page, "编辑中的文本")
    await editSend(page).click()
    await waitToast(page, "合成服务故障")
    await frames(page)
    assert.equal(await editor(page).count(), 1, "撤回失败应保持编辑态")
    assert.equal(await editorValue(page), "编辑中的文本")
    assert.equal(await page.evaluate(() => (window as any).f.state().draft), "已有草稿")
    assert.equal(await msg(page, "u2").count(), 1, "失败不得移除目标消息")
    assert.equal(await msg(page, "a2").count(), 1, "失败不得移除其后回复")
    assert.equal((await chatCalls(page)).length, 0)
    assert.equal((await withdrawCalls(page)).length, 1)
  })
})

test("WD-B20 编辑态右键引用到对话：追加主草稿末尾，编辑气泡与编辑态保持，不发起撤回", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "合成片段在原文里"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await pasteDraft(page, "已有草稿")
  await startEdit(page, "u1")
  await setEditorText(page, "编辑中的合成片段文本")
  await frames(page)
  const prevented = await editor(page).evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node: Node | null = walker.nextNode(), target: Text | null = null
    while (node) { if ((node.nodeValue ?? "").includes("合成片段")) { target = node as Text; break } node = walker.nextNode() }
    if (!target) return false
    const start = (target.nodeValue ?? "").indexOf("合成片段")
    const range = document.createRange(); range.setStart(target, start); range.setEnd(target, start + 4)
    const sel = document.getSelection(); sel?.removeAllRanges(); sel?.addRange(range)
    const box = el.getBoundingClientRect()
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 10, clientY: box.top + 10, button: 2 })
    el.dispatchEvent(ev)
    return ev.defaultPrevented
  })
  assert.equal(prevented, true)
  const menu = page.locator('[data-text-context-menu="true"]')
  await menu.waitFor()
  await menu.locator(".ui-menu-item", { hasText: "引用到对话" }).first().click()
  await page.waitForFunction(() => (window as any).f.state().draft === "已有草稿\n\n> 合成片段\n\n", undefined, { timeout: 15_000 })
  await frames(page)
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "已有草稿\n\n> 合成片段\n\n")
  assert.equal(await mainEditorValue(page), "已有草稿\n\n> 合成片段\n\n")
  assert.equal(await editorValue(page), "编辑中的合成片段文本", "被编辑气泡文本保持原值")
  assert.equal(await editor(page).count(), 1, "编辑态保持")
  assert.equal((await withdrawCalls(page)).length, 0)
}))

test("WD-B21 编辑态其后回复保持（D13）：进入编辑不隐藏其后回复，发送后才撤回并移除", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await startEdit(page, "u2")
  assert.equal((await withdrawCalls(page)).length, 0, "进入编辑不得发起撤回")
  const a2 = await msg(page, "a2").evaluate(el => { const s = getComputedStyle(el); const box = el.getBoundingClientRect(); return { display: s.display, opacity: s.opacity, visible: box.width > 0 && box.height > 0 } })
  assert.notEqual(a2.display, "none")
  assert.notEqual(a2.opacity, "0")
  assert.equal(a2.visible, true)
  await setEditorText(page, "编辑后的第二条输入")
  await page.evaluate(() => (window as any).f.setWithdraw({ removed: 2, turnState: "keep" }))
  await editSend(page).click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
  await page.waitForFunction(() => !document.querySelector('[data-mid="u2"]') && !document.querySelector('[data-mid="a2"]'))
  assert.equal(await msg(page, "u1").count(), 1)
  assert.equal(await msg(page, "a1").count(), 1)
  assert.equal((await withdrawCalls(page)).length, 1)
  assert.equal((await chatCalls(page)).length, 1)
}))

test("WD-B22 编辑态生命周期：切换会话 / 重载当前会话 / 撤回其他消息均退出且不泄漏编辑文本", async () => {
  await scenario(async page => {
    const bodyB = conv("conversation-b", [user("ub-1", "B会话消息")], { modelId: MODEL_ID })
    await openConv(page, "conversation-b", bodyB)
    await pasteDraft(page, "B会话草稿")
    await frames(page)
    const bodyA = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", bodyA)
    await startEdit(page, "u2")
    await setEditorText(page, "编辑哨兵文本")
    await page.evaluate(b => { const f = (window as any).f; f.response("conversation-b", b); f.request("conversation-b") }, bodyB)
    await page.waitForFunction(() => { const s = (window as any).f.state(); return s.conversationId === "conversation-b" && s.requestedConversationId === null && s.recoveryStatus === "ready" }, undefined, { timeout: 30_000 })
    await frames(page)
    assert.equal(await editor(page).count(), 0, "切换会话应退出编辑态")
    const s = await page.evaluate(() => (window as any).f.state())
    assert.equal(s.draft, "B会话草稿")
    assert.equal(s.draft.includes("编辑哨兵文本"), false)
    assert.equal(await mainEditorValue(page), "B会话草稿")
  })
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "合成输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await pasteDraft(page, "已有草稿")
    await startEdit(page, "u1")
    await setEditorText(page, "编辑哨兵文本")
    await reloadConv(page, "actions-a")
    await frames(page)
    assert.equal(await editor(page).count(), 0, "重载当前会话应退出编辑态")
    const s = await page.evaluate(() => (window as any).f.state())
    assert.equal(s.draft, "已有草稿")
    assert.equal(s.draft.includes("编辑哨兵文本"), false)
    assert.equal(await mainEditorValue(page), "已有草稿")
  })
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await startEdit(page, "u2")
    await setEditorText(page, "编辑哨兵文本")
    await page.evaluate(() => (window as any).f.setWithdraw({ removed: 4, turnState: "keep" }))
    await hoverVisible(page, "u1")
    await actionBtn(page, "u1", "withdraw").click()
    await page.waitForFunction(() => (window as any).f.state().draft === "第一条输入", undefined, { timeout: 30_000 })
    await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
    await frames(page)
    const s = await page.evaluate(() => (window as any).f.state())
    assert.equal(s.draft, "第一条输入")
    assert.equal(s.draft.includes("编辑哨兵文本"), false)
    assert.equal(await mainEditorValue(page), "第一条输入")
  })
})

test("WD-B23 编辑发送门控：无 live model 与超过长度上限均禁用发送且不撤回", async () => {
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "合成原始输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await startEdit(page, "u1")
    await setEditorText(page, "编辑文本")
    await page.evaluate(() => (window as any).f.setModels(false))
    await page.waitForFunction(() => { const b = document.querySelector('[data-editor-action="send"]') as HTMLButtonElement | null; return !!b && b.disabled && b.getAttribute("aria-disabled") === "true" }, undefined, { timeout: 10_000 })
    await page.evaluate(() => (document.querySelector('[data-editor-action="send"]') as HTMLButtonElement).click())
    await frames(page)
    assert.equal((await withdrawCalls(page)).length, 0)
  })
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "合成原始输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await startEdit(page, "u1")
    await setEditorText(page, "长".repeat(4001))
    await page.waitForFunction(() => { const b = document.querySelector('[data-editor-action="send"]') as HTMLButtonElement | null; return !!b && b.disabled && b.getAttribute("aria-disabled") === "true" })
    await page.evaluate(() => (document.querySelector('[data-editor-action="send"]') as HTMLButtonElement).click())
    await frames(page)
    assert.equal((await withdrawCalls(page)).length, 0)
  })
})

test("WD-B24 复制内容：优先走桌面桥写入 displayContent 原文，无桥时回退浏览器剪贴板；助手复制钮保留", async () => {
  await scenario(async page => {
    const body = conv("actions-a", [user("u-staged", STAGED_CONTENT, { stagedBatches: [stagedBatch()] }), assistant("a1", "合成助手回复")], { novelId: "fixture-novel", modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await page.evaluate(`(() => {
      window.__navigatorClipboardCalls = [];
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          readText: () => Promise.resolve(""),
          writeText: text => { window.__navigatorClipboardCalls.push(text); return Promise.resolve(); },
        },
      });
    })()`)
    await hoverVisible(page, "u-staged")
    await actionBtn(page, "u-staged", "copy").click()
    await page.waitForFunction(() => document.querySelector('[data-mid="u-staged"] [data-action="copy"]')?.getAttribute("data-copied") === "true")
    await frames(page)
    const bridgeWrites = await page.evaluate(() => (window as any).f.bridgeCalls.filter((c: any) => Array.isArray(c) && c[0] === "writeClipboardText").map((c: any) => c[1]))
    assert.deepEqual(bridgeWrites, ["合成用户输入"], "桌面桥收到的参数应严格等于剥离暂存摘要首行后的 displayContent")
    assert.deepEqual(await page.evaluate(() => (window as any).__navigatorClipboardCalls), [], "存在桌面桥时不得调用浏览器剪贴板")
    const assistantCopy = page.locator('[data-mid="a1"] button[title="复制回复"]')
    assert.equal(await assistantCopy.count(), 1)
    assert.equal(await assistantCopy.getAttribute("aria-label"), "复制回复")
  })
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "合成复制原文（含标点）"), assistant("a1", "合成助手回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await page.evaluate(() => { Object.defineProperty(window, "desktop", { configurable: true, value: undefined }) })
    await hoverVisible(page, "u1")
    await actionBtn(page, "u1", "copy").click()
    await page.waitForFunction(() => document.querySelector('[data-mid="u1"] [data-action="copy"]')?.getAttribute("data-copied") === "true")
    await frames(page)
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "合成复制原文（含标点）", "无桌面桥时应回退 navigator.clipboard.writeText")
  })
})

test("WD-B24/B05 复制失败反馈：桌面桥与浏览器剪贴板均失败时提示错误 toast 且图标不切对勾", async () => {
  const FAIL_CLIPBOARD = `(() => {
    const failingBridge = { ...(window.desktop || {}), writeClipboardText: () => Promise.reject(new Error("合成桥接写入失败")) };
    Object.defineProperty(window, "desktop", { configurable: true, value: failingBridge });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        readText: () => Promise.resolve(""),
        writeText: () => Promise.reject(new Error("合成浏览器剪贴板写入失败")),
      },
    });
  })()`
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "合成用户消息"), assistant("a1", "合成助手回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await page.evaluate(FAIL_CLIPBOARD)
    await hoverVisible(page, "u1")
    const userCopy = actionBtn(page, "u1", "copy")
    await userCopy.click()
    await waitToast(page, "复制失败，请重试")
    await frames(page)
    assert.equal(await userCopy.getAttribute("data-copied"), "false", "复制失败时不得切换为已复制对勾")
    assert.equal(await userCopy.locator("svg.lucide-check").count(), 0)
    assert.equal(await userCopy.locator("svg.lucide-copy").count(), 1)
  })
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "合成用户消息"), assistant("a1", "合成助手回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await page.evaluate(FAIL_CLIPBOARD)
    const assistantCopy = page.locator('[data-mid="a1"] button[title="复制回复"]')
    await assistantCopy.waitFor()
    await assistantCopy.click()
    await waitToast(page, "复制失败，请重试")
    await frames(page)
    assert.equal(await assistantCopy.locator("svg.lucide-check").count(), 0, "助手复制失败时不得切换为绿色对勾")
    assert.equal(await assistantCopy.locator("svg.lucide-copy").count(), 1)
  })
  await scenario(async page => {
    const errorAttempt = attemptOf("attempt-err", "a2", { status: "failed", errorMessage: "合成错误详情", errorCode: "INTERNAL_ERROR" })
    const body = conv("actions-a", [assistant("a2", "合成失败回复", { attempt: errorAttempt, attemptId: "attempt-err" })], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await page.evaluate(FAIL_CLIPBOARD)
    const errorCopy = page.locator('button[title="复制错误详情"]')
    await errorCopy.waitFor()
    await errorCopy.click()
    await waitToast(page, "复制失败，请重试")
    await frames(page)
    assert.equal(await errorCopy.locator("svg.lucide-check").count(), 0, "错误详情复制失败时不得切换为绿色对勾")
    assert.equal(await errorCopy.locator("svg.lucide-copy").count(), 1)
  })
})

test("WD-B25 输入历史移除：撤回 U2 后按上一条取回 U1 而非被撤回文本", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "合成第一章用户输入"), assistant("a1", "合成回复"), user("u2", "合成第二章用户输入")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await frames(page)
  await page.evaluate(() => (window as any).f.setWithdraw({ removed: 1, turnState: "keep" }))
  await hoverVisible(page, "u2")
  await actionBtn(page, "u2", "withdraw").click()
  await page.waitForFunction(() => (window as any).f.state().draft === "合成第二章用户输入")
  await page.waitForFunction(() => document.activeElement === document.querySelector('[data-testid="composer-editor"]'))
  await frames(page)
  await page.keyboard.press("Alt+ArrowUp")
  await page.waitForFunction(() => (window as any).f.state().draft === "合成第一章用户输入", undefined, { timeout: 8000 }).catch(() => {})
  await frames(page)
  const s = await page.evaluate(() => (window as any).f.state())
  assert.equal(s.draft, "合成第一章用户输入")
  assert.equal(s.draft === "合成第二章用户输入", false)
  assert.equal(await mainEditorValue(page), "合成第一章用户输入")
}))

test("WD-B26 未受理的乐观消息不显示撤回/编辑按钮，受理后出现", () => scenario(async page => {
  const body = conv("actions-a", [user("u-old", "旧消息"), assistant("a-old", "旧回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await page.evaluate(() => (window as any).f.deferChat())
  await composer(page).click()
  await page.keyboard.type("新发送内容")
  await page.keyboard.press("Enter")
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 15_000 })
  await frames(page)
  const optimistic = await page.evaluate(() => [...document.querySelectorAll("[data-mid]")].map(el => el.getAttribute("data-mid") ?? "").find(id => id.startsWith("local-")) ?? null)
  assert.ok(optimistic, "挂起期间应存在 local- 乐观用户气泡")
  assert.equal(await page.locator('[data-mid="' + optimistic + '"] [data-action="withdraw"]').count(), 0)
  assert.equal(await page.locator('[data-mid="' + optimistic + '"] [data-action="edit"]').count(), 0)
  await page.evaluate(() => (window as any).f.releaseChat())
  await page.waitForFunction(() => {
    const el = [...document.querySelectorAll("[data-mid]")].find(node => (node.textContent ?? "").includes("新发送内容") && !(node.getAttribute("data-mid") ?? "").startsWith("local-"))
    return !!el && !!el.querySelector('[data-action="withdraw"]') && !!el.querySelector('[data-action="edit"]')
  }, undefined, { timeout: 30_000 })
}))

test("WD-B27 在途期间按钮禁用且不产生第二个 withdraw POST", async () => {
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await page.evaluate(() => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferWithdraw() })
    await hoverVisible(page, "u2")
    await actionBtn(page, "u2", "withdraw").click()
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
    await page.waitForFunction(() => { const w = document.querySelector('[data-mid="u2"] [data-action="withdraw"]') as HTMLButtonElement | null; const e = document.querySelector('[data-mid="u2"] [data-action="edit"]') as HTMLButtonElement | null; return !!w && !!e && w.disabled && e.disabled && w.getAttribute("aria-disabled") === "true" && e.getAttribute("aria-disabled") === "true" })
    await page.evaluate(() => { (document.querySelector('[data-mid="u2"] [data-action="withdraw"]') as HTMLButtonElement).click(); (document.querySelector('[data-mid="u2"] [data-action="edit"]') as HTMLButtonElement).click() })
    await frames(page)
    assert.equal((await withdrawCalls(page)).length, 1)
    await page.evaluate(() => (window as any).f.releaseWithdraw())
    await page.waitForFunction(() => (window as any).f.state().draft === "第二条输入")
  })
  await scenario(async page => {
    const body = conv("actions-a", [user("u1", "第一条输入"), assistant("a1", "第一条回复"), user("u2", "第二条输入"), assistant("a2", "第二条回复")], { modelId: MODEL_ID })
    await openConv(page, "actions-a", body)
    await page.evaluate(() => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferWithdraw() })
    await startEdit(page, "u2")
    await setEditorText(page, "编辑文本")
    await editSend(page).click()
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && /\/withdraw$/.test(c.path)))
    await page.waitForFunction(() => { const b = document.querySelector('[data-editor-action="send"]') as HTMLButtonElement | null; return !!b && b.disabled && b.getAttribute("aria-disabled") === "true" })
    await page.evaluate(() => (document.querySelector('[data-editor-action="send"]') as HTMLButtonElement).click())
    await frames(page)
    assert.equal((await withdrawCalls(page)).length, 1, "编辑发送在途不得发出第二个 withdraw POST")
    assert.equal((await chatCalls(page)).length, 0)
    await page.evaluate(() => (window as any).f.releaseWithdraw())
    await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
    assert.equal((await withdrawCalls(page)).length, 1)
    assert.equal((await chatCalls(page)).length, 1)
  })
})

test("WD-B28 等待期间补输：不覆盖当前草稿，按 D6 追加编辑文本并 toast", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "原始输入"), assistant("a1", "合成回复")], { modelId: MODEL_ID })
  await openConv(page, "actions-a", body)
  await pasteDraft(page, "已有草稿")
  await page.evaluate(() => { const f = (window as any).f; f.setWithdraw({ removed: 2, turnState: "keep" }); f.deferChat(); f.setChat({ mode: "http", status: 400, body: { code: "MODEL_NOT_SELECTED", error: "未选择模型" } }) })
  await startEdit(page, "u1")
  await setEditorText(page, "编辑文本")
  await editSend(page).click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.method === "POST" && c.path === "/api/chat"), undefined, { timeout: 30_000 })
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"))
  await pasteDraft(page, "补输草稿")
  await page.evaluate(() => (window as any).f.releaseChat())
  await page.waitForFunction(() => (window as any).f.state().draft === "补输草稿\n编辑文本", undefined, { timeout: 30_000 })
  await waitToast(page, "原消息已撤回，编辑内容已放回输入框")
  await frames(page)
  const s = await page.evaluate(() => (window as any).f.state())
  assert.equal(s.draft, "补输草稿\n编辑文本")
  assert.equal(s.draft.split("编辑文本").length - 1, 1)
  assert.equal(await mainEditorValue(page), "补输草稿\n编辑文本")
  assert.equal((await chatCalls(page)).length, 1)
}))

test("WD-B29 撤回后前端界面状态复位：选卡清除、SOP 计划重新请求、进度面板更新与主输入框回填", () => scenario(async page => {
  const planOld = { active: { id: "plan-old", title: "合成进行中计划", status: "active", items: [{ id: "i-old", label: "被删回合步骤", nodeId: "manual", status: "active" }], deferredQuestions: null }, recent: [] }
  const planNew = { active: { id: "plan-new", title: "合成新计划", status: "active", items: [{ id: "i-new", label: "新步骤", nodeId: "manual", status: "active" }], deferredQuestions: null }, recent: [] }
  await page.evaluate(plan => (window as any).f.setSopPlan(plan), planOld)
  const body = conv("actions-a", [user("u-turn", "旧提问"), assistant("a-turn", "旧回复")], { modelId: MODEL_ID, novelId: "fixture-novel" })
  await openConv(page, "actions-a", body)
  await page.getByText("被删回合步骤").first().waitFor({ timeout: 20_000 })
  await page.evaluate(() => (window as any).f.cardSelection({ conversationId: "actions-a", novelId: "fixture-novel", chapterId: "fixture-chapter", chapterTitle: "合成章", candidateId: "fixture-candidate", label: "合成候选稿" }))
  await page.locator('[data-testid="candidate-action-panel"]').waitFor({ timeout: 20_000 })
  const beforePlan = await page.evaluate(() => (window as any).f.sopPlanRequests())
  await page.evaluate(plan => { const f = (window as any).f; f.setSopPlan(plan); f.setWithdraw({ removed: 2, turnState: "keep" }) }, planNew)
  await hoverVisible(page, "u-turn")
  await actionBtn(page, "u-turn", "withdraw").click()
  await page.waitForFunction(() => (window as any).f.state().selection === null, undefined, { timeout: 30_000 })
  await page.waitForFunction(b => (window as any).f.sopPlanRequests() > b, beforePlan, { timeout: 20_000 })
  await page.waitForFunction(() => !document.body.innerText.includes("被删回合步骤") && document.body.innerText.includes("新步骤"), undefined, { timeout: 20_000 })
  await page.waitForFunction(() => (window as any).f.state().draft === "旧提问", undefined, { timeout: 20_000 })
  await frames(page)
  assert.equal(await page.locator('[data-testid="candidate-action-panel"]').count(), 0, "选卡面板 DOM 应消失")
  assert.equal(await page.evaluate(() => (window as any).f.state().selection), null)
  assert.equal(await mainEditorValue(page), "旧提问")
}))

test("WD-B30 编辑态 Esc 顺序：先关闭提及弹窗，再次 Esc 才取消编辑，全程无请求", () => scenario(async page => {
  const body = conv("actions-a", [user("u1", "合成原始内容"), assistant("a1", "合成回复")], { modelId: MODEL_ID, novelId: "fixture-novel" })
  await openConv(page, "actions-a", body)
  await pasteDraft(page, "主草稿")
  await startEdit(page, "u1")
  await editor(page).evaluate(el => { (el as HTMLElement).focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = document.getSelection(); s?.removeAllRanges(); s?.addRange(r) })
  await page.keyboard.type("@")
  await page.locator('[data-testid="mention-popup"] [data-testid="mention-item"]').first().waitFor({ timeout: 20_000 })
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !document.querySelector('[data-testid="mention-popup"]'), undefined, { timeout: 10_000 })
  await frames(page)
  assert.equal(await editor(page).count(), 1, "第一次 Esc 只关闭提及弹窗")
  assert.equal(await editorValue(page), "合成原始内容@")
  assert.equal((await withdrawCalls(page)).length, 0)
  assert.equal((await chatCalls(page)).length, 0)
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !document.querySelector("[data-message-editor]"), undefined, { timeout: 10_000 })
  await frames(page)
  assert.equal(await msg(page, "u1").locator(".chat-user-bubble").innerText(), "合成原始内容")
  assert.equal(await page.evaluate(() => (window as any).f.state().draft), "主草稿")
  assert.equal(await mainEditorValue(page), "主草稿")
  assert.equal((await withdrawCalls(page)).length, 0)
  assert.equal((await chatCalls(page)).length, 0)
}))


