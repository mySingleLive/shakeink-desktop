// docs/619 IIN-E01–E09: import-image notices in the bottom-right dock; 隐藏 collapses to a pill, the pill expands again.
// Real Electron app on the isolated root iiq-617 with a work saved by run-import-617 (real DeepSeek import). The image
// endpoint is the controlled local one (not a real image model). Usage: node iin-619.mjs <label> <import-label>
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,appendFile} from 'node:fs/promises'
import {join} from 'node:path'
import {launch,EVIDENCE} from './common-617.mjs'
import {startImageServer} from './image-server-617.mjs'
const [label,importLabel]=process.argv.slice(2);assert.ok(label&&importLabel)
const dir=join(EVIDENCE,'iin-runs',label);await mkdir(dir,{recursive:true});await mkdir(join(dir,'x'),{recursive:false})
const completed=JSON.parse(await readFile(join(EVIDENCE,'import-runs','evidence',importLabel,'completed.json'),'utf8')),novelId=completed.publication.novelId
const save=(n,v)=>writeFile(join(dir,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'})
const results=[]
const log=async(event,d={})=>{const line=JSON.stringify({at:new Date().toISOString(),event,...d});console.log(line);await appendFile(join(dir,'events.jsonl'),line+'\n')}
const pass=async(id,d={})=>{results.push({id,pass:true,...d});await log('pass',{id,...d})}
let n=0;const shot=(page,name)=>page.screenshot({path:join(dir,`${String(++n).padStart(2,'0')}-${name}.png`)})
const server=await startImageServer(join(dir,'image-requests.jsonl'))
const status=page=>page.evaluate(async id=>(await fetch(`/api/novels/${id}/import-images`)).json(),novelId)
const geo=page=>page.evaluate(()=>{const r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {left:Math.round(b.left),top:Math.round(b.top),right:Math.round(innerWidth-b.right),bottom:Math.round(innerHeight-b.bottom),width:Math.round(b.width),height:Math.round(b.height)}}
 const card=document.querySelector('.iin-card'),ed=document.querySelector('.chat-composer-editable')
 // The composer frame: the editable's ancestor that also holds the send controls (same rule as the dock's probe, ≤ +96 px).
 // The visible input box (bordered, rounded-composer), not its padded outer wrapper.
 const frame=ed?.closest('[class*="rounded-composer"]')??ed
 return {viewport:{w:innerWidth,h:innerHeight},card:r(card),collapsed:card?.hasAttribute('data-collapsed')??null,kind:card?.getAttribute('data-kind')??null,title:card?.querySelector('.iin-title')?.textContent??null,pill:card?.querySelector('.iin-pill-text')?.textContent??null,
  composer:frame&&frame.getClientRects().length?r(frame):null,dockInert:document.querySelector('.iin-dock')?.inert??null,active:document.activeElement?.className?.toString()??'',activeText:document.activeElement?.textContent??'',
  sonner:[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent)}})
const overlaps=(a,b,vp)=>!(vp.w-a.right<=b.left||vp.w-b.right<=a.left||vp.h-a.bottom<=b.top||vp.h-b.bottom<=a.top)
const command=(page,id)=>page.evaluate(id=>window.dispatchEvent(new CustomEvent('desktop:command',{detail:id})),id)
async function until(page,test,ms,what){const end=Date.now()+ms;let g;for(;;){g=await geo(page);if(test(g))return g;if(Date.now()>end)throw Error('timed out: '+what+' '+JSON.stringify(g));await page.waitForTimeout(250)}}
const progressOf=g=>Number((g.pill??g.title??'').match(/(\d+)\s*\/\s*\d+/)?.[1]??NaN)

let app,page
try{
 ;({app,page}=await launch())
 let s0=await status(page);await log('start-status',s0)
 // A previous run leaves the queue paused; resume it (same request the 继续 button sends) and restart so the scan shows it.
 if(s0.state==='paused'){await page.evaluate(async id=>fetch(`/api/novels/${id}/import-images`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'resume'})}),novelId)
  const ex=new Promise(r=>app.process().once('exit',r));await app.evaluate(({app})=>app.quit());await ex;({app,page}=await launch());s0=await status(page);await log('resumed-status',s0)}
 assert.equal(s0.state,'active','the saved import still has images queued')
 // IIN-E01 + E09 (restart): the startup scan shows the in-progress card expanded in the bottom-right corner.
 let g=await until(page,g=>g.kind==='active',90000,'in-progress card');await page.waitForTimeout(1500);g=await geo(page);await shot(page,'e01-expanded');await save('e01.json',g)
 assert.equal(g.collapsed,false);assert.equal(g.card.right,16);assert.ok(g.card.width===400||g.card.width===g.viewport.w-32)
 assert.ok(!g.sonner.some(t=>t.includes('正在后台生成')),'no sonner progress toast')
 // IIN-E04: whatever is under the corner, the card does not cover the composer frame.
 if(g.composer&&g.composer.bottom<200){assert.ok(!overlaps(g.card,g.composer,g.viewport),'card clear of composer');assert.ok(g.card.bottom-(g.viewport.h-g.composer.top)>=8,'at least 8 px above the input box')}
 await pass('IIN-E01',{card:g.card,composer:g.composer})
 // IIN-E02: 隐藏 → pill in place; progress keeps moving; navigate elsewhere; the pill is still on top and expands.
 await page.locator('.iin-card').getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForTimeout(600)
 g=await geo(page);await shot(page,'e02-pill');await save('e02-pill.json',g)
 assert.equal(g.collapsed,true);assert.ok(g.card.width>=104&&g.card.height===28,JSON.stringify(g.card));assert.equal(g.card.right,16);assert.match(g.active,/iin-pill/)
 const p0=progressOf(g);const g2=await until(page,x=>progressOf(x)>=p0+2,60000,'two more images while collapsed');await log('pill-progress',{from:p0,to:progressOf(g2)})
 const names=await page.evaluate(async id=>(await (await fetch(`/api/novels/${id}/characters`)).json()).characters.slice(0,2).map(c=>c.name),novelId)
 for(const name of names){await page.locator('.tree-scroll').getByText(name,{exact:true}).first().click({timeout:15000});await page.waitForTimeout(1500)}
 g=await geo(page);await shot(page,'e02-after-navigation');assert.equal(g.collapsed,true,'still a pill after navigating')
 const hit=await page.evaluate(()=>{const b=document.querySelector('.iin-pill').getBoundingClientRect();return document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)?.closest('.iin-pill')?'pill':document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)?.outerHTML.slice(0,120)})
 assert.equal(hit,'pill','the pill is the top element at its centre')
 // IIN-E05: with a character panel open, the dock covers no panel button.
 const covered=await page.evaluate(()=>{const d=document.querySelector('.iin-dock').getBoundingClientRect();const scrolls=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const y=getComputedStyle(p).overflowY;if((y==='auto'||y==='scroll')&&p.scrollHeight>p.clientHeight+1)return true}return false}
  return [...document.querySelectorAll('button,a[href],input,textarea,[contenteditable="true"]')].filter(e=>!e.closest('.iin-dock')&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').filter(e=>{const r=e.getBoundingClientRect();return r.width>=4&&r.height>=4&&!(r.right<=d.left||r.left>=d.right||r.bottom<=d.top||r.top>=d.bottom)}).map(e=>({tag:e.tagName,text:(e.textContent??'').slice(0,20),label:e.getAttribute('aria-label'),cls:String(e.className).slice(0,60),inScrollingContent:scrolls(e),monaco:!!e.closest('.monaco-editor')}))})
 await save('e05-covered.json',covered);await log('e05-covered',{covered})
 await pass('IIN-E02',{from:p0,to:progressOf(g2),hit})
 await page.locator('.iin-pill').click();g=await until(page,x=>x.collapsed===false,3000,'expanded');await page.waitForTimeout(400);g=await geo(page);await shot(page,'e03-expanded-again')
 assert.match(g.active,/iin-collapse/,'focus on the down arrow');await pass('IIN-E03',{card:g.card})
 // IIN-E05 judged on the collapsed pill and the expanded card with the panel open.
 // Design rule (02-product.md 避让): content that scrolls away is not avoided; every other control must stay clear.
 assert.deepEqual(covered.filter(c=>!c.inScrollingContent&&!c.monaco),[],'pill covers no fixed control');await pass('IIN-E05',{coveredWhileCollapsed:covered.length})
 const chatCovered=()=>page.evaluate(()=>{const d=document.querySelector('.iin-card').getBoundingClientRect();return [...document.querySelectorAll('.chatpane button,.chatpane [contenteditable="true"]')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&!(r.right<=d.left||r.left>=d.right||r.bottom<=d.top||r.top>=d.bottom)}).map(e=>e.textContent.slice(0,20))})
 // IIN-E04: hide the content panel so the chat composer reaches the corner.
 await command(page,'view.content');await page.waitForTimeout(2500);g=await geo(page);await shot(page,'e04-content-hidden-expanded');await save('e04-expanded.json',g)
 assert.ok(g.composer,'composer visible');assert.ok(!overlaps(g.card,g.composer,g.viewport),'expanded card clear of composer')
 const gapExpanded=g.card.bottom-(g.viewport.h-g.composer.top);assert.ok(gapExpanded>=8,'expanded: at least 8 px above the input box')
 const composerCovered=await page.evaluate(()=>{const d=document.querySelector('.iin-card').getBoundingClientRect();return [...document.querySelectorAll('[class*="rounded-composer"] button,[class*="rounded-composer"] [contenteditable="true"]')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&!(r.right<=d.left||r.left>=d.right||r.bottom<=d.top||r.top>=d.bottom)}).length})
 assert.equal(composerCovered,0,'expanded card covers no input-box control');const expandedOverlapsAbove=await chatCovered();await log('e04-expanded-overlaps-above',{controls:expandedOverlapsAbove})
 await page.locator('.iin-card').getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForTimeout(1600);g=await geo(page);await shot(page,'e04-content-hidden-pill');await save('e04-pill.json',g)
 const gapPill=g.card.bottom-(g.viewport.h-g.composer.top)
 const sendCovered=(await chatCovered()).length>0
 assert.ok(!overlaps(g.card,g.composer,g.viewport)&&!sendCovered&&gapPill>=8,'pill clear of composer and its buttons')
 await pass('IIN-E04',{gapExpanded,gapPill,composerTop:g.viewport.h-g.composer.top,expandedOverlapsAbove})
 // IIN-E07: a dialog keeps the dock in place and inert.
 const before=g.card;await page.evaluate(()=>window.dispatchEvent(new CustomEvent('desktop:settings')));await page.getByRole('dialog').first().waitFor({timeout:15000});await page.waitForTimeout(1500)
 g=await geo(page);await shot(page,'e07-settings');assert.equal(g.dockInert,true);assert.equal(g.card.bottom,before.bottom,'position kept under the dialog')
 await page.getByRole('button',{name:'关闭设置',exact:true}).click();await until(page,x=>x.dockInert===false,5000,'dock usable again');await pass('IIN-E07')
 // IIN-E08: both themes, read from the computed colours (theme switched by the html class, as next-themes does).
 const colours={};for(const theme of ['paper','ink']){await page.evaluate(t=>{document.documentElement.classList.remove('paper','ink');document.documentElement.classList.add(t)},theme);await page.waitForTimeout(300)
  colours[theme]=await page.evaluate(()=>{const q=s=>getComputedStyle(document.querySelector(s));return {bg:q('.iin-card').backgroundColor,border:q('.iin-card').borderTopColor,text:q('.iin-pill-text').color}});await shot(page,'e08-'+theme)}
 await save('e08-colours.json',colours);assert.equal(colours.paper.bg,'rgb(252, 248, 238)');assert.equal(colours.ink.bg,'rgb(33, 28, 25)');await pass('IIN-E08',colours)
 await page.evaluate(t=>{document.documentElement.classList.remove('paper','ink');document.documentElement.classList.add(t)},(await page.evaluate(()=>window.desktop.bootstrap())).systemDark?'ink':'paper')
 // IIN-E06: pause while a run is in flight at the endpoint; the card turns into the paused card and no new request starts.
 await command(page,'view.content');await page.waitForTimeout(1500)
 await page.locator('.iin-pill').click();await until(page,x=>x.collapsed===false,3000,'expanded')
 for(let i=0;i<600&&!server.state.active;i++)await page.waitForTimeout(50);const inFlight=server.state.active
 await page.locator('.iin-card').getByRole('button',{name:'暂停',exact:true}).click()
 g=await until(page,x=>x.kind==='paused-user',30000,'paused card');await page.waitForTimeout(3000);const req=server.state.requests;await page.waitForTimeout(10000)
 await shot(page,'e06-paused');assert.equal(server.state.requests,req,'no request while paused');assert.equal((await status(page)).state,'paused')
 // IIN-E11 (v4): a paused card also collapses with the down arrow and expands again.
 await page.locator('.iin-card').getByRole('button',{name:'隐藏',exact:true}).click();g=await until(page,x=>x.collapsed===true&&x.card.height===28,3000,'paused card collapsed to 28 px');await page.mouse.move(10,400);await page.waitForTimeout(400);await shot(page,'e11-paused-pill')
 const pausedLabel=await page.locator('.iin-pill').getAttribute('aria-label');assert.match(pausedLabel,/^已暂停后台生成/);assert.equal(g.card.height,28)
 await page.locator('.iin-pill').click();await until(page,x=>x.collapsed===false&&x.kind==='paused-user',3000,'paused card expanded');await pass('IIN-E11',{pausedLabel})
 await page.locator('.iin-card').getByRole('button',{name:'继续',exact:true}).click();g=await until(page,x=>x.kind==='active',30000,'active again');await pass('IIN-E06',{inFlightAtPause:inFlight,requestsWhilePaused:server.state.requests-req})
 // IIN-E09: hide, restart, the scan shows the card expanded again.
 await page.locator('.iin-card').getByRole('button',{name:'隐藏',exact:true}).click();await until(page,x=>x.collapsed===true,3000,'collapsed')
 const exited=new Promise(r=>app.process().once('exit',(code,signal)=>r({code,signal})));await app.evaluate(({app})=>app.quit());await log('quit',await exited)
 ;({app,page}=await launch());g=await until(page,x=>x.kind==='active',90000,'card after restart');await shot(page,'e09-after-restart');assert.equal(g.collapsed,false);await pass('IIN-E09',{card:g.card})
 // IIN-L01 (v3 layout): title alone on the first line, description and buttons side by side below.
 const lay=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();const t=r('.iin-title'),d=r('.iin-description'),a=r('.iin-actions'),f=r('.iin-full');return {titleW:Math.round(t.width),inner:Math.round(f.width-32),titleBottom:Math.round(t.bottom),actionsTop:Math.round(a.top),descRight:Math.round(d.right),actionsLeft:Math.round(a.left),buttons:[...document.querySelectorAll('.iin-actions button')].map(b=>b.textContent),arrow:(()=>{const b=document.querySelector('.iin-collapse'),c=document.querySelector('.iin-card').getBoundingClientRect(),q=b.getBoundingClientRect();return {label:b.getAttribute('aria-label'),top:Math.round(q.top-c.top),right:Math.round(c.right-q.right),chevron:!!b.querySelector('svg.lucide-chevron-down')}})()}})
 await save('l01-layout.json',lay);await shot(page,'l01-layout')
 assert.deepEqual(lay.arrow,{label:'隐藏',top:11,right:11,chevron:true});assert.ok(Math.abs(lay.titleW-lay.inner)<=1&&lay.actionsTop>=lay.titleBottom&&lay.descRight<=lay.actionsLeft,JSON.stringify(lay));assert.deepEqual(lay.buttons,['取消','暂停']);await pass('IIN-L01',lay)
 // IIN-E10: 取消 ends the work's background images for good.
 const charsWithImages=async()=>page.evaluate(async id=>(await (await fetch(`/api/novels/${id}/characters`)).json()).characters.filter(c=>c.avatarUrl||c.portraitUrl).length,novelId)
 for(let i=0;i<600&&!server.state.active;i++)await page.waitForTimeout(50);const inFlightAtCancel=server.state.active
 await page.locator('.iin-card').getByRole('button',{name:'取消',exact:true}).click()
 await until(page,x=>x.card===null,15000,'card gone after cancel');const sCancel=await status(page);assert.equal(sCancel.state,'none','queue removed')
 await page.waitForTimeout(2000);const reqAtCancel=server.state.requests,imagesAtCancel=await charsWithImages();await page.waitForTimeout(10000)
 assert.equal(server.state.requests,reqAtCancel,'no request after cancel');const imagesAfter=await charsWithImages();assert.equal(imagesAfter,imagesAtCancel,'generated images kept, none added')
 await shot(page,'e10-cancelled')
 const exited2=new Promise(r=>app.process().once('exit',(code,signal)=>r({code,signal})));await app.evaluate(({app})=>app.quit());await exited2
 ;({app,page}=await launch());await page.waitForTimeout(20000);const after=await geo(page);await shot(page,'e10-after-restart')
 assert.equal(after.card,null,'no card after restart');assert.equal((await status(page)).state,'none');assert.equal(server.state.requests,reqAtCancel,'no request after restart')
 await pass('IIN-E10',{inFlightAtCancel,imagesKept:imagesAfter,requestsAfterCancel:server.state.requests-reqAtCancel})
 await save('summary.json',{novelId,results,requests:server.state.requests,maxConcurrent:server.state.max,endpoint:'controlled local (not a real image model)'})
}catch(error){await log('failed',{error:String(error?.stack??error)});if(page)await shot(page,'failure').catch(()=>{});process.exitCode=1}
finally{await app?.close().catch(()=>{});await server.close()}
