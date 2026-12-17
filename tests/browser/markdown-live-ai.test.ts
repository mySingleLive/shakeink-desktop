import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, card, clickCard, clickPanel, clickTableAi, command, doc, drag, panel, undoBar, until } from "../helpers/markdown-live-ai"
import { cellSel, clickCell, dragCells } from "../helpers/markdown-live-table"

// docs/630 test cases §3.12 (WB-220–WB-239, phase 7): the selection AI text host in the Markdown live preview
// (WYS-14/19/20/22). Real MarkdownEditor (live, ai) + Monaco + WorldPanel in Chromium; the endpoint
// /api/novels/novel-1/selection-ai is an SSE stand-in. Browser-simulation evidence only.
const built = bundle("markdown-live-ai", HARNESS + AI_PAGE + String.raw`
import {WorldPanel} from './src/components/content/WorldPanel';
import {ForeshadowPanel} from './src/components/content/ForeshadowPanel';
import {NarrativePanel} from './src/components/content/planning/PlanningWorkspace';
import {useStagedChangesStore} from './src/stores/staged-changes';
/* World PATCHes may go through the staged-save interceptor (stores/staged-changes.ts): sent plus staged requests. */
f.patches=end=>[...f.requests.filter(r=>r.method==='PATCH'&&r.path.endsWith(end)).map(r=>r.body),
 ...Object.values(useStagedChangesStore.getState().batches).flatMap(b=>b.changes.map(c=>c.request)).filter(r=>r.method==='PATCH'&&r.url.endsWith(end)).map(r=>r.body)];
f.worldSaves=()=>f.patches('/worlds/w1');
const now='2026-12-12T00:00:00.000Z';
f.world={id:'w1',novelId:'novel-1',parentId:null,name:'测试世界',description:'',updatedAt:now};
f.routes.push(async(method,path,body)=>{
 if(path==='/api/novels/novel-1/worlds')return Response.json({worlds:[f.world]});
 if(path==='/api/novels/novel-1/worlds/w1'&&method==='PATCH'){Object.assign(f.world,{description:body.description,updatedAt:'2026-12-12T00:00:01.000Z'});return Response.json({world:f.world})}
 if(path==='/api/novels/novel-1/foreshadows'&&method==='GET')return Response.json({foreshadows:[f.foreshadow]});
 if(path==='/api/novels/novel-1/foreshadows/f1'&&method==='PATCH'){Object.assign(f.foreshadow,body);return Response.json({foreshadow:f.foreshadow})}
 if(path==='/api/novels/novel-1/planning'&&method==='GET')return Response.json(f.planning);
 if(path==='/api/novels/novel-1/outline')return Response.json({volumes:[]});
 if(path==='/api/novels/novel-1')return Response.json({novel:{id:'novel-1',title:'测试作品',volumes:[],characters:[],settings:[],theme:null},jobs:[]});
});
f.foreshadow={id:'f1',novelId:'novel-1',title:'伏笔一',content:'',note:'伏笔备注。',expectation:'',plannedChapter:null,status:'PLANNED',touches:[],mentionCount:0,createdAt:now,updatedAt:now};
f.mountForeshadow=(text,height=760)=>{f.foreshadow.content=text;f.render(<div style={{height:'100%',display:'flex',flexDirection:'column',minHeight:0}}><ForeshadowPanel novelId='novel-1'/></div>,{width:1100,height})};
/* Review M2: the narrative view's perspective editor (PlanningWorkspace, .proseEdit). */
f.planning={version:1,data:{schemaVersion:1,worlds:[{id:'world-a',name:'主线'}],lines:[{id:'line-a',name:'主叙事线',primary:true}],
 events:[],periods:[],cards:[{id:'card-a',line:'line-a',title:'卡片一',tellings:[{id:'t-a',narrator:'旁白',intent:'视角一句戊己庚辛。'}]}],volumes:[],chapters:[],connections:[]},
 characters:[],materials:[],readonly:false,history:[],proposals:[]};
f.mountPlanning=()=>f.render(<div style={{height:'100%',display:'flex',flexDirection:'column',minHeight:0}}><NarrativePanel novelId='novel-1'/></div>,{width:1100,height:760});
/* Re-review N3: a ProseView-like pane: fixed height, overflow hidden, a 50 px header, a flex-1 body, an h-full shell. */
import {MarkdownEditor} from './src/components/editor/MarkdownEditor';
function Pane(p){const [value,setValue]=React.useState(p.value);
 return <div id='pane' style={{height:p.h,display:'flex',flexDirection:'column',overflow:'hidden'}}><div id='hdr' style={{height:50,flex:'none'}}><button type='button'>生成样文</button></div>
 <div style={{flex:'1 1 0',minHeight:0,padding:'0 16px 16px'}}><MarkdownEditor value={value} onChange={v=>{f.current=v;setValue(v)}} className='h-full' live={{ai:{novelId:'novel-1',kind:'prose'}}}/></div></div>}
f.mountPane=(h,value)=>{f.current=value;f.render(<Pane h={h} value={value}/>,{width:900,height:700})};
f.mountWorld=text=>{f.world.description=text;f.render(<div style={{height:'100%',display:'flex',flexDirection:'column',minHeight:0}}><WorldPanel novelId='novel-1' refId='w1'/></div>,{width:1100,height:760})};
`)
useBrowser()

const AI = { ai: { novelId: "novel-1", kind: "world" } }
const para = (n: number, len = 40) => `第${n}段` + "文字".repeat(len) + "。"
/** Long enough that both sides of a middle selection are cut to 1500 characters at paragraph boundaries. */
const LONG = ["# 世界", ...Array.from({ length: 30 }, (_, i) => para(i + 1)), "目标段戊己庚辛文字。", ...Array.from({ length: 30 }, (_, i) => para(i + 40))].join("\n\n")
const BODY = "# 标题\n\n第一段甲乙丙丁文字。\n\n第二段戊己庚辛文字。\n\n第三段末尾文字。"
const TABLE = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |\n| 玄水阁 | 中州 |"
const TDOC = "前文一段。\n\n" + TABLE + "\n\n后文一段。"
const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify({ width: 900, height: 600, live: AI, value: BODY, ...p })})`
const at = (text: string, needle: string) => text.replace(/\r\n/g, "\n").indexOf(needle)
const lastRequest = (ctx: Ctx) => ctx.ev<{ path: string; body: Record<string, unknown> }>("({path:f.streams.at(-1).path,body:f.streams.at(-1).request})")
const answer = async (ctx: Ctx, text: string) => { await ctx.ev(`(f.answer(${JSON.stringify(text)}),true)`); await until(ctx, "!!document.querySelector('.selection-ai-panel.done')", "done") }
/** Select `needle` in the live view and run a toolbar function; returns the request. */
async function runOn(ctx: Ctx, source: string, needle: string, fn = "润色") {
  const a = at(source, needle)
  await drag(ctx, a, a + needle.length)
  await clickCard(ctx, fn)
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.selection-ai-panel')", "request + panel")
  return lastRequest(ctx)
}
const undoDepth = (ctx: Ctx) => ctx.ev<number>("f.undoDepth(f.lv().state)")

test("WB-220: 预览中框选 → 润色（LF 与 CRLF）：端点、kind、shape、quote、前后文（≤1500 字、段落边界、源码子串）、modelId；流式显示；完成后可替换", async () => {
  for (const eol of ["\n", "\r\n"]) {
    const source = LONG.replace(/\n/g, eol)
    await scenario(built, { mount: harness({ value: source }) }, async ctx => {
      const r = await runOn(ctx, source, "戊己庚辛")
      assert.equal(r.path, "/api/novels/novel-1/selection-ai")
      const b = r.body as { kind: string; shape: string; quote: string; before: string; after: string; modelId: string; action: string }
      assert.deepEqual({ kind: b.kind, shape: b.shape, quote: b.quote, modelId: b.modelId, action: b.action }, { kind: "world", shape: "text", quote: "戊己庚辛", modelId: "m1", action: "polish" })
      const start = source.indexOf("戊己庚辛")
      assert.ok(Array.from(b.before).length <= 1500 && Array.from(b.after).length <= 1500, "≤ 1500 each side")
      assert.ok(source.slice(0, start).endsWith(b.before) && source.slice(start + 4).startsWith(b.after), "source substrings")
      assert.ok(b.before.trimStart().startsWith("第") && b.after.trimEnd().endsWith("。"), "cut at paragraph boundaries")
      if (eol === "\r\n") assert.ok(b.before.includes("\r\n"), "CRLF kept")
      await ctx.ev("(f.streams.at(-1).push('text-delta',{delta:'流式'}),true)")
      await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-stream')?.textContent.includes('流式')", "streamed text")
      await answer(ctx, "文字")
      assert.equal((await panel(ctx))!.replace, true)
    })
  }
})

test("WB-221: 替换：一次撤销记录、闪烁可见、撤销条、onChange；WorldPanel 按原方式自动保存", () => scenario(built, { mount: harness({}) }, async ctx => {
  await runOn(ctx, BODY, "戊己庚辛")
  await answer(ctx, "新的文字")
  const depth = await undoDepth(ctx)
  await clickPanel(ctx, "替换")
  const want = BODY.replace("戊己庚辛", "新的文字")
  assert.equal(await doc(ctx), want)
  assert.equal(await undoDepth(ctx), depth + 1, "one undo step")
  assert.equal(await ctx.ev("f.current"), want, "onChange")
  assert.equal(await ctx.ev("[...document.querySelectorAll('.cm-content mark.selection-ai-flash')].map(m=>m.textContent).join('')"), "新的文字", "flash")
  assert.ok((await undoBar(ctx))?.includes("已替换为润色结果"))
  assert.equal(await panel(ctx), null)
  // The undo bar stays 10 s (docs/612 §6.2), then goes.
  await ctx.page.waitForTimeout(9200)
  assert.ok(await undoBar(ctx), "still shown at 9.2 s")
  await until(ctx, "!document.querySelector('.selection-ai-undo')", "gone after 10 s", 2000)
}))

test("WB-221c: ForeshadowPanel 伏笔内容：替换只更新面板草稿（不发保存请求），保存时请求体为新源码", () => scenario(built, { mount: "window.f.mountForeshadow(" + JSON.stringify(BODY) + ")", ready: "document.querySelectorAll('[data-live-ai]').length===2" }, async ctx => {
  assert.equal(await ctx.ev("document.querySelector('[data-live-ai]').dataset.liveAi"), "foreshadow-content")
  await runOn(ctx, BODY, "戊己庚辛")
  assert.equal((await lastRequest(ctx)).body.kind, "foreshadow-content")
  await answer(ctx, "新的文字")
  await clickPanel(ctx, "替换")
  assert.equal(await ctx.ev("f.views()[0].state.sliceDoc()"), BODY.replace("戊己庚辛", "新的文字"))
  await ctx.page.waitForTimeout(1500)
  assert.equal(await ctx.ev("f.patches('/foreshadows/f1').length"), 0, "draft only, no save request")
  await ctx.page.getByRole("button", { name: "保存", exact: true }).click()
  await until(ctx, "f.patches('/foreshadows/f1').length>0", "save")
  assert.deepEqual(await ctx.ev("f.patches('/foreshadows/f1').at(-1)"), { content: BODY.replace("戊己庚辛", "新的文字") }, "the panel's own save body (changed fields only)")
}))

test("WB-221b: WorldPanel 世界观介绍：替换后按原方式自动保存（请求体为新源码）", () => scenario(built, { mount: "window.f.mountWorld(" + JSON.stringify(BODY) + ")", ready: "!!window.f.lv?.()&&window.f.lv().state.doc.toString().includes('戊己庚辛')" }, async ctx => {
  assert.equal(await ctx.ev("document.querySelector('[data-live-ai]')?.dataset.liveAi"), "world")
  await runOn(ctx, BODY, "戊己庚辛")
  assert.equal((await lastRequest(ctx)).body.kind, "world")
  await answer(ctx, "新的文字")
  await clickPanel(ctx, "替换")
  await until(ctx, "f.worldSaves().length>0", "autosave", 6000)
  const patch = await ctx.ev<{ description: string }>("f.worldSaves().at(-1)")
  assert.equal(patch.description, BODY.replace("戊己庚辛", "新的文字"))
}))

test("WB-222: 撤销条「撤销」（替换仍是栈顶）= 一次原生撤销；再按 ⌘Z 不会找回 AI 文字", () => scenario(built, { mount: harness({}) }, async ctx => {
  await runOn(ctx, BODY, "戊己庚辛"); await answer(ctx, "新的文字")
  const depth = await undoDepth(ctx)
  await clickPanel(ctx, "替换")
  await clickPanel(ctx, "撤销")
  assert.equal(await doc(ctx), BODY)
  assert.equal(await undoDepth(ctx), depth, "the native undo took exactly the replacement")
  assert.equal(await undoBar(ctx), null)
  await ctx.key("z", ["Meta"])
  assert.ok(!(await doc(ctx)).includes("新的文字"), "⌘Z does not bring the AI text back")
}))

test("WB-223: 替换后立即 ⌘Z（快捷键与菜单）恢复原文，撤销条消失", async () => {
  for (const how of ["key", "menu"]) {
    await scenario(built, { mount: harness({}) }, async ctx => {
      await runOn(ctx, BODY, "戊己庚辛"); await answer(ctx, "新的文字")
      await clickPanel(ctx, "替换")
      if (how === "key") await ctx.key("z", ["Meta"]); else await command(ctx, "text.undo")
      assert.equal(await doc(ctx), BODY, how)
      await until(ctx, "!document.querySelector('.selection-ai-undo')", "undo bar gone")
    })
  }
})

test("WB-224: 替换后切到代码视图：撤销条、菜单撤销、⌘Z 都恢复原文；之后再撤销不会找回 AI 文字", async () => {
  for (const how of ["bar", "menu", "key"]) {
    await scenario(built, { mount: harness({}) }, async ctx => {
      await runOn(ctx, BODY, "戊己庚辛"); await answer(ctx, "新的文字")
      await clickPanel(ctx, "替换")
      await ctx.page.locator(".desktop-markdown-editor").getByRole("button", { name: "代码", exact: true }).click()
      await until(ctx, "!!f.monaco()&&f.monaco().getModel().getValue().includes('新的文字')", "Monaco mounted")
      assert.ok(await undoBar(ctx), "the undo offer survives the view switch")
      if (how === "bar") await clickPanel(ctx, "撤销")
      else if (how === "menu") await command(ctx, "text.undo")
      else { await ctx.ev("(f.monaco().focus(),true)"); await ctx.key("z", ["Meta"]) }
      await until(ctx, "f.monaco().getModel().getValue()===" + JSON.stringify(BODY), `Monaco back to the original (${how})`)
      assert.equal(await ctx.ev("f.current"), BODY)
      await command(ctx, "text.undo"); await ctx.page.waitForTimeout(80)
      assert.ok(!(await ctx.ev<string>("f.monaco().getModel().getValue()")).includes("新的文字"), "undo again: no AI text")
      await ctx.page.locator(".desktop-markdown-editor").getByRole("button", { name: "预览", exact: true }).click()
      await until(ctx, "f.lv()?.state.sliceDoc()===" + JSON.stringify(BODY), "preview in sync")
      await ctx.key("z", ["Meta"])
      const after = await doc(ctx)
      assert.ok(!after.includes("新的文字") && after.split("戊己庚辛").length === 2, `preview ⌘Z neither restores the AI text nor duplicates the original (${after})`)
    })
  }
})

test("WB-224b: 预览中替换后切到分屏：撤销条、⌘Z（左侧 Monaco）、菜单撤销都恢复原文；回预览后 ⌘Z 原文只出现一次（不会写入两遍）", async () => {
  for (const how of ["bar", "key", "menu"]) {
    await scenario(built, { mount: harness({}) }, async ctx => {
      await runOn(ctx, BODY, "戊己庚辛"); await answer(ctx, "新的文字")
      await clickPanel(ctx, "替换")
      await ctx.page.locator(".desktop-markdown-editor").getByRole("button", { name: "分屏", exact: true }).click()
      await until(ctx, "!!f.monaco()&&f.monaco().getModel().getValue().includes('新的文字')", "split: Monaco mounted")
      if (how === "bar") await clickPanel(ctx, "撤销")
      else if (how === "menu") { await ctx.ev("(f.monaco().focus(),true)"); await command(ctx, "text.undo") }
      else { await ctx.ev("(f.monaco().focus(),true)"); await ctx.key("z", ["Meta"]) }
      await until(ctx, "f.monaco().getModel().getValue()===" + JSON.stringify(BODY) + "&&f.current===" + JSON.stringify(BODY), `back to the original (${how})`)
      await ctx.page.locator(".desktop-markdown-editor").getByRole("button", { name: "预览", exact: true }).click()
      await until(ctx, "f.lv()?.state.sliceDoc()===" + JSON.stringify(BODY), "preview in sync")
      // Undo further back in the preview: the original never appears twice, and nothing like it is saved.
      await clickAt(ctx.page, at(BODY, "末尾"))
      for (let i = 0; i < 3; i++) await ctx.key("z", ["Meta"])
      const after = await doc(ctx)
      assert.equal(after.split("戊己庚辛").length - 1, 1, `${how}: the original once (${after})`)
      assert.ok(!after.includes("新的文字"), `${how}: no AI text`)
      assert.equal((await ctx.ev<string>("f.current")).split("戊己庚辛").length - 1, 1, `${how}: the saved value too`)
    })
  }
})

test("WB-225: 替换后在别处编辑，撤销条消失", () => scenario(built, { mount: harness({}) }, async ctx => {
  await runOn(ctx, BODY, "戊己庚辛"); await answer(ctx, "新的文字")
  await clickPanel(ctx, "替换")
  assert.ok(await undoBar(ctx))
  await clickAt(ctx.page, at(BODY, "末尾"))
  await ctx.insert("增")
  await until(ctx, "!document.querySelector('.selection-ai-undo')", "undo bar gone after an edit")
}))

test("WB-226 / WB-227: 处理期间在选区外编辑仍替换到正确位置；改动选区原文则提示且替换禁用、可复制结果", () => scenario(built, { mount: harness({}) }, async ctx => {
  await runOn(ctx, BODY, "戊己庚辛")
  await clickAt(ctx.page, at(BODY, "第一段"))
  await ctx.insert("前插")
  await answer(ctx, "新的文字")
  await clickPanel(ctx, "替换")
  assert.equal(await doc(ctx), BODY.replace("第一段", "前插第一段").replace("戊己庚辛", "新的文字"))
  // WB-227
  const now = await doc(ctx)
  await runOn(ctx, now, "末尾")
  await clickAt(ctx.page, at(now, "末尾") + 1)
  await ctx.insert("改")
  await until(ctx, "document.querySelector('.selection-ai-panel')?.textContent.includes('已改动')", "warning while running")
  await answer(ctx, "结尾")
  const p = (await panel(ctx))!
  assert.ok(p.status.includes("已改动"), p.status)
  assert.equal(p.replace, false, "replace disabled")
  assert.ok(p.buttons.includes("复制结果"))
  await clickPanel(ctx, "复制结果")
  await until(ctx, "f.clipboardWrites.includes('结尾')", "copied")
}))

test("WB-228 / WB-229: 停止、继续（带 continuation）、重试、放弃；续写写回「原文 + 续写」", () => scenario(built, { mount: harness({}) }, async ctx => {
  await runOn(ctx, BODY, "戊己庚辛")
  await ctx.ev("(f.streams.at(-1).push('text-delta',{delta:'前半'}),true)")
  await until(ctx, "document.querySelector('.selection-ai-stream')?.textContent.includes('前半')", "partial")
  await clickPanel(ctx, "停止")
  assert.ok((await panel(ctx))!.status.includes("已停止"))
  assert.equal(await ctx.ev("f.streams.at(-1).aborted"), true)
  await clickPanel(ctx, "继续")
  await until(ctx, "f.streams.length===2", "resume request")
  assert.equal((await lastRequest(ctx)).body.continuation, "前半")
  await answer(ctx, "后半")
  assert.ok((await panel(ctx))!.text.includes("前半后半"))
  await clickPanel(ctx, "重试")
  await until(ctx, "f.streams.length===3", "retry request")
  assert.equal((await lastRequest(ctx)).body.continuation, undefined)
  await answer(ctx, "重来")
  await clickPanel(ctx, "放弃")
  assert.equal(await panel(ctx), null)
  assert.equal(await doc(ctx), BODY)
  // WB-229 续写
  await runOn(ctx, BODY, "戊己庚辛文字。", "续写")
  assert.equal((await lastRequest(ctx)).body.action, "continue")
  await answer(ctx, "续写的文字。")
  await clickPanel(ctx, "替换")
  assert.equal(await doc(ctx), BODY.replace("戊己庚辛文字。", "戊己庚辛文字。\n\n续写的文字。"))
}))

test("WB-230: 修改要求输入框宽 min(560, 编辑器宽 − 32)；⌘↓ 切换选择；Enter 执行", async () => {
  for (const width of [900, 540]) {
    await scenario(built, { mount: harness({ width }) }, async ctx => {
      const a = at(BODY, "戊己庚辛")
      await drag(ctx, a, a + 4)
      await clickCard(ctx, "输入修改要求")
      await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
      const w = await ctx.ev<number>("document.querySelector('.selection-ai-request').getBoundingClientRect().width")
      assert.ok(Math.abs(w - Math.min(560, width - 32)) <= 1, `width ${w}`)
      await ctx.insert("更克制")
      await ctx.key("ArrowDown", ["Meta"])
      await ctx.key("Enter")
      await until(ctx, "f.streams.length===1", "request")
      const body = (await lastRequest(ctx)).body
      assert.equal(body.action, "expand", "⌘↓ moved from 润色 to 扩写")
      assert.equal(body.requirement, "更克制")
    })
  }
})

test("WB-231 / WB-232: 无模型、选中超过 1 万字：卡片照常出现，AI 按钮禁用并提示；格式按钮可用", async () => {
  await scenario(built, { setup: "window.f.models=[]", mount: harness({}) }, async ctx => {
    const a = at(BODY, "戊己庚辛")
    await drag(ctx, a, a + 4)
    const s = await ctx.ev<{ disabled: boolean; title: string }[]>("[...document.querySelectorAll('.selection-ai-card .selection-ai-toolbar [data-fn]')].map(b=>({disabled:b.disabled,title:b.title}))")
    assert.equal(s.length, 3)
    for (const b of s) assert.deepEqual(b, { disabled: true, title: "请先在 设置 → 模型 中添加模型" })
    await clickCard(ctx, "粗体")
    assert.ok((await doc(ctx)).includes("**戊己庚辛**"), "format buttons still work")
  })
  const big = "长" + "字".repeat(10050) + "。"
  await scenario(built, { mount: harness({ value: big }) }, async ctx => {
    await drag(ctx, 0, big.length)
    const s = await ctx.ev<{ disabled: boolean; title: string }[]>("[...document.querySelectorAll('.selection-ai-card .selection-ai-toolbar [data-fn]')].map(b=>({disabled:b.disabled,title:b.title}))")
    for (const b of s) assert.deepEqual(b, { disabled: true, title: "选中文字超过 1 万字，请缩小范围" })
  })
})

test("WB-233: 单元格内选中文字 → 润色 → 替换：只替换该格这段文字", () => scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
  await clickCell(ctx, 0, 0)
  // Real mouse drag over 「天衡」 (the first two characters of 天衡宗).
  const pts = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const e=${cellSel(0, 0)},n=e.firstChild,r=document.createRange();r.setStart(n,0);r.setEnd(n,1);const a=r.getBoundingClientRect();r.setStart(n,1);r.setEnd(n,2);const b=r.getBoundingClientRect();return {a:{x:a.left+1,y:a.top+a.height/2},b:{x:b.right-1,y:b.top+b.height/2}}})()`)
  await ctx.page.mouse.move(pts.a.x, pts.a.y); await ctx.page.mouse.down(); await ctx.page.mouse.move(pts.b.x, pts.b.y, { steps: 5 }); await ctx.page.mouse.up(); await ctx.frames()
  await until(ctx, "f.card()?.variant==='cell'", "cell text card")
  await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length===1", "request")
  const r = await lastRequest(ctx)
  assert.equal(r.body.quote, "天衡")
  assert.equal(r.body.shape, "text")
  await answer(ctx, "玄天")
  await clickPanel(ctx, "替换")
  assert.equal(await doc(ctx), TDOC.replace("天衡宗", "玄天宗"))
}))

test("WB-234: 单元格框选（非整表）→ 润色：shape cells、quote 为表格行；行列一致逐格写回、⌘Z 撤销；不一致提示并禁用替换", () => scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
  await dragCells(ctx, [0, 0], [1, 1])
  await clickTableAi(ctx, "润色")
  await until(ctx, "f.streams.length===1", "request")
  let r = await lastRequest(ctx)
  assert.equal(r.body.shape, "cells")
  assert.equal(r.body.quote, "| 天衡宗 | 北境 |\n| 玄水阁 | 中州 |")
  await answer(ctx, "| 天衡 | 北境雪原 |\n| 玄水 | 中州腹地 |")
  // The word count is the selected cells', not the whole table's (code review phase 7 suggestion 3).
  assert.match((await panel(ctx))!.status, /原文 16 字 → 18 字/)
  await clickPanel(ctx, "替换")
  assert.equal(await doc(ctx), TDOC.replace("| 天衡宗 | 北境 |", "| 天衡 | 北境雪原 |").replace("| 玄水阁 | 中州 |", "| 玄水 | 中州腹地 |"))
  await clickAt(ctx.page, at(TDOC, "后文"))
  await ctx.key("z", ["Meta"])
  assert.equal(await doc(ctx), TDOC, "⌘Z undoes the replacement")
  // Mismatch
  await dragCells(ctx, [0, 0], [1, 1])
  await clickTableAi(ctx, "润色")
  await until(ctx, "f.streams.length===2", "request")
  await answer(ctx, "| 只有一格 |")
  const p = (await panel(ctx))!
  assert.ok(p.status.includes("结果的行列与所选单元格不一致，无法替换"), p.status)
  assert.equal(p.replace, false)
  assert.equal(await doc(ctx), TDOC)
  r = await lastRequest(ctx)
  assert.equal(r.body.shape, "cells")
}))

test("WB-235: 表格卡片未选文字 / 整表框选 → 扩写：shape table；处理期间表格源码不变；替换整表、⌘Z 恢复", async () => {
  for (const how of ["card", "whole"]) {
    await scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
      if (how === "card") await clickCell(ctx, 0, 1, { end: true })
      else await dragCells(ctx, [-1, 0], [1, 1])
      await clickTableAi(ctx, "扩写")
      await until(ctx, "f.streams.length===1", "request")
      const r = await lastRequest(ctx)
      assert.equal(r.body.shape, "table", how)
      assert.equal(r.body.quote, TABLE)
      assert.equal(await doc(ctx), TDOC, "table source unchanged while processing")
      const next = TABLE + "\n| 青云观 | 东海 |"
      await answer(ctx, next)
      await clickPanel(ctx, "替换")
      assert.equal(await doc(ctx), TDOC.replace(TABLE, next))
      await clickAt(ctx.page, at(TDOC, "后文"))
      await ctx.key("z", ["Meta"])
      assert.equal(await doc(ctx), TDOC)
    })
  }
})

test("WB-235b: 处理中与完成后，表格卡片的 AI 行不能发起或打开请求框", () => scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
  await clickCell(ctx, 0, 1, { end: true })
  await clickTableAi(ctx, "润色")
  await until(ctx, "f.streams.length===1", "request")
  const state = () => ctx.ev<{ enabled: string[]; titles: string[] }>("(()=>{const bs=[...document.querySelectorAll('.cm-md-table-bar .sai-toolbar button')];return {enabled:bs.filter(b=>!b.disabled).map(b=>(b.getAttribute('aria-label')||b.textContent).trim()),titles:bs.filter(b=>b.dataset.fn).map(b=>b.title)}})()")
  await ctx.ev("(f.streams[0].push('text-delta',{delta:'部分'}),true)")
  await clickCell(ctx, 0, 1, { end: true })
  let s = await state()
  assert.deepEqual(s.enabled, [], `running: nothing enabled (${s.enabled})`)
  assert.ok(s.titles.every(t => t.includes("正在处理")), s.titles.join("|"))
  assert.equal(await ctx.ev("f.streams[0].aborted"), false)
  await answer(ctx, TABLE.replace("北境", "北境雪原"))
  await clickCell(ctx, 0, 1, { end: true })
  s = await state()
  assert.deepEqual(s.enabled, [], "done: nothing enabled")
  assert.equal(await ctx.ev("f.streams.length"), 1)
  assert.ok(await ctx.ev("!!document.querySelector('.selection-ai-panel.done')"), "the finished result is kept")
}))

test("WB-235c: 整表与单元格「续写」：整表结果为完整表格（原有行 + 新行），直接替换；单元格结果每格为原文 + 续写", async () => {
  await scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
    await clickCell(ctx, 0, 1, { end: true })
    await clickTableAi(ctx, "续写")
    await until(ctx, "f.streams.length===1", "request")
    assert.deepEqual([(await lastRequest(ctx)).body.action, (await lastRequest(ctx)).body.shape], ["continue", "table"])
    const next = TABLE + "\n| 青云观 | 东海 |"
    await answer(ctx, next)
    assert.ok(!(await panel(ctx))!.text.includes("天衡宗天衡宗"), "the panel shows the result once")
    await clickPanel(ctx, "替换")
    assert.equal(await doc(ctx), TDOC.replace(TABLE, next), "one table, not the old one plus a new one")
  })
  await scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
    await dragCells(ctx, [0, 0], [1, 1])
    await clickTableAi(ctx, "续写")
    await until(ctx, "f.streams.length===1", "request")
    assert.equal((await lastRequest(ctx)).body.shape, "cells")
    await answer(ctx, "| 天衡宗，门下弟子三千 | 北境，终年积雪 |\n| 玄水阁，临水而居 | 中州 |")
    await clickPanel(ctx, "替换")
    assert.equal(await doc(ctx), TDOC.replace("| 天衡宗 | 北境 |", "| 天衡宗，门下弟子三千 | 北境，终年积雪 |").replace("| 玄水阁 | 中州 |", "| 玄水阁，临水而居 | 中州 |"))
  })
})

test("WB-235d: 整表结果不是完整的同列数表格（续写只给新行）：提示无法替换，替换禁用，文档不变（复审建议 1）", () => scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
  await clickCell(ctx, 0, 1, { end: true })
  await clickTableAi(ctx, "续写")
  await until(ctx, "f.streams.length===1", "request")
  await answer(ctx, "| 青云观 | 东海 |")
  const p = (await panel(ctx))!
  assert.ok(p.status.includes("结果不是与原表同列数的完整表格，无法替换"), p.status)
  assert.equal(p.replace, false)
  assert.equal(await doc(ctx), TDOC)
}))

test("WB-236: 代码视图（Monaco）框选 → 润色 → 替换经 Monaco executeEdits；撤销恢复", () => scenario(built, { mount: harness({ defaultMode: "edit" }), ready: "!!window.f.monaco()&&!!document.querySelector('.monaco-editor .view-lines')" }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await ctx.ev(`(()=>{const e=f.monaco(),m=e.getModel(),p=m.getPositionAt(${a}),q=m.getPositionAt(${a + 4});e.focus();e.setSelection({startLineNumber:p.lineNumber,startColumn:p.column,endLineNumber:q.lineNumber,endColumn:q.column});return true})()`)
  await until(ctx, "!!f.card()", "card")
  await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length===1", "request")
  assert.equal((await lastRequest(ctx)).body.quote, "戊己庚辛")
  await answer(ctx, "新的文字")
  await clickPanel(ctx, "替换")
  assert.equal(await ctx.ev("f.monaco().getModel().getValue()"), BODY.replace("戊己庚辛", "新的文字"))
  assert.equal(await ctx.ev("f.current"), BODY.replace("戊己庚辛", "新的文字"))
  await command(ctx, "text.undo")
  await until(ctx, "f.monaco().getModel().getValue()===" + JSON.stringify(BODY), "Monaco undo")
  assert.equal(await undoBar(ctx), null)
}))

// WB-237 (compact editors show 输入修改要求 as an icon) is superseded by docs/641: the field keeps its text at any
// editor width. See tests/browser/selection-toolbar-width.test.ts (STW-B02).

test("WB-238: 创作要求（无 live.ai）、只读编辑器：无卡片、无请求", async () => {
  for (const p of [{ live: {} }, { readOnly: true }]) {
    await scenario(built, { mount: harness(p) }, async ctx => {
      const a = at(BODY, "戊己庚辛")
      await drag(ctx, a, a + 4, { card: false })
      await ctx.page.waitForTimeout(450)
      assert.equal(await card(ctx), null)
      assert.equal(await ctx.ev("f.requests.filter(r=>r.path.endsWith('/selection-ai')).length"), 0)
    })
  }
})

test("WB-239: 处理中关闭面板（卸载）：请求中止，无错误", () => scenario(built, { mount: harness({}) }, async ctx => {
  await runOn(ctx, BODY, "戊己庚辛")
  await ctx.ev("(f.unmount(),true)")
  await until(ctx, "f.streams.at(-1).aborted===true", "aborted")
}))

test("WB-240（处理框位置）: 编辑器高 ≥ 300 px 时处理框在编辑器内、距底 16 px；< 300 px 时在编辑器下方", async () => {
  for (const height of [600, 220]) {
    await scenario(built, { mount: harness({ height }) }, async ctx => {
      await runOn(ctx, BODY, "戊己庚辛")
      await ctx.page.waitForTimeout(300) // the rise-in animation (0.18 s)
      const g = await ctx.ev<{ panel: { top: number; bottom: number }; editor: { top: number; bottom: number }; inside: boolean }>("(()=>{const p=document.querySelector('.selection-ai-panel').getBoundingClientRect(),e=document.querySelector('.desktop-markdown-editor').getBoundingClientRect();return {panel:{top:p.top,bottom:p.bottom},editor:{top:e.top,bottom:e.bottom},inside:!!document.querySelector('.desktop-markdown-editor .selection-ai-panel')}})()")
      if (height >= 300) { assert.equal(g.inside, true); assert.ok(Math.abs(g.editor.bottom - g.panel.bottom - 16) <= 1.5, `16 px from the bottom (${g.editor.bottom - g.panel.bottom})`) }
      else { assert.equal(g.inside, false); assert.ok(g.panel.top >= g.editor.bottom - 0.5, "below the editor") }
    })
  }
})

/** The outside slot's geometry for editor `editor` (a [data-live-ai] element expression) and the next field `next`. */
const slotBoxes = (ctx: Ctx, editor: string, next: string) => ctx.ev<{ editor: { top: number; bottom: number; height: number }; next: { top: number }; panel: { top: number; bottom: number; height: number } | null; hit: boolean | null; outside: boolean }>(`(()=>{
  const box=e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height}};
  const p=document.querySelector('.selection-ai-panel')??document.querySelector('.selection-ai-undo');let hit=null;
  if(p){const r=p.getBoundingClientRect(),x=r.left+r.width/2;hit=[r.top+4,r.top+r.height/2,r.bottom-4].every(y=>{const e=document.elementFromPoint(x,y);return !!e&&p.contains(e)})}
  return {editor:box(${editor}),next:box(${next}),panel:p?box(p):null,hit,outside:!!document.querySelector('.md-live-outside > .selection-ai-panel, .md-live-outside > .selection-ai-undo')}})()`)
/** Real drag over [a, b) in view i, then a card action; waits for the panel and finishes it. */
async function runInView(ctx: Ctx, i: number, a: number, b: number, kind: string) {
  await ctx.ev(`(f.view(${i}).dispatch({effects:f.EditorView.scrollIntoView(${a},{y:'center'})}),true)`); await ctx.frames()
  const p = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const v=f.view(${i}),a=v.coordsAtPos(${a},1),b=v.coordsAtPos(${b},-1);return {a:{x:a.left+1,y:(a.top+a.bottom)/2},b:{x:b.right-1,y:(b.top+b.bottom)/2}}})()`)
  await ctx.page.mouse.move(p.a.x, p.a.y); await ctx.page.mouse.down(); await ctx.page.mouse.move(p.b.x, p.b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
  await until(ctx, "!!f.card()", "selection card")
  await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.selection-ai-panel')", "request + panel")
  assert.equal((await lastRequest(ctx)).body.kind, kind)
  await answer(ctx, "新的文字")
  await ctx.page.waitForTimeout(300)
  await ctx.ev("(document.querySelector('.selection-ai-panel').scrollIntoView({block:'nearest'}),0)"); await ctx.frames()
}
/** The grow-mode assertions: the editor keeps its height, the panel sits between it and the next field, unclipped. */
function assertBelow(before: Awaited<ReturnType<typeof slotBoxes>>, open: Awaited<ReturnType<typeof slotBoxes>>, what: string) {
  assert.ok(open.panel && open.outside, `${what}: panel in the outside slot`)
  assert.ok(Math.abs(open.editor.height - before.editor.height) <= 1, `${what}: editor keeps its height (${before.editor.height} → ${open.editor.height})`)
  assert.ok(open.panel!.top >= open.editor.bottom - 0.5, `${what}: panel below the editor (${open.panel!.top} / ${open.editor.bottom})`)
  assert.ok(open.panel!.bottom <= open.next.top + 0.5, `${what}: the next field below the panel (${open.panel!.bottom} / ${open.next.top})`)
  assert.equal(open.hit, true, `${what}: the panel is not covered or clipped`)
}

// BUG-630-05 (WE-12 screenshot review): the 伏笔备注 editor (`h-40`, 160 px) put the panel outside, but the panel went
// into the same fixed-height shell, so the editor was squeezed to ~2 px and the panel covered 「状态」 and 「触点链」.
test("WB-240b（BUG-630-05）: 伏笔备注（160 px）框选润色：处理框在编辑器下方外侧完整可见，编辑器保持原高，下方字段随之下移、不被遮住", () => scenario(built, { mount: "window.f.mountForeshadow(" + JSON.stringify(BODY) + ")", ready: "document.querySelectorAll('[data-live-ai]').length===2" }, async ctx => {
  const NOTE = "document.querySelectorAll('[data-live-ai]')[1]"
  assert.equal(await ctx.ev(`${NOTE}.dataset.liveAi`), "foreshadow-note")
  const boxes = () => ctx.ev<{ editor: { top: number; bottom: number; height: number }; status: { top: number }; touches: { top: number }; panel: { top: number; bottom: number; height: number } | null; hit: boolean | null }>(`(()=>{
    const box=e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height}};
    const spans=[...document.querySelectorAll('span')],status=spans.find(s=>s.textContent==='状态：').parentElement,touches=spans.find(s=>s.textContent==='触点链');
    const p=document.querySelector('.selection-ai-panel');let hit=null;
    if(p){const r=p.getBoundingClientRect(),x=r.left+r.width/2;hit=[r.top+4,r.top+r.height/2,r.bottom-4].every(y=>{const e=document.elementFromPoint(x,y);return !!e&&p.contains(e)})}
    return {editor:box(${NOTE}),status:box(status),touches:box(touches),panel:p?box(p):null,hit}})()`)
  const before = await boxes()
  assert.ok(Math.abs(before.editor.height - 160) <= 1, `note editor ${before.editor.height} px`)
  // Real drag over 「伏笔备注」 in the note editor (view 1), then 润色 on its card.
  await ctx.ev("(f.view(1).dispatch({effects:f.EditorView.scrollIntoView(0,{y:'center'})}),true)"); await ctx.frames()
  const p = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>("(()=>{const v=f.view(1),a=v.coordsAtPos(0,1),b=v.coordsAtPos(4,-1);return {a:{x:a.left+1,y:(a.top+a.bottom)/2},b:{x:b.right-1,y:(b.top+b.bottom)/2}}})()")
  await ctx.page.mouse.move(p.a.x, p.a.y); await ctx.page.mouse.down(); await ctx.page.mouse.move(p.b.x, p.b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
  await until(ctx, "!!f.card()", "selection card")
  await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.selection-ai-panel')", "request + panel")
  assert.equal((await lastRequest(ctx)).body.kind, "foreshadow-note")
  await answer(ctx, "新的备注")
  await ctx.page.waitForTimeout(300)
  await ctx.ev("(document.querySelector('.selection-ai-panel').scrollIntoView({block:'nearest'}),0)"); await ctx.frames()
  const open = await boxes()
  assert.ok(open.panel, "panel shown")
  assert.equal(await ctx.ev("!!document.querySelector('.md-live-outside > .selection-ai-panel')"), true, "panel in the outside slot")
  assert.ok(Math.abs(open.editor.height - before.editor.height) <= 1, `editor keeps its height (${before.editor.height} → ${open.editor.height})`)
  assert.ok(open.panel!.top >= open.editor.bottom - 0.5, `panel below the editor (${open.panel!.top} / ${open.editor.bottom})`)
  assert.ok(open.panel!.bottom <= open.status.top + 0.5, `「状态」 below the panel (${open.panel!.bottom} / ${open.status.top})`)
  assert.ok(open.panel!.bottom <= open.touches.top + 0.5, `「触点链」 below the panel (${open.panel!.bottom} / ${open.touches.top})`)
  assert.equal(open.hit, true, "the panel is not covered or clipped")
  // 替换: the undo bar takes the slot, same layout; 撤销 on it empties the slot and gives the layout back.
  await clickPanel(ctx, "替换")
  await until(ctx, "!!document.querySelector('.md-live-outside > .selection-ai-undo')", "undo bar outside")
  await ctx.frames()
  const undo = await ctx.ev<{ top: number; bottom: number }>("(()=>{const r=document.querySelector('.selection-ai-undo').getBoundingClientRect();return {top:r.top,bottom:r.bottom}})()")
  const replaced = await boxes()
  assert.ok(Math.abs(replaced.editor.height - before.editor.height) <= 1, `editor keeps its height with the undo bar (${replaced.editor.height})`)
  assert.ok(undo.top >= replaced.editor.bottom - 0.5 && undo.bottom <= replaced.status.top + 0.5, "undo bar between the editor and 「状态」")
  await clickPanel(ctx, "撤销")
  await until(ctx, "!document.querySelector('.selection-ai-undo')&&!document.querySelector('.selection-ai-panel')", "slot empty")
  await ctx.frames()
  assert.equal(await ctx.ev("f.view(1).state.sliceDoc()"), "伏笔备注。", "undone")
  const after = await boxes()
  assert.ok(Math.abs(after.editor.height - before.editor.height) <= 1, `editor height after closing ${after.editor.height}`)
  assert.ok(Math.abs((after.status.top - after.editor.bottom) - (before.status.top - before.editor.bottom)) <= 1, "fields back under the editor")
  assert.equal(await ctx.ev(`${NOTE}.parentElement.hasAttribute('data-outside')`), false)
}))

// Real Electron WE-12: the 302 px panel under 伏笔备注 opened partly below the viewport (bottom 942 > 900) and nothing
// scrolled it in. The v23 README says nothing about it; the panel's scroll container now scrolls just enough.
test("WB-240c（WE-12）: 小编辑器的处理框打开（及完成后变高）时，所在滚动容器只滚到处理框完整可见", () => scenario(built, { mount: "window.f.mountForeshadow(" + JSON.stringify(BODY) + ",560)", ready: "document.querySelectorAll('[data-live-ai]').length===2" }, async ctx => {
  const NOTE = "document.querySelectorAll('[data-live-ai]')[1]"
  // Scroll the note editor near the bottom of its scroll container, so a 300 px panel under it cannot fit.
  const scroller = `(()=>{let e=${NOTE}.parentElement;while(e&&!(e.scrollHeight>e.clientHeight&&/(auto|scroll)/.test(getComputedStyle(e).overflowY)))e=e.parentElement;return e})()`
  assert.ok(await ctx.ev(`!!${scroller}`), "the note editor sits in a scroll container")
  await ctx.ev(`(()=>{const s=${scroller},n=${NOTE}.getBoundingClientRect(),c=s.getBoundingClientRect();s.scrollTop+=n.bottom-(c.bottom-20);return 0})()`); await ctx.frames()
  const view = await ctx.ev<{ bottom: number }>(`(()=>{const c=${scroller}.getBoundingClientRect();return {bottom:Math.min(c.bottom,innerHeight)}})()`)
  await ctx.ev("(f.view(1).focus(),0)")
  const p = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>("(()=>{const v=f.view(1),a=v.coordsAtPos(0,1),b=v.coordsAtPos(4,-1);return {a:{x:a.left+1,y:(a.top+a.bottom)/2},b:{x:b.right-1,y:(b.top+b.bottom)/2}}})()")
  await ctx.page.mouse.move(p.a.x, p.a.y); await ctx.page.mouse.down(); await ctx.page.mouse.move(p.b.x, p.b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
  await until(ctx, "!!f.card()", "selection card")
  const top0 = await ctx.ev<number>(`${scroller}.scrollTop`)
  await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.md-live-outside > .selection-ai-panel')", "panel outside")
  const fits = (what: string) => until(ctx, `(()=>{const r=document.querySelector('.selection-ai-panel').getBoundingClientRect();return r.bottom<=${view.bottom}+0.5&&r.top>=0})()`, what, 3000)
  await fits("the opened panel scrolled into view")
  const top1 = await ctx.ev<number>(`${scroller}.scrollTop`)
  assert.ok(top1 > top0, `the container scrolled (${top0} → ${top1})`)
  // Just enough: the panel's bottom ends at the visible bottom (not centred, not to the top).
  const gap = await ctx.ev<number>(`${view.bottom}-document.querySelector('.selection-ai-panel').getBoundingClientRect().bottom`)
  assert.ok(gap >= -0.5 && gap <= 12, `scrolled just enough (gap ${gap})`)
  // The panel grows when done (stream 160 → 260 px): still fully visible.
  await answer(ctx, "新的备注")
  await ctx.page.waitForTimeout(400)
  await fits("the grown panel stays in view")
  assert.ok(await ctx.ev<number>(`${scroller}.scrollTop`) > top1, "scrolled again for the growth")
}))

test("WB-240d（审核）: 伏笔内容（docs/648 随内容撑开）框选润色：处理框在编辑器下方外侧，编辑器保持原高，「备注」随之下移", () => scenario(built, { mount: "window.f.mountForeshadow(" + JSON.stringify(BODY) + ")", ready: "document.querySelectorAll('[data-live-ai]').length===2" }, async ctx => {
  const EDITOR = "document.querySelectorAll('[data-live-ai]')[0]", NEXT = "[...document.querySelectorAll('div')].find(d=>d.textContent.startsWith('备注（')&&!d.children.length)"
  assert.equal(await ctx.ev(`${EDITOR}.dataset.liveAi`), "foreshadow-content")
  const before = await slotBoxes(ctx, EDITOR, NEXT)
  // docs/648: the editor's height follows its content (at least the 256 px minimum), it no longer has a fixed 256 px box.
  const contentH = await ctx.ev<number>(`${EDITOR}.querySelector('.cm-content').getBoundingClientRect().height`)
  assert.ok(before.editor.height >= 255 && Math.abs(before.editor.height - 2 - contentH) <= 2, `content editor ${before.editor.height} px hugs its content (${contentH})`)
  const a = BODY.indexOf("戊己庚辛")
  await runInView(ctx, 0, a, a + 4, "foreshadow-content")
  assertBelow(before, await slotBoxes(ctx, EDITOR, NEXT), "伏笔内容")
}))

test("WB-240e（审核 M2）: 叙事规划视角讲述意图（真实 PlanningWorkspace）框选润色：处理框不被外框裁掉，「替换」可点", () => scenario(built, { mount: "window.f.mountPlanning()", ready: "!!document.querySelector('button[aria-label=\"卡片一更多操作\"]')" }, async ctx => {
  await ctx.page.locator('button[aria-label="卡片一更多操作"]').click()
  await ctx.page.getByRole("menuitem", { name: "编辑", exact: true }).click()
  await until(ctx, "!!document.querySelector('[data-live-ai=\"planning-intent\"]')&&f.view(0)?.state.doc.toString().includes('戊己庚辛')", "perspective editor")
  const EDITOR = "document.querySelector('[data-live-ai=\"planning-intent\"]')", NEXT = "[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('引用与讲述设置'))"
  const before = await slotBoxes(ctx, EDITOR, NEXT)
  assert.ok(Math.abs(before.editor.height - 218) <= 1, `perspective editor ${before.editor.height} px (220 px with the wrapper border, as before)`)
  const text = "视角一句戊己庚辛。", a = text.indexOf("戊己庚辛")
  await runInView(ctx, 0, a, a + 4, "planning-intent")
  assertBelow(before, await slotBoxes(ctx, EDITOR, NEXT), "叙事规划视角")
  await clickPanel(ctx, "替换")
  await until(ctx, "f.view(0).state.doc.toString()==='视角一句新的文字。'", "replaced (the button was reachable)")
}))

// Review S1: a shell sized by its parent (h-full in a fixed-height flex box, like ProseView) cannot grow: the editor makes
// room for the panel instead, and follows a resize while the panel is open (no stale height).
test("WB-240f（审核 S1）: 由父元素定高的小编辑器（h-full，260 px）：处理框在编辑器下方，编辑器让出空间；打开期间外框变高到 700 px 时处理框回到编辑器内、编辑器填满，再变矮时回到下方", () => scenario(built, { mount: harness({ height: 260, value: BODY }) }, async ctx => {
  const EDITOR = "document.querySelector('[data-live-ai]')", NEXT = "document.getElementById('panel')"
  const a = BODY.indexOf("戊己庚辛")
  await drag(ctx, a, a + 4); await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.md-live-outside > .selection-ai-panel')", "panel outside")
  await answer(ctx, "新的文字"); await ctx.page.waitForTimeout(300)
  const geo = () => ctx.ev<{ editor: number; editorBottom: number; panelTop: number; panelBottom: number; box: number; boxBottom: number; fit: boolean; grow: boolean }>(`(()=>{const e=${EDITOR}.getBoundingClientRect(),p=document.querySelector('.selection-ai-panel').getBoundingClientRect(),b=${NEXT}.getBoundingClientRect(),sh=${EDITOR}.parentElement;
    return {editor:e.height,editorBottom:e.bottom,panelTop:p.top,panelBottom:p.bottom,box:b.height,boxBottom:b.bottom,fit:sh.hasAttribute('data-fit'),grow:sh.hasAttribute('data-outside')}})()`)
  const small = await geo()
  assert.deepEqual([small.fit, small.grow], [true, false], "fit mode for a parent-sized shell")
  assert.ok(small.panelTop >= small.editorBottom - 0.5, "panel below the editor")
  assert.ok(small.editor >= 95.5, `the editor keeps a readable minimum (${small.editor})`)
  // Taller than 300 px: the panel goes into the editor (16 px above its bottom, v18) and the editor fills the box.
  await ctx.ev("(document.getElementById('panel').style.height='700px',0)"); await ctx.frames(); await ctx.page.waitForTimeout(300) // rise-in animation
  const tall = await geo()
  assert.deepEqual([tall.fit, tall.grow], [false, false])
  assert.ok(Math.abs(tall.editor - tall.box) <= 1, `the editor fills the 700 px box (${tall.editor}), no stale height`)
  assert.ok(Math.abs(tall.editorBottom - tall.panelBottom - 16) <= 1.5, `panel inside the editor, 16 px from its bottom (${tall.editorBottom - tall.panelBottom})`)
  // Back under 300 px: outside again, the editor makes room.
  await ctx.ev("(document.getElementById('panel').style.height='240px',0)"); await ctx.frames(); await ctx.page.waitForTimeout(300)
  const again = await geo()
  assert.deepEqual([again.fit, again.grow], [true, false])
  assert.ok(again.panelTop >= again.editorBottom - 0.5 && again.editor >= 95.5, `panel below the editor again (${again.editor})`)
  await ctx.ev("(document.getElementById('panel').style.height='260px',0)"); await ctx.frames()
  await clickPanel(ctx, "放弃")
  await until(ctx, "!document.querySelector('.selection-ai-panel')", "closed"); await ctx.frames()
  const closed = await ctx.ev<{ editor: number; box: number; attrs: boolean }>(`(()=>{const e=${EDITOR};return {editor:e.getBoundingClientRect().height,box:${NEXT}.getBoundingClientRect().height,attrs:e.parentElement.hasAttribute('data-fit')||e.parentElement.hasAttribute('data-outside')}})()`)
  assert.equal(closed.attrs, false); assert.ok(Math.abs(closed.editor - closed.box) <= 1, `the editor fills the box again (${closed.editor} / ${closed.box})`)
}))

// Re-review N3: under ~400 px the fit layout cannot hold the panel, and scrollIntoView scrolled the overflow-hidden pane
// (its header left the view). Only an overflow-y auto/scroll container scrolls; the slot scrolls inside itself, so the
// panel's header and its buttons stay in the pane.
test("WB-240g（复审 N3）: overflow:hidden 的 330 px 面板（标题栏 + h-full 外壳）：不滚动面板，标题栏仍在，处理框标题行与「替换」「放弃」可点", () => scenario(built, { mount: "window.f.mountPane(330," + JSON.stringify(BODY) + ")" }, async ctx => {
  const a = BODY.indexOf("戊己庚辛")
  await drag(ctx, a, a + 4); await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.md-live-outside > .selection-ai-panel')", "panel outside")
  await answer(ctx, "新的文字"); await ctx.page.waitForTimeout(400)
  const g = await ctx.ev<{ scrolled: string[]; hdr: number; pane: { top: number; bottom: number }; editor: number; buttons: Record<string, boolean> }>(`(()=>{const pane=document.getElementById('pane'),pr=pane.getBoundingClientRect();
    const scrolled=[...pane.querySelectorAll('*'),pane].filter(e=>e.scrollTop>0&&getComputedStyle(e).overflowY==='hidden').map(e=>e.className||e.id);
    const hit=b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!e&&b.contains(e)&&r.top>=pr.top&&r.bottom<=pr.bottom};
    const buttons={};for(const b of document.querySelectorAll('.selection-ai-panel button'))buttons[b.textContent.trim()]=hit(b);
    return {scrolled,hdr:document.getElementById('hdr').getBoundingClientRect().top-pr.top,pane:{top:pr.top,bottom:pr.bottom},editor:document.querySelector('[data-live-ai]').getBoundingClientRect().height,buttons}})()`)
  assert.deepEqual(g.scrolled, [], "no overflow-hidden ancestor scrolled")
  assert.equal(g.hdr, 0, "the pane's header stays at its top")
  assert.ok(g.editor >= 95.5, `the editor keeps its minimum (${g.editor})`)
  assert.equal(g.buttons["替换"], true, "替换 reachable"); assert.equal(g.buttons["放弃"], true, "放弃 reachable")
  await clickPanel(ctx, "替换")
  await until(ctx, "f.current.includes('新的文字')", "replaced")
}))

// Third review S1: at 200 px the fit layout left the panel ~40 px and its buttons were clipped. The editor's minimum
// gives way before the panel's title and buttons do.
test("WB-240h（第三轮 S1）: overflow:hidden 的 200 px 面板（标题栏 + h-full 外壳）：处理框的「放弃」「重试」「替换」仍在面板内可点", () => scenario(built, { mount: "window.f.mountPane(200," + JSON.stringify(BODY) + ")" }, async ctx => {
  const a = BODY.indexOf("戊己庚辛")
  await drag(ctx, a, a + 4); await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.md-live-outside > .selection-ai-panel')", "panel outside")
  await answer(ctx, "新的文字"); await ctx.page.waitForTimeout(400)
  const g = await ctx.ev<{ hdr: number; editor: number; buttons: Record<string, boolean> }>(`(()=>{const pane=document.getElementById('pane'),pr=pane.getBoundingClientRect();
    const hit=b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!e&&b.contains(e)&&r.top>=pr.top&&r.bottom<=pr.bottom};
    const buttons={};for(const b of document.querySelectorAll('.selection-ai-panel button'))buttons[b.textContent.trim()]=hit(b);
    return {hdr:document.getElementById('hdr').getBoundingClientRect().top-pr.top,editor:document.querySelector('[data-live-ai]').getBoundingClientRect().height,buttons}})()`)
  assert.equal(g.hdr, 0)
  assert.ok(g.editor >= 39.5, `the editor keeps a small minimum (${g.editor})`)
  assert.deepEqual(g.buttons, { 放弃: true, 重试: true, 替换: true }, JSON.stringify(g))
  await clickPanel(ctx, "替换")
  await until(ctx, "f.current.includes('新的文字')", "replaced")
}))

// Sixth review N4: while the table is split (the cursor in the last source row), the first drag inside a cell selected
// nothing: the handoff's preventDefault stopped the native text drag, so the cell text card (WB-233's entry) never
// showed. The first drag must give the same selection and card as on a whole table.
test("WB-233b（第六轮 N4）: 切分状态下第一次在单元格「天衡宗」内拖选「天衡」：选中文字与格内文字卡片都与不切分时相同", async () => {
  const out: { sel: string; variant: string | null; active: string | null }[] = []
  for (const split of [false, true]) await scenario(built, { mount: harness({ value: TDOC }) }, async ctx => {
    const end = TDOC.indexOf("| 玄水阁 | 中州 |") + "| 玄水阁 | 中州 |".length
    await clickAt(ctx.page, 1)
    if (split) { await ctx.ev(`(f.lv().dispatch({selection:{anchor:${end}}}),0)`); await ctx.frames(); assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table tr').length"), 2, "split: the last row is source") }
    const pts = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const e=${cellSel(0, 0)},n=e.firstChild,r=document.createRange();r.setStart(n,0);r.setEnd(n,1);const a=r.getBoundingClientRect();r.setStart(n,1);r.setEnd(n,2);const b=r.getBoundingClientRect();return {a:{x:a.left+1,y:a.top+a.height/2},b:{x:b.right-1,y:b.top+b.height/2}}})()`)
    await ctx.page.mouse.move(pts.a.x, pts.a.y); await ctx.page.mouse.down(); await ctx.page.mouse.move(pts.b.x, pts.b.y, { steps: 5 }); await ctx.page.mouse.up(); await ctx.frames()
    await ctx.page.waitForTimeout(400) // the card appears after the selection settles
    out.push({ sel: await ctx.ev("getSelection().toString()"), variant: await ctx.ev("f.card()?.variant??null"), active: await ctx.ev("document.activeElement?.textContent?.trim()??null") })
  })
  assert.deepEqual(out[0], { sel: "天衡", variant: "cell", active: "天衡宗" }, "whole table (control)")
  assert.deepEqual(out[1], out[0], "split table: same selection and card")
})
