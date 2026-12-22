import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { readFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"

// 真实 ChatPanel / ToolCallCard / WorkLogRows / SubAgentRow 与真实 tailwind 样式；
// 仅 HTTP 响应与合成账号数据受控。无监听服务、无模型、无 Key。
const test = Object.assign((name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 180_000 }, run), { before: nodeTest.before, after: nodeTest.after })

const cssPath = resolve("src/app/globals.css")
const stylesheet = (async () => (await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css + "\n" + await readFile("src/app/desktop.css", "utf8"))()
const bundle = build({ stdin: { loader: "tsx", sourcefile: "chat-message-tone-browser-fixture.tsx", resolveDir: process.cwd(), contents: `
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ThemeProvider} from 'next-themes';import {Toaster} from 'sonner';
import {ChatPanel} from './src/components/layout/ChatPanel';
import {useChatStore} from './src/stores/chat';import {useDesktopStore} from './src/stores/desktop';import {useTabsStore} from './src/stores/tabs';
import {useCardSelection} from './src/components/chat/use-card-selection';
import {defaultState} from './desktop/core/settings';
globalThis.mountChatTone=(options={})=>{
 sessionStorage.clear();localStorage.clear();
 const model={id:'11111111-1111-4111-8111-111111111111',name:'合成组件模型',provider:'openai',modelId:'fixture',tier:'NORMAL',contextWindow:0,free:false,thinkingEfforts:[]};
 const state=structuredClone(defaultState);state.settings.agent.textModelId=null;
 const bootstrap={...state,revision:1,platform:'win32',systemDark:options.theme==='ink',version:'fixture',draftSessionId:'fixture-session'};
 const bridgeCalls=[],unexpected=[];
 window.desktop=Object.freeze({
  readClipboardText:async()=>{bridgeCalls.push('readClipboardText');return ''},
  writeClipboardText:async text=>{bridgeCalls.push(['writeClipboardText',text])},
  command:async id=>{bridgeCalls.push(['command',id])},
  novelImport:async action=>{bridgeCalls.push(['novelImport',action.type]);return {view:null}},
 });
 useDesktopStore.setState({bootstrap,saving:0,error:null});useTabsStore.setState({tabs:[],activeTabId:null});useCardSelection.setState({selection:null});
 useChatStore.setState({accountId:null,recoveryStatus:'restoring',recoveryNotice:null,storageNotice:null,conversationId:null,requestedConversationId:null,
  newConversationRequested:false,newConversationPayload:null,draft:'',draftNovelId:null,pendingNovelTitle:null,pendingNovelPosition:null,novelCreationRequestId:null,
  creatingNovel:false,isGenerating:false,suspendedExecution:false,pendingQuestion:null,pendingPlan:null,pendingRequest:null,queuedMessages:[],queuePaused:false,
  modelChoice:{modelId:null,effort:null},modelChoiceExplicit:false,mode:'standard',modeExplicit:false});
 const calls=[],loads=new Map();
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:0},mutations:{retry:false}}});
 const detail=(id,extra={})=>({conversation:{id,novelId:null,modelId:null,title:'合成会话'},messages:[],...extra});
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
 window.fetch=async(input,init={})=>{
  const path=String(input),method=init.method||'GET',body=init.body?JSON.parse(init.body):null;calls.push({path,method,body});
  if(path==='/api/models'&&method==='GET')return json({models:[model],defaultModelId:null});
  if(path==='/api/novels'&&method==='GET')return json({novels:[],unavailableWorks:[]});
  if(path==='/api/chat/conversations'&&method==='GET')return json({conversations:[]});
  if(path.startsWith('/api/templates/wizard')&&method==='GET')return json({templates:[],revision:1});
  const chat=/^\\/api\\/chat\\/conversations\\/([^/]+)$/.exec(path);
  if(chat&&method==='GET'){const value=loads.get(chat[1]);return json(value?.body??detail(chat[1]),value?.status??200)}
  if(chat&&method==='PATCH')return json({conversation:{id:chat[1],...body}});
  if(/^\\/api\\/chat\\/conversations\\/[^/]+\\/title$/.test(path)&&method==='POST')return json({changed:false,reason:'not-default'});
  if(/^\\/api\\/chat\\/conversations\\/[^/]+\\/sop-plan$/.test(path))return json({active:null,recent:[]});
  if(/^\\/api\\/chat\\/turns\\/([^/]+)\\/interaction$/.test(path))return json({turn:{id:RegExp.$1,conversationId:null,latestAttemptId:'fixture-attempt',status:'succeeded',interaction:null},attempts:[],messages:[],recovery:{latest:true,canRetry:false,canResume:false,hasEffects:false,unknownExternal:false}});
  const novel=/^\\/api\\/novels\\/([^/]+)(?:\\/(.*))?$/.exec(path);
  if(novel&&method==='GET'){
   const [,id,part]=novel;if(!part)return json({novel:{id,title:'合成关联作品',characters:[],settings:[],volumes:[]}});
   if(part==='story-workflow')return json({workflow:null});if(part==='scenes/factions')return json({factions:[]});if(part==='attributes')return json({definitions:[]});
   if(['worlds','characters','items','scenes','settings'].includes(part))return json({[part]:[]});
  }
  unexpected.push({path,method});return json({error:'未声明的夹具接口'},404);
 };
 const root=createRoot(document.getElementById('app'));
 function App(){return <ThemeProvider attribute='class' themes={['paper','ink']} enableSystem={false} forcedTheme={options.theme||'paper'}><QueryClientProvider client={client}><div id='fixture-panel' style={{width:1000,height:900,position:'relative'}}><ChatPanel userId='fixture-author'/></div><Toaster/></QueryClientProvider></ThemeProvider>}
 document.documentElement.classList.toggle('ink',options.theme==='ink');document.documentElement.classList.toggle('paper',options.theme!=='ink');
 flushSync(()=>root.render(<App/>));
 return {calls,unexpected,bridgeCalls,
  response:(id,body,status=200)=>loads.set(id,{status,body}),
  request:id=>useChatStore.getState().requestConversation(id),
  state:()=>{const s=useChatStore.getState();return {conversationId:s.conversationId,recoveryStatus:s.recoveryStatus,requestedConversationId:s.requestedConversationId}},
  unmount:()=>{root.unmount();client.clear()},
 };
};
` }, bundle: true, platform: "browser", format: "esm", outfile: "chat-message-tone-fixture.js", external: ["/brand/*"], loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" }, define: { "process.env.NODE_ENV": '"development"', "process.env": '"{}"' }, minify: true, write: false, tsconfig: "tsconfig.json" }).then(result => ({ script: result.outputFiles!.find(file => file.path.endsWith(".js"))!.text, css: result.outputFiles!.find(file => file.path.endsWith(".css"))?.text ?? "" }))

const ZOD_JSON = JSON.stringify([{ expected: "number", code: "invalid_type", path: ["importance"], message: "Invalid input: expected number, received string" }], null, 2)
const BUSINESS_FAILURE = "“夺舍失败，元婴被囚”的世界线不存在"
const INTERNAL_SUMMARY = "内部步骤未完成"
const CLASSIFIED_BODY = "执行未完成，请核对状态后重试；持续出现请反馈"
const MUTED_INK = "rgb(154, 145, 138)"
const MUTED_PAPER = "rgb(125, 113, 87)"
const SUCCESS_INK = "rgb(124, 176, 131)"

const now = new Date("2026-12-08T10:00:00.000Z").toISOString()
const attempt = (id: string, messageId: string, extra: Record<string, unknown> = {}) => ({
  id, assistantMessageId: messageId, status: "failed", createdAt: now, endedAt: now,
  errorCode: "TOOL_FAILED", errorMessage: ZOD_JSON, hasWriteEffects: false, lastEventAt: now, lastProgressAt: now, stage: "done", ...extra,
})
const assistant = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: "ASSISTANT", content: "", createdAt: now, ...extra })

/** 一条会话覆盖：技术失败行、业务失败行、成功行、内部失败折叠、子代理中断行、回合失败卡、用户停止卡 */
function conversation(id: string) {
  return {
    conversation: { id, novelId: null, modelId: null, title: "合成会话" },
    messages: [
      { id: "m-user", role: "USER", content: "合成用户消息", createdAt: now },
      assistant("m-tools", {
        content: "合成助手正文",
        toolCalls: [
          { toolCallId: "tc-tech", toolName: "proposeNovelPlanning", input: { expectedVersion: 3, operations: [{ op: "put" }] }, output: { ok: false, message: ZOD_JSON } },
          { toolCallId: "tc-business", toolName: "getNovelPlanning", input: { includeSchema: false }, output: { ok: false, message: BUSINESS_FAILURE } },
          { toolCallId: "tc-done", toolName: "getOutline", input: {}, output: { ok: true, message: "已保存" } },
          { toolCallId: "tc-internal-1", toolName: "upsertTheme", input: { name: "甲" }, output: { ok: false, code: "TOOL_INPUT_INVALID", internal: true, message: "工具参数无效，本步未执行" } },
          { toolCallId: "tc-internal-2", toolName: "updateWorld", input: { name: "乙" }, output: { ok: false, code: "TOOL_INPUT_INVALID", internal: true, message: "工具参数无效，本步未执行" } },
          { toolCallId: "tc-subagent", toolName: "requestAIReview", input: { chapterId: "c1" }, output: { ok: false, message: "评审中断" } },
          { toolCallId: "tc-raw-input", toolName: "listCharacters", input: '{"limit":10}', output: { ok: false, message: "角色列表读取失败" } },
          { toolCallId: "tc-hidden-field", toolName: "listItems", input: {}, output: { ok: true, message: "已保存", result: ZOD_JSON } },
          { toolCallId: "tc-ok-tech", toolName: "getStoryWorkflow", input: {}, output: { ok: true, message: ZOD_JSON } },
        ],
      }),
      assistant("m-failed", { content: "", attempt: attempt("a-failed", "m-failed") }),
      assistant("m-stopped", { content: "", attempt: attempt("a-stopped", "m-stopped", { errorCode: "USER_STOPPED", errorMessage: "执行已停止，已保存的进度保留，可核对后继续" }) }),
      assistant("m-stopped-tech", { content: "", attempt: attempt("a-stopped-tech", "m-stopped-tech", { errorCode: "USER_STOPPED", errorMessage: ZOD_JSON }) }),
    ],
  }
}

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, timeout: 60_000 }) })
test.after(async () => { await browser?.close() })

async function frames(page: Page) { await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))) }

async function scenario(theme: "ink" | "paper", run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ["clipboard-read", "clipboard-write"] })
  const page = await context.newPage()
  const errors: string[] = []
  page.setDefaultTimeout(30_000)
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
    await page.goto("http://127.0.0.1:1/chat-message-tone-component")
    const fixtureBundle = await bundle
    await page.addStyleTag({ content: await stylesheet })
    if (fixtureBundle.css) await page.addStyleTag({ content: fixtureBundle.css })
    await page.addScriptTag({ content: fixtureBundle.script, type: "module" })
    await page.waitForFunction(() => typeof (window as any).mountChatTone === "function")
    await page.evaluate(theme => { (window as any).f = (window as any).mountChatTone({ theme }) }, theme)
    await page.waitForFunction(() => (window as any).f.state().recoveryStatus === "ready")
    await page.evaluate(body => { const f = (window as any).f; f.response("tone-conversation", body); f.request("tone-conversation") }, conversation("tone-conversation"))
    await page.waitForFunction(() => (window as any).f.state().conversationId === "tone-conversation")
    await page.getByText("合成助手正文").waitFor()
    await frames(page)
    await run(page)
    assert.deepEqual(await page.evaluate(() => (window as any).f.unexpected), [], "只允许使用已声明的本地夹具接口")
    assert.deepEqual(errors, [], "完整生产组件不得抛错")
  } finally {
    await page.evaluate(() => (window as any).f?.unmount()).catch(() => {})
    await context.close()
  }
}

const toolRow = (page: Page, label: string) => page.getByRole("button", { name: new RegExp("^" + label) })
const color = (locator: ReturnType<Page["locator"]>) => locator.evaluate(node => getComputedStyle(node).color)

test("B-01/B-02 技术失败行不渲染 JSON，摘要与 ✕ 为淡灰（玄墨）", () => scenario("ink", async page => {
  const row = toolRow(page, "提出剧情规划建议")
  await row.waitFor()
  const summary = row.locator("span.min-w-0").first()
  assert.equal((await summary.innerText()).trim(), INTERNAL_SUMMARY)
  assert.equal(await color(summary), MUTED_INK)
  assert.equal(await color(row.locator("svg").nth(1)), MUTED_INK)
  const body = await page.locator("body").innerText()
  for (const forbidden of ["invalid_type", '"expected"', "{"]) assert.equal(body.includes(forbidden), false, "界面不得出现 JSON 原文：" + forbidden)
}))

test("B-03 业务失败文案保留且为淡灰（玄墨）", () => scenario("ink", async page => {
  const row = toolRow(page, "读取世界线与叙事线")
  const summary = row.locator("span.min-w-0").first()
  assert.equal((await summary.innerText()).trim(), BUSINESS_FAILURE)
  assert.equal(await color(summary), MUTED_INK)
}))

test("B-04 成功行 ✓ 仍为 success 色（玄墨）", () => scenario("ink", async page => {
  const row = toolRow(page, "读取大纲")
  await row.waitFor()
  assert.equal(await color(row.locator("svg").nth(1)), SUCCESS_INK)
}))

test("B-05 展开区不渲染原文并给出隐藏说明", () => scenario("ink", async page => {
  const row = toolRow(page, "提出剧情规划建议")
  await row.click()
  await page.getByText("技术细节已隐藏，可点右上角复制原始数据查看。").waitFor()
  const detail = row.locator("xpath=following-sibling::div[1]")
  const text = await detail.innerText()
  assert.equal(text.includes("invalid_type"), false)
  assert.equal(text.includes(INTERNAL_SUMMARY), true)
  assert.equal(await detail.getByRole("button", { name: "复制原始数据" }).count(), 1)
}))

test("B-06 宣纸主题下失败行为淡灰", () => scenario("paper", async page => {
  const row = toolRow(page, "提出剧情规划建议")
  assert.equal(await color(row.locator("span.min-w-0").first()), MUTED_PAPER)
}))

test("B-07 回合失败卡：标题「生成未完成」、正文为分类文案、无 JSON、中性配色", () => scenario("ink", async page => {
  const card = page.locator('[role="status"]').filter({ hasText: "生成未完成" }).first()
  await card.waitFor()
  const text = await card.innerText()
  assert.equal(text.includes("生成未完成"), true)
  assert.equal(text.includes(CLASSIFIED_BODY), true)
  assert.equal(text.includes(INTERNAL_SUMMARY), false)
  assert.equal(text.includes("invalid_type"), false)
  assert.equal(await color(card.locator("div").first()), MUTED_INK)
  const border = await card.evaluate(node => getComputedStyle(node).borderTopColor)
  const destructiveMix = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--destructive").trim())
  assert.equal(border.includes("229"), false, "边框不得为 destructive 混色：" + border)
  assert.ok(destructiveMix.length > 0)
}))

test("B-08a/B-08b 用户停止类：中文文案原样、技术原文被净化", () => scenario("ink", async page => {
  const stopped = page.locator('[role="status"]').filter({ hasText: "执行已停止，已保存的进度保留" }).first()
  await stopped.waitFor()
  assert.equal((await stopped.innerText()).includes("执行已停止，已保存的进度保留"), true)
  const stoppedTech = page.locator('[role="status"]').filter({ hasText: INTERNAL_SUMMARY }).first()
  await stoppedTech.waitFor()
  assert.equal((await stoppedTech.innerText()).includes("invalid_type"), false)
}))

test("B-10 内部失败仍折叠为一行中性摘要", () => scenario("ink", async page => {
  await page.getByTestId("internal-failures-fold").waitFor()
  assert.equal(await page.getByText("有 2 个内部步骤未完成").count(), 1)
}))

test("B-14 原始字符串入参与技术原文字段的净化路径", () => scenario("ink", async page => {
  const rawRow = toolRow(page, "查看角色列表")
  await rawRow.click()
  const rawText = await rawRow.locator("xpath=following-sibling::div[1]").innerText()
  assert.equal(rawText.includes("参数未能解析（技术细节已隐藏）"), true)
  assert.equal(rawText.includes("limit"), false)

  const fieldRow = toolRow(page, "查看物品")
  await fieldRow.click()
  const fieldText = await fieldRow.locator("xpath=following-sibling::div[1]").innerText()
  assert.equal(fieldText.includes("（技术细节已隐藏）"), true)
  assert.equal(fieldText.includes("invalid_type"), false)

  const okTechRow = toolRow(page, "读取创作进度")
  assert.equal((await okTechRow.locator("span.min-w-0").first().innerText()).trim(), "执行完成")
}))

test("R-03 复制出口仍提供原始数据（工具行与失败卡）", () => scenario("ink", async page => {
  const row = toolRow(page, "提出剧情规划建议")
  await row.click()
  await row.locator("xpath=following-sibling::div[1]").getByRole("button", { name: "复制原始数据" }).click()
  const raw = await page.evaluate(() => navigator.clipboard.readText())
  const parsed = JSON.parse(raw) as { input: unknown; output: { message?: string } }
  assert.equal(parsed.output.message, ZOD_JSON)
  assert.equal(raw.includes("invalid_type"), true)
  const card = page.locator('[role="status"]').filter({ hasText: "生成未完成" }).first()
  await card.locator('button[title="复制错误详情"]').click()
  // Error details use the desktop clipboard bridge when available.
  assert.deepEqual(await page.evaluate(() => (window as any).f.bridgeCalls.at(-1)), ["writeClipboardText", ZOD_JSON])
}))

test("B-11 子代理中断行为淡灰", () => scenario("ink", async page => {
  const row = page.getByRole("button", { name: /评委子代理/ }).first()
  await row.waitFor()
  const text = (await row.innerText()).trim()
  assert.equal(text.includes("评委子代理"), true)
  assert.equal(text.includes("评审中断"), true)
  assert.equal(await color(row.locator("span").last()), MUTED_INK)
}))
