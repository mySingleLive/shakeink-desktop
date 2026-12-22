import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { build } from "esbuild"
import { chromium, expect, type Browser, type Page } from "@playwright/test"

// Production ChatPanel, StagedSaveSurface, stores and useAgentChat. The fixture
// provides synthetic responses, including a controllable tool-result stream.
const fixture = `
import {StagedSaveSurface} from './src/components/content/StagedSaveSurface'
const tab={id:'character:a',novelId:'n',type:'character',refId:'a',title:'甲'}
const stage=useStagedChangesStore, chat=useChatStore
window.mountManual=()=>{
 const f=mountChatDiagram(),root=createRoot(document.getElementById('panel'))
 const sent=[],skips=[],fetch0=window.fetch
 useTabsStore.setState({tabs:[tab],activeTabId:tab.id})
 let reject=false,ask=null
 const question=()=>{
   const {turnId}=f.streamIds()
   const interaction={id:'ia',revision:1,state:'pending',kind:'question',payload:{questions:[{question:'确认保存关系修改？',options:['取消本次提交','强制继续']}]}}
   ask={turnId,interaction}
   f.push({type:'data-interaction',data:interaction})
 }
 window.fetch=async(path,init)=>{
   if(path==='/api/chat' && init?.method==='POST'){
     sent.push(JSON.parse(init.body))
     if(reject){reject=false;return Response.json({error:'示例发送失败'},{status:400})}
   }
   if(ask && path==='/api/chat/turns/'+ask.turnId+'/interaction'){
     skips.push(JSON.parse(init.body))
     const result=await fetch0('/api/chat/turns/'+ask.turnId)
     ask=null
     return result
   }
   const result=await fetch0(path,init)
   if(ask && path==='/api/chat/turns/'+ask.turnId){
     const data=await result.json()
     return Response.json({...data,turn:{...data.turn,status:'waiting_user',interaction:ask.interaction}})
   }
   return result
 }
 const change=(id='a',key=tab.id,novelId='n',note='传递密信')=>{
   stage.getState().record(key,novelId,'甲',{
     targetKind:'CHARACTER',targetId:id,targetLabel:id,novelId,op:'modify',updatedAt:Date.now(),
     request:{url:'/api/novels/'+novelId+'/characters/'+id,method:'PATCH',body:{expectedVersion:1,relationships:[{target:'乙',description:note}]}},
     items:[{key:id+':relationships',field:'relationships',fieldLabel:'关系',summary:'甲 · 关系',before:'乙 · 旧识',after:'乙 · 同门 — '+note}]
   })
 }
 const select=(novelId='n',withModel=true)=>{
    chat.setState({draftNovelId:novelId,modelChoice:{modelId:withModel?'11111111-1111-4111-8111-111111111111':null,effort:null},modelChoiceExplicit:true})
 }
 const receipt=(ids=['a'])=>{
   const {turnId,attemptId}=f.streamIds()
   const push=event=>f.push({...event,turnId,attemptId})
   const shared={toolCallId:'save',toolName:'commitStagedChanges'}
   push({type:'tool-input-start',...shared})
   push({type:'tool-input-available',input:{},...shared})
   push({type:'tool-output-available',...shared,output:{ok:true,committed:ids.map(targetId=>({targetId,targetKind:'CHARACTER',op:'modify'})),conflicts:[],errors:[]}})
 }
 root.render(<StagedSaveSurface tab={tab}><div/></StagedSaveSurface>)
 return {...f,sent,skips,change,question,tabs:useTabsStore,select,reject:()=>reject=true,chat,stage,receipt,done:()=>{f.push({type:'finish'});f.end()},nonce:()=>chat.getState().chatFocusNonce}
}
`
let browser: Browser, script: string
test.before(async () => {
  const source = await readFile("tests/browser/ai-markdown-rich-chat-fixture.tsx", "utf8")
  const result = await build({
    stdin: { loader: "tsx", contents: source + fixture, resolveDir: process.cwd() },
    bundle: true,
    platform: "browser",
    format: "esm",
    outfile: "manual.js",
    external: ["/brand/*"],
    loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" },
    define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" },
    minify: true,
    write: false,
    tsconfig: "tsconfig.json",
  })
  script = result.outputFiles.find((f) => f.path.endsWith(".js"))!.text
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.SHAKEINK_TEST_CHROMIUM || undefined,
  })
})
test.after(async () => browser?.close())
async function run(check: (p: Page) => Promise<void>) {
  const p = await browser.newPage()
  const errors: string[] = []
  p.on("pageerror", (e) => errors.push(e.message))
  try {
    p.setDefaultTimeout(12000)
    await p.route("**/*", (r) =>
      r.request().isNavigationRequest()
        ? r.fulfill({ contentType: "text/html", body: "<div id='panel'></div><div id='app'></div>" })
        : r.abort(),
    )
    await p.goto("http://localhost/")
    await p.addScriptTag({ content: script, type: "module" })
    await p.waitForFunction("typeof window.mountManual === 'function'")
    await p.evaluate("window.f=mountManual();void 0")
    await p.waitForFunction("f.modelsLoaded() && f.state().recoveryStatus==='ready'")
    await p.evaluate("f.select(); f.change()")
    await check(p)
    assert.deepEqual(errors, [])
  } finally {
    if (errors.length) console.error(errors)
    await p.close()
  }
}
const arm = (p: Page) => p.getByTestId("staged-edit-button").click()
const send = (p: Page) => p.getByTestId("staged-send-button").click()
const opened = (p: Page) => p.waitForFunction("f.streamOpen()")
const idle = (p: Page) => p.waitForFunction("!f.state().isGenerating")
test("M2 修改请求对话焦点，顶栏只发送该角色的批次，受理后等待实际提交", () =>
  run(async (p) => {
    const before = await p.evaluate<number>(
      "f.change('b','character:b');f.stage.getState().confirm('character:b');f.chat.setState({draft:'另有草稿'});f.nonce()",
    )
    await arm(p)
    assert.ok((await p.evaluate<number>("f.nonce()")) > before)
    await p.evaluate(
      "document.querySelector('[data-testid=staged-send-button]').click();document.querySelector('[data-testid=staged-send-button]')?.click()",
    )
    await opened(p)
    assert.deepEqual(await p.evaluate("f.sent.map(b=>[b.novelId,b.stagedChanges.map(c=>c.batchKey)])"), [
      ["n", ["character:a"]],
    ])
    assert.equal(await p.evaluate("f.state().draft"), "另有草稿")
    await expect(p.locator("#panel")).toContainText("AI 正在处理")
    await p.evaluate("f.receipt();f.end()")
    await idle(p)
    assert.equal(await p.evaluate("f.tabs.getState().activeTabId"), "character:a")
    assert.deepEqual(await p.evaluate("Object.keys(f.stage.getState().batches)"), ["character:b"])
  }))
test("M2 受理后没有工具回执时保留原批次，输入框重试只清除成功项", () =>
  run(async (p) => {
    await p.evaluate("f.change('b')")
    await arm(p)
    await send(p)
    await opened(p)
    await p.evaluate("f.done()")
    await idle(p)
    await expect(p.getByTestId("staged-send-button")).toContainText("重新发送")
    await p.locator("#app button[aria-label=发送]").click()
    await opened(p)
    await p.evaluate("f.receipt(['a']);f.done()")
    await idle(p)
    assert.deepEqual(await p.evaluate("f.stage.getState().batches['character:a']?.changes.map(c=>c.targetId)"), [
      "b",
    ])
    assert.equal(await p.evaluate("f.sent.length"), 2)
  }))
test("M2 输入框同时存在普通与关系气泡，仅提交关系气泡", () =>
  run(async (p) => {
    await arm(p)
    await p.evaluate(`
    const other={...f.stage.getState().batches['character:a'].changes[0],
      targetId:'other',items:[{key:'other:name',field:'name',fieldLabel:'名',summary:'名字'}],
      request:{url:'/api/novels/n/characters/other',method:'PATCH',body:{name:'其他名字'}}}
    f.stage.getState().record('character:other','n','其他',other)
    f.stage.getState().confirm('character:other')
  `)
    await p.locator("#app button[aria-label=发送]").click()
    await opened(p)
    assert.deepEqual(await p.evaluate("f.sent[0].stagedChanges.map(c=>c.batchKey)"), ["character:a"])
    await p.evaluate("f.receipt();f.done()")
    await idle(p)
    assert.deepEqual(await p.evaluate("f.stage.getState().chips.map(c=>c.batchKey)"), ["character:other"])
  }))
test("M2 缺模型与提交前失败提供可重试反馈，新编辑不被旧回执清除", () =>
  run(async (p) => {
    await p.evaluate("f.select('n',false)")
    await arm(p)
    await send(p)
    await expect(p.locator("#panel")).toContainText("选择聊天模型")
    assert.equal(await p.evaluate("f.sent.length"), 0)
    await p
      .getByRole("menuitem", { name: /合成组件模型/ })
      .first()
      .click()
    await p.evaluate("f.reject()")
    await send(p)
    await expect(p.getByTestId("staged-send-button")).toContainText("重新发送")
    await send(p)
    await opened(p)
    await p.evaluate("f.change('a','character:a','n','新修改');f.receipt();f.done()")
    await idle(p)
    assert.equal(
      await p.evaluate(
        "f.stage.getState().batches['character:a']?.changes[0].request.body.relationships[0].description",
      ),
      "新修改",
    )
  }))
test("M2 不在当前作品对话中误发其他作品的气泡", () =>
  run(async (p) => {
    await arm(p)
    await p.evaluate(
      "f.select('other');f.change('c','character:c','other');f.stage.getState().confirm('character:c');f.chat.setState({conversationId:'other-chat'})",
    )
    await send(p)
    await expect(p.locator("#panel")).toContainText("作品")
    assert.equal(await p.evaluate("f.sent.length"), 0)
    assert.equal(await p.evaluate("f.stage.getState().chips.length"), 2)
  }))

test("M2 关系摘要可核对改前改后，返回编辑可重新确认，空会话绑定当前作品", () =>
  run(async (p) => {
    await p.evaluate("f.select(null)")
    await p.getByTestId("staged-relationship-summary").click({ timeout: 2000 })
    const detail = p.getByRole("dialog", { name: "手动修改详情" })
    await expect(detail).toContainText("旧识")
    await expect(detail).toContainText("同门")
    await p.keyboard.press("Escape")
    await arm(p)
    await expect(p.getByTestId("staged-chip")).toHaveCount(1)
    await p.getByRole("button", { name: "返回编辑" }).click()
    await expect(p.getByTestId("staged-chip")).toHaveCount(0)
    await arm(p)
    await send(p)
    await opened(p)
    assert.equal(await p.evaluate("f.sent[0].novelId"), "n")
    await expect(p.getByTestId("staged-chip")).toHaveCount(0)
    await p.evaluate("f.receipt();f.done()")
    await idle(p)
    await expect(p.getByTestId("staged-edit-button")).toHaveCount(0)
    await expect(p.getByTestId("staged-send-button")).toHaveCount(0)
  }))

for (const choice of ["强制继续", "取消本次提交"])
  test("M2 风险问答只携带明确同意的原关系批次 · " + choice, () =>
    run(async (p) => {
      await arm(p)
      await send(p)
      await opened(p)
      await p.evaluate("f.question();f.done()")
      await idle(p)
      await p.evaluate("f.change('b','character:b');f.stage.getState().confirm('character:b')")
      await p.getByText(choice, { exact: true }).last().click()
      if (choice === "取消本次提交") {
        await p.waitForFunction("f.skips.length===1 && !f.state().pendingQuestion")
        assert.equal(await p.evaluate("f.skips[0].action"), "skip")
        assert.equal(await p.evaluate("f.sent.length"), 1)
        assert.deepEqual(await p.evaluate("Object.keys(f.stage.getState().batches)"), [
          "character:a",
          "character:b",
        ])
        return
      }
      await opened(p)
      assert.equal(await p.evaluate("f.sent[1].interaction.turnId"), "turn-stream-1")
      assert.deepEqual(await p.evaluate("f.sent[1].stagedChanges?.map(c=>c.batchKey)"), ["character:a"])
      await p.evaluate("f.receipt()")
      await p.evaluate("f.done()")
      await idle(p)
      assert.deepEqual(await p.evaluate("Object.keys(f.stage.getState().batches)"), ["character:b"])
    }),
  )
