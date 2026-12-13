import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { readFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"

// 真实 CandidateActionPanel / content CandidatePanel / CandidateDrawCard / StoryTaskNavigationPanel
// 与真实 tailwind 样式；仅 HTTP 响应与合成数据受控。无监听服务、无模型、无 Key。
const test = Object.assign((name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 180_000 }, run), { before: nodeTest.before, after: nodeTest.after })

const cssPath = resolve("src/app/globals.css")
const stylesheet = (async () => (await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css + "\n" + await readFile("src/app/desktop.css", "utf8"))()
const bundle = build({ stdin: { loader: "tsx", sourcefile: "chat-message-tone-panels-fixture.tsx", resolveDir: process.cwd(), contents: `
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ThemeProvider} from 'next-themes';
import {CandidateActionPanel} from './src/components/chat/CandidateActionPanel';
import {CandidateDrawCard} from './src/components/chat/CandidateDrawCard';
import {StoryTaskNavigationPanel} from './src/components/chat/StoryTaskNavigationPanel';
import {CandidatePanel} from './src/components/content/CandidatePanel';
import {useChatStore} from './src/stores/chat';import {useTabsStore} from './src/stores/tabs';
import {useCardSelection} from './src/components/chat/use-card-selection';
globalThis.mountTonePanels=(options={})=>{
 sessionStorage.clear();localStorage.clear();
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:0},mutations:{retry:false}}});
 const unexpected=[];
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
 const hardChecks=[{code:'ENDING',hard:true,message:'候选稿缺少结尾段落'},{code:'WORD',hard:true,message:'字数低于下限'}];
 const candidate={id:'cand-1',chapterId:'chapter-1',status:'ready',content:'合成候选正文',contentHash:'a'.repeat(64),baseVersion:1,wordCount:120,variant:'polish',label:'忠实润色',checks:options.mode==='hard'?hardChecks:[],wordRequirement:null};
 const chapter={id:'chapter-1',title:'合成章',index:1,version:1,content:'合成正文',wordCount:100,status:'DRAFT'};
 window.fetch=async(input,init={})=>{
  const path=String(input),method=init.method||'GET';
  if(path==='/api/novels/novel-1/chapters/chapter-1/candidates/cand-1'&&method==='GET'){
   if(options.mode==='read-fail')return json({error:'合成读取候选失败'},500);
   return json({candidate});
  }
  if(path==='/api/novels/novel-1/chapters/chapter-1/candidates/cand-1/accept'&&method==='POST')return json({error:'合成采用失败'},500);
  if(path==='/api/novels/novel-1/chapters/chapter-1'&&method==='GET')return json({chapter});
  if(path==='/api/novels/novel-1'&&method==='GET')return json({novel:{id:'novel-1',title:'合成作品',characters:[],settings:[],volumes:[]}});
  if(path==='/api/models'&&method==='GET')return json({models:[],defaultModelId:null});
  if(path.startsWith('/api/novels/novel-1/comments')&&method==='GET')return json({threads:[]});
  if(path.startsWith('/api/novels/novel-1/score-report')&&method==='GET')return json({report:{targetType:'CHAPTER_CONTENT',targetId:'chapter-1',candidateId:'cand-1',score:null,reviewing:false,dimensions:[],agents:[],comments:[],contentEmpty:false,reviewTurnIds:[]}});
  unexpected.push({path,method});return json({error:'未声明的夹具接口'},404);
 };
 useChatStore.setState({accountId:'fixture-author',conversationId:'conv-1',draftNovelId:'novel-1',pendingQuestion:null,recoveryStatus:'ready',isGenerating:false});
 useTabsStore.setState({tabs:[],activeTabId:null});
 useCardSelection.setState({selection:{conversationId:'conv-1',novelId:'novel-1',chapterId:'chapter-1',candidateId:'cand-1',chapterTitle:'合成章',label:'候选稿'}});
 const draw={drawId:'draw-1',chapterId:'chapter-1',chapterTitle:'合成章',wordMin:2000,wordBudget:3000,basedOn:null,candidates:[{id:'cand-1',variant:'polish',label:'忠实润色',excerpt:'合成候选节选',wordCount:120,status:'ready',hardChecks:[]}],failures:[]};
 const pending={markerStyle:'letters',questions:[{question:'合成导航问题',options:['甲','乙']}],storyNavigation:{schemaVersion:2,title:'合成导航',score:null,threshold:0,targets:[{key:'chapter-outline:chapter-1',kind:'chapter-outline',title:'合成章',hash:'a'.repeat(64)}],choices:[],shortcuts:[{id:'shortcut-1',label:'合成快捷下一步',description:'',task:'discuss',accept:true}]}};
 const root=createRoot(document.getElementById('app'));
 function App(){return <ThemeProvider attribute='class' themes={['paper','ink']} enableSystem={false} forcedTheme={options.theme||'paper'}><QueryClientProvider client={client}>
  <div id='panels' className='chatpane flex flex-col gap-4 p-4'>
   {options.only==='action'&&<CandidateActionPanel novelId='novel-1' conversationId='conv-1'/>}
   {options.only==='content'&&<CandidatePanel novelId='novel-1' refId='cand-1' chapterId='chapter-1'/>}
   {options.only==='widgets'&&<>
     <CandidateDrawCard draw={draw} novelId='novel-1'/>
     <StoryTaskNavigationPanel pending={pending} onSubmit={async()=>{throw new Error('合成提交失败')}} onCancel={()=>{}}/>
   </>}
  </div></QueryClientProvider></ThemeProvider>}
 document.documentElement.classList.toggle('ink',options.theme==='ink');document.documentElement.classList.toggle('paper',options.theme!=='ink');
 flushSync(()=>root.render(<App/>));
 return {unexpected,unmount:()=>{root.unmount();client.clear()}};
};
` }, bundle: true, platform: "browser", format: "esm", outfile: "chat-message-tone-panels-fixture.js", external: ["/brand/*"], loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" }, define: { "process.env.NODE_ENV": '"development"', "process.env": '"{}"' }, minify: true, write: false, tsconfig: "tsconfig.json" }).then(result => ({ script: result.outputFiles!.find(file => file.path.endsWith(".js"))!.text, css: result.outputFiles!.find(file => file.path.endsWith(".css"))?.text ?? "" }))

const MUTED_INK = "rgb(154, 145, 138)"
const WARNING_INK = "rgb(217, 164, 91)"
const DESTRUCTIVE_INK = "rgb(229, 83, 75)"

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, timeout: 60_000 }) })
test.after(async () => { await browser?.close() })

async function frames(page: Page) { await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))) }
const color = (locator: ReturnType<Page["locator"]>) => locator.evaluate(node => getComputedStyle(node).color)

async function panelScenario(options: { only: "action" | "content" | "widgets"; mode?: "hard" | "clean" | "read-fail"; theme?: "ink" | "paper" }, run: (page: Page) => Promise<void>) {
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
    await page.goto("http://127.0.0.1:1/chat-message-tone-panels")
    const fixtureBundle = await bundle
    await page.addStyleTag({ content: await stylesheet })
    if (fixtureBundle.css) await page.addStyleTag({ content: fixtureBundle.css })
    await page.addScriptTag({ content: fixtureBundle.script, type: "module" })
    await page.waitForFunction(() => typeof (window as any).mountTonePanels === "function")
    await page.evaluate(options => { (window as any).f = (window as any).mountTonePanels(options) }, { only: options.only, mode: options.mode ?? "hard", theme: options.theme ?? "ink" })
    await frames(page)
    await run(page)
    assert.deepEqual(await page.evaluate(() => (window as any).f.unexpected), [], "只允许使用已声明的本地夹具接口")
    assert.deepEqual(errors, [], "完整生产组件不得抛错")
  } finally {
    await page.evaluate(() => (window as any).f?.unmount()).catch(() => {})
    await context.close()
  }
}

test("B-09 候选操作面板 ⚠ 提示行为警告黄，状态徽标仍为红色", () => panelScenario({ only: "action", mode: "hard" }, async page => {
  const panel = page.getByTestId("candidate-action-panel")
  await panel.waitFor()
  const warn = panel.getByText("⚠ 候选稿缺少结尾段落；字数低于下限")
  await warn.waitFor()
  assert.equal(await color(warn), WARNING_INK)
  assert.equal(await color(panel.getByText("未通过检查")), DESTRUCTIVE_INK)
}))

test("B-12 内容面板 ⚠ 提示行为警告黄且整块底色为警告色", () => panelScenario({ only: "content", mode: "hard" }, async page => {
  const warn = page.getByText("⚠ 候选稿缺少结尾段落").first()
  await warn.waitFor()
  assert.equal(await color(warn), WARNING_INK)
  const probes = await page.evaluate(() => {
    const warningNode = document.createElement("div")
    warningNode.className = "bg-warning/6"
    const destructiveNode = document.createElement("div")
    destructiveNode.className = "bg-destructive/6"
    document.body.append(warningNode, destructiveNode)
    const warning = getComputedStyle(warningNode).backgroundColor
    const destructive = getComputedStyle(destructiveNode).backgroundColor
    warningNode.remove()
    destructiveNode.remove()
    return { warning, destructive }
  })
  const container = warn.locator("xpath=..")
  const background = await container.evaluate(node => getComputedStyle(node).backgroundColor)
  assert.equal(background, probes.warning)
  assert.notEqual(background, probes.destructive)
}))

test("B-13a 候选操作面板读取失败提示为淡灰", () => panelScenario({ only: "action", mode: "read-fail" }, async page => {
  const alert = page.getByText("合成读取候选失败")
  await alert.waitFor()
  assert.equal(await color(alert), MUTED_INK)
}))

test("B-13b 候选操作面板选项下方的错误说明为淡灰", () => panelScenario({ only: "action", mode: "hard" }, async page => {
  const row = page.getByTestId("cap-option-adopt")
  await row.waitFor()
  const sub = row.locator("span.block").first()
  assert.equal((await sub.innerText()).includes("候选稿缺少结尾段落"), true)
  assert.equal(await color(sub), MUTED_INK)
}))

test("B-13c 候选操作面板操作失败提示为淡灰", () => panelScenario({ only: "action", mode: "clean" }, async page => {
  const row = page.getByTestId("cap-option-adopt")
  await row.waitFor()
  await row.click()
  const alert = page.getByText("合成采用失败")
  await alert.waitFor()
  assert.equal(await color(alert), MUTED_INK)
}))

test("B-13d 换一批字数范围错误为淡灰", () => panelScenario({ only: "widgets" }, async page => {
  await page.getByTestId("candidate-draw-redraw").hover()
  await page.getByTestId("redraw-settings").waitFor()
  await page.getByTestId("redraw-word-min").fill("5000")
  await page.getByTestId("redraw-word-max").fill("1000")
  const error = page.getByText("下限不能大于上限")
  await error.waitFor()
  assert.equal(await color(error), MUTED_INK)
}))

test("B-13e 任务导航面板错误提示为淡灰", () => panelScenario({ only: "widgets" }, async page => {
  await page.getByRole("button", { name: "合成快捷下一步" }).click()
  const error = page.getByText("合成提交失败")
  await error.waitFor()
  assert.equal(await color(error), MUTED_INK)
}))
