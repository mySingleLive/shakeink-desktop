import test from "node:test"
import assert from "node:assert/strict"
import { assertLineProbe, bundle, HARNESS, lineProbe, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"

// docs/630 test cases §3.11 (WB-200–WB-208, phase 6): comments in the live preview (WYS-21). Real WorldPanel (world
// description, LF) and SettingPanel → SettingContentEditor (text setting, CRLF), plus the MarkdownEditor harness,
// in Chromium with the shared live-preview fixture. Comment and panel endpoints are in-memory stubs that record
// request bodies. Browser-simulation evidence only.
const built = bundle("markdown-live-comments", HARNESS + String.raw`
import {WorldPanel} from './src/components/content/WorldPanel';
import {ForeshadowPanel} from './src/components/content/ForeshadowPanel';
import {NarrativePanel} from './src/components/content/planning/PlanningWorkspace';
import {ProseView} from './src/components/content/scenario/prose/ProseView';
import {useStagedChangesStore} from './src/stores/staged-changes';
f.staged=()=>Object.values(useStagedChangesStore.getState().batches).flatMap(b=>b.changes.map(c=>c.request));
const now='2026-12-12T00:00:00.000Z';
const WORLD='# 世界\n\n第一段甲乙丙丁文字。\n\n第二段戊己庚辛文字。\n\n| 列一 | 列二 |\n| --- | --- |\n| 甲 | 乙 |\n\n末段文字。';
const SETTING='第一行文字。\r\n\r\n第二段戊己庚辛文字。\r\n\r\n末段。';
f.WORLD=WORLD;f.SETTING=SETTING;
const db=f.db={
 world:{id:'w1',novelId:'n1',parentId:null,name:'测试世界',description:WORLD,updatedAt:now},
 settings:[{id:'s1',type:'POWER_SYSTEM',name:'力量体系',content:{text:SETTING},version:1,worldId:'w1',parentId:null}],
 foreshadows:[{id:'f1',novelId:'n1',title:'伏笔一',content:'伏笔内容甲乙丙丁。',note:'伏笔备注。',expectation:'',plannedChapter:null,status:'PLANNED',touches:[],mentionCount:0,createdAt:now,updatedAt:now}],
 planning:{version:1,data:{schemaVersion:1,worlds:[{id:'world-a',name:'主线'}],lines:[{id:'line-a',name:'主叙事线',primary:true}],
  events:[],periods:[],cards:[{id:'card-a',line:'line-a',title:'卡片一',tellings:[{id:'t-a',narrator:'旁白',intent:'讲述意图甲乙丙丁。'}]}],volumes:[],chapters:[],connections:[]},
  characters:[],materials:[],readonly:false,history:[],proposals:[]},
 lab:{id:'lab1',novelId:'n1',title:'试验场',cast:[],sceneIds:[],premise:'',prose:'样文正文甲乙丙丁。',proseAt:null,status:'active',createdAt:now,updatedAt:now},
 threads:[],seq:0,
};
/* A top-level thread anchored to quote at source offset start (null quote: a whole-text comment). */
f.thread=(id,targetType,targetId,source,quote,start,extra={})=>({id,novelId:'n1',targetType,targetId,parentId:null,quote,
 prefix:quote?source.slice(Math.max(0,start-32),start):null,suffix:quote?source.slice(start+quote.length,start+quote.length+32):null,
 startOffset:quote?start:null,endOffset:quote?start+quote.length:null,authorType:'USER',authorId:'u1',authorName:'作者',content:'评论'+id,
 status:'OPEN',reviewId:null,createdAt:now,updatedAt:now,replies:[],...extra});
f.commentRequests=()=>f.requests.filter(r=>r.path.includes('/comments')&&r.method!=='GET').map(r=>({method:r.method,path:r.path,body:r.body}));
f.routes.push(async(method,path,body,url)=>{
 if(path==='/api/novels/n1/comments'&&method==='GET'){const q=new URL(url,'http://x').searchParams;return Response.json({threads:db.threads.filter(t=>t.targetType===q.get('targetType')&&t.targetId===q.get('targetId'))})}
 if(path==='/api/novels/n1/comments'&&method==='POST'){const id='new'+(++db.seq),src=body.targetType==='WORLD'?db.world.description:db.settings[0].content.text;
  db.threads.push(f.thread(id,body.targetType,body.targetId,src,body.quote,body.startOffset,{content:body.content}));return Response.json({comment:{id}})}
 let m=path.match(/^\/api\/novels\/n1\/comments\/([^/]+)\/replies$/);
 if(m&&method==='POST'){const t=db.threads.find(x=>x.id===m[1]);t.replies.push({...t,id:'r'+(++db.seq),parentId:t.id,quote:null,content:body.content,replies:undefined});return Response.json({comment:{}})}
 m=path.match(/^\/api\/novels\/n1\/comments\/([^/]+)\/apply$/);
 if(m){const t=db.threads.find(x=>x.id===m[1]);
  if(method==='GET')return Response.json({text:db.world.description,baseline:{version:null,updatedAt:db.world.updatedAt,hash:'h0'},commentUpdatedAt:t.updatedAt});
  if(body.action==='prepare')return Response.json({prepared:{id:'p1',baseline:body.baseline}});
  db.world.description=f.applied;db.world.updatedAt='2026-12-12T00:00:05.000Z';
  return Response.json({receipt:{version:null,updatedAt:db.world.updatedAt,hash:'h1',operationId:body.operationId,targetType:'WORLD',targetId:'w1',snapshotId:'snap'},text:f.applied,committed:true})}
 m=path.match(/^\/api\/novels\/n1\/comments\/([^/]+)$/);
 if(m&&method==='PATCH'){const t=db.threads.find(x=>x.id===m[1]);Object.assign(t,body,{updatedAt:'2026-12-12T00:00:02.000Z'});return Response.json({comment:t})}
 if(m&&method==='DELETE'){db.threads=db.threads.filter(x=>x.id!==m[1]);return new Response(null,{status:204})}
 if(path==='/api/novels/n1/worlds')return Response.json({worlds:[db.world]});
 if(path==='/api/novels/n1/worlds/w1'&&method==='PATCH'){Object.assign(db.world,{description:body.description,name:body.name,updatedAt:'2026-12-12T00:00:01.000Z'});return Response.json({world:db.world})}
 if(path==='/api/novels/n1/settings'&&method==='GET')return Response.json({settings:db.settings});
 if(path==='/api/novels/n1/settings/s1'&&method==='PATCH'){const s=db.settings[0];Object.assign(s,{name:body.name,content:body.content,version:s.version+1});return Response.json({setting:s,cascadeJobId:null,cascadeAffectedCount:0})}
 if(path==='/api/novels/n1/foreshadows'&&method==='GET')return Response.json({foreshadows:db.foreshadows});
 if(path==='/api/novels/n1/outline')return Response.json({volumes:[]});
 if(path==='/api/novels/n1/planning'&&method==='GET')return Response.json(db.planning);
 if(path==='/api/novels/n1')return Response.json({novel:{id:'n1',title:'测试作品',volumes:[],characters:[],settings:[],theme:null},jobs:[]});
});
const fill={height:'100%',display:'flex',flexDirection:'column',minHeight:0};
f.mountPanel=kind=>f.render({world:<div style={fill}><WorldPanel novelId='n1' refId='w1'/></div>,foreshadow:<div style={fill}><ForeshadowPanel novelId='n1'/></div>,
 planning:<div style={fill}><NarrativePanel novelId='n1'/></div>,prose:<div style={fill}><ProseView novelId='n1' labId='lab1' detail={{scenario:db.lab,turns:[],nodes:[],cards:[]}}/></div>}[kind],{width:1100,height:760});
/* The visible live view (WorldPanel keeps hidden surfaces mounted). */
f.lv=()=>f.views().find(v=>v.dom.getClientRects().length>0);
f.src=(v,p)=>p+(v.state.lineBreak==='\r\n'?v.state.doc.lineAt(p).number-1:0);
f.marks=id=>{const v=f.lv(),ms=[...v.contentDOM.querySelectorAll('mark.text-comment-anchor[data-thread-id="'+id+'"]')];
 if(!ms.length)return null;const last=ms.at(-1);
 return {text:ms.map(m=>m.textContent).join(''),start:f.src(v,v.posAtDOM(ms[0],0)),end:f.src(v,v.posAtDOM(last,last.childNodes.length)),
  toggle:!!last.parentElement.querySelector('.text-comment-anchor-toggle[data-thread-id="'+id+'"]')||last.nextElementSibling?.matches('.text-comment-anchor-toggle[data-thread-id="'+id+'"]')}};
/* The expand/collapse icon of a thread: whether it is drawn, and the block (table / diagram / line text) right before
   its row when it sits in a row of its own after a block (review phases 4–6 M1). */
f.toggleAt=id=>{const v=f.lv(),b=v.contentDOM.querySelector('.text-comment-anchor-toggle[data-thread-id="'+id+'"]');if(!b)return null;
 const top=[...v.contentDOM.children].find(c=>c.contains(b));let prev=top.previousElementSibling;
 while(prev&&prev.classList.contains('cm-live-comment-toggles'))prev=prev.previousElementSibling;
 return {visible:b.getClientRects().length>0,row:top.classList.contains('cm-live-comment-toggles'),
  after:!top.classList.contains('cm-live-comment-toggles')?null:prev?.classList.contains('cm-md-table-wrap')?'table':prev?.classList.contains('cm-md-diagram')?'diagram':prev?.textContent??null,
  rowText:top.classList.contains('cm-live-comment-toggles')?top.textContent:null}};
/* Block (table / diagram) or line text right before a comment widget. */
f.widgetAfter=key=>{const v=f.lv(),w=v.contentDOM.querySelector('.cm-live-comment[data-comment-key="'+key+'"]');if(!w)return null;
 let prev=w.previousElementSibling;while(prev&&(prev.classList.contains('cm-live-comment-toggles')||prev.classList.contains('cm-live-comment')))prev=prev.previousElementSibling;
 return prev?.classList.contains('cm-md-table-wrap')?'table':prev?.classList.contains('cm-md-diagram')?'diagram':prev?.textContent??null};
/* The comment widget of key (thread id or "composer"): the text of the source line right before it. */
f.widget=key=>{const v=f.lv(),w=v.contentDOM.querySelector('.cm-live-comment[data-comment-key="'+key+'"]');if(!w)return null;
 let prev=w.previousElementSibling;while(prev&&!prev.classList.contains('cm-line'))prev=prev.previousElementSibling;
 const lines=[...v.contentDOM.children].filter(c=>c.classList.contains('cm-line')||c.classList.contains('cm-live-comment')||c.querySelector('table'));
 return {after:prev?.textContent??null,text:w.textContent,live:w.hasAttribute('data-live-widget'),afterLast:lines.indexOf(w)>lines.findLastIndex(c=>c.classList.contains('cm-line'))}};
`)
useBrowser()

const LIVE = ".desktop-markdown-editor[data-live-editor]"
const until = async (ctx: Ctx, expr: string, what: string, timeout = 8000) => { await ctx.page.waitForFunction(`(()=>{const f=window.f;return ${expr}})()`, undefined, { timeout }).catch(() => { throw new Error(`timed out: ${what}`) }) }
const command = (ctx: Ctx, id: string) => ctx.page.evaluate(id => { window.dispatchEvent(new CustomEvent("desktop:command", { detail: id })) }, id).then(() => ctx.page.waitForTimeout(150))
/** Real mouse drag in the visible live view from LF position a to b. */
async function drag(ctx: Ctx, a: number, b: number) {
  await ctx.ev(`(f.lv().dispatch({effects:f.EditorView.scrollIntoView(${a},{y:'center'})}),true)`); await ctx.frames()
  const p = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const v=f.lv(),a=v.coordsAtPos(${a},1),b=v.coordsAtPos(${b},-1);return {a:{x:a.left+1,y:(a.top+a.bottom)/2},b:{x:b.right-1,y:(b.top+b.bottom)/2}}})()`)
  await ctx.page.mouse.move(p.a.x, p.a.y); await ctx.page.mouse.down()
  await ctx.page.mouse.move(p.b.x, p.b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
  const sel = await ctx.ev<{ from: number; to: number }>("(()=>{const s=f.lv().state.selection.main;return {from:s.from,to:s.to}})()")
  assert.deepEqual(sel, { from: a, to: b }, "drag selection")
}
const lfIndex = (source: string, needle: string) => source.replace(/\r\n/g, "\n").indexOf(needle)
const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify({ width: 900, height: 600, ...p })})`
const TARGET = { novelId: "n1", targetType: "WORLD", targetId: "w1" }
const UNIQUE = "前文一段。\n\n| 名称 | 说明 |\n| --- | --- |\n| 天衡宗 | 唯一词 |\n\n后文一段。"
const BODY = "# 标题\n\n第一段甲乙丙丁文字，较长的一段正文。\n\n第二段戊己庚辛文字。\n\n第三段末尾。"
const seed = (threads: string) => `window.f.db.threads=[${threads}]`
const worldThread = (id: string, quote: string | null, extra = "{}") => `f.thread(${JSON.stringify(id)},'WORLD','w1',f.WORLD,${JSON.stringify(quote)},${quote ? `f.WORLD.indexOf(${JSON.stringify(quote)})` : 0},${extra})`
const bodyThread = (id: string, quote: string, extra = "{}") => `f.thread(${JSON.stringify(id)},'WORLD','w1',${JSON.stringify(BODY)},${JSON.stringify(quote)},${JSON.stringify(BODY)}.indexOf(${JSON.stringify(quote)}),${extra})`
const openSetting = async (ctx: Ctx) => {
  await ctx.page.getByRole("button", { name: "力量体系 v1", exact: true }).click()
  await until(ctx, "f.lv()?.state.doc.toString().includes('第二段戊己庚辛')", "setting editor")
}

test("WB-200: 已有线程（LF 世界观与 CRLF 文本设定）：锚点、气泡、展开/收起、孤儿与整体评论在文末", () => scenario(built, {
  setup: `window.f.db.threads=[${worldThread("t1", "甲乙丙丁")},${worldThread("t2", "已删除的文字")},${worldThread("t3", null)},f.thread('s-t1','SETTING','s1',f.SETTING,'戊己庚辛',f.SETTING.indexOf('戊己庚辛'))]`,
  mount: "window.f.mountPanel('world')",
}, async ctx => {
  await until(ctx, "!!f.marks('t1')", "world anchor")
  const world = await ctx.ev<string>("f.WORLD")
  const m = await ctx.ev<{ text: string; start: number; end: number; toggle: boolean }>("f.marks('t1')")
  assert.deepEqual({ text: m.text, start: m.start, end: m.end }, { text: "甲乙丙丁", start: world.indexOf("甲乙丙丁"), end: world.indexOf("甲乙丙丁") + 4 }, "mark = resolveAnchor source range")
  assert.equal(m.toggle, true, "expand/collapse icon at the anchor end")
  await until(ctx, "!!f.widget('t1')&&f.widget('t1').text.includes('评论t1')", "t1 bubble")
  const bubble = await ctx.ev<{ after: string; live: boolean }>("f.widget('t1')")
  assert.equal(bubble.after, "第一段甲乙丙丁文字。", "bubble after the anchor's last line"); assert.equal(bubble.live, true, "data-live-widget")
  await until(ctx, "!!f.widget('t2')&&!!f.widget('t3')", "orphan + whole bubbles")
  for (const id of ["t2", "t3"]) {
    const w = await ctx.ev<{ text: string; afterLast: boolean }>(`f.widget('${id}')`)
    assert.ok(w.text.includes(`评论${id}`)); assert.equal(w.afterLast, true, `${id} gathered at the end`)
  }
  assert.ok((await ctx.ev<{ text: string }>("f.widget('t2')")).text.includes("原文已改动"), "orphan badge (same CommentBubble)")
  assert.ok(!(await ctx.ev<{ text: string }>("f.widget('t3')")).text.includes("原文已改动"), "whole-text comment is not an orphan")
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), world, "comments never rewrite the document")
  // The icon collapses and expands the bubble (same semantics as the old preview).
  await ctx.page.locator(`${LIVE} .text-comment-anchor-toggle[data-thread-id="t1"]`).click(); await ctx.frames()
  await until(ctx, "!f.widget('t1')", "collapsed")
  await ctx.page.locator(`${LIVE} .text-comment-anchor-toggle[data-thread-id="t1"]`).click()
  await until(ctx, "!!f.widget('t1')", "expanded again")

  // CRLF: the text setting.
  await openSetting(ctx)
  await until(ctx, "!!f.marks('s-t1')", "setting anchor")
  const setting = await ctx.ev<string>("f.SETTING")
  const s = await ctx.ev<{ text: string; start: number; end: number }>("f.marks('s-t1')")
  assert.deepEqual({ text: s.text, start: s.start, end: s.end }, { text: "戊己庚辛", start: setting.indexOf("戊己庚辛"), end: setting.indexOf("戊己庚辛") + 4 }, "CRLF: source offsets count \\r\\n")
  await until(ctx, "f.widget('s-t1')?.after==='第二段戊己庚辛文字。'", "setting bubble after the anchor line")
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), setting, "CRLF document unchanged")
}))

// Review phases 4–6 M1: anchors inside a table, an inline formula and a diagram (all drawn as widgets).
const BLOCKS = "# 世界\n\n第一段文字。\n\n| 列一 | 列二 |\n| --- | --- |\n| 甲 | 乙 |\n\n公式 $x^2$ 后文。\n\n```mermaid\nflowchart LR\n  A[甲方] --> B[乙方]\n```\n\n末段文字。"
const blocksThread = (id: string, quote: string, extra = "{}") => `f.thread(${JSON.stringify(id)},'WORLD','w1',${JSON.stringify(BLOCKS)},${JSON.stringify(quote)},${BLOCKS.indexOf(quote)},${extra})`
const BLOCK_THREADS = [blocksThread("tTabOpen", "列二"), blocksThread("tTab", "乙", "{status:'AGREED'}"), blocksThread("tMath", "x^2", "{status:'AGREED'}"), blocksThread("tDia", "乙方", "{status:'AGREED'}")].join(",")
for (const readOnly of [false, true]) test(`WB-200: 表格、公式、图表内的锚点${readOnly ? "（只读）" : ""}：有展开/收起图标（表格、图表在块后），收起的线程可以重新展开`, () => scenario(built, {
  setup: seed(BLOCK_THREADS), mount: harness({ value: BLOCKS, commentsTarget: TARGET, readOnly }),
}, async ctx => {
  await until(ctx, "!!f.toggleAt('tTabOpen')&&!!f.widget('tTabOpen')", "table thread toggle + bubble")
  await until(ctx, "document.querySelectorAll('.cm-content .cm-md-diagram-canvas > svg').length===1", "diagram drawn")
  // Open thread in a cell: the icon sits in a row right after the table, the bubble after the table too.
  const open = await ctx.ev<{ visible: boolean; row: boolean; after: string; rowText: string }>("f.toggleAt('tTabOpen')")
  assert.deepEqual({ visible: open.visible, row: open.row, after: open.after }, { visible: true, row: true, after: "table" })
  assert.match(open.rowText, /列二/, "the row names the quote")
  assert.equal(await ctx.ev("f.widgetAfter('tTabOpen')"), "table")
  // Collapsed threads (AGREED) in a cell, a formula and a diagram: icons drawn, no bubble.
  for (const [id, after] of [["tTab", "table"], ["tDia", "diagram"]] as const) {
    const t = await ctx.ev<{ visible: boolean; row: boolean; after: string }>(`f.toggleAt('${id}')`)
    assert.deepEqual({ visible: t.visible, row: t.row, after: t.after }, { visible: true, row: true, after }, id)
    assert.equal(await ctx.ev(`!!f.widget('${id}')`), false, `${id} collapsed`)
  }
  // The formula: the anchor mark wraps the rendered formula and the icon follows it on the same line.
  const math = await ctx.ev<{ wraps: boolean; next: boolean; line: string | null }>("(()=>{const v=f.lv(),m=v.contentDOM.querySelector('mark.text-comment-anchor[data-thread-id=\"tMath\"]');return {wraps:!!m?.querySelector('.cm-md-math-render .katex'),next:(()=>{let n=m?.nextElementSibling;while(n?.classList.contains('cm-widgetBuffer'))n=n.nextElementSibling;return !!n?.matches('.text-comment-anchor-toggle[data-thread-id=\"tMath\"]')})(),line:m?.closest('.cm-line')?.querySelector('.katex-html')?.textContent??null}})()")
  assert.deepEqual(math, { wraps: true, next: true, line: "x2" })
  assert.equal(await ctx.ev("f.toggleAt('tMath').row"), false, "formula icon inline")
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), BLOCKS, "comments never rewrite the document")
  // Each icon reopens its collapsed thread, and closes it again.
  for (const [id, after] of [["tTab", "table"], ["tMath", "公式 x2 后文。"], ["tDia", "diagram"]] as const) {
    await ctx.page.locator(`${LIVE} .text-comment-anchor-toggle[data-thread-id="${id}"]`).click()
    await until(ctx, `f.widget('${id}')?.text.includes('评论${id}')`, `${id} expanded`)
    const w = await ctx.ev<string>(`f.widgetAfter('${id}')`)
    if (id === "tMath") assert.ok(w.replace(/x\^2|​/g, "").includes("公式") && w.includes("后文"), `${id} bubble after the formula line (${w})`)
    else assert.equal(w, after, `${id} bubble after the ${after}`)
    await ctx.page.locator(`${LIVE} .text-comment-anchor-toggle[data-thread-id="${id}"]`).click()
    await until(ctx, `!f.widget('${id}')`, `${id} collapsed again`)
  }
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), BLOCKS)
  if (!readOnly) assert.deepEqual(await ctx.ev("f.changes"), [], "toggling changes nothing")
}))

test("WB-201: 框选 → 添加评论 → 发表（LF 世界观与 CRLF 文本设定）：请求体为源码偏移与源码子串", () => scenario(built, { mount: "window.f.mountPanel('world')" }, async ctx => {
  await until(ctx, "f.lv()?.state.doc.toString().includes('戊己庚辛')", "world editor")
  // phase 7: the format card's 「添加评论」 button calls commentBridge.openers.live; here md.comment opens the same composer.
  const world = await ctx.ev<string>("f.WORLD")
  const a = lfIndex(world, "戊己庚辛")
  await drag(ctx, a, a + 4)
  await command(ctx, "md.comment")
  await until(ctx, "!!f.widget('composer')", "composer")
  assert.equal((await ctx.ev<{ after: string }>("f.widget('composer')")).after, "第二段戊己庚辛文字。", "composer after the selection's last line")
  assert.equal(await ctx.ev("document.activeElement?.tagName"), "TEXTAREA", "composer textarea focused")
  await ctx.insert("新评论一")
  await ctx.page.locator(`${LIVE} [data-comment-composer]`).getByRole("button", { name: "发表评论" }).click()
  await until(ctx, "f.commentRequests().length>0", "POST")
  const [post] = await ctx.ev<{ method: string; path: string; body: Record<string, unknown> }[]>("f.commentRequests()")
  assert.equal(post.method, "POST"); assert.equal(post.path, "/api/novels/n1/comments")
  assert.deepEqual(Object.keys(post.body).sort(), ["anchorHash", "content", "endOffset", "quote", "startOffset", "targetId", "targetType"])
  assert.deepEqual({ ...post.body, anchorHash: typeof post.body.anchorHash }, { targetType: "WORLD", targetId: "w1", quote: "戊己庚辛", anchorHash: "string", content: "新评论一", startOffset: world.indexOf("戊己庚辛"), endOffset: world.indexOf("戊己庚辛") + 4 })
  await until(ctx, "!f.widget('composer')&&!!f.marks('new1')&&!!f.widget('new1')", "anchor + bubble of the new comment")

  // CRLF: a selection across a line break.
  await openSetting(ctx)
  const setting = await ctx.ev<string>("f.SETTING")
  const b = lfIndex(setting, "文字。"), e = lfIndex(setting, "第二段") + 3
  await drag(ctx, b, e)
  await command(ctx, "md.comment")
  await until(ctx, "!!f.widget('composer')", "setting composer")
  assert.equal((await ctx.ev<{ after: string }>("f.widget('composer')")).after, "第二段戊己庚辛文字。")
  await ctx.insert("跨行评论")
  await ctx.page.locator(`${LIVE} [data-comment-composer]`).getByRole("button", { name: "发表评论" }).click()
  await until(ctx, "f.commentRequests().length>1", "second POST")
  const body = (await ctx.ev<{ body: Record<string, unknown> }[]>("f.commentRequests()"))[1].body
  const start = setting.indexOf("文字。"), end = setting.indexOf("第二段") + 3
  assert.deepEqual({ quote: body.quote, startOffset: body.startOffset, endOffset: body.endOffset, targetType: body.targetType, targetId: body.targetId },
    { quote: setting.slice(start, end), startOffset: start, endOffset: end, targetType: "SETTING", targetId: "s1" })
  assert.ok(String(body.quote).includes("\r\n\r\n"), "quote is the CRLF source substring")
  await until(ctx, "!!f.marks('new2')", "CRLF anchor of the new comment")
}))

test("WB-202: md.comment 的快捷键与菜单打开同一 Composer", () => scenario(built, {
  setup: "window.f.setPlatform('darwin',{'md.comment':['Cmd+Alt+C']})", mount: harness({ value: BODY, commentsTarget: TARGET }),
}, async ctx => {
  const a = lfIndex(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  await ctx.key("c", ["Meta", "Alt"])
  await until(ctx, "!!f.widget('composer')", "composer by shortcut")
  assert.equal((await ctx.ev<{ after: string }>("f.widget('composer')")).after, "第二段戊己庚辛文字。")
  assert.equal(await ctx.ev("document.querySelectorAll('[data-comment-composer] textarea').length"), 1)
  await ctx.page.locator(`${LIVE} [data-comment-composer]`).getByRole("button", { name: "收起" }).click()
  await until(ctx, "!f.widget('composer')", "closed")
  await drag(ctx, a, a + 4)
  await command(ctx, "md.comment")
  await until(ctx, "!!f.widget('composer')", "composer by menu")
  assert.equal((await ctx.ev<{ after: string }>("f.widget('composer')")).after, "第二段戊己庚辛文字。")
  assert.equal(await ctx.ev("f.current"), BODY)
}))

/** Hovers the middle of the first line of source line n (1-based) in the visible live view. */
const hoverLine = async (ctx: Ctx, n: number) => {
  const p = await ctx.ev<{ x: number; y: number }>(`(()=>{const v=f.lv(),l=v.state.doc.line(${n}),a=v.coordsAtPos(l.from,1);return {x:a.left+40,y:(a.top+a.bottom)/2}})()`)
  await ctx.page.mouse.move(p.x, p.y); await ctx.page.waitForTimeout(60); await ctx.frames()
}
const blockButton = (ctx: Ctx) => ctx.ev<{ top: number; left: number; lineTop: number; contentLeft: number; icon: boolean; title: string; cls: string } | null>(`(()=>{const b=document.querySelector('${LIVE} [data-testid="text-comment-block-add"]');if(!b)return null;
  const r=b.getBoundingClientRect(),v=f.lv(),c=v.contentDOM.getBoundingClientRect(),n=f.hovered??1,a=v.coordsAtPos(v.state.doc.line(n).from,1),lb=v.lineBlockAt(v.state.doc.line(n).from);
  return {top:r.top,left:r.left-c.left,lineTop:lb.top+v.documentTop,contentLeft:c.left,icon:!!b.querySelector('svg.lucide-message-square-plus'),title:b.title,cls:b.className}})()`)

test("WB-203: 段落评论钮：悬停出现（同旧预览图标与位置），Composer 或选区卡片打开时不出现，点击对整段建 Composer", () => scenario(built, { mount: harness({ value: BODY, commentsTarget: TARGET }) }, async ctx => {
  await ctx.ev("(f.hovered=5,true)")
  await hoverLine(ctx, 5)
  await until(ctx, `!!document.querySelector('${LIVE} [data-testid="text-comment-block-add"]')`, "paragraph button")
  const b = (await blockButton(ctx))!
  assert.equal(b.icon, true, "MessageSquarePlus icon"); assert.equal(b.title, "评论本段"); assert.ok(b.cls.includes("text-comment-add-btn"))
  assert.ok(Math.abs(b.top - (b.lineTop + 2)) <= 1, `2 px below the paragraph's top (${b.top} vs ${b.lineTop})`)
  assert.ok(Math.abs(b.left - 10) <= 1, `10 px into the left padding (${b.left})`)
  // While a selection (the format card, phase 7) is open: no button.
  const a = lfIndex(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  await hoverLine(ctx, 3); await ctx.page.waitForTimeout(200)
  assert.equal(await blockButton(ctx), null, "hidden while text is selected")
  // Collapse the selection, hover again, click: a composer for the whole paragraph.
  await ctx.ev("(f.lv().dispatch({selection:{anchor:0}}),true)")
  await ctx.ev("(f.hovered=3,true)"); await hoverLine(ctx, 3)
  await until(ctx, `!!document.querySelector('${LIVE} [data-testid="text-comment-block-add"]')`, "button again")
  await ctx.page.locator(`${LIVE} [data-testid="text-comment-block-add"]`).click()
  await until(ctx, "!!f.widget('composer')", "paragraph composer")
  assert.equal((await ctx.ev<{ after: string }>("f.widget('composer')")).after, "第一段甲乙丙丁文字，较长的一段正文。")
  await hoverLine(ctx, 5); await ctx.page.waitForTimeout(200)
  assert.equal(await blockButton(ctx), null, "hidden while the composer is open")
  await ctx.page.locator(`${LIVE} [data-comment-composer] textarea`).focus(); await ctx.insert("整段意见")
  await ctx.page.locator(`${LIVE} [data-comment-composer]`).getByRole("button", { name: "发表评论" }).click()
  await until(ctx, "f.commentRequests().length>0", "POST")
  const body = (await ctx.ev<{ body: Record<string, unknown> }[]>("f.commentRequests()"))[0].body
  const p = BODY.indexOf("第一段"), q = BODY.indexOf("\n", p)
  assert.deepEqual({ quote: body.quote, startOffset: body.startOffset, endOffset: body.endOffset }, { quote: BODY.slice(p, q), startOffset: p, endOffset: q })
}))

// Review phases 4–6 M3: in a CRLF document the paragraph button sends what the old preview sends (CommentablePreview
// `block.start + block.text.length`, the line's \r included).
const CRLF_BODY = "第一行文字。\r\n\r\n第二段戊己庚辛文字。\r\n\r\n末段。"
async function paragraphPost(ctx: Ctx, live: boolean) {
  const p = live
    ? await ctx.ev<{ x: number; y: number }>("(()=>{const v=f.lv(),l=v.state.doc.line(3),a=v.coordsAtPos(l.from,1);return {x:a.left+40,y:(a.top+a.bottom)/2}})()")
    : await ctx.ev<{ x: number; y: number }>("(()=>{const el=[...document.querySelectorAll('[data-block]')].find(e=>e.textContent.includes('第二段'));const r=el.getBoundingClientRect();return {x:r.left+40,y:r.top+r.height/2}})()")
  await ctx.page.mouse.move(p.x, p.y); await ctx.page.waitForTimeout(60); await ctx.frames()
  await ctx.page.mouse.move(p.x + 4, p.y); await ctx.frames()
  await ctx.page.locator('[data-testid="text-comment-block-add"]').click()
  await ctx.page.locator("[data-comment-composer] textarea, .text-comment-composer textarea, textarea").first().focus(); await ctx.insert("整段意见")
  await ctx.page.getByRole("button", { name: "发表评论" }).click()
  await until(ctx, "f.commentRequests().length>0", "POST")
  const body = (await ctx.ev<{ body: Record<string, unknown> }[]>("f.commentRequests()"))[0].body
  return { quote: body.quote, startOffset: body.startOffset, endOffset: body.endOffset, anchorHash: body.anchorHash }
}
test("WB-203: CRLF 文档的段落评论钮：请求体与旧预览完全一致（含行尾 \\r）", async () => {
  const posts: Record<string, unknown>[] = []
  for (const live of [false, true]) await scenario(built, { mount: harness({ value: CRLF_BODY, commentsTarget: TARGET, live: live ? {} : false, defaultMode: live ? undefined : "preview" }), ready: live ? undefined : "!!document.querySelector('[data-block]')" }, async ctx => {
    posts.push(await paragraphPost(ctx, live))
  })
  const start = CRLF_BODY.indexOf("第二段"), end = CRLF_BODY.indexOf("\n", start)
  assert.deepEqual(posts[0], { ...posts[0], quote: CRLF_BODY.slice(start, end), startOffset: start, endOffset: end }, "old preview: the line's \\r is part of the block")
  assert.deepEqual(posts[1], posts[0], "live preview sends the same body as the old preview")
})

test("WB-204: Composer 输入中，上方文字被父组件改写：草稿与焦点保留，Composer 不重挂载", () => scenario(built, { mount: harness({ value: BODY, commentsTarget: TARGET }) }, async ctx => {
  const a = lfIndex(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  await command(ctx, "md.comment")
  await until(ctx, "!!f.widget('composer')", "composer")
  await ctx.insert("草稿内容")
  await ctx.ev("(document.activeElement.__keep=1,document.querySelector('.cm-live-comment[data-comment-key=\"composer\"]').__keep=1,true)")
  const next = "新增的开头一段。\n\n" + BODY.replace("第一段", "第一段（改）")
  await ctx.ev(`(f.setValue(${JSON.stringify(next)}),true)`); await ctx.frames(); await ctx.page.waitForTimeout(150)
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), next, "external value applied")
  const state = await ctx.ev<{ same: boolean; host: boolean; value: string; focused: boolean; after: string }>(`(()=>{const t=document.querySelector('[data-comment-composer] textarea');return {same:t?.__keep===1,host:document.querySelector('.cm-live-comment[data-comment-key="composer"]')?.__keep===1,value:t?.value,focused:document.activeElement===t,after:f.widget('composer').after}})()`)
  assert.deepEqual(state, { same: true, host: true, value: "草稿内容", focused: true, after: "第二段戊己庚辛文字。" })
}))

test("WB-205: 回复、驳回、应用、删除：与旧预览同请求；应用后正文按服务端结果更新且光标不跳", () => scenario(built, {
  setup: `window.f.db.threads=[${worldThread("t1", "甲乙丙丁")}];window.confirm=()=>true;window.f.applied=window.f.WORLD.replace('甲乙丙丁','甲乙丙丁戊')`,
  mount: "window.f.mountPanel('world')",
}, async ctx => {
  await until(ctx, "!!f.widget('t1')&&f.widget('t1').text.includes('评论t1')", "bubble")
  const bubble = ctx.page.locator(`${LIVE} .cm-live-comment[data-comment-key="t1"]`)
  await bubble.getByRole("button", { name: "回复" }).click()
  await bubble.locator("textarea").focus(); await ctx.insert("回复内容")
  await bubble.getByRole("button", { name: "发送" }).click()
  await until(ctx, "f.commentRequests().length===1", "reply")
  await until(ctx, "f.widget('t1')?.text.includes('回复内容')", "reply shown")
  await bubble.getByRole("button", { name: "拒绝" }).click()
  await until(ctx, "f.commentRequests().length===2", "reject")
  // A thread that is no longer OPEN collapses by default (useTextComments, same as the old preview): reopen it.
  await until(ctx, "!f.widget('t1')", "rejected thread collapses")
  await ctx.page.locator(`${LIVE} .text-comment-anchor-toggle[data-thread-id="t1"]`).click()
  await until(ctx, "f.widget('t1')?.text.includes('已拒绝')", "rejected badge")
  // Apply: the cursor sits in the last paragraph, after the changed text.
  const world = await ctx.ev<string>("f.WORLD"), caret = lfIndex(world, "末段") + 1
  await ctx.ev(`(f.lv().focus(),f.lv().dispatch({selection:{anchor:${caret}}}),true)`)
  await bubble.getByRole("button", { name: "立刻应用" }).click()
  await until(ctx, "f.lv().state.sliceDoc()===f.applied", "applied text in the editor")
  const after = await ctx.ev<{ head: number; around: string }>("(()=>{const v=f.lv(),h=v.state.selection.main.head;return {head:h,around:v.state.sliceDoc(h-1,h+1)}})()")
  assert.deepEqual(after, { head: caret + 1, around: "末段" }, "the cursor stays on the same text")
  await bubble.getByRole("button", { name: "删除" }).click()
  await until(ctx, "f.commentRequests().some(r=>r.method==='DELETE')", "delete")
  await until(ctx, "!f.widget('t1')&&!f.marks('t1')", "thread gone")
  const reqs = await ctx.ev<{ method: string; path: string; body: Record<string, unknown> | null }[]>("f.commentRequests()")
  assert.deepEqual(reqs[0], { method: "POST", path: "/api/novels/n1/comments/t1/replies", body: { content: "回复内容" } })
  assert.deepEqual(reqs[1], { method: "PATCH", path: "/api/novels/n1/comments/t1", body: { status: "REJECTED" } })
  const apply = reqs.filter(r => r.path === "/api/novels/n1/comments/t1/apply")
  assert.deepEqual(apply.map(r => (r.body as { action: string }).action), ["prepare", "commit"])
  assert.deepEqual(reqs.at(-1), { method: "DELETE", path: "/api/novels/n1/comments/t1", body: null })
}))

test("WB-206: 只读：不能新建；气泡仍可查看", () => scenario(built, {
  setup: seed(bodyThread("t1", "甲乙丙丁")), mount: harness({ value: BODY, commentsTarget: TARGET, readOnly: true }),
}, async ctx => {
  await until(ctx, "!!f.widget('t1')&&f.widget('t1').text.includes('评论t1')", "bubble in read-only")
  assert.equal(await ctx.page.locator(`${LIVE} .cm-live-comment[data-comment-key="t1"]`).getByRole("button", { name: "回复" }).count(), 0, "no reply in read-only")
  assert.equal(await ctx.page.locator(`${LIVE} .cm-live-comment[data-comment-key="t1"]`).getByRole("button", { name: "删除" }).count(), 0, "no delete in read-only")
  await ctx.ev("(f.hovered=5,true)"); await hoverLine(ctx, 5); await ctx.page.waitForTimeout(200)
  assert.equal(await blockButton(ctx), null, "no paragraph button")
  const a = lfIndex(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  await command(ctx, "md.comment")
  assert.equal(await ctx.ev("!!f.widget('composer')"), false, "md.comment opens nothing")
}))

// Review phases 4–6 M2: a read-only view applies the second value of a frame one frame later; the anchors follow it.
test("WB-206 / WB-208: 只读视图一帧内连续收到两次新值：锚点仍落在原文字上", () => scenario(built, {
  setup: seed(bodyThread("t1", "戊己庚辛")), mount: harness({ value: BODY, commentsTarget: TARGET, readOnly: true }),
}, async ctx => {
  await until(ctx, "f.marks('t1')?.text==='戊己庚辛'", "anchor")
  const mark = () => ctx.ev<{ text: string; start: number; end: number }>("(({text,start,end})=>({text,start,end}))(f.marks('t1'))")
  // Start on a clean frame: a value applied earlier leaves its merge frame pending until the next animation frame, and
  // under load that frame may not have run yet, which would defer the first value too.
  await ctx.frames()
  // Read the document in the same evaluate: a separate round trip can let the merge frame run first under load.
  assert.equal(await ctx.ev(`(f.setValue(${JSON.stringify("前" + BODY)}),f.setValue(${JSON.stringify("前言" + BODY)}),f.lv().state.sliceDoc().slice(0,2))`), "前#", "the second value waits for the next frame")
  await ctx.frames(); await ctx.page.waitForTimeout(100); await ctx.frames()
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), "前言" + BODY)
  const at = ("前言" + BODY).indexOf("戊己庚辛")
  assert.deepEqual(await mark(), { text: "戊己庚辛", start: at, end: at + 4 })
  // Three values in one frame, the last one shorter.
  const third = BODY.replace("# 标题\n\n", "")
  await ctx.frames()
  await ctx.ev(`(f.setValue(${JSON.stringify("甲" + BODY)}),f.setValue(${JSON.stringify("甲乙丙" + BODY)}),f.setValue(${JSON.stringify(third)}),true)`)
  await ctx.frames(); await ctx.page.waitForTimeout(100); await ctx.frames()
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), third)
  assert.deepEqual(await mark(), { text: "戊己庚辛", start: third.indexOf("戊己庚辛"), end: third.indexOf("戊己庚辛") + 4 })
  assert.equal(await ctx.ev("f.widget('t1')?.after"), "第二段戊己庚辛文字。", "bubble follows")
}))

test("WB-207: 无评论目标的编辑器（Harness、伏笔、叙事规划、样文）：无评论界面、无段落评论钮、md.comment 不打开 Composer", async () => {
  await scenario(built, { mount: harness({ value: BODY }) }, async ctx => {
    await ctx.ev("(f.hovered=5,true)"); await hoverLine(ctx, 5); await ctx.page.waitForTimeout(200)
    assert.equal(await blockButton(ctx), null, "no paragraph button")
    const a = lfIndex(BODY, "戊己庚辛")
    await drag(ctx, a, a + 4)
    await command(ctx, "md.comment")
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-live-comment,.text-comment-anchor,[data-comment-composer]').length"), 0)
    assert.equal(await ctx.ev("f.requests.filter(r=>r.path.includes('/comments')).length"), 0, "no comment queries")
  })
  const panels: { kind: string; text: string; open?: (ctx: Ctx) => Promise<void>; ready?: string }[] = [
    { kind: "foreshadow", text: "伏笔内容甲乙丙丁" },
    { kind: "planning", text: "讲述意图甲乙丙丁", ready: "!!document.querySelector('button[aria-label=\"卡片一更多操作\"]')", open: async ctx => {
      await ctx.page.locator('button[aria-label="卡片一更多操作"]').click()
      await ctx.page.getByRole("menuitem", { name: "编辑", exact: true }).click()
    } },
    { kind: "prose", text: "样文正文甲乙丙丁" },
  ]
  for (const p of panels) await scenario(built, { mount: `window.f.mountPanel(${JSON.stringify(p.kind)})`, ready: p.ready }, async ctx => {
    await p.open?.(ctx)
    await until(ctx, `f.lv()?.state.doc.toString().includes(${JSON.stringify(p.text)})`, `${p.kind} editor`)
    await ctx.ev(`(f.lv().dispatch({effects:f.EditorView.scrollIntoView(0,{y:'start'})}),true)`); await ctx.frames()
    const n = await ctx.ev<number>(`f.lv().state.doc.lineAt(f.lv().state.doc.toString().indexOf(${JSON.stringify(p.text)})).number`)
    await ctx.ev(`(f.hovered=${n},true)`); await hoverLine(ctx, n); await ctx.page.waitForTimeout(200)
    assert.equal(await blockButton(ctx), null, `no paragraph button (${p.kind})`)
    const a = await ctx.ev<number>(`f.lv().state.doc.toString().indexOf('甲乙丙丁')`)
    await drag(ctx, a, a + 4)
    await command(ctx, "md.comment")
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-live-comment,.text-comment-anchor,[data-comment-composer]').length"), 0, `no comment UI (${p.kind})`)
    assert.equal(await ctx.ev("f.requests.filter(r=>r.path.includes('/comments')).length"), 0, `no comment queries (${p.kind})`)
  })
  // phase 7: the format card has no 「添加评论」 nor its separator here (commentBridge.openers.live is unset).
})

test("WB-208: 气泡高度变化：下方内容随之重新测量（requestMeasure）", () => scenario(built, {
  setup: seed(bodyThread("t1", "甲乙丙丁", `{status:'AGREED',replies:[{...${bodyThread("rx", "甲乙丙丁")},id:'r1',parentId:'t1',quote:null,content:${JSON.stringify("很长的回复。".repeat(60))}}]}`)),
  mount: harness({ value: BODY, commentsTarget: TARGET }),
}, async ctx => {
  await until(ctx, "!!f.marks('t1')", "anchor (collapsed: AGREED)")
  assert.equal(await ctx.ev("!!f.widget('t1')"), false, "collapsed by default")
  /** Gap between where CodeMirror's height map puts line 5 and where it is drawn. */
  const drift = () => ctx.ev<number>("(()=>{const v=f.lv(),l=v.state.doc.line(5),el=v.domAtPos(l.from+1).node.parentElement.closest('.cm-line');return Math.abs(el.getBoundingClientRect().top-(v.lineBlockAt(l.from).top+v.documentTop))})()")
  const top5 = () => ctx.ev<number>("(()=>{const v=f.lv();return v.lineBlockAt(v.state.doc.line(5).from).top})()")
  const before = await top5()
  await ctx.page.locator(`${LIVE} .text-comment-anchor-toggle[data-thread-id="t1"]`).click()
  await until(ctx, "f.widget('t1')?.text.includes('很长的回复')", "expanded long reply")
  await ctx.page.waitForTimeout(100); await ctx.frames()
  const expanded = await top5()
  assert.ok(expanded > before + 100, `line 5 moved down in the height map (${before} → ${expanded})`)
  assert.ok(await drift() <= 2, "height map matches the drawn position")
  // A size change inside the bubble without any transaction (the reply box opens): ResizeObserver → requestMeasure.
  await ctx.page.locator(`${LIVE} .cm-live-comment[data-comment-key="t1"]`).getByRole("button", { name: "回复" }).click()
  await ctx.page.waitForTimeout(150); await ctx.frames()
  assert.ok(await top5() > expanded + 30, "line 5 moved again after the bubble grew")
  assert.ok(await drift() <= 2, "height map matches after the resize")
  // phase 7: the selection card repositions from the same measured coordinates.
}))

test("WB-200c（第 7 期）: 表格单元格内的评论锚点高亮为 <mark>（同旧预览）；可编辑时格内键入源码正确，只读视图同样高亮", () => scenario(built, {
  setup: "window.f.db.threads=[f.thread('tc','WORLD','w1',f.WORLD,'乙',f.WORLD.lastIndexOf('乙')),f.thread('tc2','WORLD','w1',f.WORLD,'甲',f.WORLD.lastIndexOf('甲'),{status:'AGREED'})]",
  mount: "window.f.mountPanel('world')",
}, async ctx => {
  await until(ctx, "!!document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tc\"]')", "cell anchor highlighted")
  const marks = await ctx.ev<{ id: string; text: string }[]>("[...document.querySelectorAll('.cm-md-table td mark.text-comment-anchor, .cm-md-table th mark.text-comment-anchor')].map(m=>({id:m.dataset.threadId,text:m.textContent}))")
  assert.deepEqual(marks.sort((a, b) => a.id.localeCompare(b.id)), [{ id: "tc", text: "乙" }, { id: "tc2", text: "甲" }])
  // Typing in the highlighted cell writes the source as before.
  const cell = await ctx.ev<{ x: number; y: number }>("(()=>{const m=document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tc\"]').closest('td').getBoundingClientRect();return {x:m.right-4,y:m.top+m.height/2}})()")
  await ctx.page.mouse.click(cell.x, cell.y); await ctx.frames()
  await ctx.key("End"); await ctx.insert("丙"); await ctx.insert("丁")
  await until(ctx, "f.lv().state.sliceDoc().includes('| 甲 | 乙丙丁 |')", "cell source (two typed characters: focus kept between them)")
  await ctx.key("Escape")
  // Read-only (split right pane) shows the same highlight.
  await ctx.page.locator(".desktop-markdown-editor").first().getByRole("button", { name: "分屏", exact: true }).click()
  await until(ctx, "!!document.querySelector('.cm-live-readonly td mark.text-comment-anchor[data-thread-id=\"tc\"]')", "read-only highlight")
}))

test("WB-200d（第 7 期）: 格内文字卡片做格式后，该格的评论高亮随即回来，焦点与选区留在格内（代码审核第 7 期建议 5）", () => scenario(built, {
  setup: "window.f.db.threads=[f.thread('tu','WORLD','w1'," + JSON.stringify(UNIQUE) + ",'唯一词'," + JSON.stringify(UNIQUE) + ".indexOf('唯一词'))]",
  mount: harness({ value: UNIQUE, commentsTarget: TARGET, live: { ai: { novelId: "n1", kind: "world" } } }),
}, async ctx => {
  await until(ctx, "!!document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tu\"]')", "cell anchor")
  const td = await ctx.ev<{ x: number; y: number }>("(()=>{const m=document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tu\"]').closest('td').getBoundingClientRect();return {x:m.left+m.width/2,y:m.top+m.height/2}})()")
  await ctx.page.mouse.click(td.x, td.y); await ctx.frames()
  await ctx.key("a", ["Meta"])
  await until(ctx, "!!document.querySelector('.selection-ai-card[data-variant=\"cell\"]')", "cell text card")
  const bold = await ctx.ev<{ x: number; y: number }>("(()=>{const b=document.querySelector('.selection-ai-card [data-fmt=\"bold\"]').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
  await ctx.page.mouse.click(bold.x, bold.y); await ctx.frames()
  await until(ctx, "f.view().state.sliceDoc().includes('| 天衡宗 | **唯一词** |')", "bold in the cell")
  await until(ctx, "document.querySelector('td strong mark.text-comment-anchor[data-thread-id=\"tu\"], td mark.text-comment-anchor[data-thread-id=\"tu\"] strong')?.textContent==='唯一词'", "the anchor highlights the cell text again", 2000)
  assert.equal(await ctx.ev("document.activeElement?.tagName"), "TD", "focus still in the cell")
  assert.equal(await ctx.ev("getSelection().toString()"), "唯一词", "the text stays selected")
  assert.ok(await ctx.ev("!!document.querySelector('.selection-ai-card[data-variant=\"cell\"] [data-fmt=\"bold\"][aria-pressed=\"true\"]')"), "card kept, bold pressed")
}))

/* Code review phase 7 re-review N2: typing inside a commented cell text whose quote also appears in the body. */
const REPEAT = "前文甲乙文字。\n\n| 名称 | 说明 |\n| --- | --- |\n| 天衡宗 | 甲乙 |\n\n后文一段。"
test("WB-200e（第 7 期复审）: 引文在正文中重复，线程展开与收起各一遍：在格内锚点中间连续键入 3 个字，源码与焦点正确、正文不变", async () => {
  for (const status of ["OPEN", "AGREED"]) {
    await scenario(built, {
      setup: "window.f.db.threads=[f.thread('tr','WORLD','w1'," + JSON.stringify(REPEAT) + ",'甲乙'," + JSON.stringify(REPEAT) + ".lastIndexOf('甲乙'),{status:'" + status + "'})]",
      mount: harness({ value: REPEAT, commentsTarget: TARGET }),
    }, async ctx => {
      await until(ctx, "!!document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tr\"]')", "cell anchor")
      const p = await ctx.ev<{ x: number; y: number }>("(()=>{const m=document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tr\"]'),n=m.firstChild,r=document.createRange();r.setStart(n,1);r.setEnd(n,2);const b=r.getBoundingClientRect();return {x:b.left+1,y:b.top+b.height/2}})()")
      await ctx.page.mouse.click(p.x, p.y); await ctx.frames()
      assert.equal(await ctx.ev("document.activeElement?.tagName"), "TD")
      for (const ch of ["子", "丑", "寅"]) { await ctx.insert(ch); await ctx.page.waitForTimeout(120) }
      await ctx.page.waitForTimeout(300)
      const source = await ctx.ev<string>("f.view().state.sliceDoc()")
      assert.equal(source, REPEAT.replace("| 甲乙 |", "| 甲子丑寅乙 |"), `${status}: cell source (${JSON.stringify(source)})`)
      assert.equal(await ctx.ev("document.activeElement?.tagName"), "TD", `${status}: focus still in the cell`)
      assert.ok((await ctx.ev<string>("f.current")).startsWith("前文甲乙文字。\n\n| 名称"), `${status}: the body before the table is unchanged`)
      // Leaving the table sends the anchors that were held meanwhile: 「甲乙」 is no longer in the cell, so the thread
      // re-resolves to the body text (as in the old preview).
      await ctx.key("Escape")
      await until(ctx, "(()=>{const m=document.querySelector('mark.text-comment-anchor[data-thread-id=\"tr\"]');return !!m&&!m.closest('td')})()", `${status}: anchors re-sent after focus left the table`)
    })
  }
})

test("WB-200e（续）: 引文在别处不重复：在格内锚点中间连续键入 3 个字，光标不跳到格首", () => scenario(built, {
  setup: "window.f.db.threads=[f.thread('tq','WORLD','w1'," + JSON.stringify(UNIQUE) + ",'唯一词'," + JSON.stringify(UNIQUE) + ".indexOf('唯一词'))]",
  mount: harness({ value: UNIQUE, commentsTarget: TARGET }),
}, async ctx => {
  await until(ctx, "!!document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tq\"]')", "cell anchor")
  const p = await ctx.ev<{ x: number; y: number }>("(()=>{const m=document.querySelector('td mark.text-comment-anchor[data-thread-id=\"tq\"]'),n=m.firstChild,r=document.createRange();r.setStart(n,1);r.setEnd(n,2);const b=r.getBoundingClientRect();return {x:b.left+1,y:b.top+b.height/2}})()")
  await ctx.page.mouse.click(p.x, p.y); await ctx.frames()
  for (const ch of ["子", "丑", "寅"]) { await ctx.insert(ch); await ctx.page.waitForTimeout(120) }
  await ctx.page.waitForTimeout(300)
  assert.equal(await ctx.ev("f.view().state.sliceDoc()"), UNIQUE.replace("| 唯一词 |", "| 唯子丑寅一词 |"))
  assert.equal(await ctx.ev("document.activeElement?.tagName"), "TD")
}))

// BUG-630-01: comment widgets are block widgets too (bubbles, the block-end icon row, the composer); a margin outside a
// widget root would be missing from CodeMirror's height map. Lines below each kind (and below a diagram) are probed.
test("WB-209（BUG-630-01）: 评论气泡、块后图标行、Composer 下方的行：高度图与绘制位置一致，真实点击落在所点的行", () => scenario(built, {
  setup: seed([BLOCK_THREADS, blocksThread("tPara", "第一段")].join(",")), mount: harness({ value: BLOCKS, commentsTarget: TARGET, width: 1200, height: 800 }),
}, async ctx => {
  await until(ctx, "!!f.widget('tPara')&&!!f.widget('tTabOpen')&&!!f.toggleAt('tDia')", "bubbles and icon rows")
  await until(ctx, "document.querySelectorAll('.cm-content .cm-md-diagram-canvas > svg').length===1", "diagram drawn")
  for (const text of ["公式 ", "末段文字。"]) assertLineProbe(await lineProbe(ctx, text), text)
  // The composer (a new comment on 「公式」) is a block widget after that line, above the diagram and the last line.
  await drag(ctx, BLOCKS.indexOf("公式"), BLOCKS.indexOf("公式") + 2)
  await command(ctx, "md.comment")
  await until(ctx, "!!f.widget('composer')", "composer open")
  assertLineProbe(await lineProbe(ctx, "末段文字。", { click: false }), "below the composer")
}))

// Real-environment re-verification (offline-r8, WE-04): an orphan comment bubble is a block widget at the end of the
// document. With ⌘A + typing left to the browser's own DOM edit, the read-back gains a line break. A non-empty
// selection must replace CodeMirror's selection, so the document is exactly what was typed.
test("WB-209b（真实环境复验）: 文末有孤儿评论时 ⌘A 全选后键入：整篇恰为所键入的文字，不多出换行", () => scenario(built, {
  setup: seed(worldThread("t2", "已删除的文字")), mount: "window.f.mountPanel('world')",
}, async ctx => {
  await until(ctx, "!!f.widget('t2')", "orphan bubble at the end")
  const world = await ctx.ev<string>("f.WORLD")
  await ctx.ev("(f.lv().focus(),f.lv().dispatch({selection:{anchor:2}}),0)")
  await ctx.frames()
  await ctx.key("a", ["Meta"]); await ctx.page.waitForTimeout(250)
  const sel = await ctx.ev<{ from: number; to: number }>("(()=>{const s=f.lv().state.selection.main;return {from:s.from,to:s.to}})()")
  assert.deepEqual([sel.from, sel.to], [0, world.length], "⌘A selects the whole document")
  for (const ch of "abc") { await ctx.key(ch); await ctx.page.waitForTimeout(200) }
  assert.equal(await ctx.ev("f.lv().state.doc.toString()"), "abc", "the document is exactly what was typed")
}))
