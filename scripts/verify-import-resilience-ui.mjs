// macOS acceptance, synthetic content, compiled production renderer and IPC.
// Only the OS file picker is controlled. Supply a new evidence directory and/or --ink.
import {_electron} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {mkdtemp,mkdir,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
const dir=await realpath(await mkdtemp(join(tmpdir(),'shakeink-import-abandon-')))
const ink=process.argv.includes('--ink'),lists=process.argv.includes('--lists'),evidence=process.argv.slice(2).find(arg=>!arg.startsWith('--')),data=join(dir,'data'),output=join(dir,'作品目录')
const empty=join(dir,'空目录'),unsupported=join(dir,'插图'),mixed=join(dir,'合成样稿')
let app,page,stage='setup'
const shot=async name=>{
 if(evidence)await page.screenshot({scale:'css',animations:'disabled',path:join(evidence,name+'.png')})
 console.log('PASS',name)
}
async function checkScroll(selector,count){
 stage='LS06 '+selector
 const list=page.locator(selector)
 await list.waitFor()
 assert.equal(await list.locator('.ni-w-node:not(.ni-w-vol)').count(),count)
 const fixed=()=>page.evaluate(()=>[...document.querySelectorAll('.ni-main,.ni-main>.ni-body,.ni-header,.ni-w-toolbar,.ni-footer')].map(e=>[e.scrollTop,e.getBoundingClientRect().top]))
 const before=await fixed()
 await list.locator('.ni-w-node:not(.ni-w-vol)').first().hover()
 await page.getByRole('tooltip').waitFor()
 await page.mouse.wheel(0,387)
 await page.waitForFunction(s=>document.querySelector(s).scrollTop>200,selector)
 assert.deepEqual(await fixed(),before)
 const metrics=await list.evaluate(e=>({height:e.clientHeight,offset:e.scrollTop,top:e.getBoundingClientRect().top-e.closest('.ni-main').getBoundingClientRect().top}))
 console.log('PASS',stage,count,metrics)
 await page.mouse.wheel(0,50000)
 await page.waitForFunction(s=>{const e=document.querySelector(s);return e.scrollHeight-e.scrollTop-e.clientHeight<2},selector)
 await page.mouse.wheel(0,300);await page.waitForTimeout(160)
 assert.deepEqual(await fixed(),before)
 await list.focus();await page.keyboard.press('Home')
 await page.waitForFunction(s=>!document.querySelector(s).scrollTop,selector)
 await page.mouse.move(10,10)
}
try{
 if(evidence)await mkdir(evidence)
 for(const p of [output,empty,unsupported,mixed])await mkdir(p)
 for(const p of [unsupported,mixed])await writeFile(join(p,'略过.bin'),'--')
 const opening='第一卷 出发\n\n第一章 行前\n\n山路转过溪边，一座石桥露出来。桥头的小店刚刚开门，店主人把旧竹椅搬到檐下，倒了一碗茶。来客搁下肩上的行李，问起昨夜的雨和山下的渡口。茶还没有凉，远处的河面已经渐渐亮了起来。穿过桥洞的风推着一片落叶，向东边的浅滩飘去。\n\n'
 // Put a surrogate pair across the nominal page boundary. The reader must follow the returned offset.
 const passage='船夫从桥下撑出一条小船，长篙在水底轻轻一点，船就顺着水势拐进了芦苇荡。来客把几枚铜钱压在茶碗下，起身追到岸边。\n\n「去南岸吗？」他问。\n\n船夫回头看了看天色，朝他伸出一只手。「上来吧。等太阳照到山顶，咱们就能看见渡口了。」\n\n'
 const extra=lists?Array.from({length:78},(_,i)=>'\n第'+(i+3)+'章 航行\n\n'+passage).join(''):''
 const manuscript=opening+passage.repeat(160).slice(0,16383-opening.length)+'🌊\n\n第二章 远行\n\n雨停了，渡船正从对岸驶来。\n'+extra
 assert.equal(manuscript.indexOf('🌊'),16383)
 const appendix=lists?'# 角色\n\n'+Array.from({length:153},(_,i)=>'沈'+'春夏秋冬东南西北青紫白红'[Math.floor(i/13)]+'江湖海山林心舟云风天明月雪'[i%13]+'：常在河岸负责接送客人。').join('\n\n'):'# Café'
 await writeFile(join(mixed,'正文.txt'),manuscript)
 await writeFile(join(mixed,'附录.md'),appendix)
 execFileSync(process.execPath,['--import','tsx','scripts/seed-import-abandon.ts',dir,...(ink?['--ink']:[])],{stdio:'pipe'})
 const env={...process.env,SHAKEINK_TEST_ROOT:data};delete env.ELECTRON_RUN_AS_NODE
 app=await _electron.launch({args:[resolve('.')],env,timeout:90000})
 page=await app.firstWindow({timeout:90000});page.setDefaultTimeout(15000)
 assert.equal(await app.evaluate(()=>process.env.SHAKEINK_TEST_ROOT),data)
 await app.evaluate(({BrowserWindow,dialog},paths)=>{
  BrowserWindow.getAllWindows()[0].setSize(1240,820)
  dialog.showOpenDialog=async(...args)=>{
   const props=args.at(-1).properties
   if(!props.includes('openDirectory')||props.includes('openFile'))throw Error('wrong chooser')
   const path=paths.shift()
   return path?{canceled:false,filePaths:[path]}:{canceled:true,filePaths:[]}
  }
 },[empty,unsupported,mixed,output])
 stage='start'
 const button=name=>page.getByRole('button',{name,exact:true})
 const click=async name=>{stage=name;await button(name).click()}
 const see=async text=>{stage=text;await page.getByText(text,{exact:true}).first().waitFor()}
 await click('暂不配置')
 await page.getByRole('button',{name:'账号菜单'}).waitFor()
 stage='file.import'
 await app.evaluate(({Menu,BrowserWindow})=>{
  const item=Menu.getApplicationMenu().items.find(m=>m.label==='文件').submenu.items.find(m=>m.label==='导入作品')
  if(!item?.enabled)throw Error('missing import menu')
  item.click(item,BrowserWindow.getAllWindows()[0])
 })
 await see('选择或拖放文件或文件夹');await shot('entry')
 await click('选择文件夹');await see('这个文件夹是空的');await shot('empty')
 await click('更换文件夹');await see('没有可导入的文件');await shot('unsupported')
 await click('更换文件夹');await see('可导入 2 个文件');await shot('mixed')
 await click('移除 合成样稿/附录.md');await see('可导入 1 个文件')
 await click('撤销移除');await see('可导入 2 个文件')
 await click('继续');await see('确认文件')
 if(!lists){
 stage='FP06 short source and encoding'
 const include=page.getByRole('checkbox',{name:'纳入 合成样稿/正文.txt'})
 // Controlled checkboxes reflect the updated view only after the IPC round trip.
 await include.click();await see('可导入 1 个文件')
 assert.equal(await include.isChecked(),false)
 const short=button('预览文件 合成样稿/附录.md')
 await short.waitFor()
 assert.equal(await short.locator('.ni-sample-text').textContent(),appendix)
 assert.equal(await short.locator('.ni-sample-text').evaluate(el=>getComputedStyle(el).maskImage),'none')
 const appendixRow=page.locator('.ni-file').filter({hasText:'附录.md'})
 for(const encoding of ['gb18030','utf-8']){
  await appendixRow.getByRole('button',{name:'编码不对？'}).click()
  await appendixRow.getByRole('combobox').click()
  await page.getByRole('option',{name:encoding.toUpperCase(),exact:true}).click()
  const decoded=new TextDecoder(encoding).decode(Buffer.from(appendix))
  await short.locator('.ni-sample-text').filter({hasText:decoded}).waitFor()
  await short.click()
  await page.locator('.ni-reader pre').filter({hasText:decoded}).waitFor()
  await page.keyboard.press('Escape')
  await short.and(page.locator(':focus')).waitFor()
 }
 await include.click();await see('可导入 2 个文件')
 assert.ok(await include.isChecked())
 await click('移除 合成样稿/附录.md');await see('可导入 1 个文件')
 stage='FP06 long source and paging'
 const card=button('预览文件 合成样稿/正文.txt'),reader=page.getByRole('dialog',{name:'文件预览',exact:true})
 await card.hover()
 assert.ok(await card.evaluate((el,theme)=>!!el.closest('.'+theme),ink?'ink':'paper'))
 assert.equal(await card.evaluate(el=>getComputedStyle(el).cursor),'pointer')
 assert.match(await card.locator('.ni-sample-text').evaluate(el=>getComputedStyle(el).maskImage),/linear-gradient/)
 await shot('files')
 await card.click()
 const prose=reader.locator('pre')
 await prose.waitFor()
 const part=await prose.textContent()
 assert.equal(part,manuscript.slice(0,16383))
 assert.equal(await reader.evaluate(el=>getComputedStyle(el.parentElement.querySelector('[data-slot=dialog-overlay]')).backdropFilter),'blur(2px)')
 await shot('file-reader')
 await click('下一页');await prose.filter({hasText:'🌊'}).waitFor()
 assert.equal(part+await prose.textContent(),manuscript)
 await click('上一页');await prose.filter({hasText:'第一章'}).waitFor()
 assert.equal(await prose.textContent(),part)
 await click('关闭文件预览');await card.and(page.locator(':focus')).waitFor()
 const rowPreview=button('预览 合成样稿/正文.txt')
 await rowPreview.click();await prose.waitFor()
 assert.equal(await prose.textContent(),part)
 await click('返回列表');await rowPreview.and(page.locator(':focus')).waitFor()
 await see('确认文件')
 console.log('PASS FP06 short, encoding, fade, both entry points, UTF-16 boundary, focus')
 }
 await click('继续');await click('选择目录');await click('继续');await see('根据正文补充设定与剧情')
 await shot('kinds')
 await click('识别卷章')
 const search=page.getByRole('textbox',{name:'搜索章名'})
 await search.waitFor();await shot('tree')
 if(lists)await checkScroll('.ni-w-tree',80)
 await search.fill('行前')
 await page.getByRole('button',{name:/预览.*行前/}).first().click()
 await page.getByText(/一座石桥露出来/).first().waitFor()
 await shot('preview')
 await page.keyboard.press('Escape')
 assert.equal(await search.inputValue(),'行前')
 await search.fill('')
 await click('开始导入')
 if(lists){
  await checkScroll('.ni-w-list',153)
  await shot('roles')
  const details=page.locator('.ni-w-list').getByRole('button',{name:'详情'}).nth(71)
  await details.scrollIntoViewIfNeeded()
  const offset=()=>page.locator('.ni-w-list').evaluate(el=>el.scrollTop)
  const position=await offset()
  await details.click();await page.locator('.ni-list-dialog').waitFor()
  await page.keyboard.press('Escape');await details.and(page.locator(':focus')).waitFor()
  assert.equal(await offset(),position)
  await click('导入 153 个角色')
 }
 await button('保存作品').waitFor({timeout:lists?120000:15000})
 await shot('verify')
 if(lists){
  await page.getByText('查看已导入的设定与条目（153）').click()
  await checkScroll('.ni-task-list',153)
  await shot('catalog')
  await click('返回校验报告')
 }
 await click('保存作品')
 const deadline=Date.now()+120000
 let state
 do{
  await page.waitForTimeout(250)
  state=(await page.evaluate(()=>window.desktop.novelImport({type:'current'}))).view
 }while(Date.now()<deadline&&state&&state.phase!=='completed'&&state.phase!=='failed')
 assert.equal(state.phase,'completed');assert.equal(state.chapters.length,lists?80:2)
 assert.equal(state.files.filter(f=>f.included).length,lists?2:1)
 await shot('done')
}catch(error){
 console.error(stage,error.message.slice(0,200))
 if(page){if(evidence)await page.screenshot({scale:'css',path:join(evidence,'failure.png')});console.log((await page.locator('.ni-dialog').innerText({timeout:2500}).catch(()=>'' )).slice(-350))}
 process.exitCode=1
}finally{
 try{if(app)await app.close()}finally{await rm(dir,{recursive:true,force:true})}
}
