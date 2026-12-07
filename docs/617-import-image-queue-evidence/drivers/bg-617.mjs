// docs/617 IIQ-E04–E09: background generation after a saved import. Controlled local image endpoint (not a real
// image model). Responsiveness probe, close mid-way without a task prompt, restart resumes, pause/resume via the
// notice, read-back of every imported character. Usage: node bg-617.mjs <label> <import-label>
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,appendFile} from 'node:fs/promises'
import {join} from 'node:path'
import {launch,EVIDENCE,ROOT} from './common-617.mjs'
import {startImageServer} from './image-server-617.mjs'
const [label,importLabel]=process.argv.slice(2);assert.ok(label&&importLabel)
const dir=join(EVIDENCE,'bg-runs',label);await mkdir(dir,{recursive:true});await mkdir(join(dir,'x'),{recursive:false})
const completed=JSON.parse(await readFile(join(EVIDENCE,'import-runs','evidence',importLabel,'completed.json'),'utf8')),novelId=completed.publication.novelId
const save=(n,v)=>writeFile(join(dir,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'})
const log=async(event,d={})=>{const line=JSON.stringify({at:new Date().toISOString(),event,...d});console.log(line);await appendFile(join(dir,'events.jsonl'),line+'\n')}
let n=0;const shot=(page,name)=>page.screenshot({path:join(dir,`${String(++n).padStart(2,'0')}-${name}.png`)})
const server=await startImageServer(join(dir,'image-requests.jsonl'))
const status=page=>page.evaluate(async id=>(await fetch(`/api/novels/${id}/import-images`)).json(),novelId)
const characters=page=>page.evaluate(async id=>(await (await fetch(`/api/novels/${id}/characters`)).json()).characters,novelId)
const toastTexts=page=>page.locator('[data-sonner-toast]').allInnerTexts()
/** Main-thread lag (setTimeout drift) and a business IPC round trip, sampled for `ms`. */
const probe=(page,ms)=>page.evaluate(async([id,ms])=>{const lags=[],trips=[],end=performance.now()+ms
 while(performance.now()<end){const t=performance.now();await new Promise(r=>setTimeout(r,50));lags.push(performance.now()-t-50)
  if(lags.length%5===0){const s=performance.now();await fetch(`/api/novels/${id}/characters`).then(r=>r.json());trips.push(performance.now()-s)}}
 const q=(a,p)=>{const b=[...a].sort((x,y)=>x-y);return Math.round(b[Math.min(b.length-1,Math.floor(p*b.length))])};return {lagP95:q(lags,.95),lagMax:Math.round(Math.max(...lags)),tripP50:q(trips,.5),tripP95:q(trips,.95),samples:lags.length,trips:trips.length}},[novelId,ms])
/** Click a character in the tree and time until its panel heading shows (real panel render). */
async function openTimes(page,names){const out=[];for(const name of names){const t=Date.now();await page.locator('.tree-scroll').getByText(name,{exact:true}).first().click();await page.waitForFunction(n=>[...document.querySelectorAll('input')].some(i=>i.value===n&&i.getBoundingClientRect().width>0),name,{timeout:15000});out.push(Date.now()-t);await page.waitForTimeout(300)}const s=[...out].sort((a,b)=>a-b);return {samples:out,p50:s[Math.floor(s.length/2)],p95:s[Math.min(s.length-1,Math.floor(s.length*.95))]}}
async function waitFor(page,test,timeout,what){const end=Date.now()+timeout;for(;;){const s=await status(page);if(test(s))return s;if(Date.now()>end)throw Error('timed out: '+what+' '+JSON.stringify(s));await page.waitForTimeout(1000)}}

try{
 // Run 1: scan at start resumes the queue; pause/resume through the notice; responsiveness; close mid-way.
 let {app,page}=await launch()
 const s0=await status(page);await log('start-status',s0);assert.ok(s0.total>0&&['active','paused'].includes(s0.state),'a saved import queued images')
 const progress=page.locator('[data-sonner-toast]').filter({hasText:'正在后台生成'})
 await progress.first().waitFor({timeout:60000});await shot(page,'progress-notice');await log('progress-toast',{texts:await toastTexts(page)})
 await waitFor(page,s=>s.done+s.skipped>=3,180000,'first images')
 // IIQ-E09: pause from the notice; no new request starts while paused.
 await progress.first().getByRole('button',{name:'暂停',exact:true}).click()
 const paused=page.locator('[data-sonner-toast]').filter({hasText:'已暂停后台生成导入图片'});await paused.first().waitFor({timeout:30000});await shot(page,'paused-notice')
 await page.waitForTimeout(2500);const reqPaused=server.state.requests
 const idle=await probe(page,15000);await log('probe-paused',idle)
 const names=(await characters(page)).slice(0,12).map(c=>c.name),openPaused=await openTimes(page,names);await log('open-paused',openPaused)
 assert.equal(server.state.requests,reqPaused,'no image request while paused');assert.equal((await status(page)).state,'paused')
 await paused.first().getByRole('button',{name:'继续',exact:true}).click();await log('resumed')
 await waitFor(page,s=>s.state==='active',30000,'resumed')
 await page.waitForTimeout(3000);const busy=await probe(page,15000);await log('probe-generating',{...busy,requestsDuring:server.state.requests-reqPaused})
 const openBusy=await openTimes(page,names);await log('open-generating',openBusy)
 // IIQ-E05: generating in the background adds at most 100 ms (p95) to opening a panel and to main-thread lag.
 assert.ok(openBusy.p95<=openPaused.p95+100,`panel open p95 ${openBusy.p95} vs paused ${openPaused.p95}`);assert.ok(busy.lagP95<=idle.lagP95+100)
 assert.ok(server.state.requests>reqPaused,'requests resume after 继续')
 const before=await waitFor(page,s=>s.done+s.skipped>=20,600000,'20 images')
 // IIQ-E06: close while a request is really in flight at the endpoint.
 for(let i=0;i<600&&!server.state.active;i++)await page.waitForTimeout(100);const inFlight=server.state.active;assert.equal(inFlight,1,'an image is in flight when closing')
 // IIQ-E06: close while an image may be in flight; no 'task running' prompt, prompt exit.
 const t0=Date.now(),exited=new Promise(r=>app.process().once('exit',(code,signal)=>r({code,signal})))
 await app.evaluate(({app})=>app.quit())
 const dialog=page.getByText('仍有创作任务运行').first();const prompt=await Promise.race([dialog.waitFor({timeout:8000}).then(()=>true).catch(()=>false),exited.then(()=>false)])
 const exit=await Promise.race([exited,new Promise(r=>setTimeout(()=>r({timeout:true}),30000))])
 await save('close.json',{inFlightAtClose:inFlight,doneBeforeClose:before.done+before.skipped,taskPrompt:prompt,exit,closeMs:Date.now()-t0,maxConcurrent:server.state.max});await log('closed',{prompt,exit,closeMs:Date.now()-t0})
 assert.equal(prompt,false,'closing shows no task prompt');assert.ok(!exit.timeout)
 // Run 2: restart resumes from the stored count and finishes.
 ;({app,page}=await launch())
 const s1=await status(page);await log('restart-status',s1);assert.ok(s1.done+s1.skipped>=before.done+before.skipped,'progress kept across restart')
 const t1=Date.now(),fin=await waitFor(page,s=>s.state==='finished'||s.state==='none',3600000,'all images')
 await page.waitForTimeout(1500);await shot(page,'finished-notice');const finishToasts=await toastTexts(page)
 const list=await characters(page),withAvatar=list.filter(c=>c.avatarUrl).length,withPortrait=list.filter(c=>c.portraitUrl).length
 const result={novelId,characters:list.length,withLook:list.filter(c=>(c.appearance??'').trim()||(c.clothing??'').trim()).length,expected:s0.total,withAvatar,withPortrait,final:fin,finishToasts,secondRunMs:Date.now()-t1,maxConcurrent:server.state.max,requests:server.state.requests,root:ROOT}
 await save('readback.json',result);await log('readback',result)
 // A finished list is removed, so the check is against the work: every character with a look has both images, none without one.
 const looks=list.filter(c=>(c.appearance??'').trim()||(c.clothing??'').trim())
 assert.equal(fin.state,'none','the finished list is removed');assert.equal(s0.total,list.length*2)
 assert.equal(withAvatar,looks.length,'IIQ-E08: every character with a look has an avatar');assert.equal(withPortrait,looks.length,'IIQ-E08: and a portrait')
 assert.ok(list.filter(c=>!looks.includes(c)).every(c=>!c.avatarUrl&&!c.portraitUrl),'no image without a look')
 const images=await page.evaluate(async([id,ids])=>{let n=0;for(const c of ids)for(const kind of ['avatar','portrait'])n+=((await (await fetch(`/api/novels/${id}/characters/${c}/images?kind=${kind}`)).json()).images??[]).length;return n},[novelId,looks.slice(0,10).map(c=>c.id)])
 assert.equal(images,20,'IIQ-E08: each sampled character has one avatar and one portrait version')
 // Panel screenshot: first character with an avatar.
 {const c=list.find(c=>c.avatarUrl);await page.locator('.tree-scroll').getByText(c.name,{exact:true}).first().click({timeout:15000});await page.waitForTimeout(2500);await shot(page,'character-panel')}
 assert.equal(server.state.max,1,'one image at a time')
 const exited2=new Promise(r=>app.process().once('exit',r));await app.evaluate(({app})=>app.quit());await exited2
 await save('summary.json',{passed:true,...result,probe:{paused:idle,generating:busy}})
}finally{await server.close()}
