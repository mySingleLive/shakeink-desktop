import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwindcss from '@tailwindcss/postcss'
import {chromium,type Browser,type Page} from 'playwright-core'
import type {ImportImageStatus} from '../../desktop/service/import-image-queue-store'
import type {} from '../helpers/import-image-notices-ui-fixture'

/* docs/619 IIN-B*: real ImportImageNotices / ImportImageQueue with the real global, desktop and dock styles.
 * Statuses and the HTTP interface are synthetic (fixture), so these prove UI rules only. */
let browser:Browser,bundle:string,css:string
test.before(async()=>{
 const result=await build({entryPoints:['tests/helpers/import-image-notices-ui-fixture.tsx'],bundle:true,platform:'browser',format:'iife',write:false,tsconfig:'tsconfig.json',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});bundle=result.outputFiles[0].text
 const g=resolve('src/app/globals.css')
 css=(await postcss([tailwindcss()]).process(await readFile(g,'utf8'),{from:g})).css+'\n'+await readFile('src/app/desktop.css','utf8')+'\n'+await readFile('src/components/desktop/import-image-notices.css','utf8')
 browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
})
test.after(async()=>{await browser?.close()})

const st=(over:Partial<ImportImageStatus>={}):ImportImageStatus=>({state:'active',total:1505,done:1490,skipped:3,failed:0,pending:12,failures:[],...over})
type Opt={view?:{width:number;height:number};motion?:'reduce'|'no-preference';theme?:'paper'|'ink';clock?:boolean;queue?:{status:ImportImageStatus}}
async function mount(o:Opt,run:(page:Page)=>Promise<void>){
 const page=await browser.newPage({viewport:o.view??{width:1280,height:800},reducedMotion:o.motion??'reduce'}),errors:string[]=[]
 page.setDefaultTimeout(6000);page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>route.abort())
 try{
  if(o.clock)await page.clock.install({time:new Date('2026-12-07T00:00:00Z')})
  await page.setContent('<!doctype html><html><head></head><body style="margin:0"></body></html>');await page.evaluate('globalThis.__name=t=>t');await page.addStyleTag({content:css});await page.addScriptTag({content:bundle})
  if(o.queue)await page.evaluate(q=>window.mountQueue({theme:q.theme,novel:{id:'n1',title:'诡秘之主5'},status:q.status}),{theme:o.theme,status:o.queue.status})
  else await page.evaluate(theme=>window.mountDock({theme}),o.theme)
  await run(page);assert.deepEqual(errors,[])
 }finally{await page.close()}
}
const card=(page:Page,i=0)=>page.locator('.iin-card').nth(i)
const box=async(page:Page,sel:string)=>page.locator(sel).first().evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,top:r.top,right:innerWidth-r.right,bottom:innerHeight-r.bottom,width:r.width,height:r.height,radius:getComputedStyle(el).borderTopLeftRadius}})
const show=(page:Page,id:string,title:string,s:ImportImageStatus)=>page.evaluate(([id,title,s])=>window.iin.show(id as string,title as string,s as ImportImageStatus),[id,title,s] as const)
const near=(a:number,b:number,msg:string,tol=1)=>assert.ok(Math.abs(a-b)<=tol,`${msg}: ${a} vs ${b}`)
const dockBottom=(page:Page)=>page.locator('.iin-dock').evaluate(el=>innerHeight-el.getBoundingClientRect().bottom)
async function waitBottom(page:Page,test:(b:number)=>boolean,ms=1500,what=''){const end=Date.now()+ms;let b=-1;while(Date.now()<end){b=await dockBottom(page);if(test(b))return b;await page.waitForTimeout(50)}throw Error(`dock bottom ${b} ${what}`)}

test('IIN-B01/B11: the in-progress card sits 16 px from the bottom-right corner, 400 wide (window − 32 when narrow)',()=>mount({},async page=>{
 await show(page,'a','诡秘之主5',st());const b=await box(page,'.iin-card')
 near(b.right,16,'right');near(b.bottom,16,'bottom');near(b.width,400,'width')
 assert.equal(await card(page).locator('.iin-title').innerText(),'正在后台生成《诡秘之主5》的导入图片 1493 / 1505')
 assert.equal(await card(page).locator('.iin-description').innerText(),'空闲时逐张生成，生成的图片显示在对应面板。')
 assert.deepEqual(await card(page).locator('.iin-actions button').allInnerTexts(),['取消','暂停'])
 // v4: no text 隐藏 button; a down-arrow icon button at the top-right corner collapses the card.
 const arrow=await page.evaluate(()=>{const c=document.querySelector('.iin-card')!.getBoundingClientRect(),b=document.querySelector('.iin-collapse')!,r=b.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(document.querySelector('.iin-title')!);const t=range.getBoundingClientRect();return {label:b.getAttribute('aria-label'),text:b.textContent,svg:!!b.querySelector('svg.lucide-chevron-down'),top:r.top-c.top,right:c.right-r.right,overlapsTitle:!(r.left>=t.right||r.bottom<=t.top)}})
 assert.deepEqual(arrow,{label:'隐藏',text:'',svg:true,top:11,right:11,overlapsTitle:false})
 // v3 layout: the title has the whole line; description and buttons share the line below, side by side.
 const lay=await page.evaluate(()=>{const r=(s:string)=>document.querySelector(s)!.getBoundingClientRect();const t=r('.iin-title'),d=r('.iin-description'),a=r('.iin-actions'),f=r('.iin-full');return {titleW:t.width,fullW:f.width-32,dBottom:d.bottom,tBottom:t.bottom,aTop:a.top,dRight:d.right,aLeft:a.left,titleLines:Math.round(t.height/22)}})
 near(lay.titleW,lay.fullW,'title spans the line');assert.equal(lay.titleLines,1,'title on one line at 400 px');assert.ok(lay.aTop>=lay.tBottom,'buttons below the title');assert.ok(lay.dRight<=lay.aLeft,'description left of the buttons')
 await page.setViewportSize({width:360,height:700});await page.waitForFunction(()=>Math.abs(document.querySelector('.iin-card')!.getBoundingClientRect().width-328)<=1)
}))

test('IIN-B02/B03/B04: 隐藏 shrinks to a pill in place; progress keeps updating; click, Enter and Space expand with focus on 隐藏',()=>mount({},async page=>{
 await show(page,'a','诡秘之主5',st());await card(page).getByRole('button',{name:'隐藏',exact:true}).click()
 const pill=page.locator('.iin-pill');await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-pill'))
 const b=await box(page,'.iin-card');near(b.width,104,'pill width');near(b.height,28,'pill height');assert.equal(b.radius,'14px');near(b.right,16,'right');near(b.bottom,16,'bottom')
 assert.equal(await pill.getAttribute('aria-label'),'正在后台生成《诡秘之主5》的导入图片 1493 / 1505，点击展开')
 assert.equal(await pill.innerText(),'1493/1505');assert.equal(await page.locator('.iin-full').evaluate(el=>(el as HTMLElement).inert),true)
 const offset=()=>page.locator('.iin-ring-value').getAttribute('stroke-dashoffset')
 const before=await offset();await show(page,'a','诡秘之主5',st({done:1500}))
 assert.equal(await pill.innerText(),'1503/1505');assert.notEqual(await offset(),before);assert.ok(await card(page).getAttribute('data-collapsed')!==null,'still collapsed')
 const hide=card(page).getByRole('button',{name:'隐藏',exact:true})
 for(const how of ['click','Enter','Space'] as const){
  if(how==='click')await pill.click();else{await pill.focus();await page.keyboard.press(how)}
  await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-collapse'));near((await box(page,'.iin-card')).width,400,`expanded by ${how}`)
  assert.equal(await pill.evaluate(el=>(el as HTMLElement).inert),true);await hide.click();await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-pill'))
 }
}))

test('IIN-B05: every button sends its control; 隐藏 sends nothing',()=>mount({},async page=>{
 const cases:[ImportImageStatus,string,unknown][]=[[st(),'暂停',{action:'pause'}],[st(),'取消',{action:'dismiss'}],[st({state:'paused',paused:'user'}),'继续',{action:'resume'}],[st({state:'paused',paused:'user'}),'取消',{action:'dismiss'}],
  [st({state:'paused',paused:'model',currentModelName:'新图像模型'}),'使用 新图像模型 继续',{action:'resume',useCurrentModel:true}],[st({state:'paused',paused:'model',currentModelName:'新图像模型'}),'取消',{action:'dismiss'}],
  [st({state:'paused',paused:'model',currentModelName:null}),'取消',{action:'dismiss'}],[st({state:'finished',failed:3}),'重试失败项',{action:'retry'}],[st({state:'finished',failed:3}),'取消',{action:'dismiss'}]]
 for(const [s,name,control] of cases){await page.evaluate(()=>{window.iin.clear();window.iin.calls.length=0});await show(page,'a','诡秘',s)
  await card(page).getByRole('button',{name,exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.iin.calls),[{novelId:'a',control}],name)}
 await page.evaluate(()=>{window.iin.clear();window.iin.calls.length=0});await show(page,'a','诡秘',st());await card(page).getByRole('button',{name:'隐藏',exact:true}).click()
 assert.deepEqual(await page.evaluate(()=>window.iin.calls),[])
}))

test('IIN-B06/B07/B09/B19c: a kind change expands in place and is announced; buttons per kind; no close button',()=>mount({},async page=>{
 await show(page,'x','前作',st());await show(page,'a','诡秘',st());await show(page,'y','后作',st())
 assert.equal(await page.locator('.iin-live').innerText(),'正在后台生成《后作》的导入图片 1493 / 1505')
 await card(page,1).getByRole('button',{name:'隐藏',exact:true}).click()
 await show(page,'a','诡秘',st({state:'paused',paused:'user'}))
 assert.equal(await card(page,1).getAttribute('data-collapsed'),null);assert.equal(await card(page,1).getAttribute('data-kind'),'paused-user','same index')
 assert.deepEqual(await card(page,1).locator('.iin-actions button').allInnerTexts(),['取消','继续']);assert.equal(await page.locator('.iin-live').innerText(),'已暂停后台生成导入图片（1493 / 1505）')
 await show(page,'a','诡秘',st({state:'paused',paused:'model',currentModelName:'新图像模型'}));assert.deepEqual(await card(page,1).locator('.iin-actions button').allInnerTexts(),['取消','使用 新图像模型 继续'])
 await show(page,'a','诡秘',st({state:'paused',paused:'model',currentModelName:null}));assert.deepEqual(await card(page,1).locator('.iin-actions button').allInnerTexts(),['取消'])
 await show(page,'a','诡秘',st({state:'finished',failed:2}));assert.deepEqual(await card(page,1).locator('.iin-actions button').allInnerTexts(),['取消','重试失败项'])
 assert.equal(await page.locator('.iin-dock button').filter({hasText:/关闭/}).count(),0);assert.equal(await page.getByLabel('关闭通知').count(),0)
 await page.waitForTimeout(8500);assert.equal(await page.locator('.iin-card').count(),3,'finished with failures stays')
}))

test('IIN-B06b (M6): status changes never take focus; focus already on the pill moves to the main button of the new card',()=>mount({},async page=>{
 await page.evaluate(()=>{const b=document.createElement('button');b.id='outside';b.textContent='外部';b.style.cssText='position:fixed;left:10px;top:10px';document.body.append(b)})
 await show(page,'a','诡秘',st());await page.locator('#outside').focus()
 await card(page).getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-pill'));await page.locator('#outside').focus();await page.waitForTimeout(100)
 await show(page,'a','诡秘',st({state:'paused',paused:'user'}));await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>document.activeElement?.id),'outside')
 await show(page,'a','诡秘',st());await card(page).getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-pill'))
 await show(page,'a','诡秘',st({state:'paused',paused:'user'}));await page.waitForFunction(()=>document.activeElement?.textContent==='继续')
}))

test('IIN-B08: a finished card without failures closes after 8 s; hover and focus hold it; a new notice restarts the timer',()=>mount({clock:true},async page=>{
 await show(page,'a','诡秘',st({state:'finished',failed:0}))
 await page.clock.runFor(7900);assert.equal(await page.locator('.iin-card').count(),1);await page.clock.runFor(300);assert.equal(await page.locator('.iin-card').count(),0)
 await show(page,'a','诡秘',st({state:'finished',failed:0}));await card(page).hover();await page.waitForFunction(()=>document.querySelector('.iin-card')?.matches(':hover'));await page.waitForTimeout(50);await page.clock.runFor(20000);assert.equal(await page.locator('.iin-card').count(),1,'hover holds')
 await page.mouse.move(5,5);await page.waitForFunction(()=>!document.querySelector('.iin-card')?.matches(':hover'));await page.clock.runFor(8100);await page.waitForFunction(()=>!document.querySelector('.iin-card'),undefined,{timeout:3000})
 await show(page,'a','诡秘',st({state:'finished',failed:0}));await page.locator('.iin-card').evaluate(el=>{el.tabIndex=-1;(el as HTMLElement).focus()})
 await page.clock.runFor(20000);assert.equal(await page.locator('.iin-card').count(),1,'focus holds')
 await page.evaluate(()=>(document.activeElement as HTMLElement).blur());await page.clock.runFor(5000)
 await show(page,'a','诡秘',st({state:'paused',paused:'user'}));await show(page,'a','诡秘',st({state:'finished',failed:0}))
 await page.clock.runFor(7000);assert.equal(await page.locator('.iin-card').count(),1,'a new finished notice restarts');await page.clock.runFor(1200);assert.equal(await page.locator('.iin-card').count(),0)
}))

test('IIN-B10: two works stack upward 8 px apart, the first at the bottom; collapsing one moves the other down',()=>mount({},async page=>{
 await show(page,'a','甲',st());await show(page,'b','乙',st({done:38,skipped:2,total:120}))
 const [a,b]=[await card(page,0).evaluate(el=>el.getBoundingClientRect().toJSON()),await card(page,1).evaluate(el=>el.getBoundingClientRect().toJSON())]
 near(800-a.bottom,16,'first at bottom');near(a.top-b.bottom,8,'gap')
 await card(page,0).getByRole('button',{name:'隐藏',exact:true}).click()
 const b2=await card(page,1).evaluate(el=>el.getBoundingClientRect().toJSON());near(800-b2.bottom,16+28+8,'second moves down')
}))

test('IIN-B12/B12b/B14: the column lifts 8 px above the chat composer, follows its height at once, and drops back when it goes',()=>mount({clock:true},async page=>{
 await show(page,'a','诡秘',st());await page.clock.runFor(1100);assert.equal(await dockBottom(page),16)
 await page.evaluate(()=>window.iin.scene('composer'));await page.clock.runFor(1100)
 const top=async()=>page.getByTestId('composer').evaluate(el=>el.getBoundingClientRect().top)
 near(await dockBottom(page),800-await top()+8,'above composer frame')
 await card(page).getByRole('button',{name:'隐藏',exact:true}).click();await page.clock.runFor(1100)
 near(await dockBottom(page),800-await top()+8,'pill above composer')
 // B12b: grows to 300 px; the ResizeObserver path (no poll: under 1 s of fake time) lifts it.
 await page.evaluate(()=>window.iin.composerHeight(300));await page.waitForTimeout(100);await page.clock.runFor(100);near(await dockBottom(page),800-await top()+8,'follows composer height')
 await page.evaluate(()=>window.iin.scene('none'));await page.clock.runFor(1100);assert.equal(await dockBottom(page),16)
}))

test('IIN-B13/B13b/B13c: scrolling content, the Monaco editor and tiny hidden inputs are not obstacles',()=>mount({},async page=>{
 await show(page,'a','诡秘',st())
 for(const scene of ['tall-editable','scroll-list','monaco','tiny-input'] as const){await page.evaluate(s=>window.iin.scene(s),scene);await page.waitForTimeout(1300);assert.equal(await dockBottom(page),16,scene)}
 await page.evaluate(()=>window.iin.scene('scroll-list'));await page.getByTestId('list').evaluate(el=>{el.scrollTop=400});await page.waitForTimeout(1300);assert.equal(await dockBottom(page),16,'after scrolling')
}))

test('IIN-B14b/B17: with a dialog open the dock keeps its place, is inert and sits under the overlay',()=>mount({},async page=>{
 await show(page,'a','诡秘',st());await page.evaluate(()=>window.iin.scene('composer'));const lifted=await waitBottom(page,b=>b>16)
 await card(page).getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForTimeout(300)
 await page.evaluate(()=>window.iin.dialog(true));await page.getByRole('dialog').waitFor();await page.waitForTimeout(1300)
 assert.equal(await dockBottom(page),lifted);assert.equal(await page.locator('.iin-dock').evaluate(el=>(el as HTMLElement).inert),true)
 const c=await box(page,'.iin-card'),hit=await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest('.iin-dock')?'dock':'other',[1280-c.right-c.width/2,800-c.bottom-c.height/2])
 assert.equal(hit,'other');const z=await page.evaluate(()=>[getComputedStyle(document.querySelector('.iin-dock')!).zIndex,getComputedStyle(document.querySelector('[data-slot="dialog-overlay"]')!).zIndex]);assert.ok(+z[0]<+z[1],JSON.stringify(z))
 await page.evaluate(()=>window.iin.dialog(false));await page.waitForFunction(()=>!(document.querySelector('.iin-dock') as HTMLElement).inert,undefined,{timeout:3000})
}))

test('IIN-B15/B18: reduced motion has no transitions; default motion animates width for 240 ms and ends at 104 × 28',async()=>{
 await mount({motion:'reduce'},async page=>{await show(page,'a','诡秘',st())
  const d=await page.evaluate(()=>['.iin-dock','.iin-card','.iin-full','.iin-pill'].map(s=>getComputedStyle(document.querySelector(s)!).transitionDuration));assert.ok(d.every(v=>v.split(',').every(x=>x.trim()==='0s')),JSON.stringify(d))})
 await mount({motion:'no-preference'},async page=>{await show(page,'a','诡秘',st())
  assert.match(await card(page).evaluate(el=>getComputedStyle(el).transitionDuration),/^0\.24s/)
  await card(page).getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForTimeout(80);const mid=(await box(page,'.iin-card')).width;assert.ok(mid>104&&mid<400,`mid ${mid}`)
  await page.waitForTimeout(400);const b=await box(page,'.iin-card');near(b.width,104,'end width');near(b.height,28,'end height');near(b.bottom,16,'anchored bottom');near(b.right,16,'anchored right')})
})

function lum(rgb:string){const [r,g,b]=rgb.match(/[\d.]+/g)!.slice(0,3).map(Number).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b}
const contrast=(a:string,b:string)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)}
for(const theme of ['paper','ink'] as const)test(`IIN-B16: ${theme} colours come from the shared toast tokens with readable contrast`,()=>mount({theme},async page=>{
 await show(page,'a','诡秘',st())
 const c=await page.evaluate(()=>{const q=(s:string)=>getComputedStyle(document.querySelector(s)!);return {bg:q('.iin-card').backgroundColor,text:q('.iin-title').color,desc:q('.iin-description').color,ring:q('.iin-ring-value').stroke,border:q('.iin-card').borderTopColor}})
 assert.equal(c.bg,theme==='paper'?'rgb(252, 248, 238)':'rgb(33, 28, 25)');assert.equal(c.text,theme==='paper'?'rgb(43, 37, 27)':'rgb(236, 231, 225)')
 assert.ok(contrast(c.text,c.bg)>=4.5);assert.ok(contrast(c.desc,c.bg)>=4.5,`description ${contrast(c.desc,c.bg)}`);assert.ok(contrast(c.ring,c.bg)>=3,`ring ${contrast(c.ring,c.bg)}`)
 await card(page).getByRole('button',{name:'隐藏',exact:true}).click();const pill=await page.locator('.iin-pill-text').evaluate(el=>getComputedStyle(el).color);assert.ok(contrast(pill,c.bg)>=4.5)
}))

test('IIN-B19/B19b: large totals fit the pill; hovering shows the tooltip with the same text',()=>mount({},async page=>{
 await show(page,'a','诡秘',st({done:12345,skipped:0,total:12345}));await card(page).getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForTimeout(100)
 const fit=await page.locator('.iin-pill-text').evaluate(el=>{const p=el.closest('.iin-card')!.getBoundingClientRect(),r=el.getBoundingClientRect();return {inside:r.right<=p.right-4,width:p.width,font:getComputedStyle(el).fontVariantNumeric}})
 assert.ok(fit.inside,'digits inside the pill');assert.ok(fit.width>=104);assert.equal(fit.font,'tabular-nums')
 await page.locator('.iin-pill').hover();const tip=page.locator('[data-slot="tooltip-content"]');await tip.waitFor()
 assert.equal(await tip.innerText(),'正在后台生成《诡秘》的导入图片 12345 / 12345，点击展开')
}))

/* Wiring with the real scheduler: fake fetch, fake clock. */
async function advance(page:Page,ms:number,step=500){for(let t=0;t<ms;t+=step){await page.clock.runFor(step);await page.evaluate(()=>new Promise(r=>queueMicrotask(()=>r(null))))}}
test('IIN-B20/B21/B23: the scheduler shows progress in the dock (not sonner), keeps a hidden card collapsed, expands on a kind change, clears on unmount',()=>mount({clock:true,queue:{status:st({done:10,skipped:0})}},async page=>{
 await advance(page,12000);await card(page).waitFor({timeout:3000})
 assert.equal(await page.locator('[data-sonner-toast]').count(),0)
 await card(page).getByRole('button',{name:'隐藏',exact:true}).click()
 await page.evaluate(()=>{window.iin.replies.status={...window.iin.replies.status,done:13}});await advance(page,4000)
 assert.equal(await page.locator('.iin-pill-text').innerText(),'13/1505');assert.ok(await card(page).getAttribute('data-collapsed')!==null)
 await page.evaluate(()=>{window.iin.replies.status={...window.iin.replies.status,state:'paused',paused:'model',currentModelName:null}});await advance(page,4000)
 assert.equal(await card(page).getAttribute('data-kind'),'paused-model');assert.equal(await card(page).getAttribute('data-collapsed'),null)
 await page.evaluate(()=>window.iin.unmount());assert.deepEqual(await page.evaluate(()=>window.iin.entries()),[])
}))

test('IIN-B22: a failed action shows a sonner error at the top and leaves the card as it was',()=>mount({clock:true,queue:{status:st()}},async page=>{
 await advance(page,12000);await card(page).waitFor({timeout:3000});await page.evaluate(()=>{window.iin.replies.actFail=true})
 await card(page).getByRole('button',{name:'暂停',exact:true}).click();await advance(page,1000,250)
 const t=page.locator('[data-sonner-toast]').filter({hasText:'操作没有保存，请重试'});await t.waitFor({timeout:3000})
 const r=await t.evaluate(el=>el.getBoundingClientRect().toJSON());assert.ok(r.top<200,'top of the window');assert.equal(await card(page).getAttribute('data-kind'),'active')
}))

test('IIN-B24: six failed run requests in a row remove the stale card',()=>mount({clock:true,queue:{status:st()}},async page=>{
 await advance(page,12000);await card(page).waitFor({timeout:3000});await page.evaluate(()=>{window.iin.replies.runFail=true})
 await advance(page,150000,2000);assert.equal(await page.locator('.iin-card').count(),1,'still retrying')
 await advance(page,60000,2000);assert.equal(await page.locator('.iin-card').count(),0)
}))

test('IIN-B19d (code review M1): after pause and resume the pill still grows to fit large totals',()=>mount({},async page=>{
 await show(page,'a','诡秘',st({done:9000,skipped:0,total:12345}));await show(page,'a','诡秘',st({state:'paused',paused:'user',done:9000,skipped:0,total:12345}))
 await show(page,'a','诡秘',st({done:9000,skipped:0,total:12345}));await card(page).getByRole('button',{name:'隐藏',exact:true}).click()
 await show(page,'a','诡秘',st({done:12345,skipped:0,total:12345}));await page.waitForTimeout(150)
 const fit=await page.locator('.iin-pill-text').evaluate(el=>{const p=el.closest('.iin-card')!.getBoundingClientRect(),r=el.getBoundingClientRect();return {inside:r.right<=p.right-4,width:p.width}})
 assert.ok(fit.inside&&fit.width>104,JSON.stringify(fit))
}))

test('IIN-B19e (code review S1): removing a notice does not re-announce an older one',()=>mount({},async page=>{
 await show(page,'a','甲',st());await show(page,'b','乙',st({state:'finished'}))
 const text=await page.locator('.iin-live').innerText();assert.equal(text,'《乙》导入图片已生成 1490 张')
 await show(page,'b','乙',st({state:'none'}));await page.waitForTimeout(50);assert.equal(await page.locator('.iin-live').innerText(),text)
 await show(page,'a','甲',st({done:1491}));assert.equal(await page.locator('.iin-live').innerText(),text,'progress is not announced')
}))

test('IIN-B12c / S3: a composer at its 420 px maximum still lifts the column; the expanded card keeps 16 px inner padding on both sides',()=>mount({},async page=>{
 await show(page,'a','诡秘',st());const pad=await page.locator('.iin-full').evaluate(el=>{const c=el.parentElement!.getBoundingClientRect(),t=el.querySelector('.iin-actions')!.getBoundingClientRect(),x=el.querySelector('.iin-title')!.getBoundingClientRect();return {left:x.left-c.left,right:c.right-t.right}})
 near(pad.left,17,'left (border + padding)');near(pad.right,17,'right (border + padding)')
 await page.evaluate(()=>window.iin.scene('composer'));await page.evaluate(()=>window.iin.composerHeight(420))
 const top=await page.getByTestId('composer').evaluate(el=>el.getBoundingClientRect().top)
 await waitBottom(page,b=>Math.abs(b-(800-top+8))<=1,2500,'above a 420 px composer')
}))

test('IIN-B12d (iin-r8): the pill clears the input box even where only its padding and border lie under the corner',()=>mount({},async page=>{
 await page.evaluate(()=>window.iin.scene('composer'));await page.getByTestId('composer').evaluate(el=>{(el as HTMLElement).style.right='108px'})
 await show(page,'a','诡秘',st());await card(page).getByRole('button',{name:'隐藏',exact:true}).click()
 const top=await page.getByTestId('composer').evaluate(el=>el.getBoundingClientRect().top)
 await waitBottom(page,b=>Math.abs(b-(800-top+8))<=1,2500,'pill above the input box edge')
 // A big panel that only holds a far-away button is not an obstacle (taller than 160 px).
 await page.evaluate(()=>window.iin.scene('none'));await page.evaluate(()=>{const d=document.createElement('div');d.id='big';d.style.cssText='position:fixed;left:40%;right:0;bottom:0;height:400px';d.innerHTML='<button style="position:absolute;left:0;top:0">远处</button>';document.body.append(d)})
 await page.waitForTimeout(1300);assert.equal(await dockBottom(page),16)
}))

test('IIN-B25 (v3): 取消 on the dock ends the work for good; the card leaves and the scheduler stops asking',()=>mount({clock:true,queue:{status:st()}},async page=>{
 await advance(page,12000);await card(page).waitFor({timeout:3000})
 // Only the dismiss reply says the queue is gone; run replies would still say active, so a re-queued loop would show up below.
 await page.evaluate(()=>{const f=window.fetch;window.fetch=async(input,init)=>{const body=init?.body?JSON.parse(String(init.body)):undefined
  if(body?.action==='dismiss')window.iin.replies.status={state:'none',total:0,done:0,skipped:0,failed:0,pending:0,failures:[]};return f(input,init)}})
 const before=await page.evaluate(()=>window.iin.fetchLog.filter(c=>c.method==='POST').length)
 await card(page).getByRole('button',{name:'取消',exact:true}).click();await advance(page,1000,250)
 await page.waitForFunction(()=>!document.querySelector('.iin-card'),undefined,{timeout:3000})
 const posts=await page.evaluate(()=>window.iin.fetchLog.filter(c=>c.method==='POST').map(c=>(c.body as {action:string}).action))
 assert.ok(posts.includes('dismiss'));assert.ok(posts.length>before);await advance(page,6000,1000)
 // The loop may ask once more, learn there is nothing left (idle) and stop; after that nothing is sent.
 const n=await page.evaluate(()=>window.iin.fetchLog.filter(c=>c.method==='POST').length);await advance(page,30000,2000)
 const after=await page.evaluate(()=>window.iin.fetchLog.filter(c=>c.method==='POST').length);assert.equal(after,n,'no run after cancel')
}))

test('IIN-B26 (v4): every state has the down arrow; each collapses into a pill with its own glyph and label and expands again',()=>mount({},async page=>{
 const cases:[ImportImageStatus,string,string][]=[[st({state:'paused',paused:'user'}),'lucide-pause','已暂停后台生成《诡秘》的导入图片 1493 / 1505，点击展开'],
  [st({state:'paused',paused:'model',currentModelName:null}),'lucide-pause','图像模型配置已变化，《诡秘》的导入图片已暂停 1493 / 1505，点击展开'],
  [st({state:'finished',failed:2}),'lucide-check','《诡秘》导入图片已生成 1490 张，2 张未生成，点击展开'],[st({state:'finished',failed:0}),'lucide-check','《诡秘》导入图片已生成 1490 张，点击展开'],
  [st(),'lucide-image','正在后台生成《诡秘》的导入图片 1493 / 1505，点击展开']]
 for(const [s,glyph,label] of cases){await page.evaluate(()=>window.iin.clear());await show(page,'a','诡秘',s)
  assert.equal(await page.locator('.iin-card button.iin-button',{hasText:'隐藏'}).count(),0,'no text 隐藏 button')
  await card(page).getByRole('button',{name:'隐藏',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-pill'))
  const b=await box(page,'.iin-card');near(b.height,28,s.state+' pill height');assert.equal(await page.locator('.iin-pill').getAttribute('aria-label'),label)
  assert.equal(await page.locator(`.iin-pill svg.${glyph}`).count(),1,glyph)
  await page.locator('.iin-pill').click();await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-collapse'));near((await box(page,'.iin-card')).width,400,s.state+' expanded')}
}))

test('IIN-B27 (v3/v4 review): focus never lands on 取消 after a status change; the pill shows a visible ring; 取消 returns focus',()=>mount({},async page=>{
 await page.evaluate(()=>{const b=document.createElement('button');b.id='outside';b.textContent='外部';b.style.cssText='position:fixed;left:10px;top:10px';document.body.append(b)})
 await show(page,'a','诡秘',st());await card(page).getByRole('button',{name:'暂停',exact:true}).focus()
 await show(page,'a','诡秘',st({state:'paused',paused:'model',currentModelName:null}))
 await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-collapse'),undefined,{timeout:2000})
 // The pill's focus ring is inside the clipped card.
 await page.locator('.iin-collapse').press('Enter');await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-pill'))
 const ring=await page.locator('.iin-pill').evaluate(el=>{const s=getComputedStyle(el);return {style:s.outlineStyle,width:s.outlineWidth,offset:parseFloat(s.outlineOffset)}})
 assert.deepEqual([ring.style,ring.width],['solid','2px']);assert.ok(ring.offset<=-2,'drawn inside the card')
 // 取消 removes the card; focus goes back to where it came from, not <body>.
 await page.locator('.iin-pill').press('Enter');await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-collapse'))
 // Focus moves from #outside straight to 取消 (relatedTarget is #outside), as a click or Tab would.
 await page.locator('#outside').focus();await card(page).getByRole('button',{name:'取消',exact:true}).focus();await card(page).getByRole('button',{name:'取消',exact:true}).press('Enter')
 assert.deepEqual(await page.evaluate(()=>window.iin.calls.at(-1)),{novelId:'a',control:{action:'dismiss'}})
 await show(page,'a','诡秘',st({state:'none'}));await page.waitForFunction(()=>document.activeElement?.id==='outside',undefined,{timeout:2000})
}))

test('IIN-B28 (v4 review): a collapsed finished card closes 8 s after focus leaves; the arrow clears a wrapped title at 360 px',()=>mount({clock:true,view:{width:360,height:700}},async page=>{
 await show(page,'a','一部名字很长很长很长很长的作品',st({state:'finished',failed:0}));await card(page).getByRole('button',{name:'隐藏',exact:true}).click()
 await page.waitForFunction(()=>document.activeElement?.classList.contains('iin-pill'));await page.clock.runFor(20000);assert.equal(await page.locator('.iin-card').count(),1,'focus holds')
 await page.evaluate(()=>(document.activeElement as HTMLElement).blur());await page.clock.runFor(8200);await page.waitForFunction(()=>!document.querySelector('.iin-card'),undefined,{timeout:3000})
 await show(page,'b','一部名字很长很长很长很长很长很长很长很长的作品',st())
 const g=await page.evaluate(()=>{const b=document.querySelector('.iin-collapse')!.getBoundingClientRect(),r=document.createRange();r.selectNodeContents(document.querySelector('.iin-title')!);const rects=[...r.getClientRects()];return {lines:new Set(rects.map(x=>Math.round(x.top))).size,clear:rects.every(x=>x.right<=b.left||x.bottom<=b.top||x.top>=b.bottom)}})
 assert.ok(g.lines>=2,'title wraps');assert.equal(g.clear,true,'no title text under the arrow')
}))
