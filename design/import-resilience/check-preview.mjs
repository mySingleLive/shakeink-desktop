/* UI mock only, opens local index.html in an isolated, offline browser context. */
import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'
import {resolve,dirname} from 'node:path'
import assert from 'node:assert/strict'
import {checkParallel,checkAutoplay} from './check-parallel.mjs'
import {checkInteractions} from './check-interactions.mjs'
const here=dirname(fileURLToPath(import.meta.url))
const browser=await chromium.launch()
try{
 const page=await browser.newPage({viewport:{width:1360,height:930},offline:true})
 const errors=[],issues=[]
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 page.setDefaultTimeout(3000)
 const click=async act=>{
  if(act.startsWith('preset:')&&!(await page.locator('button[data-a="'+act+'"]:visible').count()))await click('failures')
  await page.locator((await page.locator('dialog[open]').count()?'dialog ':'')+'button[data-a="'+act+'"]:visible').first().click({timeout:2300})
 }
 const snap=name=>page.screenshot({path:resolve(here,name+'.png')})
 const show=async act=>page.evaluate(act=>window.act(act),act)
 const title=async t=>assert.equal(await page.locator('h1').innerText(),t)
 await page.goto(new URL('index.html',import.meta.url).href)
 const hover=async(selector,expected)=>{
  const row=page.locator(selector).first()
  await row.hover()
  await page.locator('#rowTip').waitFor({state:'visible'})
  assert.equal(await row.evaluate(el=>getComputedStyle(el).cursor),'pointer')
  assert.match(await page.locator('#rowTip').innerText(),expected)
  const rect=await page.locator('#rowTip').boundingBox()
  const viewport=page.viewportSize()
  assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width&&rect.y+rect.height<=viewport.height)
 }
 const away=async()=>{await page.mouse.move(2,2);await page.locator('#rowTip').waitFor({state:'hidden'})}
 await checkAutoplay(browser)
 await checkParallel({page,click,away,snap,title,hover})
 await checkInteractions({page,click,snap,away,title})
 await click('preset:failed')
 await title('导入场景')
 assert.equal(await page.locator('.failedRow').count(),3)
 await snap('preview-failures')
 await hover('.failedRow',/原文引用无法定位/);await page.keyboard.press('Escape')
 assert.equal(await page.locator('dialog[open]').count(),0)
 await click('skipOne:0');assert.equal(await page.locator('.failedRow').count(),2)
 await click('retry:1');await click('pause');await click('skip');await click('skipConfirm')
 await title('识别物品')
 await click('failures');assert.equal(await page.locator('.caseCard').count(),10)
 await snap('preview-cases');await click('preset:scene')
 await away();await snap('preview-scene-ink')
 await title('导入场景')
 await click('filter:flag');assert.equal(await page.locator('.grid.unresolved').count(),3)
 await click('detail:0');await click('unlink:0');assert.equal(await page.locator('.grid.unresolved').count(),2)
 await click('skip');await click('skipConfirm');await title('识别物品')
 await click('preset:blind');await click('reason');await click('skip');await click('skipConfirm')
 await title('识别物品');await show('go:26')
 assert.match(await page.locator('.checks').innerText(),/跳过 3 处无效关联/)
 await click('preset:blind');await click('recheck')
 assert.equal(await page.locator('.grid.unresolved').count(),3)
 await click('preset:retry');await click('pause');await click('pause');await click('skip');await click('skipConfirm');await title('识别场景')
 await click('preset:retry');await page.locator('.grid .retrySpin').first().waitFor({timeout:4000})
 await page.waitForFunction(()=>document.querySelectorAll('.grid .retryWait').length===1)
 await click('preset:all');await click('skip');await click('skipConfirm');await title('识别世界观')
 await click('preset:plot');await click('skip');await click('skipConfirm');await title('导入叙事线')
 await click('preset:verify');await snap('preview-verify-ink');await click('partial');await click('save');await page.waitForTimeout(960);await title('导入完成')
 await click('log');await click('dismiss')
 // Chapter and world trees share the same row controls.
 await click('preset:chapters')
 await hover('.chapter',/待导入/);await away()
 await click('fold:v0');assert.equal(await page.locator('.chapter').count(),0)
 await click('fold:v1');await page.locator('[data-c="volume:1"]').uncheck()
 await hover('.chapter',/未选择/);await away()
 await click('preset:world');await title('识别世界观')
 assert.equal(await page.locator('.treeRow').count(),10)
 await click('fold:w9');assert.equal(await page.locator('.treeRow').count(),7)
 await click('fold:w0');assert.equal(await page.locator('.treeRow').count(),1)
 await click('fold:w0');await click('fold:w9')
 await page.locator('[data-c="world:9"]').uncheck()
 assert.equal(await page.locator('[data-c="world:0"]').evaluate(e=>e.indeterminate),true)
 assert.equal(await page.locator('[data-c="world:2"]').isChecked(),false)
 await page.locator('[data-c="world:9"]').check()
 await page.locator('#find').fill('白塔港')
 assert.equal(await page.locator('.treeRow').count(),3)
 await page.locator('#find').fill('')
 await page.locator('#find').blur();await away();await snap('preview-tree')
 await hover('[data-tip="白塔港布局"]',/灯塔|北岸/);await snap('preview-hover');await away()
 await click('rosterNext');await title('导入世界观');await click('processed')
 await hover('[data-tip="白塔港布局"]',/已导入/);await away()
 await click('fold:w9');await click('fold:w9')
 await click('theme');await page.setViewportSize({width:1360,height:1080})
 for(const id of [1,2,0]){
  await click('md:'+id)
  assert.equal(await page.locator('.main .tabs').count(),0)
  assert.equal(await page.locator('.drawing svg').count(),1)
  if(id===1){await away();await snap('preview-world-paper')}
  await click('raw');assert.match(await page.locator('pre').innerText(),/mermaid/);await click('raw')
  await click('worldDirectory')
 }
 await page.locator('#find').fill('白塔港')
 await click('md:2');await click('worldDirectory')
 assert.equal(await page.locator('#find').inputValue(),'白塔港')
 assert.equal(await page.locator('.treeRow').count(),3)
 await click('preset:markdown');await click('directoryMenu')
 assert.equal(await page.locator('#toc button').count(),10)
 await hover('#toc [data-tip="潮汐与通航"]',/已导入/)
 await page.locator('#toc button[data-a="doc:1"]').click()
 assert.match(await page.locator('.document').innerText(),/雾海通航法则/)
 await title('世界观设定')
 await click('preset:worldFail');await hover('.failedRow',/归属/);await away()
 await click('skip');await click('skipConfirm');await title('导入主题')
 await click('preset:styleFail');await title('导入文风')
 await hover('.failedRow',/定位/);await away();await click('skip');await click('skipConfirm');await title('导入金手指')
 await click('preset:settings')
 for(const t of ['主题','文风','金手指','爽点','泪点']){
  await title('导入'+t);await hover('.grid[data-tip]',/已导入/);await away()
  if(t==='主题')await snap('preview-settings')
  await click('next')
 }
 await title('导入世界线')
 for(const n of [9,10,11,12,13,14]){
  await show('go:'+n)
  await hover('.grid[data-tip]',n%2?/待导入/:/准备中|导入中/);await away()
 }
 // Start at the unified entry and follow all 27 steps.
 await click('preset:start')
 for(const a of ['file','source:txt','next','next','next','applyKinds','skip','skipConfirm'])await click(a)
 await title('选择卷章')
 assert.equal(await page.locator('.chapter').count(),1)
 await click('preset:start')
 for(const a of ['file','source:txt','next','next','next','applyKinds','processed','next','next','processed','next','processed','next'])await click(a)
 await title('识别角色')
 await click('detect');await click('simulate');await title('识别角色')
 await click('rerun');await click('processed');await click('rosterNext');await click('processed');await click('next')
 await title('识别场景');await click('rosterNext');await click('processed')
 await page.locator('#find').fill('回声灯塔')
 assert.equal(await page.locator('.grid:not(.thead)').count(),1)
 await page.locator('#find').fill('')
 await click('more');await click('prev')
 await click('skip');await click('skipConfirm')
 for(const a of ['rosterNext','processed','next','rosterNext','processed','md','next',...Array(5).fill(['processed','next']).flat()])await click(a)
 await title('导入世界线')
 for(let n=22;n<=25;n++){await click('skip');await click('skipConfirm')}
 await title('校验与保存')
 await click('conflict');await click('patch');await click('resolve:修改')
 await click('auth');await click('nosave');await click('empty');await title('导入结束')
 // No content left: finish the flow without claiming publication.
 await click('preset:start')
 for(const a of ['file','source:txt','next','next','next','applyKinds','processed','next','skip','skipConfirm'])await click(a)
 await title('校验与保存')
 await click('save');await title('导入结束')
 await click('preset:scene');await page.setViewportSize({width:1100,height:720});await snap('preview-scene-paper')
 await click('theme');await page.setViewportSize({width:720,height:760});await away();await snap('preview-narrow')
 await page.setViewportSize({width:390,height:844})
 await click('preset:failed');await hover('.failedRow',/失败/);await away()
 await click('preset:worldFail');await hover('.failedRow',/归属/);await away()
 await click('preset:scene')
 for(const [width,height] of [[1360,930],[1024,720],[940,630],[768,680],[680,640],[390,844]]){
  await page.setViewportSize({width,height})
  await show('preset:scene')
  const variants=['preset:failed','preset:worldFail','preset:folders','next','preset:motion','preset:start','folderPick:empty','folderPick:unsupported','preset:parallel','checkpoint:2','preset:parallelScene','checkpoint:3','preset:parallelItem','checkpoint:4','preset:parallelWorld','checkpoint:4']
  for(let n=1;n<=27+variants.length;n++){
   await show(n<=27?'go:'+n:variants[n-28])
   const t=await page.evaluate(()=>{
    const issues=[]
    for(const s of ['.window','.head','footer','.scroll','.grid','.pager','.list','.notice','.tools','.checkrow','.treeRow','.summary','#review','#drop','.sourceToolbar','.sourceRow','.sourceEmpty','.sourceEmpty .actions','#batchBar','#lanes','.lane','.jobTools','.laneTitle']){
     for(const el of document.querySelectorAll(s))if(el.clientWidth+3<el.scrollWidth){issues.push(s+' '+el.clientWidth+'/'+el.scrollWidth);break}
    }
    const b=document.querySelector('footer').getBoundingClientRect()
    if(b.bottom>innerHeight||b.right>innerWidth)issues.push('footer')
    if(!document.querySelector('h1').innerText)issues.push('title')
    return issues
   })
   if(t.length)issues.push([width,n,t])
   if(width===390&&n===43)await snap('preview-parallel-narrow')
   if(width===1024&&n===39)await snap('preview-parallel-compact')
  }
 }
 console.log('27 steps + 2 failure variants + 6 source/animation views + 8 concurrency views × 6 sizes. Issues:',issues.length,JSON.stringify(issues.slice(0,16)),'Page errors:',errors.length)
 assert.equal(errors.length,0);assert.equal(issues.length,0)
}finally{await browser.close()}
