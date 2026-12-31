// Read only an offline UI study. Every story and revision is a fixture.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
const browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
const v9=process.argv.includes('--v9')
// Reuse the approved interactions without replacing the v8 screenshots.
const screenshotPath=url=>v9?undefined:fileURLToPath(url)
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:1250,height:902},reducedMotion:'reduce'})
 const url=new URL(v9?'v9/index.html':'index.html',import.meta.url).href
 const app=page.locator('#app')
 const click=s=>page.locator(s).first().click()
 const tap=op=>click('[data-do="'+op+'"]:visible')
 const scenario=name=>page.selectOption('#stage',name)
 const state=name=>page.locator('#app[data-state="'+name+'"]').waitFor()
 const screen=name=>app.screenshot({path:screenshotPath(new URL(name+'.png',import.meta.url))})
 const sheet=()=>page.locator('#sheet').innerText()
 const trigger=page.locator('button#ai')
 const rate=page.locator('#inspect .head .ai-rate')
 const checkHeader=async(target=page)=>{
  const head=target.locator('#inspect .head')
  const issues=await head.evaluate(el=>{
   const area=el.getBoundingClientRect()
   const nodes=el.querySelectorAll('h2,[data-do="close"],.rate-state,.ai-rate,.rate-desc,.rate-value,.rate-line,.rate-band,.rate-help')
   const visible=[...nodes].filter(node=>node.getClientRects().length)
   const errors=[]
   for(const node of visible){
    const r=node.getBoundingClientRect()
    if(r.left<area.left-1||r.top<area.top-1||r.bottom>area.bottom+1||r.right>area.right+1||node.scrollWidth>node.clientWidth+1)
     errors.push(node.className||node.tagName)
   }
   const labels=visible.filter(node=>node.matches('h2,[data-do="close"],.rate-state,.rate-value,.rate-band,.rate-desc'))
   for(const [i,a] of labels.entries())for(const b of labels.slice(i+1)){
    if(a.contains(b)||b.contains(a))continue
    const r=a.getBoundingClientRect(),s=b.getBoundingClientRect()
    if(Math.min(r.right,s.right)-Math.max(r.left,s.left)>1&&Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>1)
     errors.push((a.className||a.tagName)+' / '+(b.className||b.tagName))
   }
   return errors
  })
  assert.deepEqual(issues,[],'面板标题与检测指标不应重叠或超出头部范围')
 }
 const checkRateState=async(expected,target=page)=>{
  const head=target.locator('#inspect .head')
  const status=head.locator('.rate-state')
  assert.ok(await status.isVisible(),expected+' 应在检测标题旁显示')
  assert.equal((await status.innerText()).trim(),expected)
  assert.equal(await head.locator('.ai-rate:visible, .rate-value:visible').count(),0)
  assert.doesNotMatch(await head.innerText(),/[—%％]/,'没有结果时不显示横线或百分比占位')
  const [heading,tag]=await Promise.all([head.locator('h2').boundingBox(),status.boundingBox()])
  assert.ok(Math.abs(heading.y+heading.height/2-tag.y-tag.height/2)<6,expected+' 要和标题同行')
  await checkHeader(target)
 }
 const checkRate=async expected=>{
  assert.ok(await rate.isVisible(),'检测面板顶部应显示 AI 率')
  assert.equal(await page.locator('#inspect .head .rate-state:visible').count(),0)
  assert.match(await rate.innerText(),/AI\s*率/)
  const value=(await rate.locator('.rate-value').innerText()).trim()
  if(expected!==undefined)assert.equal(value,expected)
  else assert.match(value,/^\d{1,3}\.\d%$/)
  const pct=parseFloat(value)
  assert.equal(await rate.getAttribute('data-level'),pct>=80?'extreme':pct>=50?'high':pct>=20?'medium':'low')
  for(const node of ['.rate-value','.rate-desc','.rate-line','.rate-band','.rate-help'])assert.ok(await rate.locator(node).isVisible(),node+' 应可见')
  if(await app.getAttribute('data-state')==='findings')assert.ok(await page.locator('#inspect [data-do="start"]').isVisible(),'检测结果必须提供重新检测入口')
  await checkHeader()
 }
 const noRate=async()=>assert.equal(await page.locator('#inspect .ai-rate:visible, #inspect .rate-state:visible').count(),0)
 const fullRate=(100*57/365).toFixed(1)+'%'
 const selectionRate=(100*14/40).toFixed(1)+'%'
 // Count only manuscript characters. Source badges and issue numbers are UI, not text.
 const bareText=async nodes=>nodes.evaluateAll(list=>list.map(node=>{
  const copy=node.cloneNode(true)
  copy.querySelectorAll('.origin-label,.pin').forEach(label=>label.remove())
  return copy.textContent.replace(/\s/g,'')
 }).join(''))
 const checkOrigins=async(p=null)=>{
  const chapter=page.locator('#sheet')
  const scope=chapter.locator(p===null?'[data-p]':'[data-p="'+p+'"]')
  if(p!==null)assert.equal(await chapter.locator('[data-p]:not([data-p="'+p+'"]) .origin-label').count(),0,'选区以外不能添加来源标签')
  const chars=Array.from(await bareText(scope)).length
  const flagged=Array.from(await bareText(scope.locator('.annotation'))).length
  const human=Array.from(await bareText(scope.locator('.human'))).length
  assert.ok(chars>0)
  assert.equal(human+flagged,chars,'检测范围中的原文应被完整、互斥地标记')
  if(p===null&&flagged>0)assert.deepEqual([flagged,chars],[57,365])
  for(const [selector,label] of [['.human','人工'],['.annotation','疑似AI']]){
   const snippets=scope.locator(selector)
   const labels=await snippets.locator('.origin-label').allInnerTexts()
   assert.equal(labels.length,await snippets.count())
   for(const text of labels)assert.equal(text.replace(/\s/g,''),label)
  }
  const flaggedNodes=scope.locator('.annotation')
  assert.equal(await flaggedNodes.locator('.pin').count(),await flaggedNodes.count())
  assert.equal(await flaggedNodes.locator('.pin .origin-label,.origin-label .pin').count(),0)
  await checkRate((flagged*100/chars).toFixed(1)+'%')
 }
 const detail='dialog#issue-detail'
 const resultSelection=target=>target.evaluate(()=>({
  scroll:document.querySelector('#sheet').scrollTop,
  current:[...document.querySelectorAll('#sheet [data-hit].current')].map(el=>+el.dataset.hit),
  active:[...document.querySelectorAll('.issue.active')].map(el=>+el.dataset.card)
 }))
 const checkDetail=async(target,k,via,dismiss,capture)=>{
  const card=target.locator('.issue[data-card="'+k+'"]')
  const dialog=target.locator(detail)
  const checks=()=>target.locator('[data-check]').evaluateAll(nodes=>nodes.map(n=>n.checked))
  const initialChecks=await checks()
  const selection=await resultSelection(target)
  const marked=target.locator('#sheet [data-hit="'+k+'"]')
  const excerpt=await bareText(marked)
  const full=await bareText(marked.locator('xpath=ancestor::*[@data-p][1]'))
  assert.ok(excerpt.length>0&&full.includes(excerpt))
  if(via==='button')await card.locator('[data-do="detail"]').click()
  else if(via==='label')await marked.locator('.origin-label').click()
  else if(via==='text')await marked.click()
  else assert.fail('未知的详情入口 '+via)
  await dialog.waitFor()
  if(via==='button')assert.deepEqual(await resultSelection(target),selection,'打开详情不应切换当前项或滚动原文')
  assert.ok(await dialog.evaluate(el=>el.open&&el.matches(':modal')))
  const quote=await bareText(dialog.locator('.detail-quote'))
  assert.ok(quote.includes(excerpt)&&quote.includes(full),'详情应包含标记引文及所在段落的完整原文')
  const score=await dialog.locator('.detail-score').innerText()
  assert.match(score,/\d+(?:\.\d+)?\s*[%％]/)
  assert.match(await dialog.innerText(),/AI 指数/)
  assert.match(await dialog.innerText(),/模型.*概率/)
  assert.ok(parseFloat(score)>=0&&parseFloat(score)<=100)
  assert.ok((await dialog.locator('.detail-reason').innerText()).trim().length>0)
  const contents=await dialog.innerText()
  await dialog.locator('.detail-quote').click()
  assert.ok(await dialog.isVisible(),'点击原文时不应关闭详情')
  if(capture)await dialog.screenshot({path:screenshotPath(new URL(capture+'.png',import.meta.url)),scale:'device'})
  if(dismiss==='esc')await target.keyboard.press('Escape')
  else if(dismiss==='outside')await target.mouse.click(5,5)
  else await dialog.locator('[data-do="close-detail"]').click()
  await dialog.waitFor({state:'hidden'})
  assert.equal(await target.locator('#app').getAttribute('data-state'),'findings')
  assert.deepEqual(await checks(),initialChecks,'详情不应改变改写勾选')
  if(via==='button')assert.deepEqual(await resultSelection(target),selection,'关闭详情不应切换当前项或滚动原文')
  if(via==='text'||via==='label')assert.ok(await marked.evaluate(el=>el===document.activeElement||el.contains(document.activeElement)),'关闭后焦点应回到原文标记')
  return contents
 }
 const checkHuman=async(target,fragment,viaLabel,capture)=>{
  const paragraph=fragment.locator('xpath=ancestor::*[@data-p][1]')
  const expected=await bareText(fragment)
  const full=await bareText(paragraph)
  assert.ok(expected&&full.includes(expected))
  const dialog=target.locator(detail)
  await (viaLabel?fragment.locator('.origin-label'):fragment).click()
  await dialog.waitFor()
  assert.ok(await dialog.evaluate(el=>el.open&&el.matches(':modal')))
  assert.equal(await bareText(dialog.locator('.detail-quote')),full)
  assert.equal(await bareText(dialog.locator('.detail-quote mark')),expected)
  const score=await dialog.locator('.detail-score').innerText()
  assert.match(score,/\d+(?:\.\d+)?\s*[%％]/)
  assert.ok(parseFloat(score)>=0&&parseFloat(score)<=5,'人工片段显示的 AI 指数须在 0–5%')
  assert.ok((await dialog.locator('.detail-reason').innerText()).trim())
  if(capture)await dialog.screenshot({path:screenshotPath(new URL(capture+'.png',import.meta.url)),scale:'device'})
  if(viaLabel)await target.mouse.click(5,5)
  else await target.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert.ok(await fragment.evaluate(el=>el===document.activeElement||el.contains(document.activeElement)),'关闭后焦点应回到人工片段')
  return expected
 }
 const noDetail=async()=>assert.equal(await page.locator(detail+':visible').count(),0)
 const checkResultClicks=async(k,parts=['.num','strong','blockquote','.issue-hint p','空白'])=>{
  const card=page.locator('.issue[data-card="'+k+'"]')
  assert.equal(await page.locator('.issue [data-do="locate"]').count(),0,'检测列表不显示定位按钮')
  const snapshot=()=>page.evaluate(()=>({
   checked:[...document.querySelectorAll('[data-check]')].map(el=>[+el.dataset.check,el.checked]),
   all:document.querySelector('#all').checked,
   mixed:document.querySelector('#all').indeterminate
  }))
  const expected=await snapshot()
  const selection=await resultSelection(page)
  for(const part of parts){
   if(part==='空白')await card.click({position:{x:7,y:15}})
   else if(part==='条目 Enter')await card.press('Enter')
   else if(part==='条目 Space')await card.press('Space')
   else if(part==='Space')await card.locator('[data-check]').press('Space')
   else await card.locator(part).click()
   await noDetail()
   const toggle=part==='Space'||part==='[data-check]'
   if(toggle){
    expected.checked=expected.checked.map(([id,on])=>[id,id===k?!on:on])
    expected.all=expected.checked.every(([,on])=>on)
    expected.mixed=!expected.all&&expected.checked.some(([,on])=>on)
   }else{
    selection.current=selection.active=[k]
    assert.equal(await card.getAttribute('aria-current'),'true')
   }
   assert.deepEqual(await resultSelection(page),selection,part+' 应保持原文位置，只有点击卡片内容才切换当前项')
   assert.deepEqual(await snapshot(),expected,part+' 只有复选框操作才改变勾选并联动全选')
  }
 }
 const noMenu=async(target=page)=>{
  assert.equal(await target.locator('#ai[aria-haspopup],#ai-options,.menu,[role="menu"],[role="menuitem"],#stage option[value="menu"],[data-do="clean"]').count(),0,'AI 味开关不应含有弹出菜单或直接去除入口')
 }
 const checkPassiveTrigger=async expected=>{
  assert.equal((await trigger.innerText()).trim(),'AI 味')
  await trigger.hover()
  await page.waitForTimeout(320)
  await checkSwitch(page,expected)
  for(const key of ['ArrowUp','ArrowDown']){
   await trigger.press(key)
   await checkSwitch(page,expected)
   assert.ok(await trigger.evaluate(el=>el===document.activeElement))
  }
  await page.mouse.move(5,5)
 }
 const checkSwitch=async(target,expected)=>{
  await noMenu(target)
  assert.equal(await target.locator('#app').getAttribute('data-state'),expected)
  assert.equal(await target.locator('#ai').getAttribute('aria-pressed'),String(expected!=='closed'))
  assert.equal(await target.locator('#ai').getAttribute('aria-expanded'),String(expected!=='closed'))
  if(expected==='closed'){
   assert.equal(await target.locator('#inspect:visible,#sheet .annotation,#sheet .revision-pair,#sheet .human,#sheet .origin-label,#issue-detail:visible').count(),0,'关掉开关应隐藏面板、标注和详情')
  }else assert.ok(await target.locator('#inspect').isVisible())
 }
 const toggle=async(target,expected,key)=>{
  const ai=target.locator('#ai')
  assert.ok(await ai.isEnabled())
  if(key)await ai.press(key)
  else await ai.click()
  await checkSwitch(target,expected)
 }
 const localCheck=async()=>{
  await checkSwitch(page,'closed')
  await toggle(page,'setup')
  await checkRateState('AI 率待测')
  assert.equal(await page.locator('#inspect [data-do="price"],#inspect [data-do="write"]').count(),0)
  await tap('detect')
  await checkSwitch(page,'detecting')
  assert.match(await page.locator('#inspect').innerText(),/本机/)
  assert.ok(await trigger.isEnabled())
 }
 const reopen=async(expected,viaSwitch=false)=>{
  const before=await page.locator('#inspect .head').innerText()
  if(viaSwitch)await toggle(page,'closed')
  else await tap('close')
  await checkSwitch(page,'closed')
  await toggle(page,expected)
  assert.equal(await page.locator('#inspect .head').innerText(),before)
 }
 const revisions=page.locator('#sheet .revision-pair')
 const checkRevisions=async ids=>{
  const rows=await revisions.evaluateAll(pairs=>pairs.map(pair=>{
   const k=+pair.dataset.hit
   const card=document.querySelector('.issue[data-card="'+k+'"]')
   const before=pair.querySelector('.revision-before'),after=pair.querySelector('.revision-after.annotation.ins')
   const text=(node,sel)=>node.querySelector(sel).textContent.trim()
   return {k,p:+pair.dataset.p,pin:text(pair,'.pin'),stacked:before.getBoundingClientRect().bottom<=after.getBoundingClientRect().top+1,
    labels:[before,after].map(row=>text(row,'.revision-label')),body:[before,after].map(row=>text(row,'.revision-text')),
    sidebar:[text(card,'.old span'),text(card,'.new span')]}
  }))
  assert.deepEqual(rows.map(row=>row.k),ids,'仅预览勾选的正文改稿')
  assert.equal(await revisions.locator('.pin').count(),ids.length)
  const size=s=>Array.from(s.replace(/\s/g,'')).length
  let count=365
  for(const {k,p,pin,stacked,labels,body,sidebar} of rows){
   assert.deepEqual([p,pin,stacked,labels],[[4,8,14][k],String(k+1),true,['原文','改稿']])
   assert.deepEqual(body,sidebar,'上下对照与侧栏原文、改稿应逐字相同')
   count+=size(sidebar[1])-size(sidebar[0])
  }
  assert.equal(Number((await page.locator('.caption').textContent()).match(/(\d+) 字/)[1]),count,'预览字数只计入采用后的正文')
 }
 const refine=page.locator('#refine-dialog')
 const reviewRows=()=>page.locator('.issue[data-card]').evaluateAll(cards=>cards.map(card=>({
  original:card.querySelector('.old span').textContent,
  draft:card.querySelector('.new span').textContent,
  checked:card.querySelector('[data-check]').checked
 })))
 const openRefine=async k=>{
  await click('[data-card="'+k+'"] [data-do="refine"]')
  await refine.waitFor()
  assert.ok(await refine.locator('textarea').isEditable())
  assert.ok(await refine.evaluate(el=>{
   const box=el.getBoundingClientRect()
   return box.left>=0&&box.right<=innerWidth+1&&box.top>=0&&box.bottom<=innerHeight+1&&el.scrollWidth<=el.clientWidth+1
  }),'优化窗口应完整显示且没有横向溢出')
 }
 const waitRefineClosed=async()=>{
  await refine.waitFor({state:'hidden'})
  await checkSwitch(page,'compare')
 }
 const generateRevision=async k=>{
  const before=await reviewRows()
  await tap('refine-generate')
  await refine.locator('[data-do="refine-stop"]').waitFor()
  await waitRefineClosed()
  const after=await reviewRows()
  assert.notEqual(after[k].draft,before[k].draft)
  before[k].draft=after[k].draft
  assert.deepEqual(after,before,'优化只更新目标改稿，保留原文、其他条目与勾选')
  assert.ok(await page.locator('[data-card="'+k+'"] .version-count').isVisible())
  await checkRevisions(after.flatMap((row,i)=>row.checked?[i]:[]))
  return after
 }
 // Resolve rgb(), color-mix() and translucent theme colors with the browser's CSS parser.
 const markColors=async(target,preview=false)=>{
  const marks=await target.locator(preview?'.revision-before,.revision-after':'.chapter .annotation').evaluateAll(nodes=>{
   const ctx=document.createElement('canvas').getContext('2d')
   return nodes.map(node=>{
    ctx.clearRect(0,0,1,1)
    ctx.fillStyle=getComputedStyle(node).backgroundColor
    ctx.fillRect(0,0,1,1)
    return {current:node.classList.contains('current'),ins:node.classList.contains('ins'),rgba:[...ctx.getImageData(0,0,1,1).data]}
   })
  })
  assert.equal(marks.length,preview?6:3)
  for(const {ins,rgba:[r,g,b,a]} of marks){
   assert.ok(a>0,'标记背景不可透明')
   if(ins&&preview)assert.ok(g>r&&g>b,'预览改稿应保持绿色背景')
   else assert.ok(r>g&&r>b,'检测标记和对照原文应有红色背景')
  }
  if(!preview){
   const active=marks.filter(m=>m.current)
   assert.equal(active.length,1)
   for(const m of marks.filter(m=>!m.current))assert.notDeepEqual(m.rgba,active[0].rgba,'当前标记与其他标记应有深浅区别')
   for(const kind of ['.human','.annotation']){
    const contrasted=await target.locator('.chapter '+kind).evaluateAll(nodes=>{
     const ctx=document.createElement('canvas').getContext('2d')
     const bg=el=>{
      ctx.clearRect(0,0,1,1)
      ctx.fillStyle=getComputedStyle(el).backgroundColor
      ctx.fillRect(0,0,1,1)
      return [...ctx.getImageData(0,0,1,1).data]
     }
     return nodes.length>0&&nodes.every(node=>{
      const badge=bg(node.querySelector('.origin-label')),text=bg(node)
      if(node.matches('.human')&&!(text[3]>0&&text[2]>text[0]&&text[2]>text[1]))return false
      return badge[3]>0&&badge.some((v,i)=>v!==text[i])
     })
    })
    assert.ok(contrasted,kind+' 的标签应有独立底色')
   }
  }
 }
 const openStudy=async target=>{
  target.on('pageerror',e=>errors.push(e.message))
  target.on('request',req=>{if(req.url()!==url)errors.push(req.url())})
  target.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  await target.route(/^https?:/,r=>r.abort())
  target.setDefaultTimeout(4200)
  await target.goto(url)
 }
 await openStudy(page)
 await checkSwitch(page,'closed')
 await checkPassiveTrigger('closed')
 await localCheck()
 await state('findings')
 await checkRate(fullRate)
 await checkOrigins()
 await checkPassiveTrigger('findings')
 assert.ok(await page.locator('#inspect [data-do="deep"]').isVisible())
 await checkResultClicks(1)
 await checkResultClicks(0,['[data-check]','Space'])
 await checkResultClicks(0,['条目 Enter','strong','strong'])
 await checkResultClicks(1,['Space'])
 await checkResultClicks(1,['条目 Space','blockquote','blockquote'])
 await checkDetail(page,0,'button','close')
 const sidebarDetails=await checkDetail(page,1,'button','esc')
 assert.equal(await checkDetail(page,1,'button','outside'),sidebarDetails)
 assert.equal(await checkDetail(page,1,'text','esc'),sidebarDetails)
 assert.equal(await checkDetail(page,1,'label','outside'),sidebarDetails)
 const humanParts=page.locator('.chapter [data-p="8"] .human')
 assert.equal(await humanParts.count(),2)
 const firstHuman=await checkHuman(page,humanParts.first(),false)
 const lastHuman=await checkHuman(page,humanParts.last(),true)
 assert.notEqual(firstHuman,lastHuman,'同段前后的两段人工文字要单独定位')
 for(const [fragment,key] of [[humanParts.first(),'Enter'],[page.locator('[data-hit="1"]'),'Space']]){
  await fragment.press(key)
  await page.locator(detail).waitFor()
  assert.equal(await bareText(page.locator(detail+' .detail-quote mark')),await bareText(fragment))
  await page.keyboard.press('Escape')
  await page.locator(detail).waitFor({state:'hidden'})
  assert.ok(await fragment.evaluate(el=>el===document.activeElement))
 }
 const detailButton=page.locator('[data-card="1"] [data-do="detail"]')
 await detailButton.press('Enter')
 await page.locator(detail).waitFor()
 await page.keyboard.press('Escape')
 await page.locator(detail).waitFor({state:'hidden'})
 assert.ok(await detailButton.evaluate(el=>document.activeElement===el),'关闭详情后回到对应的详情按钮')
 await reopen('findings')
 assert.equal(await page.isChecked('[data-check="1"]'),false)
 await toggle(page,'closed')
 await toggle(page,'findings')
 assert.equal(await app.getAttribute('data-state'),'findings')
 assert.equal(await page.isChecked('[data-check="1"]'),false)
 await click('[data-tab="1"]')
 await localCheck()
 await state('none')
 await click('[data-tab="0"]')
 if(await app.getAttribute('data-state')==='closed')await toggle(page,'findings')
 await checkSwitch(page,'findings')
 assert.equal(await page.isChecked('[data-check="1"]'),false)
 await tap('start')
 await checkSwitch(page,'setup')
 await tap('close')
 await toggle(page,'findings')
 assert.equal(await page.isChecked('[data-check="1"]'),false)
 for(const key of ['Enter','Space']){
  await click('#restart')
  await toggle(page,'setup',key)
  await checkRateState('AI 率待测')
  await toggle(page,'closed',key)
  await scenario('findings')
  await toggle(page,'closed',key)
  await toggle(page,'findings',key)
  await checkRate(fullRate)
 }
 await click('#restart')
 await page.locator('#sheet').hover()
 for(const theme of ['paper','ink']){
  if(theme==='ink')await click('#night')
  const colors=new Set()
  for(const [preset,level,scope] of [['findings','low',null],['rate-medium','medium',8],['rate-high','high',14],['rate-extreme','extreme',4]]){
   await scenario(preset)
   await state('findings')
   await checkOrigins(scope)
   assert.equal(await rate.getAttribute('data-level'),level)
   colors.add(await rate.locator('.rate-value').evaluate(el=>getComputedStyle(el).color))
  }
  assert.equal(colors.size,4,theme+' 主题应有四档不同的 AI 率数值颜色')
 }
 await click('#night')
 assert.deepEqual(await page.evaluate(()=>[0,19.9,20,49.9,50,79.9,80,100].map(levelOf)),
  ['low','low','medium','medium','high','high','extreme','extreme'])
 await scenario('findings')
 await state('findings')
 await checkRate(fullRate)
 assert.match(await rate.locator('.rate-desc').innerText(),/57\s*\/\s*365\s*字/)
 await rate.locator('.rate-help').hover()
 assert.ok(await rate.locator('[role="tooltip"]').isVisible())
 await page.locator('#sheet').hover()
 assert.ok(await rate.locator('[role="tooltip"]').isHidden())
 await checkSwitch(page,'findings')
 await screen('results')
 await page.locator('#inspect .head').screenshot({path:screenshotPath(new URL('rate.png',import.meta.url))})
 assert.ok(await page.isChecked('#all'))
 await checkResultClicks(1,['strong'])
 assert.ok(await page.isChecked('#all'))
 await screen('selected')
 await scenario('findings')
 await click('#night')
 await click('#narrow')
 await checkRate(fullRate)
 await screen('rate-narrow')
 await click('#narrow')
 await scenario('compare')
 await noRate()
 await checkRevisions([0,1,2])
 await markColors(page,true)
 assert.match(await page.locator('.head').innerText(),/365 字 → 330 字/)
 await screen('comparison')
 await click('#narrow')
 await click('[data-card="1"] [data-do="locate"]')
 await noDetail()
 assert.equal(await page.locator('#sheet [data-hit].current').getAttribute('data-hit'),'1')
 assert.ok(await page.locator('[data-hit="1"]').evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('#sheet').getBoundingClientRect().bottom+1))
 await screen('narrow')
 await click('#narrow')
 await click('#night')
 await scenario('compare')
 await markColors(page,true)
 await screen('comparison-paper')
 for(const [k,row] of [[1,'before'],[0,'before'],[1,'after']]){
  await click('.revision-pair[data-hit="'+k+'"] .revision-'+row)
  await noDetail()
  const {current,active}=await resultSelection(page)
  assert.deepEqual([current,active],[[k],[k]],'正文上下两行应定位到对应的同一条建议')
  assert.ok(await page.isChecked('#all'))
 }
 await toggle(page,'closed')
 assert.match(await sheet(),/终于明白/)
 // Exercise one passage's history, then independently refine an unchecked passage.
 const beforeRefine=await sheet()
 await scenario('compare')
 const first=await reviewRows()
 await openRefine(1)
 await refine.locator('.refine-prompts button').first().click()
 assert.equal(await refine.locator('textarea').inputValue(),'更精炼')
 await page.keyboard.press('Escape')
 await waitRefineClosed()
 assert.deepEqual(await reviewRows(),first)
 await openRefine(1)
 await tap('refine-generate')
 await tap('refine-stop')
 await waitRefineClosed()
 assert.deepEqual(await reviewRows(),first)
 await openRefine(1)
 await refine.locator('textarea').fill('保留推门闩的动作，用短句写出迟疑。')
 await page.mouse.move(5,5)
 await page.screenshot({path:screenshotPath(new URL('refine.png',import.meta.url)),clip:await app.boundingBox()})
 const second=await generateRevision(1)
 await page.mouse.move(5,5)
 await screen('refined')
 await page.setViewportSize({width:390,height:760})
 assert.ok(await page.locator('#inspect .body,.issue[data-card="1"]').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)),'窄屏应完整显示版本切换操作')
 await page.setViewportSize({width:1250,height:902})
 await click('[data-check="0"]')
 await openRefine(0)
 const independent=await generateRevision(0)
 assert.equal(independent[0].checked,false)
 await openRefine(1)
 const third=await generateRevision(1)
 await toggle(page,'closed')
 assert.equal(await sheet(),beforeRefine,'采用前收起面板应只显示原稿')
 await toggle(page,'compare')
 await click('[data-tab="1"]')
 await click('[data-tab="0"]')
 await state('compare')
 assert.deepEqual(await reviewRows(),third,'重新打开和切换面板后仍保留逐条版本与勾选状态')
 for(const [direction,expected] of [['prev',second],['prev',first],['next',second],['next',third],['prev',second]]){
  await click('[data-card="1"] [data-do="version-'+direction+'"]')
  assert.deepEqual(await reviewRows(),[independent[0],expected[1],first[2]],'切换版本只影响这一处')
  await checkRevisions([1,2])
 }
 await tap('apply')
 await checkSwitch(page,'closed')
 assert.equal(await page.locator('#sheet [data-p="8"]').textContent(),second[1].draft)
 assert.equal(await page.locator('#sheet [data-p="4"]').textContent(),first[0].original)
 await tap('undo')
 assert.equal(await sheet(),beforeRefine)
 await scenario('blocked')
 assert.equal(await page.locator('.issue [data-do="refine"]').count(),0)
 await screen('conflict')
 assert.equal(await page.locator('[data-do="apply"]').isDisabled(),true)
 assert.match(await sheet(),/只有退潮时/)
 await click('#restart')
 const initial=await sheet()
 await toggle(page,'setup')
 await checkPassiveTrigger('setup')
 await checkRateState('AI 率待测')
 assert.ok(await page.locator('#inspect [data-do="detect"]').isVisible())
 await page.selectOption('#scope','8')
 assert.match(await page.locator('.body').innerText(),/门闩/)
 await tap('detect')
 await state('detecting')
 await checkRateState('AI 率计算中')
 await tap('stop')
 await state('setup')
 await checkRateState('AI 率待测')
 await tap('detect')
 await state('findings')
 await checkRate(selectionRate)
 await checkOrigins(8)
 assert.match(await rate.locator('.rate-desc').innerText(),/14\s*\/\s*40\s*字/)
 assert.equal(await page.locator('[data-card]').count(),1)
 await reopen('findings',true)
 await checkRate(selectionRate)
 await tap('close')
 await toggle(page,'findings')
 await checkRate(selectionRate)
 await tap('deep')
 await page.selectOption('#scope','all')
 await click('[value="deep"]')
 await tap('detect')
 await state('findings')
 await checkRate(fullRate)
 assert.equal(await page.locator('[data-card]').count(),3)
 await checkResultClicks(2)
 await checkDetail(page,2,'text','esc')
 assert.equal(await page.locator('.issue.active').getAttribute('data-card'),'2')
 const beforeAll=await resultSelection(page)
 await click('#all')
 assert.deepEqual(await resultSelection(page),beforeAll,'取消全选应保留当前项')
 await checkRate(fullRate)
 assert.equal(await page.locator('[data-do="price"]').isDisabled(),true)
 await click('#all')
 assert.deepEqual(await resultSelection(page),beforeAll,'全选应保留当前项')
 await checkResultClicks(1,['[data-check]'])
 const deepDetail=await checkDetail(page,1,'button','close')
 assert.equal(await checkDetail(page,1,'label','esc'),deepDetail)
 await checkRate(fullRate)
 await reopen('findings')
 assert.equal(await page.isChecked('[data-check="1"]'),false)
 assert.match(await page.locator('#inspect .head').innerText(),v9?/上下文精读/:/模型精读/)
 await tap('price')
 await state('price')
 await noRate()
 await tap('write')
 await state('writing')
 await noRate()
 await toggle(page,'closed')
 await toggle(page,'writing')
 await tap('stop')
 await state('findings')
 await checkRate(fullRate)
 await tap('price')
 await tap('write')
 await state('compare')
 assert.equal(await page.locator('[data-card]').count(),2)
 await checkRevisions([0,2])
 await tap('original')
 await checkRevisions([])
 assert.match(await sheet(),/终于明白/)
 await tap('preview')
 await checkRevisions([0,2])
 await click('[data-check="0"]')
 await checkRevisions([2])
 assert.match(await sheet(),/那不是风声/)
 assert.doesNotMatch(await sheet(),/细听，是桨声/)
 await tap('apply')
 await checkSwitch(page,'closed')
 assert.doesNotMatch(await sheet(),/终于明白/)
 assert.match(await sheet(),/那不是风声/)
 assert.match(await sheet(),/难以言喻/)
 await tap('undo')
 await checkRevisions([])
 assert.equal(await sheet(),initial)
 await localCheck()
 await state('findings')
 await scenario('compare')
 await tap('apply')
 await checkSwitch(page,'closed')
 assert.match(await page.locator('.caption').innerText(),/330 字/)
 await localCheck()
 await state('none')
 await checkOrigins()
 await checkRate('0.0%')
 await checkHuman(page,page.locator('.chapter [data-p="8"] .human'),false)
 await reopen('none',true)
 await checkOrigins()
 await scenario('short')
 await checkRateState('AI 率暂不可用')
 await reopen('short',true)
 assert.doesNotMatch(await app.innerText(),/生成改稿/)
 await tap('start')
 assert.equal(await page.inputValue('#scope'),'all')
 await scenario('none')
 await checkRate('0.0%')
 await reopen('none',true)
 assert.equal(await page.locator('[data-do="price"]').count(),0)
 await scenario('nomodel')
 await tap('report')
 await tap('price')
 await state('nomodel')
 await tap('settings')
 await state('settings')
 await scenario('blocked')
 await tap('price')
 await tap('write')
 await state('compare')
 assert.equal(await page.locator('[data-do="apply"]').isEnabled(),true)
 assert.match(await sheet(),/只有退潮时/)
 await click('#restart')
 await scenario('stale')
 assert.equal(await page.locator('[data-do="apply"]').count(),0)
 await toggle(page,'closed')
 await localCheck()
 await state('findings')
 await scenario('stale')
 await tap('start')
 await state('setup')
 await scenario('fail')
 await tap('report')
 await state('findings')
 await click('#restart')
 for(let panel=0;panel<7;panel++){
  await click('[data-tab="'+panel+'"]')
  await checkPassiveTrigger('closed')
  await localCheck()
  await page.locator('#app:is([data-state="findings"],[data-state="short"],[data-state="none"])').waitFor()
  const status=await app.getAttribute('data-state')
  await reopen(status)
  const retry=status==='findings'||await page.locator('#inspect [data-do="start"]').isVisible()
  await tap(retry?'start':'deep')
  await checkSwitch(page,'setup')
  await checkRateState('AI 率待测')
  if(!retry)await click('[value="local"]')
  assert.equal(await page.isChecked('[value="local"]'),true)
  if(panel===6){
   await tap('detect')
   await state('short')
   await checkRateState('AI 率暂不可用')
   await tap('deep')
   await checkRateState('AI 率待测')
   await tap('detect')
   await state('findings')
  }
  await scenario('findings')
  await checkRate()
  assert.ok(await page.locator('[data-hit]').count())
  if(panel!==0)assert.equal(await page.locator('#sheet .origin-label').count(),0)
  await checkResultClicks(0,['blockquote','blockquote','[data-check]','Space'])
  await checkDetail(page,0,'button','esc')
  const marked=Array.from(await bareText(page.locator('#sheet [data-hit]'))).length
  const chars=Number((await page.locator('.caption').innerText()).match(/(\d+) 字/)[1])
  await checkRate((marked*100/chars).toFixed(1)+'%')
  await scenario('compare')
  await state('compare')
  await noRate()
  assert.equal(await page.locator('.issue [data-do="refine"]').count(),await page.locator('.issue[data-card]').count())
  await openRefine(0)
  await page.keyboard.press('Escape')
  await waitRefineClosed()
  if(panel!==0)assert.equal(await revisions.count(),0,'资料卡沿用原有预览')
  if(panel===6){
   assert.doesNotMatch(await page.locator('#inspect').innerText(),/留到对账/)
   await screen('foreshadow')
   await openRefine(0)
   assert.doesNotMatch(await refine.innerText(),/留到对账/)
   const baseline=(await reviewRows())[0].draft
   await tap('refine-generate')
   await waitRefineClosed()
   const revised=(await reviewRows())[0].draft
   assert.notEqual(revised,baseline)
   assert.ok((await sheet()).includes(revised))
   await tap('apply')
   assert.ok((await sheet()).includes(revised))
   assert.match(await page.locator('header').innerText(),/未保存/)
   assert.match(await sheet(),/留到对账/)
   await tap('save')
   assert.match(await page.locator('header').innerText(),/已保存/)
   await tap('undo')
   assert.match(await page.locator('header').innerText(),/未保存/)
   assert.match(await sheet(),/殊不知/)
  }
 }
 for(const [width,height] of [[390,760],[800,740],[1040,740],[1250,902]]){
  await page.setViewportSize({width,height})
  await click('#restart')
  await checkPassiveTrigger('closed')
  for(const mode of ['findings','compare','blocked','short','setup']){
   await scenario(mode)
   await checkHeader()
   await checkSwitch(page,mode==='blocked'?'compare':mode)
   if(mode==='findings'){
    await checkRate(fullRate)
    await page.locator('[data-card="0"] [data-do="detail"]').click()
    const rect=await page.locator(detail).boundingBox()
    assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=height)
    assert.ok(await page.locator(detail).evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await page.mouse.click(4,4)
    await noDetail()
   }
   if(mode==='setup')await checkRateState('AI 率待测')
   if(mode==='short')await checkRateState('AI 率暂不可用')
   if(mode==='compare'){
    await checkRevisions([0,1,2])
    await openRefine(1)
    await page.keyboard.press('Escape')
    await waitRefineClosed()
   }
   if(mode==='findings'){
    const attached=await page.locator('.chapter .annotation').evaluateAll(list=>list.length===3&&list.every(el=>{
     const end=el.querySelector('.ending')
     return end.getClientRects().length===1&&end.offsetWidth>el.querySelector('.pin').offsetWidth
    }))
    assert.ok(attached,'正文编号与句尾应在同一行')
   }
   const overflow=await page.evaluate(()=>[...document.querySelectorAll('#app,main,#page,#sheet,.revision-pair,.revision-before,.revision-after,.revision-text,#inspect,.head,.ai-rate,.rate-state,.body,.foot,header')].filter(el=>el.scrollWidth>el.clientWidth+1||(['app','page','inspect'].includes(el.id)&&el.scrollHeight>el.clientHeight+1)).map(el=>el.id||el.className||el.tagName))
   assert.deepEqual(overflow,[],width+'/'+mode+': '+overflow.join(','))
   assert.equal(await app.evaluate(el=>el.scrollTop),0)
  }
 }
 // Use a separate high-DPI page so that the original review captures stay the same size.
 const setup=await browser.newPage({viewport:{width:1440,height:950},deviceScaleFactor:2,reducedMotion:'reduce'})
 await openStudy(setup)
 const switchLook=async name=>{
  await setup.mouse.move(5,5)
  const button=setup.locator('#ai')
  assert.equal(await button.locator('svg').count(),1)
  assert.equal(await button.locator('.switch-track').count(),0)
  await noMenu(setup)
  if(name){
   const rect=await button.boundingBox()
   const clip={x:rect.x-35,y:rect.y-9,width:rect.width+70,height:rect.height+18}
   await setup.screenshot({path:screenshotPath(new URL(name+'.png',import.meta.url)),clip,scale:'device'})
  }
  return button.evaluate(el=>{
   const style=getComputedStyle(el)
   return [style.backgroundColor,style.color,style.borderColor]
  })
 }
 for(const theme of ['paper','ink']){
  if(theme==='ink')await setup.click('#night')
  await checkSwitch(setup,'closed')
  const off=await switchLook(theme==='paper'?'switch-off':null)
  await toggle(setup,'setup')
  const on=await switchLook(theme==='paper'?'switch-on':null)
  assert.notEqual(off[0],on[0],theme+' 中按钮开启和关闭应有不同背景色')
  await toggle(setup,'closed')
 }
 await setup.click('#night')
 await toggle(setup,'setup')
 await checkRateState('AI 率待测',setup)
 const panel=setup.locator('#inspect')
 await panel.screenshot({path:screenshotPath(new URL('setup.png',import.meta.url)),scale:'css'})
 await panel.locator('.head').screenshot({path:screenshotPath(new URL('setup-head.png',import.meta.url)),scale:'device'})
 await setup.click('#night')
 await setup.click('#narrow')
 await checkRateState('AI 率待测',setup)
 await panel.screenshot({path:screenshotPath(new URL('setup-ink.png',import.meta.url)),scale:'css'})
 await setup.click('#night')
 await setup.click('#narrow')
 await setup.click('#inspect [data-do="detect"]')
 await setup.locator('#app[data-state="findings"]').waitFor()
 await checkSwitch(setup,'findings')
 await setup.mouse.move(5,5)
 await checkHeader(setup)
 assert.ok(await setup.locator('#inspect [data-do="deep"]').isVisible())
 assert.ok(await setup.locator('#inspect [data-do="start"]').isVisible())
 await setup.locator('#app').screenshot({path:screenshotPath(new URL('local-results.png',import.meta.url)),scale:'css'})
 await setup.close()
 // Closing the switch hides the view, leaving explicitly started jobs on their original clock.
 const marks=await browser.newPage({viewport:{width:1350,height:902},deviceScaleFactor:2,reducedMotion:'reduce'})
 const now=Date.UTC(2026,0,1)
 await marks.clock.install({time:now})
 await openStudy(marks)
 await marks.clock.pauseAt(now+60000)
 await toggle(marks,'setup')
 await marks.clock.runFor(1600)
 await checkSwitch(marks,'setup')
 await marks.click('[data-do="detect"]')
 await marks.clock.runFor(480)
 await checkSwitch(marks,'detecting')
 await toggle(marks,'closed')
 await toggle(marks,'detecting')
 await toggle(marks,'closed')
 await marks.click('[data-tab="1"]')
 await toggle(marks,'setup')
 await marks.click('[data-do="detect"]')
 await toggle(marks,'closed')
 await marks.click('[data-tab="0"]')
 await checkSwitch(marks,'closed')
 await marks.clock.runFor(420)
 await checkSwitch(marks,'closed')
 await toggle(marks,'findings')
 await marks.clock.runFor(480)
 assert.equal(await marks.locator('#app').getAttribute('data-state'),'findings','其他条目的结果不能覆盖正文检测')
 await toggle(marks,'closed')
 await marks.click('[data-tab="1"]')
 await toggle(marks,'none')
 await toggle(marks,'closed')
 await marks.click('[data-tab="0"]')
 await toggle(marks,'findings')
 await marks.click('[data-do="price"]')
 await marks.click('[data-do="write"]')
 await marks.clock.runFor(740)
 await toggle(marks,'closed')
 await toggle(marks,'writing')
 await toggle(marks,'closed')
 await marks.clock.runFor(750)
 await checkSwitch(marks,'closed')
 await toggle(marks,'compare')
 await marks.click('[data-do="report"]')
 await checkSwitch(marks,'findings')
 await marks.clock.resume()
 await marks.mouse.move(5,5)
 for(const name of ['marks','marks-ink']){
  if(name==='marks-ink')await marks.click('#night')
  await markColors(marks)
  await marks.locator('#sheet').evaluate(sheet=>{
   const top=sheet.querySelector('[data-p="4"]').getBoundingClientRect().top
   const bottom=sheet.querySelector('[data-p="8"]').getBoundingClientRect().bottom
   sheet.scrollTop+=(top+bottom)/2-sheet.getBoundingClientRect().top-sheet.clientHeight/2
  })
  const first=await marks.locator('#sheet [data-p="4"]').boundingBox()
  const last=await marks.locator('#sheet [data-p="8"]').boundingBox()
  const clip={x:first.x-12,y:first.y-8,width:first.width+24,height:last.y+last.height-first.y+16}
  const area=await marks.locator('#sheet').boundingBox()
  assert.ok(clip.y>=area.y&&clip.y+clip.height<=area.y+area.height,'两处正文标记需同时可见')
  await marks.screenshot({path:screenshotPath(new URL(name+'.png',import.meta.url)),clip})
 }
 await checkDetail(marks,1,'button','esc','detail-ink')
 await marks.click('#night')
 await checkDetail(marks,1,'button','close','detail')
 await checkHuman(marks,marks.locator('.chapter [data-p="8"] .human').last(),true,'detail-human')
 // Build each contact sheet from four actual high-DPI screenshots. This keeps
 // the exact card layout, without cloning tooltip IDs or width-dependent styles.
 for(const theme of ['paper','ink']){
  if(theme==='ink')await marks.click('#night')
  const samples=[]
  for(const preset of ['rate-low','rate-medium','rate-high','rate-extreme']){
   await marks.selectOption('#stage',preset)
   await marks.mouse.move(5,5)
   await checkHeader(marks)
   const png=await marks.locator('#inspect .ai-rate').screenshot({scale:'device'})
   samples.push('data:image/png;base64,'+png.toString('base64'))
  }
  await marks.evaluate(async sources=>{
   const panel=document.createElement('div')
   panel.id='levels'
   panel.style.cssText='position:fixed;left:0;top:0;z-index:10;background:var(--card);width:max-content;padding:18px;display:grid;grid-template-columns:auto auto;gap:18px 22px;pointer-events:none'
   for(const src of sources){
    const img=new Image()
    img.src=src
    await img.decode()
    img.style.width=img.naturalWidth/devicePixelRatio+'px'
    panel.append(img)
   }
   document.body.append(panel)
  },samples)
  await marks.locator('#levels').screenshot({path:screenshotPath(new URL('levels-'+theme+'.png',import.meta.url)),scale:'device'})
  await marks.locator('#levels').evaluate(el=>el.remove())
 }
 await marks.close()
 assert.deepEqual(errors,[])
 console.log('OK: offline UI study, 7 panels, 4 viewports, both themes, click/Enter/Space switch, no hover or arrow menu, explicit start and rescan, header layout, background detection and writing, immediate result reuse, stale refresh, red/blue markers and green previews, AI rate (four colors, pending, computing, stopped, unavailable, chapter and selection, zero), local/model detail parity, focus restoration, cancel, retry, jump, paired previews, per-item refinements and version history, selective apply, undo, manual save, conflict, no model and short text.')

} finally{await browser.close()}
