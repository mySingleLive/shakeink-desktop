import assert from 'node:assert/strict'
export async function checkParallel({page,click,away,snap,title,hover}){
 const cases=[['parallel','角色',12,0],['parallelScene','场景',403,240],['parallelItem','物品',12,0],['parallelWorld','世界观',10,0]]
 const total=async()=>Number(await page.locator('#batchProgress .total strong').innerText())
 const tabs=async()=>page.locator('.jobTools .tab').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.dataset.a.split(':')[1],Number(node.querySelector('span').textContent)])))
 const counts=async(size,skip)=>{
  const c=await tabs()
  assert.equal(c.all,size)
  assert.equal(c.skip,skip)
  assert.equal(c.ok+c.fail+c.skip,await total())
  assert.equal(Object.values(c).reduce((x,y)=>x+y,0),size*2)
  return c
 }
 await title('导入角色')
 for(const [mode,label,size,skip] of cases){
  if(!await page.locator('#batchBar').isVisible())await click('preset:parallel')
  await click('preset:'+mode);await title('导入'+label)
  assert.equal(await page.locator('#lanes .lane.preparing').count(),3)
  await click('checkpoint:1');await away()
  assert.equal(await page.locator('#lanes .lane.working').count(),3)
  const running=await counts(size,skip)
  assert.ok(running.active>=6)
  assert.ok(await page.locator('.liveList .working').count()>=3)
  if(size===12&&label==='角色')await snap('preview-parallel')
  await click('checkpoint:2')
  const failed=await counts(size,skip)
  assert.equal(failed.waiting,2)
  assert.equal(await page.locator('#lanes .waiting').count(),2)
  await away()
  if(label==='场景'){
   assert.equal(await page.locator('.liveList [data-state=waiting]').count(),2)
   await snap('preview-parallel-scene')
  }
  await click('filter:waiting')
  assert.equal(await page.locator('.liveList [data-state=waiting]').count(),2)
  await click('filter:all')
  await click('checkpoint:3');await away()
  const retry=await counts(size,skip)
  assert.equal(retry.resending,2)
  assert.ok(retry.ok>=failed.ok)
  assert.equal(await page.locator('#lanes .resending').count(),2)
  if(label==='物品')await snap('preview-parallel-item')
  if(label==='世界观'){
   await snap('preview-parallel-world')
   await click('fold:w9')
   assert.equal(await page.locator('.treeRow').count(),7)
   await click('fold:w9')
   await click('md:0')
   assert.equal(await page.locator('.modalbody .drawing svg').count(),1)
   await click('dismiss')
  }
  await click('pause')
  await click('tasks');assert.equal(await page.locator('#lanes').isVisible(),false)
  await click('tasks')
  await click('lane:0')
  assert.match(await page.locator('#focusedBatch').innerText(),/01/)
  await click('unfocus')
  await click('checkpoint:4')
  const final=await counts(size,skip)
  assert.equal(final.fail,1)
  assert.equal(final.ok,size-skip-1)
  await click('filter:fail')
  assert.equal(await page.locator('.failedRow').count(),1)
  if(label==='角色'){await away();await snap('preview-parallel-result')}
  await hover('.failedRow',/3 次/);await away()
  if(label==='物品'){
   await click('retry:all')
   assert.equal((await tabs()).resending,1)
   await page.locator('footer [data-a=next]').waitFor({timeout:5200})
   assert.equal((await tabs()).ok,size-skip)
  }else{
   await click('skip');await click('skipConfirm')
   await title(({角色:'识别场景',场景:'识别物品',世界观:'导入主题'})[label])
  }
  console.log('Parallel checkpoints passed:',label)
 }
 await click('preset:parallel');await click('preset:parallelScene');await click('checkpoint:1')
 await click('more')
 const list=page.locator('#listing')
 await list.evaluate(el=>el.scrollTop=112)
 const pos=await list.evaluate(el=>el.scrollTop)
 await page.locator('#lanes .waiting').first().waitFor({timeout:5500})
 assert.equal(await list.evaluate(el=>el.scrollTop),pos)
 assert.match(await page.locator('#pager').innerText(),/2 \/ 21/)
 await click('pause')
 const frozen=await tabs()
 await page.waitForTimeout(1150)
 assert.deepEqual(await tabs(),frozen)
 await click('pause')
 await page.locator('.lane.resending').first().waitFor({timeout:6000})
 await click('skip');await click('skipConfirm');await title('识别物品')
 await click('preset:parallel');await click('preset:parallelWorld')
 await click('checkpoint:2')
 await page.locator('#find').fill('白塔港')
 await page.locator('.lane.resending').first().waitFor({timeout:4500})
 assert.equal(await page.locator('#find').inputValue(),'白塔港')
 assert.equal(await page.locator('.treeRow').count(),3)
 await click('replay')
 await page.emulateMedia({reducedMotion:'reduce'})
 assert.ok(await page.locator('.jobPanel').evaluate(el=>el.getAnimations({subtree:true}).every(a=>a.constructor.name!=='CSSAnimation')))
 await page.emulateMedia({reducedMotion:'no-preference'})
 await click('preset:start')
}

// Let all four scripts run without using the checkpoint buttons. Playwright's clock
// advances each timeout separately. Verify that recovery never requeues good rows.
export async function checkAutoplay(browser){
 for(const [preset,count] of [['parallel',12],['parallelScene',403],['parallelItem',12],['parallelWorld',10]]){
  const test=await browser.newPage({offline:true,viewport:{width:1060,height:760}})
  const errors=[]
  test.on('pageerror',error=>errors.push(error.message))
  try{
   const base=Date.now()
   await test.clock.install({time:new Date(base)})
   await test.clock.pauseAt(new Date(base+1000))
   await test.goto(new URL('index.html#'+preset,import.meta.url).href)
   const state=()=>test.evaluate(()=>({
    processed:Number(document.querySelector('#batchProgress .total strong').textContent),
    working:document.querySelectorAll('.lane.working').length,
    waiting:document.querySelectorAll('.lane.waiting').length,
    retrying:document.querySelectorAll('.lane.resending').length,
    successful:[...document.querySelectorAll('[data-state=ok]')].map(el=>el.dataset.jobRow),
    failed:document.querySelectorAll('[data-state=fail]').length,
    retried:[...document.querySelectorAll('.liveList .jobState')].filter(el=>el.textContent==='重试成功').length
   }))
   await test.clock.runFor(2500)
   assert.equal((await state()).working,3)
   await test.clock.runFor(4300)
   const waiting=await state()
   assert.equal(waiting.waiting,2)
   await test.clock.runFor(4000)
   const retry=await state()
   assert.equal(retry.retrying,2)
   assert.ok(waiting.successful.every(id=>retry.successful.includes(id)))
   await test.clock.runFor(3000)
   assert.equal((await state()).retried,1)
   assert.equal((await state()).waiting,1)
   await test.clock.runFor(2500)
   assert.match(await test.locator('.lane.resending').innerText(),/重试 2\/3/)
   await test.clock.runFor(5700)
   assert.match(await test.locator('.lane.resending').innerText(),/重试 3\/3/)
   await test.clock.runFor(3500)
   const end=await state()
   assert.equal(end.processed,count)
   assert.equal(end.failed,1)
   assert.equal(end.retried,1)
   assert.equal(end.retrying,0)
   assert.deepEqual(errors,[])
  }finally{await test.close()}
 }
 console.log('All four concurrent imports played through three automatic retries without seeking.')
}
