import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {build} from 'esbuild'
import {chromium,type Browser,type Page} from 'playwright-core'
import type {} from '../helpers/novel-import-wizard-ui-fixture'
import type {ImportView} from '../../desktop/shared/novel-import'

// R09/R10 use the product dialog and store. Only the desktop bridge has synthetic replies.
const modules=new Map<string,string>(),host='https://recognition.test/'
let browser:Browser,css:string
test.before(async()=>{
 const result=await build({entryPoints:['tests/helpers/novel-import-wizard-ui-fixture.tsx'],bundle:true,platform:'browser',format:'esm',splitting:true,outdir:'ui-bundle',write:false,tsconfig:'tsconfig.json',loader:{'.css':'empty'},logLevel:'silent'})
 for(const file of result.outputFiles)modules.set(host+file.path.split('/').at(-1),file.text)
 css=await readFile('design/assets/web-tokens.css','utf8')+'\n:root{--z-menu:3100}\n.desktop-dialog-surface{translate:-50% -50%}\n'+await readFile('src/components/desktop/novel-import.css','utf8')
 browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
})
test.after(async()=>{await browser?.close()})
async function mount(run:(p:Page)=>Promise<void>,noModel=false){
 const p=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'no-preference'}),errors:string[]=[]
 p.setDefaultTimeout(3500)
 p.on('pageerror',error=>errors.push(error.message))
 await p.route('**/*',route=>{
  const body=modules.get(route.request().url())
  return body?route.fulfill({contentType:'text/javascript',body,headers:{'Access-Control-Allow-Origin':'*'}}):route.abort()
 })
 try{
  await p.clock.install()
  await p.setContent('<div id="app"></div>')
  await p.evaluate('globalThis.__name=t=>t')
  await p.addStyleTag({content:css})
  await p.addScriptTag({type:'module',url:host+'novel-import-wizard-ui-fixture.js'})
  await p.evaluate(noModel=>window.mountWizard({step:'kinds',noModel}),noModel)
  await p.getByRole('dialog').waitFor()
  await p.evaluate(()=>window.wizardFixture.set(v=>{
   v.sourceReady=false;v.selected=[];v.files[0].unknownCount=10;v.canUseWholeBody=true
   v.recognitionModelKey=v.models.text?'a'.repeat(64):undefined
  }))
  await run(p)
  assert.deepEqual(errors,[])
 }finally{await p.close()}
}
type Run=NonNullable<ImportView['recognition']>
async function update(p:Page,state:Run['state'],done=0,stage:Run['stage']='classify',elapsedMs=42000){
 await p.evaluate(({state,done,stage,elapsedMs})=>window.wizardFixture.set(v=>{
  v.phase=state==='paused'?'paused':state==='failed'||state==='timeout'?'failed':'recognizing'
  v.recognition={state,done,stage,elapsedMs,total:10,lastProgressAt:Date.now()}
  v.error=state==='failed'?'合成连接错误':undefined
  v.revision++
 }),{state,done,stage,elapsedMs})
}
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const commands=(p:Page)=>p.evaluate(()=>window.wizardFixture.calls.filter(a=>a.type!=='current'))
const turning=(p:Page)=>p.locator('.ni-recognition').evaluate(e=>e.getAnimations({subtree:true}).some(a=>a instanceof CSSAnimation&&a.animationName==='ni-page-turn'&&a.playState==='running'))
const twice=(p:Page,name:string)=>button(p,name).evaluate(b=>{(b as HTMLElement).click();(b as HTMLElement).click()})

async function structureProgress(p:Page,state:Run['state'],done:number,retries:number,confirmed?:number,pendingCount?:number){
 await p.evaluate(({state,done,retries,confirmed,pendingCount})=>window.wizardFixture.set(v=>{
  v.phase=state==='paused'?'paused':state==='failed'||state==='timeout'?'failed':'recognizing'
  v.recognition={state,stage:'structure',done:36,total:36,elapsedMs:86000,lastProgressAt:confirmed??Date.now(),
   structure:{done,total:12000,retries,lastConfirmedAt:confirmed,pendingCount}}
  v.revision++
 }),{state,done,retries,confirmed,pendingCount})
}

test('长篇核验授权说明本机检查、按需发送的范围及费用',()=>mount(async p=>{
 const note=p.locator('.ni-rec-note')
 assert.match(await note.innerText(),/长篇.*本机.*受控文本模型.*片段.*全部.*卷章.*费用/u)
 assert.match(await note.innerText(),/模型不可用.*本机.*完整核验.*采用/u)
 assert.deepEqual(await commands(p),[])
}))

async function checkedOnDevice(p:Page){
 await p.evaluate(()=>window.wizardFixture.set(v=>{
  v.localProseNotice='模型账户余额或可用额度不足，未完成模型核验。'
  v.canUseWholeBody=false;v.files[0].unknownCount=0;v.sourceReady=true;v.infer=false
  v.selected=['body'];v.found.character=v.found.world=0
  v.chapters=Array.from({length:10},(_,i)=>({id:String(i),title:'第'+(i+1)+'章 归途',start:100*i,end:100*(i+1)}))
  v.revision++
 }))
 await button(p,'识别卷章').waitFor()
}

test('709 本机结果标注模型不可用原因，保留正文及大纲，继续时不自动发送',()=>mount(async p=>{
 await checkedOnDevice(p)
 const main=p.locator('.ni-main'),text=await main.innerText()
 assert.match(text,/本机已逐章核验正文和章节/u)
 assert.match(text,/余额或可用额度不足，未完成模型核验/u)
 assert.match(text,/补充设定与剧情.*可用.*模型/u)
 assert.doesNotMatch(text,/整篇设为正文|仅按本地结果继续|模型已核对/u)
 assert.ok(await main.getByRole('checkbox',{name:'正文',exact:true}).isChecked())
 const outline=main.locator('.ni-direct-options').getByRole('checkbox',{name:'大纲',exact:true})
 assert.ok(await outline.isChecked()&&await outline.isDisabled())
 assert.equal(await main.getByRole('checkbox',{name:'根据正文补充设定与剧情'}).isChecked(),false)
 assert.deepEqual(await commands(p),[])
 await button(p,'识别卷章').click()
 assert.deepEqual(await commands(p),[{type:'wizard-next',id:await p.evaluate(()=>window.wizardFixture.view().id),revision:2,consent:false}])
}))

test('709 模型复核须明确授权，绑定当前模型和版本，双击和关闭不重复发送',()=>mount(async p=>{
 await checkedOnDevice(p)
 assert.match(await p.locator('.ni-main').innerText(),/受控文本模型.*片段.*全部.*费用/u)
 await p.evaluate(()=>{
  const bridge=window.desktop!,original=bridge.novelImport.bind(bridge)
  Object.assign(bridge,{novelImport:async(action:Parameters<typeof original>[0])=>{
   const result=await original(action)
   if(action.type==='classify')await new Promise<void>(resolve=>window.addEventListener('release-check',()=>resolve(),{once:true}))
   return result
  }})
  window.wizardFixture.set(v=>{v.recognitionModelKey='b'.repeat(64);v.models.text!.name='替换后的模型';v.revision++})
 })
 await p.getByText(/替换后的模型.*费用/u).waitFor()
 await twice(p,'允许模型复核')
 assert.deepEqual(await commands(p),[{type:'classify',mode:'ai',consent:true,modelKey:'b'.repeat(64),id:await p.evaluate(()=>window.wizardFixture.view().id),revision:3}])
 assert.ok(await button(p,'识别卷章').isDisabled())
 await p.keyboard.press('Escape')
 await p.getByRole('dialog',{name:'关闭导入？',exact:true}).waitFor()
 await p.evaluate(()=>window.dispatchEvent(new Event('release-check')))
 assert.equal((await commands(p)).length,1)
}))

test('709 缺失授权标识或模型时不发起复核，普通识别结果不残留提示',()=>mount(async p=>{
 await checkedOnDevice(p)
 await p.evaluate(()=>window.wizardFixture.set(v=>{delete v.recognitionModelKey}))
 await button(p,'允许模型复核').waitFor({state:'hidden'})
 assert.match(await p.locator('.ni-main').innerText(),/未完成模型核验/u)
 await p.evaluate(()=>window.wizardFixture.set(v=>{delete v.models.text;v.recognitionModelKey='a'.repeat(64)}))
 assert.equal(await button(p,'允许模型复核').count(),0)
 assert.ok(await button(p,'识别卷章').isEnabled())
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.models.text=v.models.review;delete v.localProseNotice}))
 await p.getByText(/已在文件中识别到的内容默认勾选/u).waitFor()
 assert.doesNotMatch(await p.locator('.ni-main').innerText(),/未完成模型核验|本机已逐章核验|允许模型复核/u)
 assert.deepEqual(await commands(p),[])
}))

test('709 点击复核后派发前同版本换模型，旧授权不生效',()=>mount(async p=>{
 await checkedOnDevice(p)
 await button(p,'允许模型复核').evaluate(b=>{
  ;(b as HTMLButtonElement).click()
  window.wizardFixture.set(v=>{v.recognitionModelKey='b'.repeat(64);v.models.text!.name='另一模型'})
 })
 await p.getByText(/文本模型已变化/u).waitFor()
 assert.deepEqual(await commands(p),[])
 await p.setViewportSize({width:390,height:600})
 assert.ok(await p.locator('.ni-notice').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
 await button(p,'允许模型复核').click()
 assert.deepEqual(await commands(p),[{type:'classify',mode:'ai',consent:true,modelKey:'b'.repeat(64),id:await p.evaluate(()=>window.wizardFixture.view().id),revision:2}])
}))

test('长篇核验只展示模型确认的抽检进度，转逐段识别或卷章核对时还原计数',()=>mount(async p=>{
 const main=p.locator('.ni-main'),bar=main.getByRole('progressbar',{name:'模型核对正文片段'})
 const check=async(done:number,state:Run['state']='running')=>p.evaluate(({done,state})=>window.wizardFixture.set(v=>{
  v.phase=state==='paused'?'paused':'recognizing'
  v.recognition={state,stage:'classify',done:0,total:900,elapsedMs:12000,lastProgressAt:Date.now(),proseCheck:{done,total:3}}
  v.revision++
 }),{done,state})
 await check(0)
 await main.getByRole('heading',{name:'正在核对正文片段'}).waitFor()
 assert.match(await main.innerText(),/本机已检查原文.*开头.*中段.*结尾/u)
 assert.match(await main.innerText(),/模型已核对 0 \/ 3 个片段/u)
 assert.ok(await turning(p))
 await button(p,'暂停识别').waitFor()
 await check(1)
 await main.getByText(/模型已核对 1 \/ 3 个片段/u).waitFor()
 await p.clock.fastForward(32000)
 await main.getByText(/尚未收到新的识别结果/u).waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'1')
 assert.equal(await bar.getAttribute('aria-valuemax'),'3')
 assert.doesNotMatch(await main.innerText(),/900|文件内容已分类|等待首批/u)
 await check(1,'paused')
 await button(p,'继续识别').waitFor()
 assert.equal(await turning(p),false)
 assert.doesNotMatch(await main.innerText(),/正在核对正文片段|还没有收到首批结果/u)
 await update(p,'running',3)
 await main.getByText(/已处理 3 \/ 10 个片段/u).waitFor()
 assert.equal(await bar.count(),0)
 await structureProgress(p,'running',4,0)
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.recognition!.proseCheck={done:3,total:3}}))
 await main.getByText(/已确认 4 \/ 12000 个卷章候选/u).waitFor()
 assert.doesNotMatch(await main.innerText(),/模型已核对|本机已检查原文/u)
}))

test('F5 等待中显示实际派发量，缩批后仍等待同一轮确认，提交后移除批量',()=>mount(async p=>{
 const main=p.locator('.ni-main'),bar=main.getByRole('progressbar',{name:'核对卷章'})
 const confirmed=await p.evaluate(()=>Date.now())
 await structureProgress(p,'running',640,0,confirmed,32)
 await main.getByText('本批正在核对 32 个候选').waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'640')
 await p.clock.fastForward(12000)
 const waiting=main.getByText(/已等待 00:1[2-4]/u)
 await waiting.waitFor()
 assert.equal(await waiting.evaluate(el=>!!el.closest('[aria-live],[role="status"]')),false)
 await structureProgress(p,'running',640,1,confirmed,8)
 await main.getByText('本批正在核对 8 个候选').waitFor()
 assert.match(await main.innerText(),/已重试 1 次/u)
 assert.equal(await bar.getAttribute('aria-valuenow'),'640')
 await p.clock.fastForward(20000)
 await main.getByText(/尚未收到新的识别结果.*继续等待或暂停识别/u).waitFor()
 assert.equal(await main.getByText(/已等待/u).count(),1)
 assert.match(await main.innerText(),/已等待 00:3[2-5]/u)
 await structureProgress(p,'running',648,1,await p.evaluate(()=>Date.now()))
 await main.getByText(/已确认 648 \/ 12000/u).waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'648')
 assert.doesNotMatch(await main.innerText(),/本批正在核对|已等待|尚未收到/u)
}))

test('F5 暂停失败时隐藏批量，恢复按新值展示，旧稿和未知总数不虚构批量',()=>mount(async p=>{
 const main=p.locator('.ni-main')
 await update(p,'running',10,'structure')
 await main.getByRole('heading',{name:'正在核对卷章结构'}).waitFor()
 assert.doesNotMatch(await main.innerText(),/本批正在核对/u)
 assert.equal(await main.getByRole('progressbar').getAttribute('aria-valuenow'),null)
 await structureProgress(p,'running',0,0,undefined,16)
 await main.getByText('本批正在核对 16 个候选').waitFor()
 const headings={pausing:'正在暂停识别',paused:'识别已暂停',failed:'识别已中断',timeout:'识别超时',uncertain:'暂时无法确认请求是否已停止'}
 for(const state of ['pausing','paused','failed','timeout','uncertain'] as const){
  await structureProgress(p,state,0,1,undefined,16)
  await main.getByRole('heading',{name:headings[state]}).waitFor()
  assert.doesNotMatch(await main.innerText(),/本批正在核对|已等待/u)
 }
 await p.emulateMedia({reducedMotion:'reduce'})
 await structureProgress(p,'running',0,2,undefined,4)
 await main.getByText('本批正在核对 4 个候选').waitFor()
 assert.equal(await main.locator('.ni-recognition').evaluate(el=>el.getAnimations({subtree:true})
  .some(a=>a instanceof CSSAnimation&&a.playState==='running')),false)
 assert.match(await main.innerText(),/已重试 2 次/u)
 assert.match(await main.innerText(),/已等待 00:0[0-2]/u)
}))

test('C5 识别卷章时显示真实决定、最近确认和重试，等待不改变候选数',()=>mount(async p=>{
 const main=p.locator('.ni-main'),bar=main.getByRole('progressbar',{name:'核对卷章'})
 await structureProgress(p,'running',0,0)
 await main.getByText(/已确认 0 \/ 12000 个卷章候选/u).waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'0')
 assert.equal(await bar.getAttribute('aria-valuemax'),'12000')
 assert.ok(await turning(p))
 assert.doesNotMatch(await main.innerText(),/最近确认|已重试/u)
 const confirmed=await p.evaluate(()=>Date.now())
 await structureProgress(p,'running',640,1,confirmed)
 await main.getByText(/已重试 1 次/u).waitFor()
 assert.match(await main.innerText(),/最近确认 \d{2}:\d{2}:\d{2}/u)
 assert.equal(await bar.getAttribute('aria-valuenow'),'640')
 await p.clock.fastForward(32000)
 await main.getByText(/尚未收到新的识别结果/u).waitFor()
 await structureProgress(p,'running',640,2,confirmed)
 await main.getByText(/已重试 2 次/u).waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'640')
 assert.match(await main.innerText(),/尚未收到新的识别结果/u)
 const next=await p.evaluate(()=>Date.now())
 await structureProgress(p,'running',672,2,next)
 await main.getByText(/已确认 672 \/ 12000/u).waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'672')
 assert.doesNotMatch(await main.innerText(),/尚未收到/u)
 await button(p,'暂停识别').click()
 await structureProgress(p,'paused',672,2,next)
 await button(p,'继续识别').waitFor()
 const frozen=await main.locator('.ni-rec-meter').innerText()
 await p.clock.fastForward(60000)
 assert.equal(await main.locator('.ni-rec-meter').innerText(),frozen)
 assert.equal(await turning(p),false)
 await button(p,'继续识别').click()
 await structureProgress(p,'failed',672,2,next)
 await button(p,'重试识别').click()
 assert.deepEqual((await commands(p)).map(c=>c.type),['pause','resume','resume'])
 assert.equal(await bar.getAttribute('aria-valuenow'),'672')
 assert.match(await main.innerText(),/已重试 2 次/u)
}))

test('C5 独立卷章识别已收到部分结果时暂停或失败不提示尚无首批',()=>mount(async p=>{
 for(const state of ['paused','failed'] as const){
  await structureProgress(p,state,31,0)
  await p.evaluate(()=>window.wizardFixture.set(v=>{v.recognition!.done=0}))
  await p.getByText('已确认 31 / 12000 个卷章候选').waitFor()
  const text=await p.locator('.ni-main').innerText()
  assert.doesNotMatch(text,/还没有收到首批结果/u)
  assert.match(text,/已处理的结果保留在本次导入中/u)
 }
}))

test('C5 深浅主题窄屏均能看到卷章确认数并操作暂停、恢复及重试',()=>mount(async p=>{
 const confirmed=await p.evaluate(()=>Date.now()-45000)
 for(const theme of ['ink','paper'])for(const [width,height] of [[320,520],[680,360]]){
  await p.setViewportSize({width,height})
  await p.evaluate(theme=>{document.documentElement.className=theme},theme)
  for(const state of ['running','paused','failed'] as const){
   await structureProgress(p,state,11111,12,confirmed,64)
   await button(p,state==='running'?'暂停识别':state==='paused'?'继续识别':'重试识别').waitFor()
   assert.match(await p.locator('.ni-rec-meter').innerText(),/已确认 11111 \/ 12000/u)
   if(state==='running')assert.match(await p.locator('.ni-rec-meter').innerText(),/本批正在核对 64 个候选/u)
   assert.ok(await p.locator('.ni-main').evaluate(m=>{
    const footer=m.querySelector('footer')!.getBoundingClientRect()
    return footer.bottom<=innerHeight+1&&footer.top>0&&[m,...m.querySelectorAll('.ni-body,.ni-rec-meter,footer')].every(n=>n.scrollWidth<=n.clientWidth+1)
   }),[theme,width,height,state].join(' '))
  }
 }
}))

test('R09a: authorization, first batch, clock, missing pushes, stage change and completion',()=>mount(async p=>{
 const main=p.locator('.ni-main')
 assert.match(await main.innerText(),/受控文本模型.*费用/u)
 await twice(p,'允许识别')
 const [start]=await commands(p)
 assert.equal(start.type,'classify')
 assert.deepEqual(start,{type:'classify',mode:'ai',modelKey:'a'.repeat(64),consent:true,id:await p.evaluate(()=>window.wizardFixture.view().id),revision:1})
 assert.equal((await commands(p)).length,1)
 await update(p,'running')
 await main.getByText('等待首批结果').waitFor()
 assert.doesNotMatch(await main.innerText(),/允许识别|从文件导入|未选择正文|上一步|仍有未分类/u)
 assert.ok(await turning(p))
 assert.equal(await main.getByRole('progressbar').getAttribute('aria-valuenow'),null)
 const clock=main.locator('time')
 assert.equal(await clock.evaluate(t=>!!t.closest('[aria-live],[role="status"]')),false)
 await p.clock.fastForward(29000)
 assert.doesNotMatch(await main.innerText(),/尚未收到/u)
 await p.clock.fastForward(2000)
 await main.getByText(/尚未收到首批结果/u).waitFor()
 const announcement=main.getByRole('status').filter({hasText:'暂未收到新结果'})
 assert.equal(await announcement.count(),1)
 assert.doesNotMatch(await announcement.innerText(),/\d/u)
 assert.match(await clock.innerText(),/^01:1[1-3]$/u)
 // Change only the bridge reply. A current query must recover the missing push.
 await p.evaluate(()=>{const v=window.wizardFixture.view();v.revision++;Object.assign(v.recognition!,{done:3,elapsedMs:74000,lastProgressAt:Date.now()})})
 await p.clock.fastForward(5500)
 await main.getByText(/已处理 3 \/ 10/u).waitFor()
 assert.doesNotMatch(await main.innerText(),/尚未收到/u)
 assert.equal(await announcement.count(),0)
 assert.equal(await main.getByRole('progressbar').getAttribute('aria-valuenow'),'3')
 await update(p,'running',10,'structure',90000)
 await main.getByRole('heading',{name:'正在核对卷章结构'}).waitFor()
 assert.equal(await main.getByRole('progressbar').getAttribute('aria-valuenow'),null)
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.phase='select';delete v.recognition;v.sourceReady=true;v.selected=['body'];v.files[0].unknownCount=0}))
 await button(p,'识别卷章').waitFor()
 assert.equal(await main.getByRole('progressbar').count(),0)
 assert.equal(await main.getByRole('alert').count(),0)
}))

test('R09b: pause immediately, freeze on receipt, resume and retry with explicit model consent',()=>mount(async p=>{
 await update(p,'running',3)
 await twice(p,'暂停识别')
 assert.deepEqual((await commands(p)).map(a=>a.type),['pause'])
 await update(p,'pausing',3)
 assert.equal(await button(p,'正在暂停…').isDisabled(),true)
 await update(p,'paused',3)
 await button(p,'继续识别').waitFor()
 const clock=p.locator('.ni-main time'),frozen=await clock.innerText()
 assert.equal(await turning(p),false)
 await p.clock.fastForward(5000)
 assert.equal(await clock.innerText(),frozen)
 assert.match(await p.locator('.ni-main').innerText(),/受控文本模型.*计费/u)
 await twice(p,'继续识别')
 assert.deepEqual((await commands(p)).map(a=>a.type),['pause','resume'])
 assert.deepEqual((await commands(p))[1],{type:'resume',consent:true,modelKey:'a'.repeat(64),id:await p.evaluate(()=>window.wizardFixture.view().id),revision:5})
 await update(p,'running',3,'classify',46000)
 await p.clock.fastForward(2000)
 assert.match(await clock.innerText(),/^00:4[8-9]$/u)
 await update(p,'timeout',3)
 await p.getByRole('heading',{name:'识别超时'}).waitFor()
 await button(p,'重试识别').click()
 assert.equal((await commands(p)).at(-1)?.type,'resume')
 await update(p,'failed',3)
 await p.getByRole('heading',{name:'识别已中断'}).waitFor()
 assert.match(await p.locator('.ni-main').innerText(),/合成连接错误/u)
 await button(p,'返回核对文件').click()
 assert.equal((await commands(p)).at(-1)?.type,'wizard-review-sources')
}))

test('R09c: unconfirmed stop forbids resending, allows refresh, Esc and explicit confirmed deletion',()=>mount(async p=>{
 await update(p,'uncertain',3)
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.phase='failed';v.error='模型未能及时返回识别结果，请重试。'}))
 const refresh=button(p,'查看最新状态')
 await refresh.waitFor()
 assert.equal(await p.locator('.ni-main .ni-alert').count(),0)
 assert.doesNotMatch(await p.locator('.ni-main').innerText(),/重试识别|继续识别|识别已暂停|返回核对文件/u)
 const calls=await p.evaluate(()=>window.wizardFixture.calls.length)
 await refresh.click()
 assert.ok(await p.evaluate(n=>window.wizardFixture.calls.slice(n).some(a=>a.type==='current'),calls))
 await p.keyboard.press('Escape')
 const confirm=p.getByRole('dialog',{name:'关闭导入？',exact:true})
 await confirm.waitFor()
 assert.match(await confirm.innerText(),/仍可能产生费用/u)
 await p.keyboard.press('Escape')
 await confirm.waitFor({state:'hidden'})
 await button(p,'结束导入').click()
 await confirm.waitFor()
 assert.deepEqual(await commands(p),[])
 await button(p,'确认关闭并删除').click()
 await p.locator('.ni-dialog').waitFor({state:'hidden'})
 assert.deepEqual((await commands(p)).map(a=>a.type),['cancel'])
}))

test('R09f: Esc and X during the classify round trip ask before deleting the import',()=>mount(async p=>{
 await p.evaluate(()=>{
  const bridge=window.desktop!,original=bridge.novelImport.bind(bridge)
  Object.assign(bridge,{novelImport:async(action:Parameters<typeof original>[0])=>{
   const result=await original(action)
   if(action.type==='classify')await new Promise<void>(resolve=>window.addEventListener('release-classify',()=>resolve(),{once:true}))
   return result
  }})
 })
 await button(p,'允许识别').click()
 const confirm=p.getByRole('dialog',{name:'关闭导入？',exact:true})
 await p.keyboard.press('Escape')
 await confirm.waitFor()
 await p.keyboard.press('Escape')
 await confirm.waitFor({state:'hidden'})
 await button(p,'关闭导入窗口').click()
 await confirm.waitFor()
 await p.evaluate(()=>window.dispatchEvent(new Event('release-classify')))
 await p.keyboard.press('Escape')
 await confirm.waitFor({state:'hidden'})
 assert.deepEqual((await commands(p)).map(a=>a.type),['classify'])
}))

test('R09g: a held status query expires and the next poll recovers a missed completion',()=>mount(async p=>{
 await update(p,'running',3)
 await button(p,'暂停识别').waitFor()
 await p.evaluate(()=>{
  const bridge=window.desktop!,original=bridge.novelImport.bind(bridge)
  let deferred=true
  Object.assign(bridge,{novelImport:async(action:Parameters<typeof original>[0])=>{
   const result=await original(action)
   if(action.type==='current'&&deferred){
    deferred=false
    await new Promise<void>(resolve=>window.addEventListener('release-current',()=>resolve(),{once:true}))
   }
   return result
  }})
 })
 await p.clock.fastForward(5050)
 await p.clock.fastForward(4550)
 await p.getByText(/暂未获取到最新状态/u).waitFor()
 assert.equal(await button(p,'暂停识别').isEnabled(),true)
 await p.evaluate(()=>{
  const v=window.wizardFixture.view()
  delete v.recognition;v.revision++;v.phase='select';v.sourceReady=true;v.selected=['body'];v.files[0].unknownCount=0
 })
 await p.clock.fastForward(5100)
 await button(p,'识别卷章').waitFor()
 await p.evaluate(()=>window.dispatchEvent(new Event('release-current')))
 await p.clock.fastForward(5100)
 assert.equal(await button(p,'识别卷章').isEnabled(),true)
 assert.equal(await p.locator('.ni-recognition').count(),0)
 assert.deepEqual(await commands(p),[])
}))

test('R09d: local-only explicit confirmation and partial classifications',()=>mount(async p=>{
 assert.match(await p.locator('.ni-main').innerText(),/尚未配置文本模型/u)
 assert.equal(await button(p,'允许识别').count(),0)
 await button(p,'整篇设为正文').click()
 const confirm=p.getByRole('dialog',{name:'整篇设为正文？'})
 assert.match(await confirm.innerText(),/按一章导入/u)
 await button(p,'取消').click()
 assert.deepEqual(await commands(p),[])
 await button(p,'整篇设为正文').click()
 await twice(p,'设为正文')
 const calls=await commands(p)
 assert.equal(calls.length,1)
 assert.deepEqual(calls[0],{type:'wizard-use-body',confirm:true,id:await p.evaluate(()=>window.wizardFixture.view().id),revision:1})
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.wholeBody=true;v.sourceReady=true;v.selected=['body'];v.infer=false;v.files[0].unknownCount=0}))
 await p.getByText(/已将整篇文件设为正文/u).waitFor()
 assert.equal(await p.getByRole('checkbox',{name:'根据正文补充设定与剧情'}).isChecked(),false)
},true))

test('R09e: only resubmit incomplete recognition with explicit permission, no local overwrite',()=>mount(async p=>{
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.files[0].unknownCount=3;v.recognitionIncomplete=true;v.canUseWholeBody=false}))
 await p.getByRole('heading',{name:'还有 3 个片段待分类'}).waitFor()
 assert.equal(await button(p,'整篇设为正文').count(),0)
 await button(p,'允许重新识别').click()
 assert.equal((await commands(p))[0].type,'classify')
}))

test('R10: reviewing a source stays on the left when it is the only available action',()=>mount(async p=>{
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.canUseWholeBody=false;v.files[0].unknownCount=3;v.recognitionIncomplete=true}))
 for(const width of [1280,390]){
  await p.setViewportSize({width,height:600})
  assert.ok(await button(p,'返回核对文件').evaluate(b=>b.getBoundingClientRect().left-b.closest('footer')!.getBoundingClientRect().left<36))
 }
},true))

test('R10: desktop and compact layouts in both themes and reduced motion',()=>mount(async p=>{
 for(const theme of ['ink','paper'])for(const [width,height] of [[1280,800],[390,600],[680,360]]){
  await p.setViewportSize({width,height})
  await p.evaluate(theme=>{document.documentElement.className=theme},theme)
  for(const reducedMotion of ['no-preference','reduce'] as const){
   await p.emulateMedia({reducedMotion})
   await update(p,'running',4)
   await p.getByText(/已处理 4 \/ 10/u).waitFor()
   assert.equal(await turning(p),reducedMotion==='no-preference')
   assert.equal(await p.getByRole('progressbar').getAttribute('aria-valuemax'),'10')
   assert.ok(await p.getByRole('button',{name:/第 4 \/ 27 步/u}).isVisible())
   for(const state of ['running','uncertain','paused','before'] as const){
    if(state==='before')await p.evaluate(()=>window.wizardFixture.set(v=>{delete v.recognition;v.phase='select'}))
    else await update(p,state,4)
    assert.ok(await p.locator('.ni-main').evaluate(m=>{
     const footer=m.querySelector('footer')!.getBoundingClientRect()
     return footer.bottom<=innerHeight&&footer.top>0&&[m,...m.querySelectorAll('.ni-body,footer')].every(n=>n.scrollWidth<=n.clientWidth+1)
    }),[theme,width,height,state].join(' '))
    if(state!=='running')assert.ok(await button(p,state==='uncertain'?'结束导入':'返回核对文件').evaluate(b=>b.getBoundingClientRect().left-b.closest('footer')!.getBoundingClientRect().left<36))
   }
  }
 }
}))

test('L02: review only the current unknown unit, clear prior choice and require confirmation before structure',()=>mount(async p=>{
 const {id,fileId}=await p.evaluate(()=>{
  const bridge=window.desktop!,original=bridge.novelImport.bind(bridge)
  const fixture=window.wizardFixture,fileId=fixture.view().files[0].id
  fixture.set(v=>{
   v.files[0].unknownCount=2;v.recognitionIncomplete=true;v.canUseWholeBody=false
   v.reviewUnit={fileId,start:2,end:4}
  })
  Object.assign(bridge,{novelImport:async(action:Parameters<typeof original>[0])=>{
   const response=await original(action)
   if(action.type==='read-source'&&action.offset===4)response.source!.text='  '
   if(action.type==='wizard-resolve-unit'){
    const v=fixture.view()
    if(--v.files[0].unknownCount)v.reviewUnit={fileId,start:4,end:6}
    else{delete v.reviewUnit;delete v.recognitionIncomplete;v.sourceReady=true;v.recognitionNeedsStructure=true}
    response.view=structuredClone(v)
   }
   return response
  }})
  return {id:fixture.view().id,fileId}
 })
 const dialog=p.getByRole('dialog',{name:'核对待分类片段',exact:true})
 await button(p,'核对待分类片段').click()
 await dialog.locator('.ni-review-text').filter({hasText:'正文'}).waitFor()
 assert.equal(await button(p,'确认分类').isDisabled(),true)
 await button(p,'正文').click()
 await button(p,'取消').click()
 assert.deepEqual(await commands(p),[{type:'read-source',fileId,id,offset:2,limit:2}])
 await button(p,'核对待分类片段').click()
 await button(p,'正文').click()
 await twice(p,'确认分类')
 await dialog.getByText(/仅含空白/u).waitFor()
 assert.ok(await button(p,'确认分类').isDisabled())
 await button(p,'排除').click()
 await button(p,'确认分类').click()
 await dialog.waitFor({state:'hidden'})
 await button(p,'允许识别卷章').waitFor()
 assert.match(await p.locator('.ni-main').innerText(),/受控文本模型.+费用/u)
 assert.deepEqual((await commands(p)).filter(a=>a.type!=='read-source'),[
  {type:'wizard-resolve-unit',id,revision:1,fileId,start:2,end:4,kind:'body'},
  {type:'wizard-resolve-unit',id,revision:2,fileId,start:4,end:6,kind:'excluded'},
 ])
 await twice(p,'允许识别卷章')
 assert.equal((await commands(p)).filter(a=>a.type==='classify').length,1)
 assert.deepEqual((await commands(p)).at(-1),{type:'classify',id,revision:3,mode:'ai',consent:true,structureOnly:true,modelKey:'a'.repeat(64)})
}))

test('L03: no model means local continuation without granting a request',()=>mount(async p=>{
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.files[0].unknownCount=0;v.canUseWholeBody=false;v.sourceReady=true;v.recognitionNeedsStructure=true}))
 await button(p,'仅按本地结果继续').click()
 assert.equal(await button(p,'允许识别卷章').count(),0)
 assert.deepEqual((await commands(p)).map(a=>a.type),['wizard-keep-local'])
},true))

test('L02: a stalled read can be retried, and a late reply cannot replace text or assign the next unit',()=>mount(async p=>{
 await p.evaluate(()=>{
  const bridge=window.desktop!,original=bridge.novelImport.bind(bridge)
  let first=true
  Object.assign(bridge,{novelImport:async(action:Parameters<typeof original>[0])=>{
   const response=await original(action)
   if(action.type==='read-source'&&first){
    first=false
    await new Promise<void>(resolve=>window.addEventListener('release-read',()=>resolve(),{once:true}))
    response.source!.text='过期'
   }
   return response
  }})
  window.wizardFixture.set(v=>{
   v.files[0].unknownCount=2;v.recognitionIncomplete=true;v.canUseWholeBody=false
   v.reviewUnit={fileId:v.files[0].id,start:2,end:4}
  })
 })
 await button(p,'核对待分类片段').click()
 await p.getByText('正在读取片段…').waitFor()
 assert.ok(await button(p,'正文').isDisabled())
 await p.clock.fastForward(8100)
 await button(p,'重新读取').click()
 await p.locator('.ni-review-text').filter({hasText:'正文'}).waitFor()
 await p.getByRole('combobox',{name:'其他类别'}).click()
 await p.getByRole('option',{name:'主题',exact:true}).click()
 assert.ok(await button(p,'确认分类').isEnabled())
 await p.evaluate(()=>window.wizardFixture.set(v=>{v.revision++;v.reviewUnit={fileId:v.files[0].id,start:4,end:6}}))
 await p.locator('.ni-review-text').filter({hasText:'内容'}).waitFor()
 await p.evaluate(()=>window.dispatchEvent(new Event('release-read')))
 assert.equal(await p.locator('.ni-review-text').innerText(),'内容')
 assert.ok(await button(p,'确认分类').isDisabled())
 await button(p,'取消').click()
 assert.ok((await commands(p)).every(a=>a.type==='read-source'))
}))

test('L02/L03: review and structure controls remain reachable in compact windows',()=>mount(async p=>{
 await p.evaluate(()=>window.wizardFixture.set(v=>{
  v.files[0].unknownCount=2;v.recognitionIncomplete=true;v.canUseWholeBody=false
  v.reviewUnit={fileId:v.files[0].id,start:2,end:4}
 }))
 const fits=()=>p.locator('.ni-main').evaluate(main=>main.querySelector('footer')!.getBoundingClientRect().bottom<=innerHeight+1&&main.scrollWidth<=main.clientWidth+1)
 for(const [width,height] of [[320,520],[680,360]]){
  await p.setViewportSize({width,height})
  assert.ok(await fits())
  await button(p,'核对待分类片段').click()
  await p.locator('.ni-review-text').filter({hasText:'正文'}).waitFor()
  assert.ok(await p.locator('.ni-review-unit').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().bottom<=innerHeight+1))
  await button(p,'取消').click()
 }
 await p.evaluate(()=>window.wizardFixture.set(v=>{
  delete v.reviewUnit;delete v.recognitionIncomplete;v.files[0].unknownCount=0;v.sourceReady=true;v.recognitionNeedsStructure=true
 }))
 await button(p,'允许识别卷章').waitFor()
 for(const [width,height] of [[320,520],[680,360]]){
  await p.setViewportSize({width,height})
  assert.ok(await fits())
 }
}))
