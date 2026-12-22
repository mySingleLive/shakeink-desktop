import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, scenario, useBrowser as registerBrowser, type Ctx } from "../helpers/markdown-live-fixture"

// docs/630 test cases §3.14 (WB-270, WB-272–WB-274). Real panels (WorldPanel + SettingEditor, ForeshadowPanel,
// NarrativePanel/PlanningWorkspace, ProseView, StoryTaskNavigationPanel, StoryWorkflowPanel, StoryActivityPanel,
// StoryLivePreview, ChapterContentPanel, CandidatePanel, ChapterHistory) in Chromium with the shared live-preview fixture.
// Panel endpoints are in-memory stubs that record request bodies. Browser-simulation evidence only.
const built = bundle("markdown-live-panels", String.raw`
import {WorldPanel} from './src/components/content/WorldPanel';
import {SettingContentEditor} from './src/components/content/SettingContentEditor';
import {ForeshadowPanel} from './src/components/content/ForeshadowPanel';
import {NarrativePanel} from './src/components/content/planning/PlanningWorkspace';
import {ProseView} from './src/components/content/scenario/prose/ProseView';
import {StoryTaskNavigationPanel} from './src/components/chat/StoryTaskNavigationPanel';
import {StoryWorkflowPanel,StoryActivityPanel,StoryLivePreview} from './src/components/content/StoryWorkflowPanel';
import {ChapterContentPanel} from './src/components/content/ChapterContentPanel';
import {CandidatePanel} from './src/components/content/CandidatePanel';
import {ChapterHistory} from './src/components/content/ChapterHistory';
import {useChatStore} from './src/stores/chat';
import {useTabsStore} from './src/stores/tabs';
import {useStoryActivityStore} from './src/stores/story-activity';
import {useStagedChangesStore} from './src/stores/staged-changes';
/* World / setting / foreshadow PATCHes go through the staged-save interceptor (src/stores/staged-changes.ts tryStageRequest):
   the panel's save path records the request there instead of sending it, so both places are read. */
f.staged=()=>Object.values(useStagedChangesStore.getState().batches).flatMap(b=>b.changes.map(c=>c.request));
const now='2026-12-12T00:00:00.000Z';
const BODY=['甲段'+'春'.repeat(40)+'。','乙段'+'夏'.repeat(40)+'。'].join('\n\n');
const db=f.db={
 world:{id:'w1',novelId:'n1',parentId:null,name:'测试世界',description:'# 世界\n\n世界介绍正文。',updatedAt:now},
 settings:[
  {id:'s1',type:'POWER_SYSTEM',name:'力量体系',content:{text:'力量说明正文。'},version:1,worldId:'w1',parentId:null},
  {id:'s2',type:'CONCEPT',name:'概念表',content:{concepts:[{term:'术语甲',explanation:'术语解释。'}]},version:1,worldId:'w1',parentId:null},
 ],
 foreshadows:[{id:'f1',novelId:'n1',title:'伏笔一',content:'伏笔内容。',note:'伏笔备注。',expectation:'',plannedChapter:null,status:'PLANNED',touches:[],mentionCount:0,createdAt:now,updatedAt:now}],
 planning:{version:1,data:{schemaVersion:1,worlds:[{id:'world-a',name:'主线'}],lines:[{id:'line-a',name:'主叙事线',primary:true}],
  events:[],periods:[],cards:[{id:'card-a',line:'line-a',title:'卡片一',tellings:[{id:'t-a',narrator:'旁白',intent:'讲述意图。'}]}],volumes:[],chapters:[],connections:[]},
  characters:[],materials:[],readonly:false,history:[],proposals:[]},
 lab:{id:'lab1',novelId:'n1',title:'试验场',cast:[],sceneIds:[],premise:'',prose:'样文正文。',proseAt:null,status:'active',createdAt:now,updatedAt:now},
 workflow:{novelId:'n1',version:1,phase:'brainstorm',brief:'# 简报\n\n创作简报正文。',writingMode:'chapter',targetChapters:10,targetWords:0,writingPolicyHash:'h',writingAuthorized:false,
  checkpoints:{},approvals:{},revisions:[],phases:[],artifacts:[],pendingApprovals:[],staleLinks:[],chapterCount:0,writtenChapters:0,wordCount:0},
 chapter:{id:'c1',volumeId:'v1',index:1,title:'第一章',outline:'大纲',content:BODY,wordCount:0,status:'WRITTEN',version:1,volume:{id:'v1',novelId:'n1',index:1,title:'第一卷',summary:''}},
};
f.saves=[];
f.focusSetting=settingId=>useTabsStore.setState({panelFocus:{tabId:'world:w1',settingId}});
f.settingReads=()=>f.requests.filter(r=>r.method==='GET'&&r.url.includes('/comments?targetType=SETTING&'))
 .map(r=>new URL(r.url,location.href).searchParams.get('targetId'));
f.routes.push(async(method,path,body)=>{
 const save=()=>f.saves.push({method,path,body});
 if(path==='/api/novels/n1/worlds')return Response.json({worlds:[db.world]});
 if(path==='/api/novels/n1/worlds/w1'&&method==='PATCH'){save();Object.assign(db.world,{description:body.description,name:body.name,updatedAt:'2026-12-12T00:00:01.000Z'});return Response.json({world:db.world})}
 if(path==='/api/novels/n1/settings'&&method==='GET')return Response.json({settings:db.settings});
 const sm=path.match(/^\/api\/novels\/n1\/settings\/(s\d)$/);
 if(sm&&method==='PATCH'){save();const s=db.settings.find(x=>x.id===sm[1]);Object.assign(s,{name:body.name,content:body.content,version:s.version+1});return Response.json({setting:s,cascadeJobId:null,cascadeAffectedCount:0})}
 if(path==='/api/novels/n1/foreshadows'&&method==='GET')return Response.json({foreshadows:db.foreshadows});
 if(path==='/api/novels/n1/foreshadows/f1'&&method==='PATCH'){save();Object.assign(db.foreshadows[0],body);return Response.json({foreshadow:db.foreshadows[0]})}
 if(path==='/api/novels/n1/outline')return Response.json({volumes:[]});
 if(path==='/api/novels/n1/planning'&&method==='GET')return Response.json(db.planning);
 if(path==='/api/novels/n1/planning'&&method==='POST'){save();return Response.json({version:db.planning.version+1})}
 if(path==='/api/novels/n1/scenarios/lab1'&&method==='PATCH'){save();db.lab.prose=body.prose;return Response.json({scenario:db.lab})}
 if(path==='/api/novels/n1/story-workflow')return Response.json({workflow:db.workflow});
 if(path==='/api/novels/n1/chapters/c1'&&method==='GET')return Response.json({chapter:db.chapter});
 if(path.endsWith('/candidates/k1'))return Response.json({candidate:{id:'k1',chapterId:'c1',status:'ready',content:BODY,contentHash:'h',baseVersion:1,wordCount:10}});
 if(path.endsWith('/candidates'))return Response.json({candidates:[],nextCursor:null});
 if(path.endsWith('/versions'))return Response.json({versions:[{id:'ver-1',version:1,createdAt:now,restorable:true,wordCount:3,reason:'正文更新'}],nextCursor:null});
 if(path.endsWith('/versions/ver-1'))return Response.json({version:{id:'ver-1',version:1,createdAt:now,content:'旧版正文。',contentHash:'h0',reason:'正文更新'}});
 if(path.includes('/score-report'))return Response.json({report:{targetType:'CHAPTER_CONTENT',targetId:'c1',targetLabel:'第一章',contentKind:'prose',supportsReaderPanel:true,score:null,scoredAt:null,stale:false,reviewing:false,contentEmpty:false,dimensions:[],agents:[],history:[]}});
 if(path==='/api/novels/n1')return Response.json({novel:{id:'n1',title:'测试作品',volumes:[],characters:[],settings:[],theme:null},jobs:[]});
});
f.submits=[];f.submitMode='ok';
const CHOICES=[{id:'c0',label:'认可并继续',description:'',task:'custom',accept:true}];
const pending={markerStyle:'letters',questions:[{question:'如何继续？',options:['认可并继续']}],interaction:{id:'i1',turnId:'t1',revision:1},
 storyNavigation:{schemaVersion:2,accepted:false,contextHash:'ctx',entities:[{key:'theme:n1',title:'测试作品',kind:'theme',hash:'h1'}],verifiedProgress:[],targets:[{key:'theme:n1',hash:'h1',version:1}],title:'测试作品',score:null,threshold:80,structureChecked:false,choices:CHOICES,
  shortcuts:[{id:'choose',label:'暂存并换个任务',description:'',task:'choose',accept:false}]}};
const onSubmit=async(text,selection)=>{f.submits.push({text,selection});if(f.submitMode==='hang')await new Promise(r=>{f.release=r})};
const tab={id:'world:n1:w1',type:'world',novelId:'n1',refId:'w1',title:'测试世界'};
f.activity=text=>useStoryActivityStore.setState({activity:{novelId:'n1',conversationId:'conv-1',toolCallId:'tc',title:'修改',text,targetTabId:tab.id,state:'working'}});
const fill={height:'100%',display:'flex',flexDirection:'column',minHeight:0};
function StyleReference(){
 const [style,setStyle]=React.useState('文风');
 f.setStyle=setStyle;
 return <SettingContentEditor settingType="STYLE" onChange={value=>setStyle(value.style)}
   value={{style,referenceCases:'示例',dialogueMark:'DOUBLE_QUOTE',innerDialogueMark:'NONE'}}/>;
}
f.mountPanel=(kind,compare=false)=>{
 useChatStore.setState({accountId:'local-author',conversationId:'conv-1',modelChoice:{modelId:'m1',effort:null},recoveryStatus:'ready',isGenerating:false});
 const el={
  world:<div style={fill}><WorldPanel novelId='n1' refId='w1'/></div>,
  foreshadow:<div style={fill}><ForeshadowPanel novelId='n1'/></div>,
  planning:<div style={fill}><NarrativePanel novelId='n1'/></div>,
  prose:<div style={fill}><ProseView novelId='n1' labId='lab1' detail={{scenario:db.lab,turns:[],nodes:[],cards:[]}}/></div>,
  task:<div className='chatpane' style={{width:'100%',maxWidth:720,padding:16}}><StoryTaskNavigationPanel novelId='n1' pending={pending} onSubmit={onSubmit} onCancel={()=>{}}/></div>,
  workflow:<div style={fill}><StoryWorkflowPanel novelId='n1'/></div>,
  activity:<div style={{...fill,height:300}}><StoryActivityPanel novelId='n1'/></div>,
  live:<div style={{...fill,height:400}}><StoryLivePreview tab={tab}/></div>,
  chapter:<div style={fill}><ChapterContentPanel novelId='n1' refId='c1'/></div>,
  candidate:<div style={fill}><CandidatePanel novelId='n1' refId='k1' chapterId='c1'/></div>,
  history:<div style={fill}><ChapterHistory novelId='n1' chapterId='c1' mode='versions' boundary={{expectedVersion:1,localRevision:0,content:BODY}} onClose={()=>{}} beforeCommit={()=>{}} onCommitted={()=>{}} onCommitError={()=>{}}/></div>,
 }[kind];
 f.render(compare ? <>
   <div id="subject" style={fill}>{el}</div>
   <div id="style-ref" style={{position:'absolute',left:1120,top:0,width:500,height:700,overflow:'auto'}}>
     <StyleReference/>
   </div>
 </> : el,{width:1100,height:700});
};
`)
registerBrowser()

const mount = (kind: string) => `window.f.mountPanel(${JSON.stringify(kind)})`
const live = ".desktop-markdown-editor[data-live-editor]"

for (const kind of ["world", "planning", "task", "workflow", "foreshadow"]) {
  test(`686-1 ${kind} 多字段编辑器与文风共用同一外观和布局`, () => scenario(built, {
    setup: "f.setBody('serif',16,1.8)", mount: `f.mountPanel('${kind}', true)`,
    viewport: { width: 2250, height: 900 },
  }, async ({ page, ev, frames }) => {
    const subject = page.locator("#subject")
    if (kind === "world") await subject.getByRole("button", { name: "概念表 v1" }).click()
    if (kind === "planning") {
      await subject.getByRole("button", { name: "卡片一更多操作" }).click()
      await page.getByRole("menuitem", { name: "编辑", exact: true }).click()
    }
    if (kind === "task") {
      await subject.getByRole("button", { name: "其他任务 +" }).click()
      await subject.getByRole("button", { name: "创建其他角色" }).click()
    }
    const editor = subject.locator(kind === "world" ? '[data-live-ai="concept"]' : live).first()
    await editor.waitFor()
    const reference = page.locator("#style-ref [data-live-editor]").first()
    const metrics = (root: Element) => {
      const frame = getComputedStyle(root), body = getComputedStyle(root.querySelector(".cm-content")!)
      const tools = root.querySelector(".md-float-tools")!, button = getComputedStyle(tools.querySelector(".md-mode")!)
      const box = root.getBoundingClientRect(), bar = tools.getBoundingClientRect()
      return {
        height: box.height, min: getComputedStyle(root.parentElement!).minHeight,
        border: frame.border, radius: frame.borderRadius, background: frame.backgroundColor,
        body: [body.font, body.lineHeight, body.padding, body.color],
        bar: [bar.top - box.top, box.right - bar.right, getComputedStyle(tools).backgroundColor],
        button: [button.width, button.height, button.border, button.padding, button.backgroundColor],
        modes: Array.from(tools.querySelectorAll(".md-mode"), el => el.getAttribute("aria-label")),
      }
    }
    for (const [theme, width] of [["paper", 1100], ["paper", 455], ["ink", 1100], ["ink", 455]] as const) {
      await ev(`f.setTheme('${theme}')`)
      await page.locator("#panel").evaluate((el, w) => { el.style.width = w + "px" }, width)
      await frames()
      const size = (await editor.boundingBox())!
      await page.locator("#style-ref").evaluate((el, w) => { el.style.width = w + "px" }, size.width)
      await frames()
      const expected = await reference.evaluate(metrics)
      assert.ok(expected.height >= 320)
      assert.deepEqual(await editor.evaluate(metrics), expected, theme + " " + kind)
    }
    if (kind === "world") {
      await editor.locator(".cm-content").focus()
      await page.keyboard.insertText("长".repeat(320)); await frames()
      const text = await editor.locator(".cm-content").innerText()
      assert.ok(text.length > 300)
      await ev(`f.setStyle(${JSON.stringify(text)})`); await frames()
      assert.deepEqual(await editor.evaluate(metrics), await reference.evaluate(metrics), "长文遵循文风的实际尺寸")
    }
  }))
}
/** Visible live editor roots (WorldPanel keeps hidden surfaces mounted, so hidden ones are skipped). */
const LIVE = `[...document.querySelectorAll('${live}')].filter(r=>r.getClientRects().length>0)`
/** Live editor facts for the i-th visible live editor. */
const facts = (ctx: Ctx, i = 0) => ctx.ev<{ ai: string | null; editable: string | null; monaco: number; pressed: string | null; shell: boolean }>(`(()=>{const r=${LIVE}[${i}];return {ai:r.getAttribute('data-live-ai'),editable:r.querySelector('.cm-content').getAttribute('contenteditable'),monaco:r.querySelectorAll('.monaco-editor').length,pressed:r.querySelector('[aria-label="预览"]')?.getAttribute('aria-pressed')??null,shell:!!r.closest('.md-live-shell')}})()`)
/** Index of the i-th visible live editor among all `.cm-editor` nodes (f.view index). */
const viewIndex = (ctx: Ctx, i: number) => ctx.ev<number>(`[...document.querySelectorAll('.cm-editor')].indexOf(${LIVE}[${i}].querySelector('.cm-editor'))`)
const visibleText = (ctx: Ctx, text: string) => ctx.page.waitForFunction(`${LIVE}.some(r=>r.querySelector('.cm-content').textContent.includes(${JSON.stringify(text)}))`)
/** Real click at the end of the i-th live editor (scrolled into view first), then one CDP-inserted character. */
async function typeAtEnd(ctx: Ctx, i: number, ch: string) {
  const v = await viewIndex(ctx, i)
  // block 'end': the planning card editor keeps a sticky row at its top that may cover the first line.
  await ctx.ev(`${LIVE}[${i}].scrollIntoView({block:'end'})`); await ctx.frames()
  const len = await ctx.ev<number>(`f.view(${v}).state.doc.length`)
  await clickAt(ctx.page, len, v, "right")
  assert.equal(await ctx.ev(`document.activeElement===f.view(${v}).contentDOM`), true, "click focuses the live editor")
  await ctx.insert(ch)
  return ctx.ev<string>(`f.view(${v}).state.sliceDoc()`)
}
/** Save requests: sent ones (f.saves) plus the ones the staged-save interceptor recorded. */
const saves = (ctx: Ctx) => ctx.ev<{ method: string; path: string; body: Record<string, unknown> }[]>("[...f.saves,...f.staged().map(r=>({method:r.method,path:r.url,body:r.body}))]")
const until = async (ctx: Ctx, expr: string, what: string) => { await ctx.page.waitForFunction(`(()=>{const f=window.f;return ${expr}})()`, undefined, { timeout: 8000 }).catch(() => { throw new Error(`timed out: ${what}`) }) }

test("672: 恢复大型世界时只加载介绍，访问过的设定保留编辑实例与待保存文本", () => scenario(built, {
  setup: `f.db.settings=Array.from({length:300},(_,i)=>({...f.db.settings[0],id:'s'+i,name:'条目'+i,content:{text:'说明'+i+'。'}}))`,
  mount: mount("world"),
}, async ctx => {
  await visibleText(ctx, "世界介绍正文")
  assert.equal(await ctx.page.getByRole("button", { name: /^条目\d+ v1$/ }).count(), 300)
  assert.equal(await ctx.ev("f.views().length"), 1)
  assert.deepEqual(await ctx.ev("f.settingReads()"), [])
  await ctx.page.getByRole("button", { name: "条目299 v1", exact: true }).click()
  await visibleText(ctx, "说明299。")
  assert.deepEqual(await ctx.ev("f.settingReads()"), ["s299"])
  await ctx.ev(`void (f.original=f.view(${await viewIndex(ctx, 0)}).dom)`)
  const text = await typeAtEnd(ctx, 0, "改")
  await ctx.ev("f.focusSetting('s1')")
  await visibleText(ctx, "说明1。")
  assert.equal(await ctx.ev("f.views().length"), 3)
  await until(ctx, "f.staged().some(s=>s.url.endsWith('/settings/s299'))||f.saves.some(s=>s.path.endsWith('/settings/s299'))", "hidden setting autosave")
  const save = (await saves(ctx)).find(s => s.path.endsWith("/settings/s299"))
  assert.deepEqual(save?.body.content, { text })
  await ctx.ev("f.focusSetting('s299')")
  await visibleText(ctx, "说明299。改")
  assert.equal(await ctx.ev(`f.view(${await viewIndex(ctx, 0)}).dom===f.original`), true)
  assert.deepEqual(await ctx.ev("f.settingReads()"), ["s299", "s1"])
}))

test("672: 从外部直接定位设定，删除后回到介绍，过期定位不加载其他设定", () => scenario(built, {
  setup: "f.db.settings[1]={...f.db.settings[0],id:'s2',name:'另一条'}; f.focusSetting('s1')", mount: mount("world"),
}, async ctx => {
  await visibleText(ctx, "力量说明正文")
  assert.deepEqual(await ctx.ev("f.settingReads()"), ["s1"])
  await ctx.ev("f.client.setQueryData(['settings','world','w1'], {settings:[f.db.settings[1]]})")
  await visibleText(ctx, "世界介绍正文")
  await ctx.ev("f.focusSetting('missing')")
  await ctx.frames()
  assert.equal(await ctx.ev("f.views().length"), 1)
  assert.deepEqual(await ctx.ev("f.settingReads()"), ["s1"])
}))

test("WB-270a: WorldPanel 世界观介绍（world）默认实时预览，自动保存请求体不变", () => scenario(built, { mount: mount("world") }, async ctx => {
  assert.deepEqual(await facts(ctx), { ai: "world", editable: "true", monaco: 0, pressed: "true", shell: true })
  const text = await typeAtEnd(ctx, 0, "新")
  assert.equal(text, "# 世界\n\n世界介绍正文。新")
  await until(ctx, "f.saves.length+f.staged().length>0", "world autosave")
  const [s] = await saves(ctx)
  assert.equal(s.method, "PATCH"); assert.equal(s.path, "/api/novels/n1/worlds/w1")
  assert.deepEqual(Object.keys(s.body).sort(), ["baseline", "description", "name", "operationId"])
  assert.equal(s.body.description, text); assert.equal(s.body.name, "测试世界")
  assert.deepEqual(Object.keys(s.body.baseline as object).sort(), ["hash", "updatedAt", "version"])
}))

test("WB-270b: SettingContentEditor 文本设定（setting）与概念解释（concept），自动保存请求体不变", () => scenario(built, { mount: mount("world") }, async ctx => {
  await ctx.page.getByRole("button", { name: "力量体系 v1", exact: true }).click()
  await visibleText(ctx, "力量说明正文")
  assert.deepEqual(await facts(ctx), { ai: "setting", editable: "true", monaco: 0, pressed: "true", shell: true })
  const text = await typeAtEnd(ctx, 0, "增")
  assert.equal(text, "力量说明正文。增")
  await until(ctx, "f.staged().some(s=>s.url.endsWith('/settings/s1'))||f.saves.some(s=>s.path.endsWith('/settings/s1'))", "setting autosave")
  const s1 = (await saves(ctx)).find(s => s.path.endsWith("/settings/s1"))!
  assert.equal(s1.method, "PATCH")
  assert.deepEqual(Object.keys(s1.body).sort(), ["content", "expectedVersion", "name", "operationId"])
  assert.deepEqual(s1.body.content, { text })
  await ctx.page.getByRole("button", { name: "概念表 v1", exact: true }).click()
  await visibleText(ctx, "术语解释")
  assert.deepEqual(await facts(ctx), { ai: "concept", editable: "true", monaco: 0, pressed: "true", shell: true })
  const concept = await typeAtEnd(ctx, 0, "补")
  assert.equal(concept, "术语解释。补")
  await until(ctx, "f.staged().some(s=>s.url.endsWith('/settings/s2'))||f.saves.some(s=>s.path.endsWith('/settings/s2'))", "concept autosave")
  const s2 = (await saves(ctx)).find(s => s.path.endsWith("/settings/s2"))!
  assert.deepEqual(Object.keys(s2.body).sort(), ["content", "expectedVersion", "name", "operationId"])
  assert.deepEqual(s2.body.content, { concepts: [{ term: "术语甲", explanation: concept }] })
}))

test("WB-270c: ForeshadowPanel 内容（foreshadow-content）与备注（foreshadow-note），保存请求体不变", () => scenario(built, { mount: mount("foreshadow") }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length === 2`)
  assert.deepEqual(await facts(ctx, 0), { ai: "foreshadow-content", editable: "true", monaco: 0, pressed: "true", shell: true })
  assert.deepEqual(await facts(ctx, 1), { ai: "foreshadow-note", editable: "true", monaco: 0, pressed: "true", shell: true })
  const content = await typeAtEnd(ctx, 0, "甲")
  const note = await typeAtEnd(ctx, 1, "乙")
  await ctx.page.getByRole("button", { name: "保存", exact: true }).click()
  await until(ctx, "f.saves.length+f.staged().length>0", "foreshadow save")
  const [s] = await saves(ctx)
  assert.equal(s.method, "PATCH"); assert.equal(s.path, "/api/novels/n1/foreshadows/f1")
  assert.deepEqual(s.body, { content, note })
  assert.equal(content, "伏笔内容。甲"); assert.equal(note, "伏笔备注。乙")
}))

test("WB-270d: PlanningWorkspace 视角讲述意图（planning-intent），保存卡片请求体不变", () => scenario(built, { mount: mount("planning"), ready: "!!document.querySelector('button[aria-label=\"卡片一更多操作\"]')" }, async ctx => {
  await ctx.page.locator('button[aria-label="卡片一更多操作"]').click()
  await ctx.page.getByRole("menuitem", { name: "编辑", exact: true }).click()
  await ctx.page.locator(live).waitFor()
  assert.deepEqual(await facts(ctx), { ai: "planning-intent", editable: "true", monaco: 0, pressed: "true", shell: true })
  const intent = await typeAtEnd(ctx, 0, "续")
  assert.equal(intent, "讲述意图。续")
  await ctx.page.getByRole("button", { name: "保存卡片" }).click()
  await until(ctx, "f.saves.length>0", "planning save")
  const [s] = await saves(ctx)
  assert.equal(s.method, "POST"); assert.equal(s.path, "/api/novels/n1/planning")
  assert.deepEqual(Object.keys(s.body).sort(), ["expectedVersion", "operationId", "operations"])
  const ops = s.body.operations as { kind: string; collection: string; value: { tellings: { intent: string }[] } }[]
  assert.equal(ops.length, 1); assert.equal(ops[0].kind, "put"); assert.equal(ops[0].collection, "cards")
  assert.equal(ops[0].value.tellings[0].intent, intent)
}))

test("WB-270e: ProseView 样文（prose），手动保存请求体不变", () => scenario(built, { mount: mount("prose") }, async ctx => {
  assert.deepEqual(await facts(ctx), { ai: "prose", editable: "true", monaco: 0, pressed: "true", shell: true })
  const prose = await typeAtEnd(ctx, 0, "尾")
  assert.equal(prose, "样文正文。尾")
  await ctx.page.getByRole("button", { name: "保存", exact: true }).click()
  await until(ctx, "f.saves.length>0", "prose save")
  assert.deepEqual(await saves(ctx), [{ method: "PATCH", path: "/api/novels/n1/scenarios/lab1", body: { prose } }])
}))

test("WB-272: 创作要求默认实时预览；Enter 开始任务、Shift+Enter 换行；busy 切换不重建视图", () => scenario(built, { mount: mount("task"), ready: "!!document.querySelector('[data-testid=\"story-task-navigation\"]')" }, async ctx => {
  await ctx.page.getByRole("button", { name: "其他任务 +" }).click()
  await ctx.page.getByRole("button", { name: "创建其他角色" }).click()
  await ctx.page.locator(live).waitFor()
  const f0 = await facts(ctx)
  assert.equal(f0.ai, null, "live={{}}: no selection AI")
  assert.equal(f0.editable, "true"); assert.equal(f0.monaco, 0); assert.equal(f0.pressed, "true")
  await ctx.ev("window.__cm=document.querySelector('.desktop-markdown-editor[data-live-editor] .cm-editor')")
  const v = await viewIndex(ctx, 0)
  // The task pre-fills a requirement template; type after it.
  const template = await ctx.ev<string>(`f.view(${v}).state.sliceDoc()`)
  await clickAt(ctx.page, await ctx.ev<number>(`f.view(${v}).state.doc.length`), v, "right")
  assert.equal(await ctx.ev(`document.activeElement===f.view(${v}).contentDOM`), true)
  await ctx.insert("第一行")
  await ctx.key("Enter", ["Shift"])
  await ctx.insert("第二行")
  const typed = template + "第一行\n第二行"
  assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), typed, "Shift+Enter inserts a line break")
  await ctx.ev("f.submitMode='hang'")
  await ctx.key("Enter")
  assert.equal(await ctx.ev("f.submits.length"), 1, "Enter starts the task once")
  assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), typed, "Enter inserts no line break")
  assert.equal((await ctx.ev<{ selection: { requirements: string } }[]>("f.submits"))[0].selection.requirements, typed)
  await ctx.page.waitForFunction(() => document.querySelector(".desktop-markdown-editor[data-live-editor] .cm-content")?.getAttribute("contenteditable") === "false")
  assert.equal(await ctx.ev("document.querySelector('.desktop-markdown-editor[data-live-editor] .cm-editor')===window.__cm"), true, "busy → read-only keeps the view")
  await ctx.ev("f.release()")
  await ctx.page.waitForFunction(() => document.querySelector(".desktop-markdown-editor[data-live-editor] .cm-content")?.getAttribute("contenteditable") === "true")
  assert.equal(await ctx.ev("document.querySelector('.desktop-markdown-editor[data-live-editor] .cm-editor')===window.__cm"), true, "read-only → editable keeps the view")
}))

test("686-1 创作要求中用 Enter 选择图表只插入图表", () => scenario(built, {
  mount: mount("task"), ready: "!!document.querySelector('[data-testid=story-task-navigation]')",
}, async ctx => {
  await ctx.page.getByRole("button", { name: "其他任务 +" }).click()
  await ctx.page.getByRole("button", { name: "创建其他角色" }).click()
  await ctx.page.locator(live).waitFor()
  const v = await viewIndex(ctx, 0)
  await ctx.ev("f.submitMode='hang'")
  await ctx.page.getByRole("button", { name: "插入图表" }).click()
  await ctx.page.getByRole("menuitem", { name: /流程图/ }).focus()
  await ctx.key("Enter")
  await ctx.frames()
  assert.equal(await ctx.ev("f.submits.length"), 0)
  assert.match(await ctx.ev<string>(`f.view(${v}).state.sliceDoc()`), /```mermaid/)
}))

for (const mode of ["代码", "分屏"]) test(`686-1 创作要求在${mode}视图换行和提交一次`, () => scenario(built, {
  mount: mount("task"), ready: "!!document.querySelector('[data-testid=story-task-navigation]')",
}, async ctx => {
  await ctx.page.getByRole("button", { name: "其他任务 +" }).click()
  await ctx.page.getByRole("button", { name: "创建其他角色" }).click()
  const button = ctx.page.getByRole("button", { name: mode, exact: true })
  await button.focus(); await ctx.key("Enter")
  const code = ctx.page.locator(".monaco-editor .view-lines").first()
  await code.click()
  await ctx.key("Enter", ["Shift"])
  await ctx.insert("补充要求")
  await ctx.frames()
  assert.equal(await ctx.ev("f.submits.length"), 0)
  await ctx.ev("f.submitMode='hang'")
  await ctx.key("Enter")
  const submitted = await ctx.ev<string[]>("f.submits.map(s=>s.selection.requirements)")
  assert.equal(submitted.length, 1)
  assert.match(submitted[0], /补充要求/)
  await ctx.ev("f.release()")
}))

test("WB-91 / WB-92: 创作要求中的表格单元格：Enter 开始任务不新增行；Shift+Enter 无动作", () => scenario(built, { mount: mount("task"), ready: "!!document.querySelector('[data-testid=\"story-task-navigation\"]')" }, async ctx => {
  await ctx.page.getByRole("button", { name: "其他任务 +" }).click()
  await ctx.page.getByRole("button", { name: "创建其他角色" }).click()
  await ctx.page.locator(live).waitFor()
  const v = await viewIndex(ctx, 0)
  await clickAt(ctx.page, await ctx.ev<number>(`f.view(${v}).state.doc.length`), v, "right")
  await ctx.key("Enter", ["Shift"]); await ctx.key("Enter", ["Shift"])
  // Two body rows: the row holding the cursor shows as source (one rule for the table's last lines), the first body row
  // is a cell. Clicking it while the table is split renders the whole table and focuses that cell (fourth review N1).
  await ctx.insert("| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n| 三 | 四 |")
  await ctx.page.locator(`${live} .cm-md-table td`).first().waitFor()
  const before = await ctx.ev<string>(`f.view(${v}).state.sliceDoc()`)
  const cell = await ctx.ev<{ x: number; y: number }>(`(()=>{const b=document.querySelector('${live} .cm-md-table td').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
  await ctx.page.mouse.click(cell.x, cell.y); await ctx.page.waitForTimeout(80); await ctx.frames()
  assert.equal(await ctx.ev("document.activeElement.tagName"), "TD")
  await ctx.key("Enter", ["Shift"])
  assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), before, "Shift+Enter in a cell changes nothing")
  assert.equal(await ctx.ev("document.activeElement.dataset.row"), "0", "focus stays in the cell")
  assert.equal(await ctx.ev("f.submits.length"), 0)
  await ctx.ev("f.submitMode='hang'")
  await ctx.key("Enter")
  assert.equal(await ctx.ev("f.submits.length"), 1, "Enter in a cell starts the task")
  assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), before, "no row added")
  await ctx.ev("f.release()")
}))

test("WB-273a: StoryWorkflowPanel 创作简报为只读实时预览（一次查询）", () => scenario(built, { mount: mount("workflow") }, async ctx => {
  const f0 = await facts(ctx)
  assert.deepEqual({ ai: f0.ai, editable: f0.editable, monaco: f0.monaco }, { ai: null, editable: "false", monaco: 0 })
  assert.ok((await ctx.ev<string>(`document.querySelector('${live} .cm-content').textContent`)).includes("创作简报正文"))
  assert.equal(await ctx.ev(`document.querySelectorAll('${live} [aria-label="插入图表"]').length`), 0)
  assert.equal((await ctx.ev<{ path: string }[]>("f.requests")).filter(r => r.path === "/api/novels/n1/story-workflow").length, 1)
}))

for (const kind of ["activity", "live"] as const) test(`WB-273${kind === "activity" ? "b: StoryActivityPanel" : "c: StoryLivePreview"} 逐段更新：只读、内容跟随、滚动与选区不跳`, () => scenario(built, { setup: "window.f.activity('')", mount: mount(kind), ready: "true" }, async ctx => {
  const chunk = (n: number) => Array.from({ length: n }, (_, i) => `第${i + 1}段` + "字".repeat(60) + "。").join("\n\n")
  await ctx.ev(`f.activity(${JSON.stringify(chunk(30))})`)
  await ctx.page.locator(live).waitFor()
  const v = await viewIndex(ctx, 0)
  assert.equal((await facts(ctx)).editable, "false")
  assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), chunk(30))
  await ctx.ev("window.__cm=document.querySelector('.desktop-markdown-editor[data-live-editor] .cm-editor')")
  const box = (await ctx.page.locator(`${live} .cm-scroller`).boundingBox())!
  await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await ctx.page.mouse.wheel(0, 500); await ctx.page.waitForTimeout(150)
  const scroll = () => ctx.ev<number>(`document.querySelector('${live} .cm-scroller').scrollTop`)
  const top = await scroll()
  assert.ok(top > 0, "scrolled")
  const sel = await ctx.ev<number[]>(`(()=>{const s=f.view(${v}).state.selection.main;return [s.anchor,s.head]})()`)
  for (const n of [32, 34, 36]) {
    await ctx.ev(`f.activity(${JSON.stringify(chunk(n))})`); await ctx.frames(); await ctx.frames()
    assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), chunk(n), `doc follows update ${n}`)
    assert.ok(Math.abs((await scroll()) - top) < 2, `scrollTop kept at update ${n}`)
    assert.deepEqual(await ctx.ev(`(()=>{const s=f.view(${v}).state.selection.main;return [s.anchor,s.head]})()`), sel, `selection kept at update ${n}`)
    assert.equal(await ctx.ev("document.querySelector('.desktop-markdown-editor[data-live-editor] .cm-editor')===window.__cm"), true)
  }
}))

for (const kind of ["chapter", "candidate", "history"] as const) test(`WB-274${{ chapter: "a: ChapterContentPanel", candidate: "b: CandidatePanel", history: "c: ChapterHistory" }[kind]} 保持旧外框（工具条、字数、状态栏、旧预览，无 .cm-content；正文单行 AI 工具栏由 selection-ai.test.ts SA-01 断言）`, () => scenario(built, {
  mount: mount(kind), ready: kind === "history" ? "!!document.querySelector('[aria-label=\"正文版本列表\"]')" : "!!document.querySelector('.desktop-markdown-editor .markdown-body')",
}, async ctx => {
  if (kind === "history") {
    await ctx.page.getByRole("list", { name: "正文版本列表" }).locator("button").first().click()
    await ctx.page.locator(".desktop-markdown-editor .markdown-body").waitFor()
  }
  const r = await ctx.ev<{ words: boolean; status: boolean; body: number; blocks: number; cm: number; liveRoot: number }>(`(()=>{const r=document.querySelector('.desktop-markdown-editor'),t=r.innerText;return {words:t.includes('字数'),status:t.includes('Markdown')&&t.includes('宣纸'),body:r.querySelectorAll('.markdown-body').length,blocks:r.querySelectorAll('.markdown-body [data-block]').length,cm:document.querySelectorAll('.cm-content').length,liveRoot:document.querySelectorAll('[data-live-editor]').length}})()`)
  assert.equal(r.words, true, "字数 toolbar"); assert.equal(r.status, true, "status bar")
  assert.ok(r.body > 0, "old .markdown-body preview")
  // ChapterContentPanel and CandidatePanel use CommentablePreview (block-level [data-block]); ChapterHistory's plain MarkdownPreview has none.
  if (kind !== "history") assert.ok(r.blocks > 0, ".markdown-body [data-block]")
  assert.equal(r.cm, 0, "no .cm-content"); assert.equal(r.liveRoot, 0, "no live editor")
}))
