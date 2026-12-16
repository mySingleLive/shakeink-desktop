import assert from 'node:assert/strict'
import {test} from 'node:test'
import {chromium,type Browser} from 'playwright-core'
import {withSidebar} from '../helpers/sidebar-navigation-fixture'

let browser:Browser
test.before(async()=>{browser=await chromium.launch({headless:true,...(process.env.SHAKEINK_TEST_CHROMIUM?{executablePath:process.env.SHAKEINK_TEST_CHROMIUM}:{})})})
test.after(async()=>{await browser?.close()})

const themes=['paper','ink'] as const,platforms=['darwin','win32'] as const,widths=[200,260,420],fonts=[11,14,24]

for(const theme of themes)for(const platform of platforms)for(const width of widths)for(const uiFontSize of fonts)
test(`HA-03..HA-12/HA-14/HA-20 header alignment ${theme} ${platform} ${width} ${uiFontSize}`,()=>withSidebar(browser,{theme,width,platform,uiFontSize},async page=>{
 const m=await page.locator('.sidebar-navigation').evaluate(el=>{
  const win=el.getBoundingClientRect()
  const q=(s:string)=>el.querySelector(s) as HTMLElement
  const box=(s:string)=>{const r=q(s).getBoundingClientRect();return{left:r.left-win.left,top:r.top-win.top,width:r.width,height:r.height,center:r.left-win.left+r.width/2}}
  const cs=(s:string)=>getComputedStyle(q(s))
  const controls=q('.desktop-sidebar-controls')
  const spacer=controls.querySelector(':scope > span[aria-hidden="true"]') as HTMLElement|null
  const probe=document.createElement('div');probe.style.background='color-mix(in srgb, var(--foreground) 6%, transparent)';el.appendChild(probe)
  const probeBackground=getComputedStyle(probe).backgroundColor;probe.remove()
  const heading=el.querySelector('.nav-group-heading') as HTMLElement|null
  const row=[...el.querySelectorAll('.tree-row')].find(r=>parseFloat(getComputedStyle(r).paddingLeft)===6) as HTMLElement|undefined
  const labels=[...el.querySelectorAll('.nav-tab .nav-label')]
  return{
   controlsPaddingLeft:parseFloat(getComputedStyle(controls).paddingLeft),
   spacerWidth:spacer?spacer.getBoundingClientRect().width:0,
   backButtonLeft:(controls.querySelector('button') as HTMLElement).getBoundingClientRect().left-win.left,
   brand:box('.sidebar-brand'),brandMarginTop:parseFloat(cs('.sidebar-brand').marginTop),brandMarginBottom:parseFloat(cs('.sidebar-brand').marginBottom),
   logo:box('.brand-logo'),title:box('.brand-title'),
   createActionsMarginTop:parseFloat(cs('.create-actions').marginTop),createActionsPadding:cs('.create-actions').padding,
   create:box('.create-action'),createIcon:box('.create-action svg'),createStroke:parseFloat(cs('.create-action svg').strokeWidth),
   tabs:box('.nav-tabs'),tabPaddingLeft:parseFloat(cs('.nav-tab').paddingLeft),tabPaddingRight:parseFloat(cs('.nav-tab').paddingRight),
   tabsMargin:cs('.nav-tabs').margin,tabsRadius:cs('.nav-tabs').borderRadius,tabsBorder:cs('.nav-tabs').borderTopWidth,tabsShadow:cs('.nav-tabs').boxShadow,
   tabsBackground:cs('.nav-tabs').backgroundColor,probeBackground,
   treePaddingLeft:parseFloat(cs('.tree-scroll').paddingLeft),treeTop:box('.tree-scroll').top,
   headingLeft:heading?heading.getBoundingClientRect().left-win.left+parseFloat(getComputedStyle(heading).paddingLeft):null,
   rowLeft:row?row.getBoundingClientRect().left-win.left+parseFloat(getComputedStyle(row).paddingLeft):null,
   tabWidths:[...el.querySelectorAll('.nav-tab')].map(t=>t.getBoundingClientRect().width),
   tabsOverflow:q('.nav-tabs').scrollWidth-q('.nav-tabs').clientWidth,
   labelOverflows:labels.map(l=>l.scrollWidth-l.clientWidth),
   labelFlags:labels.map(l=>l.getAttribute('data-overflow')),
  }
 })
 // HA-14 窗控行：左内边距固定 16px（不随界面字号漂移），macOS 占位 68、后退按钮盒左缘 88
 assert.equal(m.controlsPaddingLeft,16,'controls padding-left')
 assert.equal(m.spacerWidth,platform==='darwin'?68:0,'darwin spacer')
 assert.equal(m.backButtonLeft,platform==='darwin'?88:16,'back button left')
 // HA-04/HA-05 品牌行
 assert.equal(m.brand.height,40);assert.equal(m.brandMarginTop,4);assert.equal(m.brandMarginBottom,0)
 assert.equal(m.logo.width,24);assert.equal(m.logo.height,24)
 assert(Math.abs(m.logo.left-12)<.05,`logo left ${m.logo.left}`);assert(Math.abs(m.logo.center-24)<.05,`logo centre ${m.logo.center}`);assert(Math.abs(m.title.left-46)<.05,`title left ${m.title.left}`)
 // HA-03/HA-06 新建对话
 assert.equal(m.create.height,32);assert.equal(m.createActionsMarginTop,8);assert.equal(m.createActionsPadding,'0px 6px')
 assert(Math.abs(m.createIcon.left-16)<.05,`icon left ${m.createIcon.left}`);assert.equal(m.createIcon.width,16);assert(Math.abs(m.createIcon.center-24)<.05);assert.equal(m.createStroke,2)
 // HA-07/HA-08 轨道
 assert(Math.abs(m.tabs.left-10)<.05,`tabs left ${m.tabs.left}`);assert.equal(m.tabs.height,34);assert.equal(m.tabsMargin,'20px 10px')
 assert.equal(m.tabsRadius,'8px');assert.equal(m.tabsBorder,'0px');assert.equal(m.tabsShadow,'none')
 assert.equal(m.tabPaddingLeft,2);assert.equal(m.tabPaddingRight,2)
 assert.equal(m.tabsBackground,m.probeBackground,'track background matches the 6% foreground mix')
 // HA-11 树区
 assert.equal(m.treePaddingLeft,10)
 assert(m.rowLeft!==null,'a depth-0 navigation row exists')
 if(m.headingLeft!==null)assert(Math.abs(m.headingLeft-16)<.05,`heading content left ${m.headingLeft}`)
 if(m.rowLeft!==null)assert(Math.abs(m.rowLeft-16)<.05,`depth-0 row content left ${m.rowLeft}`)
 // HA-12 头部总高：win32 固定 44px 行高；darwin 行高为 rem，随界面字号变化
 const expectedHeader=platform==='win32'?202:202-44+44*(uiFontSize/14)
 assert(Math.abs(m.treeTop-expectedHeader)<.1,`header height ${m.treeTop} vs ${expectedHeader}`)
 // HA-09 200px 胶囊宽度与不横滚
 if(width===200)for(const w of m.tabWidths)assert(Math.abs(w-33.2)<.1,`tab width ${w}`)
 assert(m.tabsOverflow<=1,`tabs overflow ${m.tabsOverflow}`)
 assert(m.labelOverflows.every(v=>v<=1),'tab labels do not clip');assert(m.labelFlags.every(v=>v!=='true'),'tab labels are not faded')
}))

test('HA-10 selected and hover states keep the approved colours',()=>withSidebar(browser,{theme:'ink'},async page=>{
 const selected=page.getByRole('tab',{name:'作品',exact:true}),unselected=page.getByRole('tab',{name:'角色',exact:true})
 assert.equal(await selected.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(42, 40, 38)')
 assert.equal(await selected.evaluate(el=>getComputedStyle(el).borderTopWidth),'1px')
 assert.equal(await selected.evaluate(el=>getComputedStyle(el).fontWeight),'600')
 await unselected.hover()
 assert.equal(await unselected.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)')
 assert.equal(await unselected.evaluate(el=>getComputedStyle(el).color),'rgb(236, 231, 225)')
}))

test('HA-13 the entry is 新建对话 and still requests a new conversation',()=>withSidebar(browser,{},async page=>{
 const button=page.getByRole('button',{name:'新建对话',exact:true})
 assert.equal(await button.count(),1);assert.equal(await page.getByRole('button',{name:'新对话',exact:true}).count(),0)
 await button.click()
 assert.equal(await page.evaluate(()=>(window as any).sidebarFixture.state().chat.newConversationRequested),true)
}))

test('HA-18 tab semantics and keyboard stay unchanged',()=>withSidebar(browser,{},async page=>{
 const tabs=page.getByRole('tablist',{name:'导航分类'}).getByRole('tab')
 assert.equal(await tabs.count(),5)
 const controls=await tabs.evaluateAll(els=>els.map(e=>e.getAttribute('aria-controls')))
 assert.equal(new Set(controls).size,1);assert.equal(await page.locator(`[id="${controls[0]}"]`).count(),1)
 assert.deepEqual(await tabs.evaluateAll(els=>els.map(e=>e.getAttribute('tabindex'))),['0','-1','-1','-1','-1'])
 const tab=(name:string)=>page.getByRole('tab',{name,exact:true})
 await tab('作品').press('ArrowLeft');assert.equal(await tab('对话').getAttribute('aria-selected'),'true')
 await tab('对话').press('ArrowRight');assert.equal(await tab('作品').getAttribute('aria-selected'),'true')
 await tab('作品').press('End');assert.equal(await tab('对话').getAttribute('aria-selected'),'true')
 await tab('对话').press('Home');assert.equal(await tab('作品').getAttribute('aria-selected'),'true')
 assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'作品')
 assert.deepEqual(await tabs.evaluateAll(els=>els.map(e=>e.getAttribute('aria-selected'))),['true','false','false','false','false'])
}))
