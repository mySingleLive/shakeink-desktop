// R11 (docs/705): Node 24, built app, macOS. Run from the repository root:
// node scripts/verify-import-recognition.mjs /absolute/path/to/source.txt
// Real offline whole-body import. Only OS dialog answers are controlled. The
// app receives a read-only, same-name snapshot, never the original path.
// No model, browser server, screenshots, console capture, or source excerpts.
import {execFileSync} from 'node:child_process'
import {mkdir,mkdtemp,readFile,realpath,rm,stat,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,extname,join,resolve} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {require as requireTS} from 'tsx/cjs/api'

const report={pass:false,stepsMs:{},pageErrors:0,unresponsive:0}
let app,dir,stage='setup',original,bytes,before
function check(value){if(!value)throw Error('check failed')}
async function bounded(ms,work){
 let timer
 try{
  return await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('deadline')),ms)})])
 }finally{clearTimeout(timer)}
}
async function measure(name,work,ms=45000){
 stage=name
 const start=performance.now()
 try{return await bounded(ms,work)}
 finally{report.stepsMs[name]=Math.round(performance.now()-start)}
}

async function run(){
 check(process.argv[2]&&extname(process.argv[2]).toLowerCase()==='.txt')
 original=await realpath(process.argv[2])
 before=await stat(original)
 check(before.isFile()&&before.size>0)
 bytes=await readFile(original)
 dir=await realpath(await mkdtemp(join(tmpdir(),'shakeink-import-abandon-')))
 const data=join(dir,'data'),target=join(dir,'target'),sources=join(dir,'sources')
 const file=join(sources,basename(original))
 await mkdir(target)
 await mkdir(sources)
 await writeFile(file,bytes,{mode:0o400,flag:'wx'})
 // The existing helper requires a fresh, correctly prefixed directory in tmpdir.
 await measure('seed',async()=>{
  execFileSync(process.execPath,['--import','tsx','scripts/seed-import-abandon.ts',dir,'--ink'],{stdio:'pipe',timeout:90000})
 },95000)
 delete process.env.DEBUG
 delete process.env.PWDEBUG
 const {_electron}=await import('playwright-core')
 const env={...process.env,SHAKEINK_TEST_ROOT:data}
 for(const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_ENABLE_LOGGING','SHAKEINK_IMPORT_DEBUG'])delete env[key]
 let page
 await measure('launch',async()=>{
  app=await _electron.launch({args:[resolve('.')],env,timeout:90000})
  check(await app.evaluate(()=>process.env.SHAKEINK_TEST_ROOT)===data)
  page=await app.firstWindow({timeout:90000})
  page.setDefaultTimeout(30000)
  page.on('pageerror',()=>report.pageErrors++)
  page.on('crash',()=>report.unresponsive++)
  await app.evaluate(({BrowserWindow,dialog},{file,target})=>{
   const win=BrowserWindow.getAllWindows()[0]
   win.setSize(1240,820)
   win.focus()
   let step=0
   dialog.showOpenDialog=async(...args)=>{
    const flags=args.at(-1)?.properties??[]
    if(step===0&&flags.includes('openFile')){
     step++
     return {canceled:false,filePaths:[file]}
    }
    if(step===1&&flags.includes('openDirectory')&&!flags.includes('openFile')){
     step++
     return {canceled:false,filePaths:[target]}
    }
    return {canceled:true,filePaths:[]}
   }
  },{file,target})
 },185000)
 const button=name=>page.getByRole('button',{name,exact:true})
 const click=name=>button(name).click()
 const header=name=>page.locator('.ni-main .ni-header').getByText(name,{exact:true}).waitFor()
 // Read-only observations. All mutations below go through real menu/buttons.
 const current=()=>page.evaluate(async()=>{
  const v=(await window.desktop.novelImport({type:'current'})).view
  if(!v)return null
  const file=v.files.find(f=>f.included)
  return {
   phase:v.phase,step:v.wizard?.step,models:!!(v.models.text||v.models.review||v.models.image),
   units:file?.unitCount,unknown:file?.unknownCount,encoding:file?.encoding,characters:file?.characters,
   ready:v.sourceReady,body:v.selected.includes('body'),infer:v.infer,
   count:v.wizard?.chapterSelection?.length,chapters:v.chapters,id:v.publication?.novelId,
   stale:!!document.querySelector('.ni-main .ni-alert')?.textContent?.includes('导入正在处理')
  }
 })
 await measure('open',async()=>{
  const later=button('暂不配置'),account=page.getByRole('button',{name:'账号菜单'})
  await later.or(account).first().waitFor()
  if(await later.isVisible())await later.click()
  await account.waitFor()
  await app.evaluate(({Menu,BrowserWindow})=>{
   const item=Menu.getApplicationMenu().items.find(m=>m.label==='文件')?.submenu.items.find(m=>m.label==='导入作品')
   if(!item?.enabled)throw Error('menu unavailable')
   item.click(item,BrowserWindow.getAllWindows()[0])
  })
  await button('选择文件').waitFor()
  await page.evaluate(()=>{
   const pulse={ticks:0,maxGapMs:0,last:performance.now()}
   window.__r11Pulse=pulse
   pulse.timer=setInterval(()=>{
    const now=performance.now()
    pulse.maxGapMs=Math.max(pulse.maxGapMs,now-pulse.last)
    pulse.last=now
    pulse.ticks++
   },100)
  })
 })
 let raw
 await measure('read',async()=>{
  await click('选择文件')
  await page.getByText('可导入 1 个文件',{exact:true}).first().waitFor()
  await page.getByRole('textbox',{name:'作品名称',exact:true}).fill('隔离导入验证')
  await click('继续')
  await header('确认文件')
  const v=await current()
  report.bytes=bytes.length
  report.units=v.units
  report.unknown=v.unknown
  report.noModel=!v.models
  check(v.step==='files'&&!v.models&&v.units>0&&v.unknown===v.units&&v.encoding)
  raw=new TextDecoder(v.encoding,{fatal:true}).decode(bytes)
  report.characters=raw.length
  check(v.characters===raw.length)
 })
 await measure('chooseTarget',async()=>{
  await click('继续')
  await click('选择目录')
  await click('继续')
  await header('选择内容')
  await button('整篇设为正文').waitFor()
  const v=await current()
  check(v.step==='kinds'&&!v.ready&&!v.stale&&!v.models)
 })
 await measure('wholeBody',async()=>{
  await click('整篇设为正文')
  await click('设为正文')
  await button('识别卷章').waitFor()
  const v=await current()
  check(v.step==='kinds'&&v.ready&&v.body&&!v.unknown&&!v.infer&&!v.models&&!v.stale)
 })
 const spans=await measure('chapters',async()=>{
  await click('识别卷章')
  await button('开始导入').waitFor()
  const v=await current()
  check(v.step==='tree'&&!v.stale&&v.count>0&&v.count===v.chapters.length&&!v.infer)
  report.chapters=v.count
  return v.chapters
 })
 await measure('import',async()=>{
  await click('开始导入')
  await page.locator('.ni-main button:enabled').filter({hasText:/^保存作品$/u}).waitFor({timeout:120000})
  const v=await current()
  check(v.step==='verify'&&!v.models&&!v.infer&&!v.stale)
 },130000)
 const id=await measure('save',async()=>{
  await click('保存作品')
  for(;;){
   await sleep(200)
   const v=await current()
   check(v&&v.phase!=='failed'&&v.phase!=='paused'&&!v.models&&!v.stale)
   if(v.phase==='completed'){check(v.id);return v.id}
  }
 },150000)
 await measure('heartbeat',async()=>{
  const heartbeat=await page.evaluate(()=>{
   const pulse=window.__r11Pulse
   clearInterval(pulse.timer)
   return {ticks:pulse.ticks,maxGapMs:Math.round(Math.max(pulse.maxGapMs,performance.now()-pulse.last))}
  })
  report.heartbeat=heartbeat
  check(heartbeat.ticks>0&&heartbeat.maxGapMs<5000&&!report.unresponsive&&!report.pageErrors)
 })
 // Compare the original record exactly, including whitespace; paged reads may
 // stop before a surrogate boundary. The editor stores formatted paragraphs.
 const base='/api/novels/'+encodeURIComponent(id)
 const get=path=>page.evaluate(async path=>{
  const response=await fetch(path)
  if(!response.ok)throw Error('readback failed')
  return response.json()
 },base+path)
 await measure('record',async()=>{
  let offset=0
  report.recordPages=0
  while(offset<raw.length){
   const {record,page}=await get('/import-record?material=body-original&limit=32768&offset='+offset)
   check(record.sourceKinds.includes('body')&&record.targets.length===0&&!record.modified)
   check(page.offset===offset&&page.total===raw.length&&page.text.length>0&&raw.startsWith(page.text,offset))
   offset+=page.text.length
   report.recordPages++
  }
  report.originalRecordExact=offset===raw.length
  check(report.originalRecordExact)
 },120000)
 await measure('publishedText',async()=>{
  const {formatImportChapterProse}=requireTS('../desktop/core/novel-import-prose.ts',import.meta.url)
  const outline=await get('/outline')
  const chapters=outline.volumes.flatMap(volume=>volume.chapters)
  check(chapters.length===spans.length)
  let end=0,stored=0
  for(const [i,row] of chapters.entries()){
   const span=spans[i]
   check(span.start===end&&span.end>span.start&&span.end<=raw.length)
   const {chapter}=await get('/chapters/'+encodeURIComponent(row.id))
   const expected=formatImportChapterProse(raw.slice(span.start,span.end),span).text
   check(chapter.title===span.title&&chapter.content===expected)
   stored+=chapter.content.length
   end=span.end
  }
  report.storedCharacters=stored
  report.formattedChaptersExact=end===raw.length&&stored>0
  check(report.formattedChaptersExact&&!report.pageErrors)
 },120000)
}

try{
 await run()
 report.pass=true
}catch{
 // Never print a thrown value: Playwright errors can embed file paths and DOM.
 report.failedAt=stage
}finally{
 if(app){
  try{await bounded(30000,()=>app.close())}
  catch{report.pass=false;report.closeFailed=true;app.process()?.kill('SIGKILL')}
 }
 if(dir){
  try{await rm(dir,{recursive:true,force:true,maxRetries:3});report.cleaned=true}
  catch{report.cleaned=false;report.pass=false}
 }
 if(original&&bytes){
  try{
   const after=await stat(original)
   report.originalUnchanged=before.ino===after.ino&&before.mtimeMs===after.mtimeMs&&bytes.equals(await readFile(original))
  }catch{report.originalUnchanged=false}
  if(!report.originalUnchanged)report.pass=false
 }
}
console.log(JSON.stringify(report))
if(!report.pass)process.exitCode=1
