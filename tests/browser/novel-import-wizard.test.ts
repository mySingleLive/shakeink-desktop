import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {chromium,type Browser,type Page} from 'playwright-core'
import type {} from '../helpers/novel-import-wizard-ui-fixture'
import { chooseSelectField } from '../helpers/select-field'
import {IMPORT_AUTO_RETRIES,LINE_CONTENT_FILTERED} from '../../desktop/shared/novel-import-wizard'

let browser:Browser,css:string
const modules=new Map<string,string>()
const host='https://wizard-ui.test/'
test.before(async()=>{
 const result=await build({entryPoints:['tests/helpers/novel-import-wizard-ui-fixture.tsx'],bundle:true,platform:'browser',format:'esm',splitting:true,outdir:'ui-bundle',write:false,tsconfig:'tsconfig.json',loader:{'.css':'empty'},logLevel:'silent'});for(const file of result.outputFiles)modules.set(host+file.path.split('/').at(-1),file.text)
 css=await readFile('design/assets/web-tokens.css','utf8')+'\n:root{--z-menu:3100}\n.desktop-dialog-surface{translate:-50% -50%}\n'+await readFile('src/components/desktop/novel-import.css','utf8')
 // The esbuild fixture omits Next's global stylesheet. Include the shared reader and chat rules here.
 const shared=await readFile('src/app/globals.css','utf8')
 const start=shared.indexOf('.markdown-body {'),end=shared.indexOf('.chat-diagram-btn:hover',start)
 assert.ok(start>=0&&end>start)
 css+='\n'+shared.slice(start,shared.indexOf('}',end)+1)
 browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
})
test.after(async()=>{await browser?.close()})
async function mount(options:Record<string,unknown>,run:(page:Page)=>Promise<void>,view={width:1280,height:800},motion:'reduce'|'no-preference'='reduce'){
 const page=await browser.newPage({viewport:view,reducedMotion:motion}),errors:string[]=[]
 page.setDefaultTimeout(6000);page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>{
  const body=modules.get(route.request().url())
  return body?route.fulfill({contentType:'text/javascript',body,headers:{'Access-Control-Allow-Origin':'*'}}):route.abort()
 })
 try{await page.setContent('<div id="app"></div>');await page.evaluate('globalThis.__name=t=>t');await page.addStyleTag({content:css});await page.addScriptTag({type:'module',url:host+'novel-import-wizard-ui-fixture.js'});await page.evaluate(o=>window.mountWizard(o as never),options);await page.getByRole('dialog').waitFor()
 if(process.env.IMPORT_UI_CAPTURES&&view.width===1280)await capture(page,String(options.step))
 await run(page);assert.deepEqual(errors,[])}finally{await page.close()}
}
const capture=async(page:Page,name:string)=>{if(process.env.IMPORT_UI_CAPTURES)await page.screenshot({path:process.env.IMPORT_UI_CAPTURES+'/'+name+'.png'})}
const calls=(page:Page)=>page.evaluate(()=>window.wizardFixture.calls) as Promise<{type:string;[k:string]:unknown}[]>
const dialog=(page:Page)=>page.locator('.ni-dialog.ni-v4')
const closeConfirmation=(page:Page)=>page.getByRole('dialog',{name:'关闭导入？',exact:true})
const businessCalls=async(page:Page)=>(await calls(page)).filter(call=>call.type!=='current'&&call.type!=='read-source')
const idle=(page:Page)=>page.waitForFunction(()=>window.wizardFixture.state().busy===0)
async function waitAction(page:Page,type:string,count=1){
 try{await page.waitForFunction(({type,count})=>window.wizardFixture.calls.filter(call=>call.type===type).length>=count,{type,count})}
 catch(error){const state=await page.evaluate(()=>({calls:window.wizardFixture.calls,view:window.wizardFixture.view(),state:window.wizardFixture.state()}));throw Error(`等待 ${type} 第 ${count} 次动作失败：${JSON.stringify(state)}`,{cause:error})}
}

for(const reselect of [false,true])test(`NIW-B01: edited title is saved before ${reselect?'reselecting':'the first directory selection'}`,()=>mount({step:'work',deferredTitle:true},async page=>{
 const d=dialog(page);if(reselect)await page.evaluate(()=>window.wizardFixture.set(v=>{v.targetLabel='已选目录 A';v.targetReady=true}))
 await idle(page);const revision=await page.evaluate(()=>window.wizardFixture.view().revision),button=d.getByRole('button',{name:'选择目录',exact:true})
 await d.getByLabel('作品名称',{exact:true}).fill('隔离新标题');await button.click();await waitAction(page,'set-title')
 assert.equal((await businessCalls(page)).some(call=>call.type==='choose-target'),false);assert.equal(await button.isDisabled(),true)
 await page.evaluate(()=>window.wizardFixture.releaseTitle());await waitAction(page,'choose-target')
 await page.waitForFunction(revision=>window.wizardFixture.state().busy===0&&window.wizardFixture.view().revision===revision+2&&window.wizardFixture.view().targetLabel==='作品目录',revision)
 const actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title','choose-target']);assert.deepEqual(actions.map(call=>call.revision),[revision,revision+1])
 assert.equal(await d.getByLabel('作品名称',{exact:true}).inputValue(),'隔离新标题');assert.equal(await button.isDisabled(),false)
}))

test('NIW-B01: unchanged title supports success, reselection, cancellation and another selection',()=>mount({step:'work',targetReplies:[{kind:'success',label:'隔离目录 A'},{kind:'success',label:'隔离目录 B'},{kind:'cancel'},{kind:'success',label:'隔离目录 C'}]},async page=>{
 const d=dialog(page),button=d.getByRole('button',{name:'选择目录',exact:true}),initial=await page.evaluate(()=>window.wizardFixture.view().revision)
 for(const [index,label] of ['隔离目录 A','隔离目录 B','隔离目录 B','隔离目录 C'].entries()){
  await button.click();await page.waitForFunction(({revision,label})=>window.wizardFixture.state().busy===0&&window.wizardFixture.view().revision===revision&&window.wizardFixture.view().targetLabel===label,{revision:initial+index+1,label})
  assert.equal(await button.isDisabled(),false)
 }
 const actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),Array(4).fill('choose-target'));assert.deepEqual(actions.map(call=>call.revision),[initial,initial+1,initial+2,initial+3])
}))

test('NIW-B01: a failed title save blocks directory selection and can be retried',()=>mount({step:'work',titleFailures:1},async page=>{
 const d=dialog(page),button=d.getByRole('button',{name:'选择目录',exact:true}),initial=await page.evaluate(()=>window.wizardFixture.view().revision)
 await d.getByLabel('作品名称',{exact:true}).fill('隔离重试标题');await button.click();await d.getByText('隔离标题保存失败',{exact:true}).waitFor();await idle(page)
 let actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title']);assert.equal(actions[0].revision,initial)
 await button.click();await waitAction(page,'choose-target');await page.waitForFunction(revision=>window.wizardFixture.state().busy===0&&window.wizardFixture.state().error===null&&window.wizardFixture.view().revision===revision+2,initial)
 actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title','set-title','choose-target']);assert.deepEqual(actions.map(call=>call.revision),[initial,initial,initial+1])
}))

test('NIW-B01: continue shares the successful title-save gate',()=>mount({step:'work',deferredTitle:true},async page=>{
 const d=dialog(page);await page.evaluate(()=>window.wizardFixture.set(v=>{v.targetLabel='隔离目录 A';v.targetReady=true}));await idle(page)
 const initial=await page.evaluate(()=>window.wizardFixture.view().revision);await d.getByLabel('作品名称',{exact:true}).fill('隔离继续标题');await d.getByRole('button',{name:'继续',exact:true}).click();await waitAction(page,'set-title')
 assert.equal((await businessCalls(page)).some(call=>call.type==='wizard-next'),false);await page.evaluate(()=>window.wizardFixture.releaseTitle());await waitAction(page,'wizard-next')
 await page.waitForFunction(revision=>window.wizardFixture.state().busy===0&&window.wizardFixture.view().revision===revision+2,initial)
 const actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title','wizard-next']);assert.deepEqual(actions.map(call=>call.revision),[initial,initial+1])
}))

test('NIW-B01: continue is blocked when the title save fails',()=>mount({step:'work',titleFailures:1},async page=>{
 const d=dialog(page);await page.evaluate(()=>window.wizardFixture.set(v=>{v.targetLabel='隔离目录 A';v.targetReady=true}));await idle(page)
 await d.getByLabel('作品名称',{exact:true}).fill('隔离失败标题');await d.getByRole('button',{name:'继续',exact:true}).click();await d.getByText('隔离标题保存失败',{exact:true}).waitFor();await idle(page)
 const actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title']);assert.equal((await calls(page)).some(call=>call.type==='wizard-next'),false)
}))

test('NIW-B01: back shares the successful title-save gate',()=>mount({step:'work',deferredTitle:true},async page=>{
 const d=dialog(page);await idle(page);const initial=await page.evaluate(()=>window.wizardFixture.view().revision)
 await d.getByLabel('作品名称',{exact:true}).fill('隔离返回标题');await d.getByRole('button',{name:'上一步',exact:true}).click();await waitAction(page,'set-title')
 assert.equal((await businessCalls(page)).some(call=>call.type==='wizard-back'),false);await page.evaluate(()=>window.wizardFixture.releaseTitle());await waitAction(page,'wizard-back')
 await page.waitForFunction(revision=>window.wizardFixture.state().busy===0&&window.wizardFixture.view().revision===revision+2,initial)
 const actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title','wizard-back']);assert.deepEqual(actions.map(call=>call.revision),[initial,initial+1])
}))

test('NIW-B01: back is blocked by a failed title save and preserves the draft for retry',()=>mount({step:'work',titleFailures:1},async page=>{
 const d=dialog(page),button=d.getByRole('button',{name:'上一步',exact:true});await idle(page);const initial=await page.evaluate(()=>window.wizardFixture.view().revision)
 await d.getByLabel('作品名称',{exact:true}).fill('隔离返回重试标题');await button.click();await d.getByText('隔离标题保存失败',{exact:true}).waitFor();await idle(page)
 let actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title']);assert.equal(await d.getByLabel('作品名称',{exact:true}).inputValue(),'隔离返回重试标题')
 await button.click();await waitAction(page,'wizard-back');await page.waitForFunction(revision=>window.wizardFixture.state().busy===0&&window.wizardFixture.view().revision===revision+2,initial)
 actions=await businessCalls(page);assert.deepEqual(actions.map(call=>call.type),['set-title','set-title','wizard-back']);assert.deepEqual(actions.map(call=>call.revision),[initial,initial,initial+1])
}))

test('NIW-B01: an in-flight directory picker suppresses duplicate clicks but not a later deliberate selection',async()=>{
 for(const first of [{kind:'success',label:'隔离目录 A'},{kind:'cancel'}])await mount({step:'work',deferredTarget:true,targetReplies:[first,{kind:'success',label:'隔离目录 C'}]},async page=>{
  const d=dialog(page),button=d.getByRole('button',{name:'选择目录',exact:true}),initial=await page.evaluate(()=>window.wizardFixture.view().revision)
  await idle(page);await button.click();await waitAction(page,'choose-target');assert.equal(await button.isDisabled(),true)
  const box=await button.boundingBox();assert.ok(box);await page.mouse.click(box.x+box.width/2,box.y+box.height/2);await page.evaluate(()=>window.wizardFixture.releaseTarget())
  await page.waitForFunction(revision=>window.wizardFixture.state().busy===0&&window.wizardFixture.view().revision===revision+1,initial);assert.equal((await businessCalls(page)).filter(call=>call.type==='choose-target').length,1)
  await button.click();await waitAction(page,'choose-target',2);await page.evaluate(()=>window.wizardFixture.releaseTarget());await page.waitForFunction(revision=>window.wizardFixture.state().busy===0&&window.wizardFixture.view().revision===revision+2,initial)
  const actions=(await businessCalls(page)).filter(call=>call.type==='choose-target');assert.equal(actions.length,2);assert.deepEqual(actions.map(call=>call.revision),[initial,initial+1]);assert.equal(await page.evaluate(()=>window.wizardFixture.view().targetLabel),'隔离目录 C')
 })
})

test('NIW-B01/B03: step titles; files show automatic encoding without a confirm button',()=>mount({step:'files'},async page=>{
 const d=dialog(page);await d.getByRole('heading',{name:'确认文件'}).waitFor()
 assert.match(await d.innerText(),/GB18030（自动识别）/);assert.equal(await d.getByRole('button',{name:'确认编码'}).count(),0)
 await d.getByRole('button',{name:'编码不对？'}).click();const select=d.getByRole('combobox',{name:'正文.txt 编码'});await select.click();await page.waitForFunction(()=>document.querySelectorAll('[role="option"]').length===4);assert.deepEqual(await page.getByRole('option').allInnerTexts(),['UTF-8','UTF-16LE','UTF-16BE','GB18030']);await page.keyboard.press('Escape')
}))
test('NIW-B01: the files step has no verbatim-copy notice',()=>mount({step:'files'},async page=>{
 const d=dialog(page);await d.getByRole('heading',{name:'确认文件'}).waitFor();const text=await d.innerText()
 assert.doesNotMatch(text,/正文逐字拷贝|来源文件不会被修改|编码按文件内容自动识别/u);assert.equal(await d.locator('.ni-notice').count(),0)
}))
test('NIW-B01: the wizard opens with a waiting state as soon as the picker closes',()=>mount({step:'files',choosing:true},async page=>{
 const d=dialog(page);await d.getByRole('heading',{name:'确认文件'}).waitFor()
 const status=d.getByRole('status');await status.getByText('正在读取文件',{exact:true}).waitFor();assert.equal(await status.getAttribute('aria-busy'),'true')
 assert.equal(await d.locator('.ni-spinner').count(),1);assert.equal(await d.getByRole('button',{name:'继续'}).isDisabled(),true);assert.equal(await d.getByText('正文.txt').count(),0)
 await page.evaluate(()=>window.wizardFixture.releaseChoose())
 await d.getByText('正文.txt',{exact:true}).waitFor();await idle(page)
 assert.equal(await d.getByText('正在读取文件').count(),0);assert.equal(await d.getByRole('button',{name:'继续'}).isDisabled(),false);assert.equal(await page.getByRole('dialog').count(),1)
}))

// FP01–05: real nested dialogs, controlled file reads. Real disk paging is also checked in Electron.
const fileCard=(page:Page)=>dialog(page).getByRole('button',{name:'预览文件 正文.txt',exact:true})
const fileReader=(page:Page)=>page.getByRole('dialog',{name:'文件预览',exact:true})
const closeFile=(page:Page)=>fileReader(page).getByRole('button',{name:'关闭文件预览',exact:true})
const sourceReads=async(page:Page)=>(await calls(page)).filter(c=>c.type==='read-source').map(c=>[c.fileId,c.offset,c.limit])
const focusOn=async(locator:ReturnType<Page['locator']>)=>locator.evaluate(el=>el===document.activeElement)
const releaseOldRead=(page:Page)=>page.evaluate(async()=>{
 window.wizardFixture.releaseRead()
 await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
})

test('FP01/03: card, title, padding and row share a paged reader with a local close and focus return',()=>mount({step:'files',sources:{f1:'长文'.repeat(8300)}},async page=>{
 const d=dialog(page),card=fileCard(page),reader=fileReader(page),close=closeFile(page)
 const row=d.getByRole('button',{name:'预览 正文.txt',exact:true})
 await d.locator('.ni-file-sample').waitFor()
 assert.equal(await card.count(),1)
 await card.scrollIntoViewIfNeeded()
 const start=await d.locator('.ni-main .ni-body').evaluate(el=>el.scrollTop)
 const box=await card.boundingBox()
 await card.hover()
 assert.deepEqual(await card.boundingBox(),box)
 assert.equal(await card.evaluate(el=>getComputedStyle(el).cursor),'pointer')
 assert.deepEqual(await sourceReads(page),[['f1',0,320]])
 const icon=await d.locator('.ni-main .ni-header button[aria-label] svg.lucide-x').innerHTML()
 await card.click({position:{x:45,y:box!.height-25}})
 await reader.locator('pre').waitFor()
 assert.equal(await page.locator('.ni-reader').count(),1)
 assert.ok(await reader.evaluate(el=>{
  const overlay=el.parentElement?.querySelector('[data-slot=dialog-overlay]')
  const parent=document.querySelector('.ni-dialog.ni-v4')!
  return overlay&&Number(getComputedStyle(overlay).zIndex)>Number(getComputedStyle(parent).zIndex)
   &&Number(getComputedStyle(overlay).zIndex)<Number(getComputedStyle(el).zIndex)
   &&getComputedStyle(overlay).backdropFilter==='blur(2px)'
 }),'the reader backdrop separates the two close buttons')
 const content=await reader.locator('pre').textContent()
 assert.equal(content,'长文'.repeat(8192))
 assert.equal(await close.locator('svg').innerHTML(),icon)
 const bounds=await close.boundingBox(),header=await reader.locator('header').boundingBox()
 assert.ok(bounds&&header&&bounds.width===32&&bounds.height===32&&header.x+header.width-bounds.x-32<25)
 assert.ok(await focusOn(close))
 await reader.getByRole('button',{name:'下一页'}).click()
 await reader.getByText('长文'.repeat(108),{exact:true}).waitFor()
 await close.click()
 await card.and(page.locator(':focus')).waitFor()
 assert.equal(await d.locator('.ni-main .ni-body').evaluate(el=>el.scrollTop),start)
 await row.click();await reader.locator('pre').waitFor()
 assert.equal(await reader.locator('pre').textContent(),content)
 assert.deepEqual(await sourceReads(page),[['f1',0,320],['f1',0,16384],['f1',16384,16384],['f1',0,16384]])
 await reader.getByRole('button',{name:'返回列表'}).click()
 await row.and(page.locator(':focus')).waitFor()
 for(const open of [()=>card.locator('small').click(),()=>card.click({position:{x:7,y:7}}),()=>card.press('Enter'),()=>card.press('Space')]){
  await open();await reader.locator('pre').waitFor()
  await page.keyboard.press('Escape');await card.and(page.locator(':focus')).waitFor()
 }
 assert.equal(await closeConfirmation(page).count(),0)
 assert.ok(await d.getByRole('checkbox').isChecked())
 assert.deepEqual(await businessCalls(page),[])
},{width:750,height:458}))

test('FP02: only cropped text fades and reacts to layout changes without rereading',()=>mount({step:'files',theme:'paper',sources:{f1:'风'.repeat(60)}},async page=>{
 const card=fileCard(page),lines=card.locator('.ni-sample-text')
 await dialog(page).locator('.ni-file-sample').waitFor()
 assert.equal(await card.count(),1)
 // Use the actual font advance to lay out precisely three complete lines, then four.
 const width=async (chars:number)=>lines.evaluate((el,n)=>{
  const range=document.createRange()
  const node=el.querySelector('span')!.firstChild!
  range.setStart(node,0);range.setEnd(node,1)
  el.style.width=(range.getBoundingClientRect().width*(n+.15))+'px'
 },chars)
 const style=()=>lines.evaluate(el=>{const s=getComputedStyle(el);return {mask:s.maskImage,rows:el.getBoundingClientRect().height/parseFloat(s.lineHeight),clamp:s.webkitLineClamp}})
 await width(20)
 assert.deepEqual(await style(),{mask:'none',rows:3,clamp:'none'})
 await width(17)
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ni-sample-text')!).maskImage!=='none')
 assert.equal((await style()).rows,3)
 assert.match((await style()).mask,/linear-gradient.*21\.525px.*5\.775px/)
 assert.equal(await card.evaluate(el=>getComputedStyle(el).maskImage),'none')
 assert.equal(await card.locator('small').evaluate(el=>getComputedStyle(el).maskImage),'none')
 await width(40)
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ni-sample-text')!).maskImage==='none')
 assert.deepEqual(await sourceReads(page),[['f1',0,320]])
}))
test('FP02: source beyond 320 is signalled even when the sample fits',()=>mount({step:'files',sources:{f1:'i'.repeat(321)}},async page=>{
 const lines=dialog(page).locator('.ni-file-sample')
 await lines.waitFor()
 assert.ok(await lines.evaluate(el=>Array.from(el.querySelectorAll('span')).some(s=>s.scrollHeight===s.clientHeight&&getComputedStyle(s).maskImage!=='none')))
}))
for(const fail of [false,true])test('FP02: no blank or failed opening button, row still works · '+fail,()=>mount({step:'files',sources:{f1:fail?'行内重试':'   \n '},failFirstRead:fail?'sample':undefined},async page=>{
 await waitAction(page,'read-source')
 await dialog(page).getByRole('button',{name:'预览 正文.txt'}).click()
 await fileReader(page).locator('pre').waitFor()
 assert.equal(await page.locator('.ni-file-sample').count(),0)
 await closeFile(page).click()
}))

test('FP04: same-name files, unchecked rows, removal, undo and late samples stay bound to file ids',()=>mount({step:'files',deferFirstRead:'sample',sources:{f1:'甲文件',f2:'乙文件'}},async page=>{
 const d=dialog(page),checks=d.getByRole('checkbox'),card=fileCard(page)
 await waitAction(page,'read-source')
 await page.evaluate(()=>window.wizardFixture.set(v=>v.files.push({...v.files[0],id:'f2'})))
 await checks.first().uncheck()
 await d.getByText('乙文件',{exact:true}).waitFor()
 await releaseOldRead(page)
 assert.equal(await card.locator('.ni-sample-text').textContent(),'乙文件')
 await card.click();await fileReader(page).getByText('乙文件',{exact:true}).waitFor();await closeFile(page).click()
 await d.locator('.ni-see').first().click();await fileReader(page).getByText('甲文件',{exact:true}).waitFor();await closeFile(page).click()
 assert.deepEqual(await sourceReads(page),[['f1',0,320],['f2',0,320],['f2',0,16384],['f1',0,16384]])
 await checks.first().check();await card.getByText('甲文件',{exact:true}).waitFor()
 await d.locator('.ni-remove').first().click();await card.getByText('乙文件',{exact:true}).waitFor()
 await d.getByRole('button',{name:'撤销移除'}).click();await card.getByText('甲文件',{exact:true}).waitFor()
 await checks.first().uncheck();await checks.last().uncheck()
 await card.waitFor({state:'hidden'});assert.ok(await d.getByRole('button',{name:'继续'}).isDisabled())
}))
test('FP04: changing encoding invalidates the open page and any delayed old response',()=>mount({step:'files',sources:{f1:'原编码','f1:utf-8':'新编码'},deferFirstRead:'page'},async page=>{
 const d=dialog(page),card=fileCard(page)
 await d.getByText('原编码',{exact:true}).waitFor()
 await d.locator('.ni-see').click();await fileReader(page).locator('.ni-spinner').waitFor()
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.files[0].encoding='utf-8'}))
 await fileReader(page).waitFor({state:'hidden'})
 await card.getByText('新编码',{exact:true}).waitFor()
 await card.click();await fileReader(page).getByText('新编码',{exact:true}).waitFor()
 await releaseOldRead(page)
 assert.equal(await fileReader(page).locator('pre').textContent(),'新编码')
 await closeFile(page).click()
 await d.getByRole('button',{name:'编码不对？'}).click()
 await chooseSelectField(page,d.getByRole('combobox',{name:'正文.txt 编码'}),'GB18030')
 await card.getByText('原编码',{exact:true}).waitFor()
}))
test('FP05: closing while loading, failure and retry use the same source and offset',()=>mount({step:'files',sources:{f1:'独立重试'},deferFirstRead:'page'},async page=>{
 const d=dialog(page)
 await d.locator('.ni-see').click();await fileReader(page).locator('.ni-spinner').waitFor()
 await closeFile(page).click()
 await releaseOldRead(page)
 assert.equal(await page.locator('.ni-reader').count(),0)
 await fileCard(page).click()
 await fileReader(page).getByText('独立重试',{exact:true}).waitFor()
 assert.equal(await page.locator('.ni-reader').count(),1)
}))
for(const retry of [false,true])test('FP05: the reader can close or retry after a failed read · '+retry,()=>mount({step:'files',failFirstRead:'page'},async page=>{
 const reader=fileReader(page)
 await dialog(page).locator('.ni-see').click();await reader.getByRole('alert').waitFor()
 if(retry){
  await reader.getByRole('button',{name:'重试'}).click()
  await reader.locator('pre').waitFor()
  await reader.locator('.ni-body:focus').waitFor()
  assert.deepEqual((await sourceReads(page)).slice(-2),[['f1',0,16384],['f1',0,16384]])
 }
 await closeFile(page).click();await reader.waitFor({state:'hidden'})
 assert.equal(await closeConfirmation(page).count(),0)
}))

test('NIW-B01: step 3 needs a folder before continuing',()=>mount({step:'work'},async page=>{
 const d=dialog(page);await d.getByRole('heading',{name:'作品与目录'}).waitFor();assert.equal(await d.getByRole('button',{name:'继续'}).isDisabled(),true)
}))
test('NIW-B02: step rail and stage bar',()=>mount({step:'import-char',phase:'running'},async page=>{
 const d=dialog(page);await d.getByRole('button',{name:/第 10 \/ 27 步 · 导入角色/}).click()
 const items=page.locator('.ni-w-steps li');assert.equal(await items.count(),27);assert.match(await items.nth(0).innerText(),/已完成/)
 assert.equal(await d.locator('.ni-w-stages > li').count(),7);assert.equal(await d.locator('.ni-w-stages li[aria-current=step]').innerText().then(t=>t.includes('角色')),true)
}))
test('LP-13: steps 22–25 sit under the 剧情 stage; no 线索 label remains',()=>mount({step:'worldline',phase:'running'},async page=>{
 const d=dialog(page),current=await d.locator('.ni-w-stages li[aria-current=step]').innerText()
 assert.match(current,/剧情/u);assert.doesNotMatch(await d.locator('.ni-w-stages').innerText(),/线索/u)
 assert.match(await d.locator('.ni-w-stage-now').innerText(),/阶段 6 \/ 7 · 剧情 · /u)
}))
test('711 世界线提取结束后按实际阶段切换进度，末批未完成不显示整步完成',()=>mount({step:'worldline',phase:'running',lineProgress:{done:110,total:112}},async page=>{
 const d=dialog(page),hero=d.locator('.ni-progress-hero'),bar=hero.getByRole('progressbar')
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress={stage:'extract',done:0,total:0,completed:0,batches:0,active:0,startedAt:Date.now()}}))
 await hero.getByText('正在提取世界线事件').waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'110')
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.lineProgress={done:112,total:112}}))
 await hero.getByText('正在整理提取结果').waitFor()
 assert.equal(await bar.count(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress={stage:'gaps',done:0,total:0,completed:0,batches:0,active:0,startedAt:Date.now()}}))
 await hero.getByText('正在补查遗漏事件').waitFor()
 assert.equal(await bar.count(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress={stage:'timeline',done:864,total:904,batches:10,completed:9,active:1,startedAt:Date.now()-65000}}))
 await hero.getByText('正在按故事时间排序').waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'864')
 assert.equal(await bar.getAttribute('aria-valuemax'),'904')
 assert.match((await bar.getAttribute('aria-valuetext'))!,/864 \/ 904 个事件/u)
 assert.match(await hero.innerText(),/9 \/ 10 批.*1 批处理中/u)
 assert.doesNotMatch(await hero.innerText(),/112 \/ 112/u)
 const timer=hero.getByRole('timer')
 assert.match(await timer.innerText(),/本阶段用时 01:\d\d/u)
 const elapsed=await timer.innerText()
 await page.waitForFunction(value=>document.querySelector('[role=timer]')?.textContent!==value,elapsed)
 await capture(page,'worldline-timeline-narrow')
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress={stage:'grouping',done:192,total:904,batches:5,completed:1,active:2,retry:2,resized:true,startedAt:Date.now()}}))
 await hero.getByText('正在归组并分级').waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'192')
 assert.match(await hero.innerText(),/第 2 次自动重试/u)
 assert.match(await hero.innerText(),/已将未完成的批次拆小/u)
 assert.ok(await hero.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress={stage:'commit',done:904,total:904,batches:5,completed:5,active:0,startedAt:Date.now()}}))
 await hero.getByText('正在合并世界线结果').waitFor()
 assert.equal(await bar.count(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.step='narrative';v.wizard!.stepState.narrative='running';v.wizard!.lineProgress={done:3,total:112}}))
 await hero.getByText('正在整理叙事线').waitFor()
 assert.equal(await bar.getAttribute('aria-valuenow'),'3')
 assert.equal(await timer.count(),0)
},{width:390,height:700}))
for(const step of ['worldline','narrative'] as const)test(`715 ${step} 重试与退避时提示实际次数、上限和计费风险，暂停、未确认停止及终态隐藏`,()=>mount({step,phase:'running',lineProgress:{done:8,total:11}},async page=>{
 const d=dialog(page),hero=d.locator('.ni-progress-hero'),body=d.locator('.ni-body')
 const retry=hero.getByRole('status').filter({hasText:'自动重试'})
 const label=(n:number)=>`第 ${n} 次自动重试（最多 ${IMPORT_AUTO_RETRIES} 次），可能重复计费。`
 assert.doesNotMatch(await hero.innerText(),/自动重试|重复计费/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!
  w.stepState[w.step]='waiting'
  if(w.step==='worldline')w.worldProgress={stage:'extract',done:0,total:0,completed:0,batches:0,active:0,startedAt:Date.now(),filteredUnits:2,retry:1}
  else w.lineRetry=1
 }))
 assert.match(await hero.innerText(),/第 1 次自动重试.*可能重复计费/u)
 assert.equal(await retry.innerText(),label(1))
 assert.equal(await hero.getByRole('progressbar').getAttribute('aria-valuenow'),'8')
 if(step==='worldline'){
  assert.match(await hero.innerText(),/2 个正文单元因模型过滤暂未处理。已保留现有结果。/u)
  assert.doesNotMatch(await hero.innerText(),/继续处理其他内容/u)
 }
 await page.evaluate(limit=>window.wizardFixture.set(v=>{
  v.wizard!.stepState[v.wizard!.step]='running'
  if(v.wizard!.step==='worldline')Object.assign(v.wizard!.worldProgress!,{retry:limit,active:1})
  else v.wizard!.lineRetry=limit
 }),IMPORT_AUTO_RETRIES)
 assert.equal(await retry.innerText(),label(IMPORT_AUTO_RETRIES))
 assert.doesNotMatch(await hero.innerText(),/继续处理其他内容/u)
 assert.ok(await hero.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.phase='paused'}))
 await hero.getByText(/已暂停/u).waitFor()
 assert.doesNotMatch(await body.innerText(),/自动重试|重复计费/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.phase='running'
  if(v.wizard!.step==='worldline')v.wizard!.worldProgress!.uncertain=true
  else v.wizard!.lineStopPending=true
 }))
 await hero.getByText(/尚未确认停止/u).waitFor()
 assert.doesNotMatch(await body.innerText(),/自动重试|重复计费/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!
  if(w.worldProgress)delete w.worldProgress.uncertain
  delete w.lineStopPending
  w.stepState[w.step]='skipped'
 }))
 assert.doesNotMatch(await body.innerText(),/自动重试|重复计费/u)
 await page.evaluate(error=>window.wizardFixture.set(v=>{
  v.phase='select';v.wizard!.stepState[v.wizard!.step]='failed';v.wizard!.stepError=error
 }),LINE_CONTENT_FILTERED)
 await d.getByRole('alert').getByText(/重试会再次发送未完成的内容/u).waitFor()
 assert.doesNotMatch(await body.innerText(),/自动重试|重复计费|已耗尽|已达上限/u)
 assert.deepEqual(await businessCalls(page),[])
},{width:390,height:700}))
for(const stage of ['extract','gaps'] as const)test(`714 世界线 ${stage} 按实际受限单元数提示过滤，暂停和失败不显示继续处理`,()=>mount({step:'worldline',phase:'running',lineProgress:{done:8,total:11}},async page=>{
 const d=dialog(page),body=d.locator('.ni-body'),hero=d.locator('.ni-progress-hero'),bar=d.getByRole('progressbar')
 await page.evaluate(stage=>window.wizardFixture.set(v=>{
  v.wizard!.worldProgress={stage,done:0,total:0,completed:0,batches:0,active:0,startedAt:Date.now(),filteredUnits:0}
 }),stage)
 await hero.getByText(stage==='extract'?'正在提取世界线事件':'正在补查遗漏事件').waitFor()
 assert.doesNotMatch(await hero.innerText(),/正文单元|模型过滤/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress!.filteredUnits=2}))
 assert.match(await hero.innerText(),/2 个正文单元因模型过滤暂未处理。已保留现有结果，正在继续处理其他内容。/u)
 assert.ok(await hero.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.phase='paused'}))
 await hero.getByText(/已暂停/u).waitFor()
 assert.match(await hero.innerText(),/2 个正文单元因模型过滤暂未处理。已保留现有结果。/u)
 assert.doesNotMatch(await hero.innerText(),/正在继续处理/u)
 await page.evaluate(error=>window.wizardFixture.set(v=>{
  v.phase='select';v.wizard!.stepState.worldline='failed';v.wizard!.stepError=error;v.wizard!.worldProgress!.filteredUnits=3
 }),LINE_CONTENT_FILTERED)
 await d.getByRole('alert').getByText(/重试会再次发送未完成的内容/u).waitFor()
 assert.match(await body.innerText(),/3 个正文单元因模型过滤暂未处理。已保留现有结果。/u)
 assert.doesNotMatch(await body.innerText(),/正在|已暂停|已排序|已完成/u)
 if(stage==='extract')assert.equal(await bar.getAttribute('aria-valuetext'),'已提取 8 / 11 章')
 assert.equal(await body.locator('.ni-spinner,[role=timer]').count(),0)
 assert.ok(await d.getByRole('button',{name:'重试',exact:true}).isEnabled())
 assert.ok(await d.getByRole('button',{name:'跳过此步骤'}).isEnabled())
 assert.deepEqual(await businessCalls(page),[])
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress!.stage='timeline'}))
 assert.doesNotMatch(await body.innerText(),/正文单元/u)
},{width:390,height:700}))
test('716 过滤重试时说明如何继续，保留提取进度，暂停或失败不承诺继续',()=>mount({step:'worldline',phase:'running',lineProgress:{done:8,total:11}},async page=>{
 const d=dialog(page),body=d.locator('.ni-body')
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.worldProgress={stage:'extract',done:0,total:0,completed:0,batches:0,active:1,startedAt:Date.now(),filteredUnits:3,retry:5}
 }))
 assert.match(await body.innerText(),/缺口.*自动继续/u)
 assert.equal(await body.getByRole('progressbar').getAttribute('aria-valuenow'),'8')
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.lineProgress={done:0,total:11}}))
 assert.doesNotMatch(await body.innerText(),/已保留现有结果|自动继续/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.lineProgress={done:8,total:11}}))
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.phase='paused'}))
 assert.doesNotMatch(await body.innerText(),/自动继续/u)
 await page.evaluate(error=>window.wizardFixture.set(v=>{
  v.phase='select';v.wizard!.stepState.worldline='failed';v.wizard!.stepError=error
  v.wizard!.lineProgress={done:0,total:11}
 }),LINE_CONTENT_FILTERED)
 assert.doesNotMatch(await body.innerText(),/自动继续|世界线已完成|已排序/u)
 assert.ok(await d.getByRole('button',{name:'重试',exact:true}).isEnabled())
 assert.deepEqual(await businessCalls(page),[])
}))
const lineGaps=[
 {kind:'lineGap',label:'世界线提取',reason:'第 2–3 章的 4 个正文单元因模型过滤未提取'},
 {kind:'lineGap',label:'叙事线提取',reason:'第 8 章的 1 个正文单元因模型过滤未提取'}
] as const
test('716 有缺口的世界线继续排序、归组和叙事，显示已排序数量和缺口，不冒充全部完成',()=>mount({step:'worldline',phase:'running',lineProgress:{done:9,total:11}},async page=>{
 const d=dialog(page),hero=d.locator('.ni-progress-hero')
 await page.evaluate(gap=>window.wizardFixture.set(v=>{
  v.wizard!.dropped=[gap]
  v.wizard!.worldProgress={stage:'timeline',done:20,total:37,batches:3,completed:1,active:2,startedAt:Date.now()}
 }),lineGaps[0])
 for(const stage of ['timeline','grouping'] as const){
  await page.evaluate(stage=>window.wizardFixture.set(v=>{v.wizard!.worldProgress!.stage=stage}),stage)
  assert.match(await hero.innerText(),/世界线提取.*第 2–3 章/u)
  assert.equal(await hero.getByRole('progressbar').getAttribute('aria-valuetext'),'已处理 20 / 37 个事件')
 }
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!
  w.stepState.worldline='done';w.step='narrative';w.stepState.narrative='running';w.lineProgress={done:0,total:11}
  w.worldTimeline={version:1,calendar:'fixed',epoch:'故事开始',events:37}
  delete w.worldProgress
 }))
 await hero.getByText('正在整理叙事线').waitFor()
 assert.match(await hero.innerText(),/世界线.*已排序 37 个事件/u)
 assert.doesNotMatch(await d.innerText(),/世界线已完成/u)
 assert.equal(await hero.getByText(/第 2–3 章/u).count(),1)
 assert.equal(await d.getByRole('button',{name:'重试',exact:true}).count(),0)
 assert.ok(await hero.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.dropped=[]}))
 assert.match(await hero.innerText(),/世界线已完成/u)
 assert.doesNotMatch(await hero.innerText(),/缺口|模型过滤/u)
 assert.deepEqual(await businessCalls(page),[])
},{width:390,height:700}))
test('716 校验可查看各步的受限范围并正常保存，修正记录独立列出',()=>mount({step:'verify',linesDropped:true},async page=>{
 const d=dialog(page)
 await page.evaluate(gaps=>window.wizardFixture.set(v=>{v.wizard!.dropped.push(...gaps)}),lineGaps)
 const text=await d.innerText()
 for(const g of lineGaps)assert.ok(text.includes(g.label)&&text.includes(g.reason))
 assert.match(text,/部分剧情关联已修正/u)
 assert.doesNotMatch(text,/全部通过/u)
 assert.ok(await d.getByRole('button',{name:'保存作品',exact:true}).isEnabled())
 assert.deepEqual(await businessCalls(page),[])
}))
test('716 保存回执将缺口单独标识，展开明细能逐条核对，未将缺口混作零项跳过',()=>mount({step:'done',phase:'completed',publication:true},async page=>{
 const d=dialog(page),report=d.locator('.ni-report')
 await page.evaluate(gaps=>window.wizardFixture.set(v=>{v.wizard!.dropped.push(...gaps)}),lineGaps)
 assert.equal(await report.getAttribute('data-partial'),'true')
 assert.match(await report.innerText(),/未获模型确认/u)
 assert.doesNotMatch(await report.innerText(),/已跳过 0 项|未导入 0 项/u)
 await report.getByRole('button',{name:'查看明细'}).click()
 const list=report.getByRole('region',{name:'导入明细'})
 for(const g of lineGaps){
  assert.equal(await list.getByText(g.label,{exact:true}).count(),1)
  assert.equal(await list.getByText(g.reason,{exact:true}).count(),1)
 }
 assert.deepEqual(await businessCalls(page),[])
},{width:390,height:700}))
for(const step of ['worldline','narrative'] as const)test(`713 ${step} 内容过滤后如实显示提取进度、重发风险和跳过选择`,()=>mount({step,phase:'select',lineProgress:{done:8,total:11}},async page=>{
 const d=dialog(page),bar=d.getByRole('progressbar'),alert=d.getByRole('alert')
 await page.evaluate(error=>window.wizardFixture.set(v=>{
  const w=v.wizard!
  w.stepState[w.step]='failed';w.stepError=error
  if(w.step==='worldline')w.worldProgress={stage:'extract',done:0,total:0,completed:0,batches:0,active:0,startedAt:Date.now()}
  else w.worldTimeline={version:1,calendar:'fixed',epoch:'故事开始',events:23}
 }),LINE_CONTENT_FILTERED)
 await alert.waitFor()
 assert.equal(await bar.count(),1)
 assert.equal(await bar.getAttribute('aria-valuetext'),(step==='worldline'?'已提取':'叙事线已处理')+' 8 / 11 章')
 assert.ok((await alert.innerText()).includes(LINE_CONTENT_FILTERED))
 assert.match(await alert.innerText(),/重试会再次发送未完成的内容，模型可能仍会拒绝。.*保留已有结果.*跳过/u)
 assert.doesNotMatch(await d.locator('.ni-body').innerText(),/正在|已暂停|已排序|已完成|重试时只处理/u)
 assert.equal(await d.locator('.ni-spinner,[role=timer]').count(),0)
 assert.ok(await d.getByRole('button',{name:'跳过此步骤'}).isEnabled())
 assert.ok(await d.getByRole('button',{name:'重试',exact:true}).isEnabled())
 assert.deepEqual(await businessCalls(page),[])
 if(step==='worldline'){
  await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.stepError='世界线请求超时'}))
  await alert.getByText(/世界线请求超时/u).waitFor()
  assert.doesNotMatch(await alert.innerText(),/模型可能仍会拒绝/u)
  assert.equal(await bar.getAttribute('aria-valuenow'),'8')
  await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress!.stage='timeline'}))
  assert.equal(await bar.count(),0)
 }
},{width:390,height:700}))
test('713 叙事线中断时保留已完成的世界线提示和本步覆盖进度，重试仍指向本步',()=>mount({step:'narrative',phase:'running',lineProgress:{done:7,total:11}},async page=>{
 const d=dialog(page),bar=d.getByRole('progressbar'),hero=d.locator('.ni-progress-hero')
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.worldTimeline={version:1,calendar:'fixed',epoch:'故事开始',events:37}
  v.wizard!.worldGrouped={groups:2,parents:['g1','g2'],graded:37,dropped:0}
 }))
 await hero.getByText('正在整理叙事线').waitFor()
 assert.match(await d.innerText(),/世界线已完成.*37 个事件.*2 个父事件/u)
 assert.match((await bar.getAttribute('aria-valuetext'))!,/叙事线.*7 \/ 11 章/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.phase='select';v.wizard!.stepState.narrative='failed'
  v.wizard!.stepError='模型服务拒绝请求（HTTP 402），请检查账户余额。'
  v.wizard!.lineProgress={done:9,total:11}
 }))
 await d.getByRole('alert').getByText(/HTTP 402.*账户余额/u).waitFor()
 assert.match(await d.getByRole('alert').innerText(),/导入叙事线失败/u)
 assert.match(await d.innerText(),/世界线已完成.*37 个事件.*2 个父事件/u)
 assert.match(await d.innerText(),/重试时只处理叙事线未完成的部分/u)
 assert.equal(await bar.getAttribute('aria-valuenow'),'9')
 assert.equal(await bar.getAttribute('aria-valuemax'),'11')
 assert.equal(await d.locator('.ni-spinner').count(),0)
 assert.ok(await hero.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await d.getByRole('button',{name:'重试',exact:true}).click();await waitAction(page,'wizard-redetect')
 assert.deepEqual((await businessCalls(page)).map(a=>a.type),['wizard-redetect'])
},{width:390,height:700}))
test('713 叙事线暂停、未分章或未推断世界线时不给出虚假的完成信息',()=>mount({step:'narrative',phase:'paused',lineProgress:{done:0,total:1}},async page=>{
 const d=dialog(page)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.structure=[{title:'未分章正文'}]}))
 await d.getByText('叙事线已暂停').waitFor()
 assert.equal(await d.locator('.ni-spinner').count(),0)
 assert.doesNotMatch(await d.innerText(),/世界线已完成|0 \/ 1 章|正文处理中/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.worldTimeline={version:1,calendar:'fixed',epoch:'故事开始',events:5}
  v.wizard!.stepState.worldline='skipped'
 }))
 assert.doesNotMatch(await d.innerText(),/世界线已完成/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.stepState.worldline='done';v.targets=['narrative']}))
 assert.doesNotMatch(await d.innerText(),/世界线已完成/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.targets.push('worldline');v.infer=false}))
 assert.doesNotMatch(await d.innerText(),/世界线已完成/u)
 assert.ok(await d.getByRole('button',{name:'允许并继续导入'}).isEnabled())
}))
for(const [step,label] of [['narrative','叙事线'],['outline','细纲']] as const)test(`713 ${label}原请求未确认停止时保留进度和跳过入口，确认停止后才允许继续或重试`,()=>mount({step,phase:'running',lineProgress:{done:5,total:11}},async page=>{
 const d=dialog(page),resume=d.getByRole('button',{name:'允许并继续导入',exact:true}),retry=d.getByRole('button',{name:'重试',exact:true})
 const pending=`上次${label}请求尚未确认停止`
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.worldTimeline={version:1,calendar:'fixed',epoch:'故事开始',events:23}
  v.wizard!.lineStopPending=true
 }))
 await d.getByRole('status').filter({hasText:pending}).waitFor()
 assert.equal(await d.locator('.ni-spinner').count(),0)
 assert.equal(await d.getByRole('progressbar').getAttribute('aria-valuenow'),'5')
 if(step==='narrative')assert.match(await d.innerText(),/世界线已完成.*23 个事件/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.phase='paused'}))
 assert.ok(await resume.isDisabled())
 assert.ok(await d.getByRole('button',{name:'跳过剩余并继续'}).isEnabled())
 assert.ok(await d.getByRole('button',{name:'停止导入'}).isEnabled())
 await page.evaluate(()=>window.wizardFixture.set(v=>{delete v.wizard!.lineStopPending}))
 assert.ok(await resume.isEnabled())
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.phase='select';v.wizard!.lineStopPending=true;v.error='请重新允许发送本次正文及设定范围'
 }))
 assert.equal(await d.getByRole('button',{name:'允许并继续',exact:true}).count(),0)
 assert.ok(await resume.isDisabled())
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  delete v.error;v.wizard!.stepState[v.wizard!.step]='failed';v.wizard!.stepError='本次模型请求超时'
 }))
 await d.getByRole('alert').getByText(pending).waitFor()
 assert.ok(await retry.isDisabled())
 assert.ok(await d.getByRole('button',{name:'跳过此步骤'}).isEnabled())
 assert.equal(await d.getByRole('progressbar').getAttribute('aria-valuenow'),'5')
 assert.deepEqual(await businessCalls(page),[])
 await page.evaluate(()=>window.wizardFixture.set(v=>{delete v.wizard!.lineStopPending}))
 await d.getByRole('alert').getByText('本次模型请求超时').waitFor()
 assert.equal(await d.getByText(pending).count(),0)
 assert.ok(await retry.isEnabled())
 await retry.click();await waitAction(page,'wizard-redetect')
 assert.deepEqual((await businessCalls(page)).map(a=>a.type),['wizard-redetect'])
},{width:390,height:700}))
test('711 世界线暂停或失败时停止计时，未确认停止时禁止补发，保留跳过',()=>mount({step:'worldline',phase:'paused',lineProgress:{done:112,total:112}},async page=>{
 const d=dialog(page),hero=d.locator('.ni-progress-hero'),resume=d.getByRole('button',{name:'允许并继续导入'}),retry=d.getByRole('button',{name:'重试',exact:true})
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress={stage:'timeline',done:91,total:210,batches:3,completed:1,active:0,startedAt:Date.now()}}))
 await hero.getByText(/已暂停.*按故事时间排序/u).waitFor()
 assert.equal(await hero.locator('.ni-spinner,[role=timer]').count(),0)
 assert.ok(await resume.isEnabled())
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.worldProgress!.uncertain=true}))
 await hero.getByText(/尚未确认停止/u).waitFor()
 assert.ok(await resume.isDisabled())
 assert.ok(await d.getByRole('button',{name:'跳过剩余并继续'}).isEnabled())
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.phase='select';v.wizard!.stepState.worldline='failed';v.wizard!.stepError='世界线请求超时'}))
 await d.getByRole('alert').getByText(/尚未确认停止/u).waitFor()
 assert.ok(await retry.isDisabled())
 assert.ok(await d.getByRole('button',{name:'跳过此步骤'}).isEnabled())
 await page.evaluate(()=>window.wizardFixture.set(v=>{delete v.wizard!.worldProgress!.uncertain}))
 await d.getByRole('alert').getByText(/世界线请求超时/u).waitFor()
 assert.ok(await retry.isEnabled())
 assert.equal(await d.getByRole('timer').count(),0)
}))
test('NIW-B02: narrow window shows a one-line stage summary',()=>mount({step:'import-char',phase:'running'},async page=>{
 const d=dialog(page);assert.equal(await d.locator('.ni-w-stages').isVisible(),false);assert.match(await d.locator('.ni-w-stage-now').innerText(),/阶段 3 \/ 7 · 角色 · 场景 · 物品 · 第 10 \/ 27 步/)
},{width:390,height:700}))
test('NIW-B04: chapter tree tri-state, counts, search scope and consent button',()=>mount({step:'tree'},async page=>{
 const d=dialog(page);assert.ok((await d.getByRole('checkbox',{name:/^选择 第/}).evaluateAll(e=>e.every(x=>(x as HTMLInputElement).checked))))
 await d.getByRole('checkbox',{name:'选择 第一章 再起'}).click();const last=(await calls(page)).at(-1)!;assert.equal(last.type,'wizard-select-chapters');assert.equal((last.indices as number[]).length,10)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.chapterSelection=v.wizard!.chapterSelection!.filter(i=>i!==3)}))
 assert.equal(await d.getByRole('checkbox',{name:'选择 乙卷'}).evaluate(e=>(e as HTMLInputElement).indeterminate),true)
 assert.match(await d.innerText(),/2 \/ 3 章/);assert.match(await d.innerText(),/已选 10 \/ 11 章 · 3 卷/)
 assert.doesNotMatch(await d.locator('.ni-w-tree').innerText(),/未分卷|无卷标题/)
 await d.getByRole('textbox',{name:'搜索章名'}).fill('再');await d.getByRole('checkbox',{name:'选择匹配的章节：乙卷'}).click()
 const scoped=(await calls(page)).at(-1)!;assert.ok([3,4,5].every(i=>(scoped.indices as number[]).includes(i)))
 assert.match(await d.innerText(),/发送范围/);assert.match(await d.innerText(),/受控文本模型/);await d.getByRole('button',{name:'允许分析并导入'}).waitFor()
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.chapterSelection=[]}));assert.equal(await d.getByRole('button',{name:'允许分析并导入'}).isDisabled(),true);assert.match(await d.innerText(),/请至少选择一章/)
}))

test('707: continuous prose has no invented volume or chapter and can be previewed',()=>mount({step:'tree',noModel:true},async page=>{
 const d=dialog(page)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.structure=[{title:'未分章正文',volume:'内部容器',parents:[]}]
  v.wizard!.chapterSelection=[0]
 }))
 await d.getByRole('checkbox',{name:'选择 正文',exact:true}).waitFor()
 assert.equal(await d.locator('.ni-w-vol').count(),0)
 assert.equal(await d.getByRole('button',{name:'收起全部'}).count(),0)
 assert.doesNotMatch(await d.innerText(),/未分章正文|未分卷|内部容器|[01] [卷章]/u)
 await d.getByRole('button',{name:'预览 正文',exact:true}).click()
 await page.getByText('受控章节原文 0',{exact:true}).waitFor()
 await page.getByRole('heading',{name:'正文',exact:true}).waitFor()
 assert.equal(await page.locator('.ni-reader').getByRole('button',{name:/上一章|下一章/}).count(),0)
 await page.keyboard.press('Escape')
 await d.getByRole('checkbox',{name:'选择 正文',exact:true}).click()
 await waitAction(page,'wizard-select-chapters')
 assert.deepEqual((await businessCalls(page)).at(-1)?.indices,[])
}))

test('707: repeated inner titles retain separate folds, matching selections and original preview indices',()=>mount({step:'tree'},async page=>{
 const d=dialog(page),tree=d.locator('.ni-w-tree')
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const first={title:'第一部 北岸',start:0},last={title:'第二部 南岸',start:400}
  v.wizard!.structure=[first,last].flatMap((part,i)=>['第一章 初见','第二章 归程'].map(title=>({
   title,volume:'内部键'+i,parents:[part,{title:'第一篇 旧城',start:part.start+10}]
  })))
  v.wizard!.chapterSelection=[1,2,3]
 }))
 await d.getByText('第一部 北岸',{exact:true}).waitFor()
 assert.deepEqual(await tree.locator('.ni-row-name').allTextContents(),['第一部 北岸','第一篇 旧城','第一章 初见','第二章 归程','第二部 南岸','第一篇 旧城','第一章 初见','第二章 归程'])
 assert.match(await d.innerText(),/已选 3 \/ 4 章 · 2 部 · 2 篇/)
 assert.equal(await tree.getByRole('checkbox',{name:'选择 第一部 北岸'}).evaluate(el=>(el as HTMLInputElement).indeterminate),true)
 await tree.getByRole('button',{name:'收起 第一篇 旧城'}).first().click()
 assert.equal(await tree.locator('.ni-w-ch').count(),2)
 await tree.getByRole('button',{name:'收起 第二部 南岸'}).click()
 assert.equal(await tree.locator('.ni-w-ch').count(),0)
 const search=d.getByRole('textbox')
 await search.fill('归程')
 assert.equal(await tree.locator('.ni-w-ch').count(),2)
 await tree.getByRole('checkbox',{name:/选择匹配.*第二部 南岸/u}).click()
 await waitAction(page,'wizard-select-chapters')
 assert.deepEqual((await businessCalls(page)).at(-1)?.indices,[1,2])
 await idle(page)
 await tree.getByRole('button',{name:'预览 第一篇 旧城'}).last().click()
 await page.getByText('受控章节原文 3',{exact:true}).waitFor()
 assert.match(await page.locator('.ni-reader').innerText(),/第二部 南岸.*第一篇 旧城/u)
 await page.keyboard.press('Escape')
 await search.fill('北岸')
 assert.deepEqual(await tree.locator('.ni-row-name').allTextContents(),['第一部 北岸','第一篇 旧城','第一章 初见','第二章 归程'])
 await d.getByRole('checkbox',{name:/全选/}).click()
 await waitAction(page,'wizard-select-chapters',2)
 assert.deepEqual((await businessCalls(page)).at(-1)?.indices,[0,1,2,3])
 await search.fill('')
 assert.equal(await tree.locator('.ni-w-ch').count(),0)
 await d.getByRole('button',{name:'展开全部'}).click()
 assert.equal(await tree.locator('.ni-w-ch').count(),4)
 assert.ok(await tree.evaluate(el=>el.scrollWidth<=el.clientWidth))
},{width:390,height:700}))

test('707: chapter parents, ungrouped 回 and 卷目 show the original counting units',()=>mount({step:'tree'},async page=>{
 const d=dialog(page)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.structure=['第１回 春','第２回 夏'].map(title=>({title,parents:[{title:'第一章 启程',start:0}]}))
  v.wizard!.chapterSelection=[1]
 }))
 await d.getByText('第一章 启程',{exact:true}).waitFor()
 assert.match(await d.innerText(),/已选 1 \/ 2 回 · 1 章/)
 assert.match(await d.locator('.ni-scope').innerText(),/所选 1 回正文/u)
 await d.getByRole('button',{name:'预览 第１回 春'}).click()
 await page.getByRole('heading',{name:'第１回 春',exact:true}).waitFor()
 await page.locator('.ni-reader').getByRole('button',{name:'下一回'}).click()
 await page.getByText('受控章节原文 1',{exact:true}).waitFor()
 await page.keyboard.press('Escape')
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.structure=['第一回 春','第二回 夏'].map(title=>({title,parents:[]}))}))
 await d.getByText('第一回 春',{exact:true}).waitFor()
 assert.equal(await d.locator('.ni-w-vol').count(),0)
 assert.match(await d.innerText(),/已选 1 \/ 2 回/)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.structure=['第一目','第二目'].map(title=>({title,parents:[{title:'卷一',start:0}]}))}))
 await d.getByText('第二目',{exact:true}).waitFor()
 assert.match(await d.innerText(),/已选 1 \/ 2 目 · 1 卷/)
}))

test('707: an independent preface stays selectable without inflating printed 回 counts',()=>mount({step:'tree'},async page=>{
 const d=dialog(page)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.structure=[{title:'正文序言',parents:[]},...['第一回','第二回'].map(title=>({title,parents:[{title:'第一卷',start:40}]}))]
  v.wizard!.chapterSelection=[0,2]
 }))
 await d.getByRole('checkbox',{name:'选择 正文序言'}).waitFor()
 assert.match(await d.innerText(),/已选 2 \/ 3 项 · 序言 · 1 卷 · 1 回/u)
 assert.match(await d.locator('.ni-scope').innerText(),/序言.*1 回/u)
 assert.doesNotMatch(await d.innerText(),/3 回|2 回正文/u)
 await d.getByRole('checkbox',{name:'选择 第一卷'}).click()
 await waitAction(page,'wizard-select-chapters')
 assert.deepEqual((await businessCalls(page)).at(-1)?.indices,[0,1,2])
},{width:390,height:700}))

test('707: progress uses the selected leaf unit without counting continuous prose as a chapter',()=>mount({step:'foreshadow',phase:'running',lineProgress:{done:1,total:2}},async page=>{
 const hero=dialog(page).locator('.ni-progress-hero')
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.chapters=['第一目','第二目'].map((title,i)=>({id:String(i),title,start:i*4,end:i*4+4,parents:[]}))
 }))
 await hero.getByText('已完成 1 / 2 目').first().waitFor()
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.chapters=[{id:'0',title:'未分章正文',start:0,end:4,parents:[]}]
  v.wizard!.lineProgress={done:0,total:1}
 }))
 await hero.getByText('正在处理所选正文').waitFor()
 assert.doesNotMatch(await hero.innerText(),/[01] 章/u)
}))

test('707: character detail uses original leaf units and suppresses a fabricated count for unheaded prose',()=>mount({step:'detect-char'},async page=>{
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.chapters=['第一回','第二回','第三回'].map((title,i)=>({id:String(i),title,start:i*8,end:i*8+8,parents:[]}))
 }))
 await dialog(page).getByRole('button',{name:'详情'}).first().click()
 assert.match(await page.locator('.ni-list-dialog').innerText(),/出场 3 回/u)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.chapters=[{id:'0',title:'未分章正文',start:0,end:5,parents:[]}]}))
 assert.doesNotMatch(await page.locator('.ni-list-dialog').innerText(),/出场 \d+ [章回]/u)
}))

test('707: kinds and completion count original parents and never show internal volume keys',async()=>{
 for(const step of ['kinds','done'])await mount({step,...(step==='done'?{phase:'completed',publication:true}:{})},async page=>{
  const d=dialog(page)
  await page.evaluate(()=>window.wizardFixture.set(v=>{
   v.selected=['body']
   v.chapters=[0,1].map(i=>({id:'c'+i,title:'第二章',start:i*10,end:(i+1)*10,volume:'内部键'+i,parents:[
    {title:'第一部',start:0},{title:'第一卷',start:10+i*100},
   ]}))
  }))
  const area=d.locator(step==='done'?'.ni-receipt':'.ni-direct-options')
  await area.getByText(step==='done'?'1 部 · 2 卷 · 2 章':/识别到 1 部 2 卷 2 章/u).waitFor()
  assert.doesNotMatch(await area.innerText(),/内部键/u)
  if(step==='done'){
   await page.evaluate(()=>window.wizardFixture.set(v=>{v.chapters=[{id:'c',title:'未分章正文',start:0,end:5,parents:[]}]}))
   await area.getByText('未分章',{exact:true}).waitFor()
   assert.doesNotMatch(await area.innerText(),/1 章|1 卷/u)
  }
 })
})
test('NIW-B05: character rows show only name and type; details and role editing',()=>mount({step:'detect-char'},async page=>{
 const d=dialog(page),row=d.locator('.ni-w-list .ni-w-node').first()
 assert.ok(!/章|资料/u.test(await row.innerText()));assert.match(await d.innerText(),/已选 3 \/ 3/)
 const details=page.locator('.ni-list-dialog')
 await d.getByRole('button',{name:'详情'}).first().click();assert.match(await details.innerText(),/别名：砚哥 · 出场 3 章 · 来源：资料 \+ 正文/)
 await page.keyboard.press('Escape');await details.waitFor({state:'hidden'})
 await d.getByRole('button',{name:'林舟：配角，点击修改类型'}).click();await chooseSelectField(page, d.getByRole('combobox',{name:'林舟 类型'}), '反派')
 const set=(await calls(page)).at(-1)!;assert.equal(set.type,'wizard-set-role');assert.equal(set.roleType,'ANTAGONIST')
 assert.equal(await row.getByRole('checkbox').count(),1,'one selection checkbox per row');assert.equal(await d.getByRole('button',{name:'合并为同一角色'}).count(),0)
 await d.getByRole('button',{name:'详情'}).first().click()
 const into=details.getByRole('combobox',{name:/^将 .+ 合并到$/}).first(),merge=details.getByRole('button',{name:'合并',exact:true}).first()
 assert.equal(await merge.isDisabled(),true);await chooseSelectField(page,into,'顾三');await merge.click()
 const merged=(await calls(page)).at(-1)!;assert.equal(merged.type,'wizard-merge-candidates');assert.equal(merged.keepId,'c-0000000000000003');assert.equal((merged.mergeIds as string[]).length,1);assert.notEqual((merged.mergeIds as string[])[0],'c-0000000000000003')
}))
async function openImages(page:Page){
 await dialog(page).getByRole('button',{name:'图片生成设置'}).click()
 return page.locator('.ni-list-dialog')
}
test('NIW-B06: image options default unchecked, change the button and need an image model',()=>mount({step:'detect-char'},async page=>{
 const d=dialog(page),options=await openImages(page),avatar=options.getByRole('checkbox',{name:'生成头像'}),portrait=options.getByRole('checkbox',{name:'生成立绘'})
 assert.equal(await avatar.isChecked(),false);assert.equal(await portrait.isChecked(),false);assert.match(await options.innerText(),/受控图像模型/)
 await avatar.click();await portrait.click();assert.equal((await calls(page)).filter(c=>c.type==='wizard-set-images').length,2)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.images.avatar=true;v.wizard!.images.portrait=true}))
 await options.getByRole('button',{name:'完成',exact:true}).click()
 await d.getByRole('button',{name:'导入 3 个角色并生成头像与立绘'}).click();const next=(await calls(page)).at(-1)!;assert.equal(next.type,'wizard-next');assert.equal(next.imageConsent,true)
}))
test('IIQ-B01/B02: with 200 characters both image options can be ticked; queued sessions explain background generation',()=>mount({step:'detect-char'},async page=>{
 const d=dialog(page),options=await openImages(page)
 assert.match(await options.innerText(),/为每个导入成功的角色各生成一张。勾选并开始导入/,'older sessions keep their wording')
 await page.keyboard.press('Escape');await options.waitFor({state:'hidden'})
 await page.evaluate(()=>window.wizardFixture.set(v=>{const w=v.wizard!,first=w.candidates.character![0];w.imageQueueVersion=1;w.candidates.character=Array.from({length:200},(_,i)=>({...first,id:'c-'+(0x2000+i).toString(16).padStart(16,'0'),name:'角色'+i}))}))
 await d.getByRole('checkbox',{name:'选择 角色199'}).waitFor({state:'attached'})
 await openImages(page)
 assert.match(await options.innerText(),/作品保存后，在后台空闲时为每个导入成功的角色各生成一张，不占用导入时间。勾选并开始导入即允许把外观描述发送给图像模型 受控图像模型/)
 const avatar=options.getByRole('checkbox',{name:'生成头像'}),portrait=options.getByRole('checkbox',{name:'生成立绘'})
 assert.equal(await avatar.isDisabled(),false);assert.equal(await portrait.isDisabled(),false)
 await avatar.click();await portrait.click()
 const sets=(await calls(page)).filter(c=>c.type==='wizard-set-images');assert.deepEqual(sets.map(c=>[c.avatar,c.portrait]),[[true,undefined],[undefined,true]])
 assert.equal((await page.evaluate(()=>window.wizardFixture.state().error)),null)
}))
test('NIW-B06: without an image model the options are disabled',()=>mount({step:'detect-scene',noImageModel:true},async page=>{
 const d=await openImages(page);assert.equal(await d.getByRole('checkbox',{name:'生成外景图'}).isDisabled(),true);assert.equal(await d.getByRole('checkbox',{name:'生成内景图'}).isDisabled(),true);await d.getByRole('button',{name:'配置模型'}).waitFor()
}))
test('NIW-B07: task cards with checkmarks, failures, image chips and progress',()=>mount({step:'import-char',phase:'running',failing:true},async page=>{
 const d=dialog(page),done=d.locator('.ni-w-ent[data-s=done]').first()
 assert.equal(await done.locator('.ni-w-ok').count()>0,true);assert.match(await done.innerText(),/已完成/)
 await d.locator('.ni-w-ent[data-s=failed]').getByRole('button',{name:'重试'}).waitFor();await d.locator('.ni-w-ent[data-s=failed]').getByRole('button',{name:'跳过'}).waitFor()
 assert.match(await d.locator('#ni-w-live').innerText(),/已完成 1 \/ 3 · 头像 1 \/ 3 · 1 项失败/)
 await d.getByRole('button',{name:'重试失败项（1）'}).click();assert.equal((await calls(page)).at(-1)!.op,'retry-failed')
 assert.equal(await d.getByRole('progressbar').getAttribute('aria-valuenow'),'3')
 await page.waitForFunction(()=>!!document.querySelector('.ni-w-chip[data-s=done] img'))
}))
test('NIW-B08: the world tree nests child worlds and cascades selection',()=>mount({step:'detect-world'},async page=>{
 const d=dialog(page),parent=d.locator('.ni-w-tree')
 const root=parent.getByRole('checkbox',{name:'选择 北城世界 及其下全部设定'}),child=parent.getByRole('checkbox',{name:'选择 南巷梦境 及其下全部设定'})
 assert.ok((await child.boundingBox())!.x>(await root.boundingBox())!.x)
 assert.equal(await parent.getByRole('checkbox',{name:'选择 南巷梦境 及其下全部设定'}).count(),1)
 await d.getByRole('checkbox',{name:'选择 北城世界 及其下全部设定'}).click();const sent=(await calls(page)).at(-1)!;assert.equal(sent.type,'wizard-select-candidates');assert.equal(sent.selected,false)
 await page.evaluate(()=>window.wizardFixture.set(v=>{const c=v.wizard!.candidates.world!.find(c=>c.name==='梦俗')!;c.selected=false}))
 assert.equal(await d.getByRole('checkbox',{name:'选择 北城世界 及其下全部设定'}).evaluate(e=>(e as HTMLInputElement).indeterminate),true)
}))
test('WU-01/WU-02: world cards and tree rows show their setting type with a distinct icon',()=>mount({step:'import-world'},async page=>{
 const d=dialog(page),card=(n:string)=>d.locator('.ni-w-ent',{hasText:n}).first()
 const icon=(n:string)=>card(n).locator('.ni-w-quill svg').getAttribute('class')
 for(const [n,tag] of [['北城世界','世界'],['城制','社会环境'],['山川','地理'],['梦俗','人文环境']] as const)assert.equal(await card(n).locator('.ni-w-tag').innerText(),tag,n)
 const classes=await Promise.all(['北城世界','城制','山川','梦俗'].map(icon));assert.equal(new Set(classes).size,4,classes.join(' | '))
 assert.equal(await card('主题').count(),0,'settings have separate steps')
 // All nine setting types and the world itself have different icons (507 WU-01).
 const types=['LEVEL_SYSTEM','POWER_SYSTEM','CONCEPT','FACTION','MAP','SOCIETY','CULTURE','GEOGRAPHY','WORLD_HISTORY']
 await page.evaluate(t=>window.wizardFixture.set(v=>{const w=v.wizard!,base=w.candidates.world![1];w.candidates.world=[w.candidates.world![0],...t.map((settingType,k)=>({...base,id:'ws-'+String(k).padStart(16,'0'),name:'类型'+k,settingType:settingType as typeof base.settingType}))];w.tasks=w.candidates.world!.map((c,k)=>({id:'e-'+String(k).padStart(16,'0'),kind:'entity' as const,candidateId:c.id,state:'waiting' as const,attempts:0}))}),types)
 const all=await Promise.all(['北城世界',...types.map((_,k)=>'类型'+k)].map(icon));assert.equal(new Set(all).size,10,all.join(' | '))
}))
test('WU-02: the world tree puts a type icon before each setting tag',()=>mount({step:'detect-world'},async page=>{
 const d=dialog(page),rows=d.locator('.ni-w-tree .ni-w-node:has(.ni-w-tag)')
 assert.ok(await rows.count()>=3);for(let k=0;k<await rows.count();k++)assert.equal(await rows.nth(k).locator('svg.ni-w-type').count(),1)
}))
test('NIW-B10: verify lists checks, blocks saving on problems and shows skipped items',()=>mount({step:'verify',checksBad:true},async page=>{
 const d=dialog(page);assert.equal(await d.locator('.ni-w-checks li').count(),8);await d.getByRole('button',{name:'重试导入角色'}).waitFor()
 assert.equal(await d.getByRole('button',{name:'保存作品'}).isDisabled(),true);assert.match(await d.innerText(),/已跳过 2 项/);assert.match(await d.innerText(),/林舟的头像/)
}))
test('VS-44: a chapter-review verify offers [修复] on a failed consistency row and keeps 保存作品 clickable',()=>mount({step:'verify',verifyRepair:true},async page=>{
 const d=dialog(page),row=d.locator('.ni-w-checks li',{hasText:'一致性复核'});await row.getByRole('button',{name:'修复'}).waitFor()
 assert.equal(await d.getByRole('button',{name:'保存作品'}).isDisabled(),false);const text=await d.innerText()
 assert.match(text,/仍有未通过项，保存时只保留已成功导入的内容/);assert.match(text,/已自动修复 1 处设定/);assert.match(text,/沈砚·内容/);assert.match(text,/复核丢弃 2 条格式无效的矛盾/)
}))
test('SU-01: verify shows other-setting repairs only when recorded (docs/515)',async()=>{
 await mount({step:'verify',linesDropped:true},async page=>{const text=await dialog(page).innerText();assert.match(text,/部分剧情关联已修正/);assert.match(text,/叙事线：丢弃 3 个无法对应已导入实体的关联/);assert.doesNotMatch(text,/部分设定条目已修正/)})
 await mount({step:'verify',settingsDropped:true},async page=>{const text=await dialog(page).innerText();assert.match(text,/部分设定条目已修正/);assert.match(text,/主题：丢弃 2 条无法定位的原文引文/);assert.doesNotMatch(text,/南巷：/)})
 await mount({step:'verify'},async page=>{assert.doesNotMatch(await dialog(page).innerText(),/部分设定条目已修正/)})
})
test('NIW-B12/B13/IA-B03: pause text, the revise list, and stopping deletes without a second prompt',()=>mount({step:'import-char',phase:'paused'},async page=>{
 const d=dialog(page);assert.match(await d.locator('#ni-w-live').innerText(),/^已暂停 · /);await d.getByRole('button',{name:'继续导入'}).waitFor()
 await d.getByRole('button',{name:'返回修改选择'}).click();assert.match(await d.innerText(),/第 9 步 · 识别角色/);assert.match(await d.innerText(),/将丢弃第 10 步的结果/)
 await d.getByRole('button',{name:'取消'}).click();assert.equal(await d.getByRole('button',{name:'收起'}).count(),0);assert.doesNotMatch(await d.innerText(),/后台继续/)
 await d.getByRole('button',{name:'停止导入'}).click();await d.waitFor({state:'hidden'})
 const after=await calls(page);assert.equal(after.at(-1)!.type,'cancel');assert.equal(after.some(c=>c.type==='discard'),false);assert.equal(await page.locator('.ni-task-button').count(),0)
}))
test('NIW-B14: recognition failure and empty roster screens',async()=>{
 await mount({step:'detect-char',recognitionFailed:true},async page=>{const d=dialog(page);assert.match(await d.getByRole('alert').innerText(),/识别失败/);await d.getByRole('button',{name:'重新识别'}).waitFor();await d.getByRole('button',{name:'跳过此步骤'}).waitFor()})
 await mount({step:'detect-char',empty:true},async page=>{const d=dialog(page);assert.match(await d.innerText(),/未识别到角色/);await d.getByRole('button',{name:'跳过'}).waitFor()})
})
test('NIW-B14b: incomplete rosters offer retry and explicit continuation without becoming a global failure',async()=>{
 await mount({step:'detect-char',rosterIncomplete:2,rosterDropped:true},async page=>{
  const d=dialog(page);assert.match(await d.innerText(),/2 个正文片段未完成识别/);assert.match(await d.innerText(),/部分角色结果未采用/);assert.match(await d.innerText(),/5 项无法在原文定位/);await d.getByRole('button',{name:'详情'}).first().click();await page.locator('.ni-list-dialog').waitFor();assert.equal(await page.getByRole('button',{name:'合并',exact:true}).count(),0);await page.keyboard.press('Escape')
  await d.getByRole('button',{name:'重试未完成片段'}).click();assert.deepEqual((await calls(page)).map(c=>c.type).filter(type=>type!=='current'),['wizard-redetect'])
  await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.rosterIncomplete=0}));assert.doesNotMatch(await d.innerText(),/个正文片段未完成识别/);await d.getByRole('button',{name:'详情'}).first().click();await page.getByRole('button',{name:'合并',exact:true}).waitFor()
 })
 await mount({step:'detect-char',empty:true,rosterIncomplete:1},async page=>{
  const d=dialog(page);assert.match(await d.innerText(),/1 个正文片段未完成识别/);await d.getByRole('button',{name:'接受遗漏并继续'}).click();const sent=await calls(page);assert.equal(sent.at(-1)!.type,'wizard-next');assert.equal((sent.at(-1) as {skip?:boolean}).skip,undefined)
 })
 for(const options of [{step:'detect-char',phase:'running',rosterIncomplete:1},{step:'detect-char',recognitionFailed:true,rosterIncomplete:1},{step:'detect-char',phase:'failed',rosterIncomplete:1}] as const)await mount(options,async page=>{assert.doesNotMatch(await dialog(page).innerText(),/个正文片段未完成识别/)})
})
test('NICC-B01: closing during setup still deletes directly',()=>mount({step:'files'},async page=>{
 await dialog(page).getByRole('button',{name:'关闭导入窗口',exact:true}).click();await dialog(page).waitFor({state:'hidden'})
 assert.equal(await closeConfirmation(page).count(),0);assert.deepEqual((await businessCalls(page)).map(c=>c.type),['cancel'])
}))
test('NICC-B02: closing a running wizard traps focus in the warning and can continue safely',()=>mount({step:'import-char',phase:'running'},async page=>{
 const d=dialog(page),c=closeConfirmation(page),close=()=>d.getByRole('button',{name:'关闭导入窗口',exact:true}).click()
 await close();await c.waitFor();assert.match(await c.innerText(),/已导入的内容会被删除/);assert.match(await c.innerText(),/原始文件不会更改/)
 assert.equal(await page.locator('[data-slot="dialog-content"]').count(),2);assert.equal(await page.locator('[data-slot="dialog-overlay"]').count(),1);assert.equal((await businessCalls(page)).filter(x=>x.type==='cancel').length,0)
 for(const key of ['Tab','Tab','Shift+Tab','Shift+Tab']){await page.keyboard.press(key);const focus=await page.evaluate(()=>{const active=document.activeElement as HTMLElement;return{inside:document.querySelector('.ni-close-confirm')!.contains(active)||active.hasAttribute('data-base-ui-focus-guard'),active:active?.outerHTML}});assert.equal(focus.inside,true,key+': '+focus.active)}
 await c.getByRole('button',{name:'继续导入',exact:true}).click();await c.waitFor({state:'hidden'});assert.equal(await d.isVisible(),true);assert.equal(await d.evaluate((node)=>node.contains(document.activeElement)),true)
 await page.keyboard.press('Escape');await c.waitFor();await page.keyboard.press('Escape');await c.waitFor({state:'hidden'});assert.equal(await d.isVisible(),true);assert.equal((await businessCalls(page)).filter(x=>x.type==='cancel').length,0)
 await close();await c.waitFor();await page.mouse.click(8,8);await page.waitForTimeout(100);assert.equal(await c.isVisible(),true);assert.equal((await businessCalls(page)).filter(x=>x.type==='cancel').length,0)
 await c.getByRole('button',{name:'继续导入',exact:true}).click();await c.waitFor({state:'hidden'});assert.equal(await d.isVisible(),true);assert.equal(await d.evaluate((node)=>node.contains(document.activeElement)),true)
}))
test('NICC-B03/NIW-B15: a partially imported wizard confirms before Esc deletes it',()=>mount({step:'import-char',phase:'select'},async page=>{
 const d=dialog(page),c=closeConfirmation(page);await page.keyboard.press('Escape');await c.waitFor();assert.equal((await businessCalls(page)).filter(x=>x.type==='cancel').length,0)
 await c.getByRole('button',{name:'确认关闭并删除',exact:true}).click();await c.waitFor({state:'hidden'});await d.waitFor({state:'hidden'})
 assert.equal((await businessCalls(page)).filter(x=>x.type==='cancel').length,1);assert.equal(await page.locator('.ni-task-button').count(),0)
}))
test('NICC-B04: a deferred deletion ignores repeated confirmation, Escape and backdrop',()=>mount({step:'import-char',phase:'running',deferredCancel:true},async page=>{
 const d=dialog(page),c=closeConfirmation(page);await d.getByRole('button',{name:'关闭导入窗口',exact:true}).click();const confirm=c.getByRole('button',{name:'确认关闭并删除',exact:true})
 await confirm.evaluate((button:HTMLButtonElement)=>{button.click();button.click()});await waitAction(page,'cancel');await page.waitForFunction(()=>window.wizardFixture.state().busy>0)
 assert.equal(await confirm.isDisabled(),true);assert.equal(await c.getByRole('button',{name:'继续导入',exact:true}).isDisabled(),true)
 await confirm.dispatchEvent('click');await page.keyboard.press('Escape');await page.mouse.click(8,8);assert.equal((await businessCalls(page)).filter(x=>x.type==='cancel').length,1);assert.equal(await c.isVisible(),true);assert.equal(await d.isVisible(),true)
 await page.evaluate(()=>window.wizardFixture.releaseCancel());await c.waitFor({state:'hidden'});await d.waitFor({state:'hidden'});assert.equal((await businessCalls(page)).filter(x=>x.type==='cancel').length,1)
}))
test('NICC-B05/IA-B03: explicit stop during recognition still deletes without a warning',()=>mount({step:'detect-char',phase:'running'},async page=>{
 const d=dialog(page);await d.getByRole('button',{name:'停止导入',exact:true}).click();await d.waitFor({state:'hidden'});assert.equal(await closeConfirmation(page).count(),0);assert.deepEqual((await businessCalls(page)).map(x=>x.type),['cancel'])
}))
test('NIW-B16: focus stays on a toggled chapter checkbox',()=>mount({step:'tree'},async page=>{
 const box=dialog(page).getByRole('checkbox',{name:'选择 第三章 转'});await box.focus();await page.keyboard.press('Space')
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.chapterSelection=v.wizard!.chapterSelection!.filter(i=>i!==2)}))
 assert.equal(await page.evaluate(()=>(document.activeElement as HTMLElement).getAttribute('aria-label')),'选择 第三章 转')
}))
test('NIW-B17: search waits for IME composition to end',()=>mount({step:'detect-char'},async page=>{
 const box=dialog(page).getByRole('textbox',{name:'搜索名称或别名'})
 await box.dispatchEvent('compositionstart');await box.fill('林');assert.equal(await dialog(page).locator('.ni-w-list .ni-w-node').count(),3)
 await box.dispatchEvent('compositionend');assert.equal(await dialog(page).locator('.ni-w-list .ni-w-node').count(),1)
}))
test('NIW-B18: reduced motion shows text instead of spinners',()=>mount({step:'import-char',phase:'running'},async page=>{
 const running=dialog(page).locator('.ni-w-ent[data-s=running]').first()
 assert.equal(await running.locator('.ni-w-rm').evaluate(e=>getComputedStyle(e).display!=='none'),true)
 assert.equal(await dialog(page).locator('.ni-spinner').first().evaluate(e=>getComputedStyle(e).animationName),'none')
}))
for(const theme of ['paper','ink'])for(const width of [1280,390])test(`NIW-B19: ${theme} ${width} has no horizontal overflow and the first task card is visible`,()=>mount({step:'import-char',phase:'running',theme},async page=>{
 assert.ok(await page.evaluate(()=>document.scrollingElement!.scrollWidth<=document.scrollingElement!.clientWidth))
 const top=await dialog(page).locator('.ni-w-ent').first().evaluate(e=>e.getBoundingClientRect().top);assert.ok(top<(width===390?700:800))
},{width,height:width===390?700:800}))
test('NIW-B20: without a model inference is disabled and the tree offers copy-only',async()=>{
 await mount({step:'kinds',noModel:true},async page=>{const cards=dialog(page).locator('.ni-target-card input');assert.ok(await cards.evaluateAll(e=>e.every(x=>(x as HTMLInputElement).disabled)))})
 await mount({step:'tree',noModel:true},async page=>{assert.match(await dialog(page).innerText(),/仅拷贝/);await dialog(page).getByRole('button',{name:'开始导入'}).waitFor()})
})
test('NIW-B21: prototype sample values do not appear in product code',()=>{
 const samples=['雾港夜行','林默','艾琳','老约翰','白鸦','薇拉','卡尔文','灰袍主教','雾港城','灯塔区','钟楼街','星图残页','黑羽怀表','雾海世界','梦境层','示例文本模型','示例审核模型']
 const paths=['src/components/desktop/NovelImportWizard.tsx','src/components/desktop/NovelImportDialog.tsx','src/lib/desktop/novel-import-wizard.ts','desktop']
 let found=''
 try{found=execFileSync('grep',['-rlE',samples.join('|'),...paths],{encoding:'utf8'})}catch(error){if((error as {status?:number}).status!==1)throw error}
 assert.equal(found.trim(),'',found)
})

test('FP-15: step 20 shows the processed foreshadow count with chapter progress; failures hide it',async()=>{
 await mount({step:'foreshadow',phase:'running',foreshadowFound:7,lineProgress:{done:12,total:64}},async page=>{const hero=dialog(page).locator('.ni-progress-hero');const line=hero.getByText('已处理 7 个伏笔',{exact:true});await line.waitFor();assert.equal(await line.getAttribute('aria-live'),'polite');assert.equal(await line.getAttribute('class'),'ni-w-found');await hero.getByText('已完成 12 / 64 章').first().waitFor()})
 await mount({step:'foreshadow',phase:'paused',foreshadowFound:3},async page=>{const d=dialog(page);await d.getByText('已暂停').first().waitFor();await d.getByText('已处理 3 个伏笔',{exact:true}).waitFor()})
 await mount({step:'foreshadow',phase:'running'},async page=>{const d=dialog(page);await d.locator('.ni-progress-hero').waitFor();assert.equal(await d.getByText(/已处理 \d+ 个伏笔/u).count(),0)})
 await mount({step:'foreshadow',phase:'running',recognitionFailed:true,foreshadowFound:4},async page=>{const d=dialog(page);await d.getByText('导入伏笔失败').waitFor();assert.equal(await d.getByText('已处理 4 个伏笔').count(),0)})
})
test('RB-01/RB-02/RB-03: recognition shows a live found count',async()=>{
 await mount({step:'detect-char',phase:'running',rosterFound:12},async page=>{const d=dialog(page);await d.getByRole('heading',{name:'正在识别角色'}).waitFor();const line=d.getByText('已识别 12 个角色',{exact:true});await line.waitFor();assert.equal(await line.getAttribute('aria-live'),'polite')})
 await mount({step:'detect-char',phase:'running'},async page=>{await dialog(page).getByText('已识别 0 个角色',{exact:true}).waitFor()})
 await mount({step:'detect-scene',phase:'running',rosterFound:3},async page=>{await dialog(page).getByText('已识别 3 个场景',{exact:true}).waitFor()})
})

// docs/560-561: step 22 saves without a send grant and the import can always be stopped.
const stopConfirmation=(page:Page)=>page.getByRole('dialog',{name:'停止并删除这次导入？',exact:true})
test('SD-40/SD-41: step 22 shows the save folder and actions, never the model send notice',()=>mount({step:'done',phase:'paused',publication:true,targetNeedsAuthorization:true},async page=>{
 const d=dialog(page);await d.getByRole('heading',{name:'保存作品'}).waitFor()
 const text=await d.innerText();assert.doesNotMatch(text,/允许并继续导入|发送给文本模型|继续导入即允许/u);assert.match(text,/作品目录/);assert.match(text,/需要重新选择并授权保存目录/)
 assert.equal(await d.getByRole('button',{name:'继续保存'}).isDisabled(),true)
 await d.getByRole('button',{name:'选择目录'}).click();await waitAction(page,'choose-target');await idle(page)
 await d.getByRole('button',{name:'继续保存'}).click();await waitAction(page,'resume');const resume=(await calls(page)).find(c=>c.type==='resume')!;assert.equal(resume.consent,false)
}))
test('SD-40b: a failed save at step 22 shows its reason',()=>mount({step:'done',phase:'failed',publication:true,error:'创建作品需要空目录，现有作品请使用打开'},async page=>{
 const d=dialog(page);await d.getByRole('alert').getByText('创建作品需要空目录，现有作品请使用打开',{exact:true}).waitFor();assert.equal(await d.getByRole('button',{name:'继续保存'}).isDisabled(),false)
}))
test('SD-42: stopping at step 22 asks once, then deletes',()=>mount({step:'done',phase:'paused',publication:true},async page=>{
 const d=dialog(page);await d.getByRole('button',{name:'停止导入'}).click();const c=stopConfirmation(page);await c.waitFor()
 assert.match(await c.innerText(),/目标目录中未完成的文件/);assert.equal((await businessCalls(page)).some(x=>x.type==='cancel'),false)
 await c.getByRole('button',{name:'停止并删除',exact:true}).click();await d.waitFor({state:'hidden'});assert.equal((await calls(page)).filter(x=>x.type==='cancel').length,1)
}))
test('SD-43/SD-47b: closing a started save only hides it and the task button stays',()=>mount({step:'done',phase:'paused',publication:true},async page=>{
 const d=dialog(page);await page.keyboard.press('Escape');await d.waitFor({state:'hidden'});assert.equal((await calls(page)).some(x=>x.type==='cancel'),false)
 await page.locator('.ni-task-button').click();await d.waitFor();await d.getByRole('button',{name:'收起导入窗口'}).click();await d.waitFor({state:'hidden'});assert.equal(await page.locator('.ni-task-button').count(),1)
}))
test('SD-44: stopping while saving says it waits for the save to end',()=>mount({step:'done',phase:'publishing',publication:true,deferredCancel:true},async page=>{
 const d=dialog(page);await d.getByText('正在将作品保存到所选目录').waitFor();await d.getByRole('button',{name:'停止导入'}).click();const c=stopConfirmation(page)
 assert.match(await c.innerText(),/当前保存结束后才会删除/);await c.getByRole('button',{name:'停止并删除',exact:true}).click()
 await c.getByRole('button',{name:'正在等待保存结束…',exact:true}).waitFor();await page.evaluate(()=>window.wizardFixture.releaseCancel());await d.waitFor({state:'hidden'})
}))
test('SD-44b: while the delete waits for the save the window can be hidden and deleting continues',()=>mount({step:'done',phase:'publishing',publication:true,deferredCancel:true},async page=>{
 const d=dialog(page);await d.getByRole('button',{name:'停止导入'}).click();const c=stopConfirmation(page);await c.getByRole('button',{name:'停止并删除',exact:true}).click()
 await c.getByRole('button',{name:'正在等待保存结束…',exact:true}).waitFor();await c.getByRole('button',{name:'收起',exact:true}).click();await c.waitFor({state:'hidden'});await d.waitFor({state:'hidden'})
 await page.evaluate(()=>window.wizardFixture.releaseCancel());await page.waitForFunction(()=>window.wizardFixture.state().busy===0);assert.equal((await calls(page)).filter(x=>x.type==='cancel').length,1)
}))
test('IIQ-B03: the completed page says how many images will be made in the background',()=>mount({step:'done',phase:'completed',publication:true},async page=>{
 const d=dialog(page);await d.getByText('作品已导入，可以在工作台继续编辑。').waitFor()
 assert.equal(await d.getByText(/将在后台空闲时生成/).count(),0,'no notice without queued images')
 await page.evaluate(()=>window.wizardFixture.set(v=>{const w=v.wizard!,chars=w.candidates.character!;w.imageQueueVersion=1;w.deferredImages={character:{images:['avatar','portrait'],model:{id:'image',name:'受控图像模型'}}}
  w.tasks=chars.map((c,i)=>({id:'e-'+String(i).padStart(16,'0'),kind:'entity',candidateId:c.id,state:i===2?'failed':'done',attempts:1}))}))
 await d.getByText('将在后台空闲时生成 4 张图片，生成进度显示在通知中，可暂停。').waitFor()
}))
test('SD-47c: the completed page has no stop button',()=>mount({step:'done',phase:'completed',publication:true},async page=>{
 const d=dialog(page);await d.getByText('作品已导入，可以在工作台继续编辑。').waitFor();assert.equal(await d.getByRole('button',{name:'停止导入'}).count(),0)
}))

test('v4 chapter previews use original indices and preserve the filter after Escape',()=>mount({step:'tree',noModel:true},async page=>{
 const d=dialog(page),search=d.getByRole('textbox',{name:'搜索章名'})
 await search.fill('再')
 const previews=d.getByRole('button',{name:/预览/});assert.equal(await previews.count(),4)
 await previews.first().click();await page.getByText('受控章节原文 3',{exact:true}).waitFor()
 await page.keyboard.press('ArrowRight');await page.getByText('受控章节原文 4',{exact:true}).waitFor()
 await page.keyboard.press('Escape');assert.equal(await search.inputValue(),'再')
}))
test('v4 world scopes, keyboard hover and restoring a collapsed branch',()=>mount({step:'detect-world'},async page=>{
 const d=dialog(page),row=d.locator('.ni-w-node').first()
 assert.equal(await row.evaluate(e=>getComputedStyle(e).cursor),'pointer')
 await row.focus();await page.getByRole('tooltip').waitFor()
 await page.keyboard.press('Escape');await page.getByRole('tooltip').waitFor({state:'hidden'})
 await d.getByRole('button',{name:'收起 北城世界'}).click()
 assert.equal(await d.getByText('梦俗',{exact:true}).count(),0)
 await d.getByRole('textbox',{name:'搜索世界观名称'}).fill('梦俗')
 assert.equal(await d.locator('.ni-w-tree .ni-w-node').count(),3)
 await d.getByRole('textbox',{name:'搜索世界观名称'}).fill('')
 assert.equal(await d.locator('.ni-w-tree .ni-w-node').count(),1)
}))
test('v4 world preview renders headings, emphasis, tables and inline flowchart, block and mindmap with inert HTML',()=>mount({step:'import-world'},async page=>{
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.tasks[0].state='done'}))
 await dialog(page).getByRole('button',{name:/预览 北城世界/}).click()
 await page.getByRole('heading',{name:'测试设定'}).waitFor()
 assert.equal(await page.locator('.ni-reader img').count(),0)
 const article=page.locator('.ni-reader .markdown-body')
 for(const [tag,text] of [['h2','测试设定'],['h3','地理'],['strong','说明'],['em','北城'],['th','区域'],['td','高塔']]){
  await article.locator(tag).filter({hasText:text}).waitFor()
 }
 assert.equal(await article.locator('td').first().evaluate(el=>getComputedStyle(el).borderTopStyle),'solid')
 const diagrams=article.locator('.chat-diagram-canvas')
 assert.equal(await diagrams.count(),3)
 for(let i=0;i<3;i++)await diagrams.nth(i).locator('svg').first().waitFor({timeout:30000})
 await capture(page,'reader')
 await page.getByRole('button',{name:'源码',exact:true}).last().click()
 await page.locator('.ni-reader pre').filter({hasText:'**说明**'}).waitFor()
}))
test('v4 active batch filter, retry queue and confirmed skip',()=>mount({step:'import-char',phase:'running'},async page=>{
 const d=dialog(page)
 await page.evaluate(()=>window.wizardFixture.set(v=>{const t=v.wizard!.tasks;t[2].batchId=7;t[4].batchId=8;t[4].autoRetries=1;t[4].retryAt=Date.now()+50000}))
 await d.getByRole('button',{name:/批次 07/}).waitFor();await capture(page,'parallel')
 await d.getByRole('button',{name:/批次 07/}).click();assert.equal(await d.locator('.ni-w-ent').count(),1)
 await d.getByRole('button',{name:/待重试 1/}).click();await d.locator('.ni-w-ent').getByText('顾三',{exact:true}).waitFor()
 await d.getByRole('button',{name:'跳过剩余并继续'}).click();await page.getByRole('button',{name:'取消',exact:true}).click()
 assert.equal((await businessCalls(page)).some(a=>a.type==='wizard-skip'),false)
 await d.getByRole('button',{name:'跳过剩余并继续'}).click();await page.getByRole('button',{name:'确认跳过'}).click()
 await waitAction(page,'wizard-skip');assert.equal((await calls(page)).at(-1)!.step,'import-char')
}))
test('v4 source exclusion and undo use the persisted include action',()=>mount({step:'files'},async page=>{
 const d=dialog(page)
 await d.getByRole('button',{name:'移除 正文.txt'}).click();await idle(page)
 assert.equal(await d.getByText('正文.txt',{exact:true}).count(),0)
 await d.getByRole('button',{name:'撤销移除'}).click()
 await d.getByText('正文.txt',{exact:true}).waitFor()
 assert.deepEqual((await businessCalls(page)).map(a=>[a.type,a.included]),[['include',false],['include',true]])
}))
test('v4 initial selection, empty and unsupported folders, two real file rows from a controlled grant',()=>mount({step:'entry',pick:['empty','unsupported-only','novel']},async page=>{
 const d=dialog(page)
 await d.getByText('选择或拖放文件或文件夹',{exact:true}).waitFor()
 await d.getByRole('button',{name:'选择文件夹'}).click()
 await d.getByText('这个文件夹是空的').waitFor();await capture(page,'entry-empty')
 await d.getByRole('button',{name:'更换文件夹'}).click()
 await d.getByText('没有可导入的文件').waitFor()
 await d.getByRole('button',{name:'更换文件夹'}).click()
 await d.getByText('附录.epub').waitFor()
 assert.equal(await d.getByRole('button',{name:/移除 /}).count(),2)
 await capture(page,'entry-files')
 await d.getByRole('button',{name:'移除 正文.txt'}).click()
 await d.getByText('正文.txt').waitFor({state:'hidden'})
 await d.getByRole('button',{name:'继续'}).click()
 await d.getByRole('heading',{name:'确认文件'}).waitFor()
 assert.equal(await d.getByText('正文.txt').count(),0)
 assert.equal(await d.getByText('附录.epub',{exact:true}).count(),1)
}))
for(const [step,kind] of [['import-char','character'],['import-scene','scene'],['import-item','item'],['import-world','world']] as const)test('v4 concurrent batches, terminal failures and retries · '+kind,()=>mount({step,phase:'running'},async page=>{
 const d=dialog(page)
 await page.evaluate(kind=>window.wizardFixture.set(v=>{
  const w=v.wizard!,first=w.candidates[kind]![0]
  const total=kind==='scene'?403:12
  w.candidates[kind]=Array.from({length:total},(_,i)=>({...first,id:'t-'+String(i).padStart(16,'0'),name:'测试条目 '+(i+1)}))
  w.tasks=w.candidates[kind]!.map((candidate,i)=>({id:'e-'+String(i).padStart(16,'0'),kind:'entity',candidateId:candidate.id,attempts:i===2?6:i===3?4:i===4?5:0,
   batchId:Math.floor(i/2)+1,state:i===2?'failed':i===3?'waiting':i<6?'running':i>=163?'skipped':'done',...(i===2?{error:'网络连接超时',autoRetries:5}:i===3?{retryAt:Date.now()+50000,autoRetries:4}:i===4?{autoRetries:5}:{})}))
 }),kind)
 assert.equal(await d.locator('.ni-lanes .ni-batch').count(),3)
 assert.equal(await d.locator('.ni-w-ent[data-display=retrying]').count(),1)
 assert.equal(await d.locator('.ni-w-ent[data-display=retryWait]').count(),1)
 assert.match(await d.locator('.ni-w-ent[data-display=retryWait]').innerText(),/秒后重试 · 4\/5/u)
 assert.match(await d.locator('.ni-w-ent[data-display=retrying]').innerText(),/重试 5\/5/u)
 const progress=d.getByRole('progressbar')
 assert.equal(await progress.getAttribute('aria-valuenow'),kind==='scene'?'398':'7')
 assert.equal(await d.locator('.ni-batch[data-display=retryWait]').evaluate(el=>getComputedStyle(el,'::after').animationName),'ni-breathe')
 await d.locator('.ni-w-bar i').evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished))})
 await capture(page,kind+'-retry')
 await d.locator('.ni-batches-toggle').click();assert.equal(await d.locator('.ni-lanes').count(),0)
 await d.locator('.ni-filters').getByRole('button',{name:'失败 1'}).click()
 await d.getByRole('button',{name:'重试',exact:true}).click()
 assert.equal((await businessCalls(page)).at(-1)?.op,'retry')
},{width:1280,height:800},'no-preference'))
test('713 仅获准的失败物品可手动保留原文摘录，列表与详情均保留重试和跳过',()=>mount({step:'import-item',phase:'select'},async page=>{
 const d=dialog(page),excerpt={name:'保留原文摘录',exact:true}
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!
  w.tasks=[{id:'e-0000000000000001',kind:'entity',candidateId:w.candidates.item![0].id,state:'failed',attempts:1,error:'模型拒绝生成该物品的内容'}]
 }))
 assert.equal(await d.getByRole('button',excerpt).count(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.tasks[0].canKeepExcerpt=true}))
 const row=d.locator('.ni-w-ent'),keep=row.getByRole('button',excerpt)
 assert.equal(await keep.count(),1)
 assert.equal(await keep.getAttribute('title'),'本机摘录，不重试此物品的资料生成。后续校验仍按已授权范围进行。')
 for(const name of ['重试','跳过'])assert.ok(await row.getByRole('button',{name,exact:true}).isEnabled())
 assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await row.getByRole('button',{name:'详情'}).click()
 const detail=page.locator('.ni-list-dialog')
 for(const name of ['重试','跳过'])assert.ok(await detail.getByRole('button',{name,exact:true}).isEnabled())
 assert.deepEqual(await businessCalls(page),[])
 await detail.getByRole('button',excerpt).click();await waitAction(page,'wizard-item-excerpt')
 assert.deepEqual((await businessCalls(page)).map(a=>[a.type,a.taskId]),[['wizard-item-excerpt','e-0000000000000001']])
},{width:320,height:570}))
test('713 运行中、暂停、成功和非物品任务不显示保留摘录',()=>mount({step:'import-item',phase:'running'},async page=>{
 const keep=dialog(page).getByRole('button',{name:'保留原文摘录',exact:true})
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!
  w.tasks=[{id:'e-0000000000000001',kind:'entity',candidateId:w.candidates.item![0].id,state:'failed',attempts:1,canKeepExcerpt:true}]
 }))
 assert.equal(await keep.count(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.phase='paused'}))
 assert.equal(await keep.count(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.phase='select';v.wizard!.tasks[0].state='done'}))
 assert.equal(await keep.count(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{const w=v.wizard!;w.step='import-char';w.tasks[0].state='failed';w.tasks[0].candidateId=w.candidates.character![0].id}))
 assert.equal(await keep.count(),0)
}))
test('v4 separate settings handle empty results and expose successful entries again on verify',()=>mount({step:'verify'},async page=>{
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.tasks=[
  {id:'g-thrill',kind:'settings',settingsKind:'thrill',state:'done',attempts:0,resultCount:0},
  {id:'g-tear',kind:'settings',settingsKind:'tear',state:'done',attempts:0,resultCount:1},
  {id:'g-style',kind:'settings',settingsKind:'style',state:'skipped',attempts:1},
 ]}))
 const d=dialog(page)
 assert.equal(await d.getByRole('button',{name:'预览 爽点'}).count(),0)
 await d.locator('.ni-result-settings').getByText('未发现').waitFor()
 await d.getByText('查看已导入的设定与条目（1）').click()
 await d.locator('.ni-task-list').getByRole('button',{name:'预览 泪点'}).click()
 await page.getByRole('heading',{name:'测试设定'}).waitFor()
 assert.equal((await businessCalls(page)).at(-1)?.candidateId,'g-tear')
}))
test('v4 completion summarizes written chapters, skipped tasks and missing output without in-flight badges',()=>mount({step:'done',phase:'completed',publication:true},async page=>{
 const d=dialog(page)
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!;w.stepState.done='running'
  v.summary={source:0,inferred:0,decisions:0,modified:0}
  v.chapters=[1,2,3].map(i=>({id:String(i),title:'章节 '+i,volume:i===3?'下卷':'上卷',start:i*5,end:i*5+5}))
  w.skipped=[{taskId:'e-x',label:'盐场'}];w.tasks=[
   {id:'e-x',kind:'entity',candidateId:w.candidates.scene![0].id,state:'skipped',attempts:1,error:'未能确认归属'},
   {id:'g-thrill',kind:'settings',settingsKind:'thrill',state:'done',attempts:1,resultCount:0}]
 }))
 assert.equal(await d.getByText('进行中',{exact:true}).count(),0)
 await d.getByText('2 卷 · 3 章').waitFor()
 await d.getByText('已跳过 1 项').waitFor()
 await d.getByText('未导入 1 项').waitFor()
 await d.getByText('查看明细').click()
 await d.getByText('盐场').waitFor();await d.getByText('未能确认归属').waitFor()
 await d.getByText('爽点',{exact:true}).waitFor()
 await capture(page,'completed')
}))
test('v4 completed without a receipt never reports a saved work',()=>mount({step:'done',phase:'completed'},async page=>{
 const d=dialog(page)
 await d.getByText('已结束，未保存作品').waitFor()
 assert.equal(await d.getByRole('button',{name:'打开作品'}).count(),0)
}))

for(const separate of ['仅有正文','独立大纲已选','独立大纲未选'] as const)test('v4 卷章随正文导入时大纲锁定勾选，不改写独立大纲选择：'+separate,()=>mount({step:'kinds'},async page=>{
 const options=dialog(page).locator('.ni-direct-options')
 const outline=options.getByRole('checkbox',{name:'大纲',exact:true})
 const body=options.getByRole('checkbox',{name:'正文',exact:true})
 await page.evaluate(separate=>window.wizardFixture.set(v=>{
  v.found.outline=separate==='仅有正文'?0:1
  v.selected=separate==='独立大纲已选'?['outline','body']:['body']
  v.infer=false
  v.chapters=[{id:'a',title:'第一章',volume:'卷一',start:0,end:100}]
 }),separate)
 await options.getByText('识别到 1 卷 1 章 · 随正文导入卷章结构').waitFor()
 assert.ok(await outline.isChecked())
 assert.ok(await outline.isDisabled())
 assert.equal(await outline.evaluate(el=>!!el.closest('.ni-muted')),false)
 const box=await outline.boundingBox();assert.ok(box)
 await page.mouse.click(box.x+box.width/2,box.y+box.height/2)
 assert.ok(await outline.isChecked())
 assert.deepEqual(await businessCalls(page),[])
 await body.click()
 await waitAction(page,'select');await idle(page)
 const actions=await businessCalls(page)
 const selected=separate==='独立大纲已选'
 assert.deepEqual(actions.map(a=>[a.type,a.selected]),[['select',selected?['outline']:[]]])
 // The fixture records the request; supply the next view from the controller.
 await page.evaluate(selected=>window.wizardFixture.set(v=>{v.selected=selected?['outline']:[]}),selected)
 await options.getByText(/随正文导入卷章结构/u).waitFor({state:'hidden'})
 if(separate!=='仅有正文'){
  assert.ok(await outline.isEnabled())
  assert.equal(await outline.isChecked(),selected)
 }else assert.equal(await outline.count(),0)
 await body.click()
 await waitAction(page,'select',2);await idle(page)
 assert.deepEqual((await businessCalls(page)).at(-1)?.selected,selected?['outline','body']:['body'])
 await page.evaluate(selected=>window.wizardFixture.set(v=>{v.selected=selected?['outline','body']:['body']}),selected)
 await options.getByText(/随正文导入卷章结构/u).waitFor()
 assert.ok(await outline.isChecked()&&await outline.isDisabled())
}))

test('v4 无真实卷章时保留独立大纲的原始勾选与取消操作',()=>mount({step:'kinds'},async page=>{
 const options=dialog(page).locator('.ni-direct-options')
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.found.outline=1
  v.selected=['body','outline']
  v.chapters=[{id:'a',title:'未分章正文',start:0,end:100}]
 }))
 const outline=options.getByRole('checkbox',{name:'大纲',exact:true})
 await outline.waitFor()
 assert.ok(await outline.isChecked())
 assert.ok(await outline.isEnabled())
 assert.equal(await options.getByText(/随正文导入卷章结构/u).count(),0)
 await outline.click();await waitAction(page,'select');await idle(page)
 assert.deepEqual((await businessCalls(page)).map(a=>[a.type,a.selected]),[['select',['body']]])
}))

test('v4 text without a reviewer, and opt-out with both models, cannot send via wizard-next',async()=>{
 for(const step of ['kinds','tree'])for(const missing of [true,false]){
  await mount({step},async page=>{
   const d=dialog(page)
   await page.evaluate(missing=>window.wizardFixture.set(v=>{
    if(missing)delete v.models.review
    v.infer=false
   }),missing)
   if(step==='kinds'){
    const master=d.getByRole('checkbox',{name:'根据正文补充设定与剧情'})
    assert.equal(await master.isChecked(),false);assert.equal(await master.isDisabled(),missing)
    assert.equal(await d.locator('.ni-target-card input:checked').count(),0)
    assert.ok(await d.locator('.ni-target-card input').evaluateAll(nodes=>nodes.every(node=>(node as HTMLInputElement).disabled)))
    await d.getByRole('button',{name:'识别卷章'}).click()
   }else{
    await d.getByRole('button',{name:'开始导入'}).click()
   }
   await waitAction(page,'wizard-next')
   assert.equal((await businessCalls(page)).at(-1)?.consent,false)
  })
 }
})
test('v4 file confirmation keeps unchecked rows, opens an original file and can return to source selection',()=>mount({step:'files'},async page=>{
 const d=dialog(page),box=d.getByRole('checkbox',{name:'纳入 正文.txt'})
 await box.uncheck()
 assert.equal(await d.getByRole('button',{name:'继续',exact:true}).isDisabled(),true)
 await box.check()
 await d.getByRole('button',{name:'预览 正文.txt'}).click()
 await page.locator('.ni-reader pre',{hasText:'隔离正文内容'}).waitFor()
 await page.keyboard.press('Escape')
 await d.getByRole('button',{name:'上一步'}).click()
 await d.getByRole('heading',{name:'选择来源'}).waitFor()
 await d.getByText('正文.txt').waitFor()
}))

// Approved import lists. Browser events exercise the real nested dialog scroll boundaries.
type LongKind='character'|'scene'|'item'|'world'
const large={width:1280,height:820}
async function longList(page:Page,kind:LongKind,mode:'select'|'tasks'|'results'|'tree'='select'){
 await page.evaluate(({kind,mode})=>window.wizardFixture.set(v=>{
  const w=v.wizard!,first=w.candidates[kind]![0]
  const rows=Array.from({length:153},(_,i)=>({...first,id:'c-'+String(i).padStart(16,'0'),name:'样本 '+(i+1),aliases:[],parentId:undefined}))
  if(mode==='tree'){
   w.structure=rows.map((r,i)=>({title:r.name,volume:'卷'+Math.floor(i/30)}))
   w.chapterSelection=rows.map((_,i)=>i)
   return
  }
  w.candidates[kind]=rows
  if(mode!=='select')w.tasks=rows.map((r,i)=>({id:'task-'+i,kind:'entity',candidateId:r.id,attempts:1,state:mode==='results'?'done':i<8?'running':i===8?'failed':'done',batchId:Math.floor(i/2)+1}))
 }),{kind,mode})
}
async function wheelList(page:Page,selector:string,minHeight:number){
 const d=dialog(page),list=d.locator(selector),row=list.locator('[data-info-row]').first()
 await row.hover();await page.getByRole('tooltip').waitFor()
 const fixed=()=>d.evaluate(root=>[root,document.scrollingElement!,...root.querySelectorAll('.ni-main,.ni-main>.ni-body,.ni-header,.ni-w-toolbar,.ni-filters,.ni-lanes,.ni-footer')].map(e=>[e.scrollTop,e.getBoundingClientRect().top]))
 const before=await fixed()
 const top=()=>list.evaluate(e=>e.scrollTop)
 await page.mouse.wheel(0,387)
 await page.waitForFunction(s=>document.querySelector(s)!.scrollTop>200,selector,{timeout:1600})
 assert.deepEqual(await fixed(),before)
 assert.ok(await page.getByRole('tooltip').isHidden())
 const bounds=await list.evaluate(e=>[e.clientHeight,e.scrollHeight])
 assert.ok(bounds[0]>=minHeight&&bounds[1]>bounds[0],String(bounds))
 await page.mouse.wheel(0,50000)
 const atEnd=()=>page.waitForFunction(s=>{const e=document.querySelector(s)!;return e.scrollHeight-e.clientHeight-e.scrollTop<=1},selector)
 await atEnd();await page.mouse.wheel(0,300);await page.waitForTimeout(120)
 assert.deepEqual(await fixed(),before)
 await page.mouse.wheel(0,-400)
 await page.waitForFunction(s=>{const e=document.querySelector(s)!;return e.scrollHeight-e.clientHeight-e.scrollTop>150},selector)
 await list.focus();await page.keyboard.press('Home')
 await page.waitForFunction(s=>document.querySelector(s)!.scrollTop===0,selector)
 await d.locator('.ni-w-search').hover();await page.mouse.wheel(0,300);await page.waitForTimeout(170)
 assert.equal(await top(),0);assert.deepEqual(await fixed(),before)
 await page.keyboard.press('PageDown');await page.waitForFunction(s=>document.querySelector(s)!.scrollTop>100,selector)
 await page.keyboard.press('End');await atEnd()
}
for(const [step,kind] of [['detect-char','character'],['detect-scene','scene'],['detect-item','item'],['detect-world','world'],['tree','character']] as const)
 test('LS01 isolated wheel and keyboard · '+step,()=>mount({step},async page=>{
  await longList(page,kind,step==='tree'?'tree':'select')
  const d=dialog(page),selector=step==='tree'||kind==='world'?'.ni-w-tree':'.ni-w-list'
  await d.locator(selector).getByText('样本 153',{exact:true}).waitFor({state:'attached'})
  await capture(page,step+'-long')
  await wheelList(page,selector,step==='tree'?560:600)
  if(step==='detect-char')assert.ok(await d.locator('.ni-w-node').first().evaluate(e=>e.getBoundingClientRect().height<=37))
 },large))

test('LS02 selection, dialogs, matching and scrolling',()=>mount({step:'detect-char'},async page=>{
 await longList(page,'character')
 const d=dialog(page),list=d.locator('.ni-w-list'),row=list.locator('.ni-w-node').nth(48)
 await row.scrollIntoViewIfNeeded()
 const top=()=>list.evaluate(e=>e.scrollTop),position=await top()
 assert.ok(position>0)
 await row.getByRole('checkbox').click();await idle(page)
 assert.equal((await calls(page)).at(-1)?.selected,false)
 await row.getByRole('button',{name:/点击修改类型/}).click()
 await chooseSelectField(page,row.getByRole('combobox'),'反派')
 await waitAction(page,'wizard-set-role')
 await idle(page)
 assert.equal(await top(),position)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.candidates.character![48].selected=false}))
 const all=d.getByRole('checkbox',{name:'全选',exact:true})
 assert(await all.evaluate(e=>(e as HTMLInputElement).indeterminate))
 for(const button of [row.getByRole('button',{name:'详情'}),d.getByRole('button',{name:'图片生成设置'})]){
  await button.click();await page.locator('.ni-list-dialog').waitFor()
  await page.keyboard.press('Escape');await page.locator('.ni-list-dialog').waitFor({state:'hidden'})
  await button.and(page.locator(':focus')).waitFor()
  assert.equal(await top(),position)
 }
 await d.getByRole('textbox').fill('样本 1')
 await page.waitForFunction(()=>document.querySelector('.ni-w-list')!.scrollTop===0)
 await all.click();await waitAction(page,'wizard-select-candidates',2)
 assert.equal(((await calls(page)).at(-1)?.ids as string[]).length,153)
},large))
for(const step of ['tree','detect-world'])test('LS03 folding matched branches · '+step,()=>mount({step},async page=>{
 const d=dialog(page),search=d.getByRole('textbox'),name=step==='tree'?'再':'梦俗'
 await search.fill(name)
 await d.getByRole('button',{name:'收起全部'}).click()
 assert.equal(await search.inputValue(),name)
 assert.equal(await d.locator('.ni-w-tree .ni-w-node').count(),1)
 await d.getByRole('button',{name:'展开全部'}).click()
 assert.ok(await d.locator('.ni-w-tree .ni-w-node').count()>=3)
}))
test('LS03 pending scene filter keeps selection scope',()=>mount({step:'detect-scene'},async page=>{
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!
  w.sceneIdentitySummary={version:1,ledgerHash:'a'.repeat(64),identityRevision:1,unresolvedCount:1,concreteCount:1,sourceScopedCount:0,ownershipDone:1,ownershipTotal:2}
  w.candidates.scene![1].sceneIdentityState='unresolved'
 }))
 const button=dialog(page).getByRole('button',{name:/待确认 1/})
 await button.click();assert.equal(await dialog(page).locator('.ni-w-node').count(),1)
 await button.click();assert.equal(await dialog(page).locator('.ni-w-node').count(),2)
 assert.equal((await businessCalls(page)).length,0)
}))

test('LS04 task list, batches, filters and phase changes',()=>mount({step:'import-char',phase:'running'},async page=>{
 const d=dialog(page),toggle=d.locator('.ni-batches-toggle')
 await longList(page,'character','tasks')
 await d.locator('.ni-batch').nth(3).waitFor()
 await capture(page,'active-list')
 assert.equal(await toggle.getAttribute('aria-expanded'),'true')
 const listStart=await d.locator('.ni-task-list').evaluate(e=>e.getBoundingClientRect().top-e.closest('.ni-main')!.getBoundingClientRect().top)
 assert.ok(listStart<=221,'task area starts at '+listStart)
 await wheelList(page,'.ni-task-list',475)
 // wheelList allows a one-pixel rounding gap. End can still be animating
 // on that frame, so measure progress updates only at the exact bottom.
 await page.waitForFunction(()=>{
  const list=document.querySelector('.ni-task-list')!
  return list.scrollTop===list.scrollHeight-list.clientHeight
 })
 const firstTask=d.locator('.ni-task-list .ni-w-ent').first()
 assert.equal(await firstTask.getAttribute('data-s'),'running')
 const top=()=>d.locator('.ni-task-list').evaluate(e=>e.scrollTop),scrolled=await top()
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.tasks[0].state='done'}))
 await firstTask.and(page.locator('[data-s="done"]')).waitFor({state:'attached'})
 assert.equal(await top(),scrolled)
 await d.locator('.ni-batch').nth(3).focus()
 assert.ok(await d.locator('.ni-lanes').evaluate(e=>e.scrollLeft>0))
 await toggle.click();await d.locator('.ni-filters').getByText('失败 1').click()
 assert.equal(await toggle.getAttribute('aria-expanded'),'false')
 assert.equal(await top(),0)
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.step='import-scene'}))
 await longList(page,'scene','tasks')
 assert.equal(await toggle.getAttribute('aria-expanded'),'true')
},large))
for(const [width,height] of [[680,490],[390,670],[320,520],[520,360],[500,400]])test(`LS04 paused operations and list at ${width} × ${height}`,()=>mount({step:'import-item',phase:'paused',error:'需要重新允许图片处理。'.repeat(18)},async page=>{
 await longList(page,'item','tasks')
 const d=dialog(page)
 await d.locator('.ni-batch').first().waitFor()
 const h=await d.locator('.ni-task-list').evaluate(e=>e.clientHeight)
 assert.ok(h>=36,'list height '+h)
 assert.equal(await d.getByText('需要重新允许图片处理。'.repeat(18),{exact:true}).count(),1)
 assert.ok(await d.getByRole('button',{name:'允许并继续导入'}).evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight))
 await d.locator('.ni-task-list').focus();await page.keyboard.press('End')
 await page.waitForFunction(()=>document.querySelector('.ni-task-list')!.scrollTop>1000)
},{width,height}))
test('LS04 single failures retain the error once and have no empty batch toggle',()=>mount({step:'import-char',phase:'running',failing:true},async page=>{
 const d=dialog(page)
 assert.equal(await d.locator('.ni-batches-toggle').count(),0)
 await d.locator('.ni-w-ent[data-s=failed]').getByRole('button',{name:'详情'}).click()
 const detail=page.locator('.ni-list-dialog')
 await detail.waitFor()
 assert.equal(await detail.getByText('模型服务返回服务器错误提示，请稍后重试',{exact:true}).count(),1)
 await detail.getByRole('button',{name:'重试'}).click()
 assert.equal((await businessCalls(page)).at(-1)?.op,'retry')
}))
test('LS03 narrow deep world branches fit the vertical list',()=>mount({step:'detect-world'},async page=>{
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  const w=v.wizard!,root=w.candidates.world![0]
  w.candidates.world=Array.from({length:8},(_,i)=>({...root,id:'layer-'+i,parentId:i?'layer-'+(i-1):undefined,name:'分层条目'+i+'号'.repeat(20)}))
 }))
 const tree=dialog(page).locator('.ni-w-tree')
 assert.equal(await tree.locator('.ni-w-node').count(),8)
 assert.ok(await tree.evaluate(e=>e.scrollWidth<=e.clientWidth))
 assert.ok(await tree.locator('.ni-row-name').last().evaluate(e=>e.clientWidth>=32))
},{width:320,height:520}))
test('LS04 settings import uses the same list boundary',()=>mount({step:'import-theme',phase:'running'},async page=>{
 await page.evaluate(()=>window.wizardFixture.set(v=>{v.wizard!.tasks=Array.from({length:80},(_,i)=>({id:'s-'+i,kind:'settings',settingsKind:'theme',state:'running',attempts:1}))}))
 await wheelList(page,'.ni-task-list',520)
},large))
test('LS05 review catalog takes available height and returns to checks',()=>mount({step:'verify'},async page=>{
 await longList(page,'item','results')
 const d=dialog(page)
 await d.getByText('查看已导入的设定与条目（153）').click()
 await wheelList(page,'.ni-task-list',575)
 await chooseSelectField(page,d.getByRole('combobox',{name:'筛选设定类型'}),'物品')
 await d.getByRole('textbox',{name:'搜索设定与条目'}).fill('样本 153')
 assert.equal(await d.locator('.ni-task-list .ni-w-node').count(),1)
 await d.getByRole('button',{name:'返回校验报告'}).click()
 await d.getByRole('button',{name:'保存作品'}).waitFor()
 assert.equal((await businessCalls(page)).filter(a=>a.type!=='wizard-read-artifact').length,0)
},large))

test('LS03 clear an empty chapter search without changing any selection',()=>mount({step:'tree'},async page=>{
 const d=dialog(page),search=d.getByRole('textbox')
 await search.fill('无此章节')
 await d.getByText('没有匹配的条目').waitFor({timeout:1200})
 await d.getByRole('button',{name:'清空搜索'}).click()
 assert.equal(await search.inputValue(),'')
 assert.ok(await search.evaluate(e=>e===document.activeElement))
 assert.equal(await d.locator('.ni-w-ch').count(),11)
 assert.equal((await businessCalls(page)).length,0)
}))
test('LS05 publication report scrolls independently and returns to the receipt',()=>mount({step:'done',phase:'completed',publication:true},async page=>{
 await page.evaluate(()=>window.wizardFixture.set(v=>{
  v.wizard!.skipped=Array.from({length:100},(_,i)=>({taskId:'s-'+i,label:'记录'+i}))
 }))
 const d=dialog(page)
 await d.getByText('查看明细').click()
 const list=d.locator('.ni-report-list')
 await list.hover();await page.mouse.wheel(0,350)
 await page.waitForFunction(()=>document.querySelector('.ni-report-list')!.scrollTop>100)
 assert.equal(await d.locator('.ni-completion').evaluate(e=>e.scrollTop),0)
 await d.getByText('收起明细').click()
 await d.getByText('作品已导入，可以在工作台继续编辑。').waitFor()
}))
