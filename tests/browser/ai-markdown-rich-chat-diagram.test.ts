/**
 * docs/647 测试用例 §2（TC-B-01~TC-B-16）：对话图表卡片（真实 ChatDiagram + 真实 Mermaid 12 + 产品 CSS）。
 * 浏览器模拟证据；Electron 真机见 TC-E-01。外部请求由夹具拦截并断言为 0。
 */
import test from "node:test"
import assert from "node:assert/strict"
import { bundle, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"

const built = bundle("ai-markdown-rich-chat-diagram", String.raw`
import React from 'react';
import {ChatDiagram} from './src/components/chat/ChatDiagram';
import {paintChatDiagram} from './src/components/chat/chat-diagram';
import {diagramLoadCount,diagramRenderCount,mermaidImportForTests} from './src/components/editor/live/diagram';
import {kindName} from './src/components/editor/live/diagram-text';
import {MarkdownEditor} from './src/components/editor/MarkdownEditor';
function Host({initial}){const [p,setP]=React.useState(initial);f.setProps=setP;return <ChatDiagram key={p.__k??0} {...p}/>}
f.mountChatDiagram=(props)=>f.render(<div style={{padding:'24px',width:'720px'}}><Host initial={props}/></div>,{width:720,height:480});
f.mountChatDiagrams=(list)=>f.render(<div style={{padding:'24px',width:'720px'}}>{list.map((p,i)=><ChatDiagram key={i} {...p}/>)}</div>,{width:720,height:480});
f.mountPair=(doc,source)=>f.render(<div style={{padding:'24px',width:'720px'}}><MarkdownEditor value={doc} onChange={()=>{}} live={{}} /><ChatDiagram source={source} /></div>,{width:720,height:520});
f.loads=()=>diagramLoadCount();f.renders=diagramRenderCount;f.mermaidImport=mermaidImportForTests;f.kindName=kindName;f.paint=paintChatDiagram;
`)
useBrowser()

const READY = "!!document.querySelector('.chat-diagram')"
/** Every chat case waits for the card itself; the shared fixture's default waits for a CodeMirror editor. */
const run = (
  options: { setup?: string; mount: string; ready?: string; viewport?: { width: number; height: number } },
  fn: (ctx: Ctx) => Promise<void>,
) => scenario(built, { ready: READY, ...options }, fn)

const FLOW = "flowchart LR\n  A[开始] --> B[结束]"
const MIND = "mindmap\n  root((中心))\n    分支一\n    分支二"
const TIMELINE = "timeline\n  title 时间线\n  第一阶段 : 事件一\n  第二阶段 : 事件二"
/** 既有 WB 用例的坏源码：语法错误文案为「图表源码第 N 行有语法错误」。 */
const BAD = "flowchart LR\n  A --> \n"
const FENCED = "```mermaid\n" + FLOW + "\n```"
const EVIL = "flowchart LR\n  A[\"<img src=x onerror=window.__pwned=1>\"] --> B[\"<script>window.__pwned=2</script>\"]\n  click A call alert()"
const EVIL_INIT = "%%{init: {'theme':'dark','securityLevel':'loose'}}%%\nflowchart LR\n  A[\"<img src=x onerror=window.__pwned=3>\"] --> B"

/** 页面内观察器：记录等待文案、SVG 出现时间与是否出现过源码块。 */
const OBS = "f.saw=[];f.t0=performance.now();f.tSvg=null;f.sawSrc=false;new MutationObserver(()=>{const w=document.querySelector('.chat-diagram-wait');if(w&&!f.saw.includes(w.textContent))f.saw.push(w.textContent);if(!f.tSvg&&document.querySelector('.chat-diagram-canvas svg'))f.tSvg=performance.now();if(document.querySelector('.chat-diagram-canvas .chat-diagram-src'))f.sawSrc=true}).observe(document,{childList:true,subtree:true});"
const mount = (props: Record<string, unknown>) => `window.f.mountChatDiagram(${JSON.stringify(props)})`
const until = (ctx: Ctx, expr: string, what: string, timeout = 15000) =>
  ctx.page.waitForFunction(`(()=>{const f=window.f;return ${expr}})()`, undefined, { timeout }).catch(() => { throw new Error(`timed out: ${what}`) })
const facts = (ctx: Ctx) => ctx.ev<{
  isSrc: boolean; btn: boolean; role: string | null; label: string | null; svg: boolean; src: boolean; wait: boolean
  errors: string[]; errorInCanvas: boolean; cardChildren: number
}>(`(()=>{const card=document.querySelector('.chat-diagram-card'),canvas=document.querySelector('.chat-diagram-canvas'),err=document.querySelector('.chat-diagram-error');
  return {isSrc:!!card&&card.classList.contains('is-src'),btn:!!document.querySelector('.chat-diagram-btn'),role:canvas?canvas.getAttribute('role'):null,label:canvas?canvas.getAttribute('aria-label'):null,
  svg:!!document.querySelector('.chat-diagram-canvas svg'),src:!!document.querySelector('.chat-diagram-canvas .chat-diagram-src'),wait:!!document.querySelector('.chat-diagram-wait'),
  errors:[...document.querySelectorAll('.chat-diagram-error')].map(e=>e.textContent),errorInCanvas:!!err&&!!canvas&&canvas.contains(err),cardChildren:card?card.children.length:0}})()`)

test("TC-B-01: 已完成消息出图（等待文案 → SVG，只读、无错误、role=img）", () => run({ setup: OBS, mount: mount({ source: FLOW, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  const f = await facts(ctx)
  assert.deepEqual(await ctx.ev("f.saw"), ["正在绘制流程图…"], "等待文案")
  assert.equal(f.svg, true); assert.equal(f.isSrc, false); assert.equal(f.btn, true)
  assert.equal(f.role, "img"); assert.equal(f.label, "流程图")
  assert.deepEqual(f.errors, []); assert.equal(f.errorInCanvas, false)
  assert.equal(await ctx.ev("document.querySelectorAll('.chat-diagram .cm-md-diagram-edit').length"), 0, "无编辑按钮")
  assert.equal(await ctx.ev("[...document.querySelectorAll('.chat-diagram button')].filter(b=>/^编辑/.test(b.textContent)).length"), 0)
  assert.equal(await ctx.ev("f.renders()"), 1)
}))

test("TC-B-02: 查看源码来回切换（按钮默认隐藏；切回命中缓存、期间不出现源码）", () => run({ setup: OBS, mount: mount({ source: FLOW, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  const before = await ctx.ev<number>("f.renders()")
  assert.equal(await ctx.ev("getComputedStyle(document.querySelector('.chat-diagram-btn')).opacity"), "0", "默认隐藏")
  await ctx.page.hover(".chat-diagram-card"); await ctx.frames()
  assert.notEqual(await ctx.ev("getComputedStyle(document.querySelector('.chat-diagram-btn')).opacity"), "0", "hover 显示")
  await ctx.page.click(".chat-diagram-btn"); await ctx.frames()
  const src = await facts(ctx)
  assert.equal(src.isSrc, true); assert.equal(src.svg, false); assert.equal(src.role, null); assert.equal(src.label, null)
  assert.equal(await ctx.ev("document.querySelector('.chat-diagram-src').textContent"), FLOW)
  assert.equal(await ctx.ev("document.querySelector('.chat-diagram-btn').textContent"), "查看图表")
  await ctx.ev("f.sawSrc=false;0")
  await ctx.page.click(".chat-diagram-btn")
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg back")
  assert.equal(await ctx.ev("f.sawSrc"), false, "切回过程中不出现源码块")
  assert.equal(await ctx.ev("f.renders()"), before, "命中缓存不重新渲染")
  assert.equal(await ctx.ev("document.querySelector('.chat-diagram-btn').textContent"), "查看源码")
}))

test("TC-B-03: 键盘可达（Tab 聚焦可见；Enter / Space 切换）", () => run({ mount: mount({ source: FLOW, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  await ctx.page.keyboard.press("Tab"); await ctx.frames()
  assert.equal(await ctx.ev("document.activeElement.classList.contains('chat-diagram-btn')"), true, "Tab 聚焦按钮")
  assert.notEqual(await ctx.ev("getComputedStyle(document.activeElement).opacity"), "0", ":focus-visible 可见")
  await ctx.page.keyboard.press("Enter"); await ctx.frames()
  assert.equal((await facts(ctx)).isSrc, true, "Enter 切到源码")
  await ctx.page.keyboard.press(" "); await ctx.frames()
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg back")
  assert.equal(await ctx.ev("document.querySelector('.chat-diagram-btn').textContent"), "查看源码")
}))

test("TC-B-04: 流式：先源码（is-src、无按钮、无 role=img），静默 ≥400ms 后出图；连续推送只渲染一次", () => run({ setup: OBS, mount: mount({ source: FLOW, streaming: true }) }, async ctx => {
  const first = await facts(ctx)
  assert.equal(first.isSrc, true); assert.equal(first.btn, false); assert.equal(first.role, null); assert.equal(first.label, null)
  assert.equal(first.src, true); assert.equal(first.svg, false); assert.deepEqual(first.errors, [])
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  const t = await ctx.ev<{ t0: number; tSvg: number }>("({t0:f.t0,tSvg:f.tSvg})")
  assert.ok(t.tSvg - t.t0 >= 400, `静默 400ms：实际 ${Math.round(t.tSvg - t.t0)}ms`)
  const r0 = await ctx.ev<number>("f.renders()")
  await ctx.ev(`f.setProps({source:${JSON.stringify("flowchart LR\n  A[甲] --> B[乙]")},streaming:true});0`); await ctx.frames()
  await ctx.ev(`f.setProps({source:${JSON.stringify("flowchart LR\n  A[甲] --> B[丙]")},streaming:true});0`)
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg again")
  await ctx.frames()
  assert.equal(await ctx.ev("f.renders()"), r0 + 1, "只渲染最后一份")
  assert.match(await ctx.ev("document.querySelector('.chat-diagram-canvas svg').textContent"), /丙/)
}))

test("TC-B-05: 流式 + 语法错误：保持源码、无提示", () => run({ mount: mount({ source: BAD, streaming: true }) }, async ctx => {
  await ctx.page.waitForTimeout(700)
  const f = await facts(ctx)
  assert.equal(f.src, true); assert.equal(f.svg, false); assert.deepEqual(f.errors, [])
  assert.equal(f.isSrc, true); assert.equal(f.btn, false)
}))

test("TC-B-06: 已完成 + 语法错误：源码 + role=status 提示（卡片内、画布外），重挂载命中缓存", () => run({ mount: mount({ source: BAD, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-error')", "error notice")
  const f = await facts(ctx)
  assert.equal(f.isSrc, true); assert.equal(f.src, true); assert.equal(f.svg, false); assert.equal(f.btn, false)
  assert.equal(f.errors.length, 1, "恰好一条提示")
  assert.match(f.errors[0], /图表源码第 \d+ 行有语法错误/)
  assert.equal(f.errorInCanvas, false, "提示在卡片内、画布外")
  assert.equal(await ctx.ev("document.querySelector('.chat-diagram-error').getAttribute('role')"), "status")
  const r0 = await ctx.ev<number>("f.renders()")
  await ctx.ev("f.setProps({source:" + JSON.stringify(BAD) + ",streaming:false,__k:1});0")
  await until(ctx, "!!document.querySelector('.chat-diagram-error')", "error again")
  assert.equal(await ctx.ev("f.renders()"), r0, "命中错误缓存不重新渲染")
}))

test("TC-B-07: 组件加载失败：源码 + 「图表组件加载失败」；恢复后重绘再次加载", () => run({
  setup: "f.originalLoad=f.mermaidImport.load;f.mermaidImport.load=()=>Promise.reject(new Error('chunk load failed'));",
  mount: mount({ source: FLOW, streaming: false }),
}, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-error')", "load failure")
  const f = await facts(ctx)
  assert.deepEqual(f.errors, ["图表组件加载失败"]); assert.equal(f.src, true); assert.equal(f.isSrc, true)
  assert.equal(await ctx.ev("f.loads()"), 1)
  await ctx.ev(`(()=>{f.mermaidImport.load=f.originalLoad;f.setProps({source:${JSON.stringify(FLOW)},streaming:false,__k:1});return 0})()`)
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg after recovery")
  assert.equal(await ctx.ev("f.loads()"), 2, "失败不缓存，重新加载")
}))

test("TC-B-08: renderDiagram 返回 null（画布不再需要该源码）：结束等待回到源码、不发 error、不留 drawing", () => run({
  setup: "f.canvas=document.createElement('div');f.canvas.className='chat-diagram-canvas';document.body.append(f.canvas);f.states=[];",
  mount: "window.f.mountChatDiagram({source:'',streaming:false})",
}, async ctx => {
  await ctx.ev(`(()=>{f.paint(f.canvas,${JSON.stringify(FLOW)},{settled:true,onState:s=>f.states.push(s)});f.canvas.__chatDiagram.source='other';return 0})()`)
  await ctx.page.waitForTimeout(600)
  assert.deepEqual(await ctx.ev("f.states"), ["drawing", "src"], "等待结束后回到源码态，不悬挂 drawing")
  assert.equal(await ctx.ev("f.canvas.getAttribute('data-state')"), "src")
  assert.equal(await ctx.ev("!!f.canvas.querySelector('.chat-diagram-error')"), false)
  assert.equal(await ctx.ev("!!f.canvas.querySelector('svg')"), false)
  assert.equal(await ctx.ev("!!f.canvas.querySelector('.chat-diagram-wait')"), false, "等待文案已清除")
}))

test("TC-B-09: 清理与陈旧结果：连续换源后最终显示最后一份", () => run({ mount: mount({ source: FLOW, streaming: true }) }, async ctx => {
  await ctx.ev(`f.setProps({source:${JSON.stringify("flowchart LR\n  A[甲] --> B[旧]")},streaming:true});0`)
  await ctx.ev(`f.setProps({source:${JSON.stringify("flowchart LR\n  A[甲] --> B[新]")},streaming:true});0`)
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  await ctx.frames()
  const text = await ctx.ev<string>("document.querySelector('.chat-diagram-canvas svg').textContent")
  assert.match(text, /新/); assert.doesNotMatch(text, /旧/)
}))

test("TC-B-10: 主题切换重绘一次；观察器不重绘对话画布；切回命中缓存", () => run({ mount: mount({ source: FLOW, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  const r0 = await ctx.ev<number>("f.renders()")
  const html0 = await ctx.ev<string>("document.querySelector('.chat-diagram-canvas svg').outerHTML")
  await ctx.ev("f.setTheme('ink');0")
  await until(ctx, `f.renders() > ${r0}`, "repaint")
  await ctx.frames()
  assert.equal(await ctx.ev("f.renders()"), r0 + 1, "只重绘一次")
  assert.notEqual(await ctx.ev("document.querySelector('.chat-diagram-canvas svg').outerHTML"), html0)
  await ctx.ev("f.setTheme('paper');0")
  await ctx.page.waitForTimeout(300); await ctx.frames()
  assert.equal(await ctx.ev("f.renders()"), r0 + 1, "切回命中缓存")
  assert.equal(await ctx.ev("document.documentElement.classList.contains('paper')"), true)
}))

test("TC-B-11: 懒加载与离线（首图之前不加载 Mermaid；外部请求 0）", () => run({ mount: mount({ source: "", streaming: false }) }, async ctx => {
  assert.equal(await ctx.ev("f.loads()"), 0, "空源码不加载")
  await ctx.ev(`f.setProps({source:${JSON.stringify(FLOW)},streaming:false});0`)
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  assert.equal(await ctx.ev("f.loads()"), 1)
  assert.deepEqual(await ctx.ev("f.external"), [])
}))

test("TC-B-12: 安全：恶意源码不产生脚本 / 外链；源码 pre 用 textContent", () => run({ mount: mount({ source: EVIL, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')||!!document.querySelector('.chat-diagram-error')", "settled")
  const bad = await ctx.ev<{ scripts: number; imgs: number; frames: number; handlers: number; external: number }>(`(()=>{const s=document.querySelector('.chat-diagram-canvas svg');if(!s)return {scripts:0,imgs:0,frames:0,handlers:0,external:0}
    return {scripts:s.querySelectorAll('script').length,imgs:s.querySelectorAll('img,image,iframe,object,embed').length,frames:s.querySelectorAll('a[href^="http"],[href^="http"]').length,
    handlers:[...s.querySelectorAll('*')].filter(e=>[...e.attributes].some(a=>a.name.startsWith('on'))).length,external:s.querySelectorAll('image,img').length}})()`)
  assert.deepEqual(bad, { scripts: 0, imgs: 0, frames: 0, handlers: 0, external: 0 })
  assert.equal(await ctx.ev("window.__pwned"), undefined)
  await ctx.page.hover(".chat-diagram-card"); await ctx.page.click(".chat-diagram-btn"); await ctx.frames()
  assert.equal(await ctx.ev("document.querySelector('.chat-diagram-src').textContent"), EVIL)
  assert.equal(await ctx.ev("document.querySelector('.chat-diagram-src').children.length"), 0, "源码按纯文本渲染")
  await ctx.ev(`f.setProps({source:${JSON.stringify(EVIL_INIT)},streaming:false,__k:1});0`)
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')||!!document.querySelector('.chat-diagram-error')", "settled 2")
  assert.equal(await ctx.ev("window.__pwned"), undefined, "%%{init}%% 不能放宽安全级别")
}))

test("TC-B-13: 空源码：源码态、无绘制、无错误", () => run({ mount: mount({ source: "", streaming: false }) }, async ctx => {
  const f = await facts(ctx)
  assert.equal(f.src, true); assert.equal(f.svg, false); assert.deepEqual(f.errors, []); assert.equal(f.isSrc, true)
  assert.equal(await ctx.ev("f.renders()"), 0)
}))

test("TC-B-14: 多图全部出图、串行不互相覆盖", () => run({
  mount: `window.f.mountChatDiagrams([{source:${JSON.stringify(FLOW)},streaming:false},{source:${JSON.stringify(MIND)},streaming:false},{source:${JSON.stringify(TIMELINE)},streaming:false}])`,
}, async ctx => {
  await until(ctx, "document.querySelectorAll('.chat-diagram-canvas svg').length===3", "3 svgs")
  assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.chat-diagram-canvas')].map(c=>c.getAttribute('aria-label'))"), ["流程图", "思维导图", "时间线"])
  assert.equal(await ctx.ev("f.renders()"), 3)
  assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.chat-diagram-error')].map(e=>e.textContent)"), [])
}))

test("TC-B-15: 与编辑器同源码共存：两处都出图、状态互不串", () => run({
  mount: `window.f.mountPair(${JSON.stringify(FENCED)},${JSON.stringify(FLOW)})`,
  ready: "!!document.querySelector('.cm-editor')&&!!document.querySelector('.chat-diagram')",
}, async ctx => {
  await until(ctx, "!!document.querySelector('.cm-md-diagram-canvas svg')&&!!document.querySelector('.chat-diagram-canvas svg')", "both svgs")
  const state = await ctx.ev<{ live: boolean; chat: boolean; liveSrc: string; chatSrc: string }>(`(()=>{const l=document.querySelector('.cm-md-diagram-canvas'),c=document.querySelector('.chat-diagram-canvas');
    return {live:!!l.__diagram,chat:!!c.__chatDiagram,liveSrc:l.__diagram?.source??'',chatSrc:c.__chatDiagram?.source??''}})()`)
  assert.equal(state.live, true); assert.equal(state.chat, true)
  assert.equal(state.liveSrc, FLOW); assert.equal(state.chatSrc, FLOW)
  assert.ok(await ctx.ev<number>("f.renders()") >= 1)
}))

test("TC-B-16: 源码态排版（pre-wrap / 12.5px / 1.7 行高 / muted 色）", () => run({ mount: mount({ source: BAD, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-src')", "source")
  const s = await ctx.ev<{ ws: string; fs: string; lh: string; color: string; probe: string }>(`(()=>{const el=document.querySelector('.chat-diagram-src'),cs=getComputedStyle(el),probe=document.createElement('span');
    probe.style.color='var(--muted-foreground)';document.body.append(probe);const p=getComputedStyle(probe).color;probe.remove();
    return {ws:cs.whiteSpace,fs:cs.fontSize,lh:cs.lineHeight,color:cs.color,probe:p}})()`)
  assert.equal(s.ws, "pre-wrap"); assert.equal(s.fs, "12.5px")
  assert.ok(Math.abs(parseFloat(s.lh) - 12.5 * 1.7) <= 0.6, `行高 ${s.lh}`)
  assert.equal(s.color, s.probe)
}))
test("TC-B-17: 流式 + 同一源码已有缓存：仍先显示源码，静默 400ms 后才出图", () => run({ mount: mount({ source: FLOW, streaming: false }) }, async ctx => {
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg")
  await ctx.ev(`f.setProps({source:${JSON.stringify(FLOW)},streaming:true});0`); await ctx.frames()
  const now = await facts(ctx)
  assert.equal(now.src, true, "流式先显示源码"); assert.equal(now.svg, false); assert.equal(now.isSrc, true)
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg after quiet")
  assert.equal((await facts(ctx)).errors.length, 0)
}))

test("TC-B-18: 流式期间切换主题：保持源码、不立刻绘制、无错误", () => run({ mount: mount({ source: FLOW, streaming: true }) }, async ctx => {
  await ctx.page.waitForTimeout(120)
  await ctx.ev("f.setTheme('ink');0"); await ctx.frames(); await ctx.frames()
  const now = await facts(ctx)
  assert.equal(now.src, true, "仍是源码"); assert.equal(now.svg, false); assert.equal(now.wait, false)
  assert.deepEqual(now.errors, [])
  await until(ctx, "!!document.querySelector('.chat-diagram-canvas svg')", "svg after quiet")
}))

