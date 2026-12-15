// docs/630 phase 7 (test cases §3.4, §3.12, WB-140–WB-146, WB-188/WB-189): page helpers for the format card and the
// text selection AI. The selection AI endpoint is an SSE stand-in driven by the test (`f.streams`); the chat model
// choice is set to the stub model. Browser-simulation evidence only.
import assert from "node:assert/strict"
import type { Ctx } from "./markdown-live-fixture"

/** Appended to the bundle after HARNESS. */
export const AI_PAGE = String.raw`
import {useChatStore} from './src/stores/chat';
useChatStore.setState({modelChoice:{modelId:'m1',effort:null}});
f.streams=[];
f.sse=()=>{let ctrl;const body=new ReadableStream({start(c){ctrl=c}});const enc=new TextEncoder();
 const s={push:(type,data={})=>ctrl.enqueue(enc.encode('data: '+JSON.stringify({type,data})+'\n\n')),end:()=>{try{ctrl.close()}catch{}},aborted:false};f.streams.push(s);return {body,s}};
/* SSE stand-in for the text selection AI: f.answer(text) streams it and finishes. */
f.routes.push(async(method,path,body,url)=>{
 if(path.endsWith('/selection-ai')&&method==='POST'){const {body:stream,s}=f.sse();s.request=body;s.path=path;return new Response(stream,{headers:{'content-type':'text/event-stream'}})}
});
{const inner=window.fetch;window.fetch=async(input,init={})=>{const r=await inner(input,init);if(String(input).endsWith('/selection-ai')){const s=f.streams.at(-1);init.signal?.addEventListener('abort',()=>{s.aborted=true})}return r}}
f.answer=(text,i=-1)=>{const s=f.streams.at(i);s.push('queued');s.push('text-delta',{delta:text});s.push('done',{finishReason:'stop'});s.end()};
f.lv=()=>f.views().find(v=>v.dom.getClientRects().length>0);
const label=b=>(b.getAttribute('aria-label')||b.textContent||'').trim();
const box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
/* The two-row selection card (or the single AI row of a read-only pane): rows, buttons and their boxes. */
f.card=()=>{const c=document.querySelector('.selection-ai-card')??document.querySelector('.selection-ai-float.selection-ai-toolbar');if(!c)return null;
 const fmt=c.querySelector('.selection-ai-fmt'),ai=c.classList.contains('selection-ai-toolbar')?c:c.querySelector('.selection-ai-toolbar');
 const shown=row=>row?[...row.querySelectorAll(':scope > button, :scope > .contents > button')].filter(e=>e.getClientRects().length>0):[];
 const fb=shown(fmt),ab=shown(ai);
 return {box:box(c),variant:c.dataset.variant??null,fmt:fmt?{box:box(fmt),labels:fb.map(label),keys:fb.map(b=>b.dataset.fmt),first:box(fb[0]),last:box(fb.at(-1)),
   gaps:fb.slice(1).filter((b,i)=>fb[i].nextElementSibling===b).map(b=>b.getBoundingClientRect().left-b.previousElementSibling.getBoundingClientRect().right),pressed:fb.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.fmt)}:null,
  ai:{box:box(ai),labels:ab.map(label),first:box(ab[0]),last:box(ab.at(-1))}}};
f.sel=()=>{const v=f.lv(),s=v.state.selection.main;return {from:s.from,to:s.to,text:v.state.sliceDoc(s.from,s.to)}};
f.aiRequests=()=>f.streams.map(s=>s.request);
`

export const until = async (ctx: Ctx, expr: string, what: string, timeout = 8000) => {
  await ctx.page.waitForFunction(`(()=>{const f=window.f;return ${expr}})()`, undefined, { timeout }).catch(error => { throw new Error(`timed out: ${what} (${String(error).split("\n")[0]})`) })
}
export const command = (ctx: Ctx, id: string) => ctx.page.evaluate(id => { window.dispatchEvent(new CustomEvent("desktop:command", { detail: id })) }, id).then(() => ctx.page.waitForTimeout(80))
/** Real mouse drag in the visible live view from LF position a to b; waits for the card. */
export async function drag(ctx: Ctx, a: number, b: number, o: { card?: boolean } = {}) {
  await ctx.ev(`(f.lv().dispatch({effects:f.EditorView.scrollIntoView(${a},{y:'center'})}),true)`); await ctx.frames(); await ctx.frames()
  const p = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const v=f.lv(),a=v.coordsAtPos(${a},1),b=v.coordsAtPos(${b},-1);return {a:{x:a.left+1,y:(a.top+a.bottom)/2},b:{x:b.right-1,y:(b.top+b.bottom)/2}}})()`)
  await ctx.page.mouse.move(p.a.x, p.a.y); await ctx.page.mouse.down()
  await ctx.page.mouse.move(p.b.x, p.b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
  assert.deepEqual(await ctx.ev("(({from,to})=>({from,to}))(f.sel())"), { from: a, to: b }, "drag selection")
  if (o.card !== false) await until(ctx, "!!f.card()", "selection card")
}
export type Card = { box: Box; variant: string | null; fmt: { box: Box; labels: string[]; keys: string[]; first: Box; last: Box; gaps: number[]; pressed: string[] } | null; ai: { box: Box; labels: string[]; first: Box; last: Box } }
export type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number }
export const card = (ctx: Ctx) => ctx.ev<Card | null>("f.card()")
/** Real mouse click on a card button by its accessible name (format row first, then the AI row). */
export async function clickCard(ctx: Ctx, name: string) {
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const c=document.querySelector('.selection-ai-card')??document.querySelector('.selection-ai-float.selection-ai-toolbar')??document.querySelector('.selection-ai-linkbox');if(!c)return null;
    const b=[...c.querySelectorAll('button')].find(b=>b.getClientRects().length>0&&((b.getAttribute('aria-label')||b.textContent||'').trim()===${JSON.stringify(name)}));if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `card button ${name}`)
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.frames(); await ctx.frames()
}
/** Real click on a menu item of the format card (标题 / 更多格式 menus) by its text. */
export async function clickMenuItem(ctx: Ctx, text: string) {
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const b=[...document.querySelectorAll('[data-testid="selection-ai-heading-menu"] [role="menuitem"]')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `menu item ${text}`)
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.frames(); await ctx.frames()
}
export const doc = (ctx: Ctx) => ctx.ev<string>("f.lv().state.sliceDoc()")
/** Real click on a button of the AI row inside a table card (table t) by its accessible name. */
export async function clickTableAi(ctx: Ctx, name: string, t = 0) {
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const w=document.querySelectorAll('.cm-md-table-wrap')[${t}];const b=[...(w?.querySelectorAll('.cm-md-table-bar .sai-toolbar button')??[])].find(b=>(b.getAttribute('aria-label')||b.textContent||'').trim()===${JSON.stringify(name)});if(!b||!b.getClientRects().length)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `table AI button ${name}`)
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.frames(); await ctx.frames()
}
/** The processing panel: status text, buttons, and whether 替换 is enabled. */
export const panel = (ctx: Ctx) => ctx.ev<{ status: string; text: string; buttons: string[]; replace: boolean | null } | null>(`(()=>{const p=document.querySelector('.selection-ai-panel');if(!p)return null;
  const bs=[...p.querySelectorAll('.selection-ai-foot button')];const r=bs.find(b=>b.textContent.trim()==='替换');
  return {status:p.querySelector('.selection-ai-state')?.textContent??'',text:p.querySelector('.selection-ai-stream')?.textContent??'',buttons:bs.map(b=>(b.getAttribute('aria-label')||b.textContent).trim()),replace:r?!r.disabled:null}})()`)
export async function clickPanel(ctx: Ctx, name: string) {
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const b=[...document.querySelectorAll('.selection-ai-panel button, .selection-ai-undo button')].find(b=>(b.getAttribute('aria-label')||b.textContent).trim()===${JSON.stringify(name)});if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `panel button ${name}`)
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.frames(); await ctx.frames()
}
export const undoBar = (ctx: Ctx) => ctx.ev<string | null>("document.querySelector('.selection-ai-undo')?.textContent??null")
