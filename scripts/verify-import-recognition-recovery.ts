// R12: node --import tsx scripts/verify-import-recognition-recovery.ts <unclassified.txt> [--ui]
// Real scan + controller, controlled in-memory model replies. No external service or publication.
import assert from 'node:assert/strict'
import {mkdir, mkdtemp, readFile, realpath, rm, stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {NovelImportController} from '../desktop/main/novel-import'
import type {ImportAction, ImportAiRequest, ImportAiResult, ImportView} from '../desktop/shared/novel-import'
import {allCuts, model, review} from '../tests/helpers/novel-import-wizard-fixture'

let stage='setup'
const deadline=async <T>(promise:Promise<T>,ms=15_000)=>{
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
    return await Promise.race([promise,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(Error('deadline')),ms)
    })])
  }finally{clearTimeout(timer)}
}
async function until(test:()=>boolean){
  const end=performance.now()+10_000
  while(!test()){
    if(performance.now()>end)throw Error('deadline')
    await sleep(15)
  }
}

/** Exercise the shipped React dialog with real controller events, without opening a server.
 * Use only the public view in the browser. Keep all original text in the controller. */
async function openDialog(controller:NovelImportController,initial:ImportView){
  const {build}=await import('esbuild')
  const {chromium}=await import('playwright-core')
  const bundle=await build({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
    import {NovelImportDialog} from './src/components/desktop/NovelImportDialog'
    import {useNovelImportStore} from './src/lib/desktop/novel-import'
    window.mountRecognition=view=>{
      const listeners=new Set()
      window.desktop={novelImport:window.dispatchImport,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)}}
      window.pushImport=view=>listeners.forEach(fn=>fn({type:'novel-import',view}))
      useNovelImportStore.setState({view,open:true,screen:'select'})
      createRoot(document.getElementById('app')).render(
        <QueryClientProvider client={new QueryClient()}><NovelImportDialog/></QueryClientProvider>
      )
    }`},bundle:true,write:false,logLevel:'silent',loader:{'.css':'empty'},tsconfig:'tsconfig.json'})
  const css=await readFile('design/assets/web-tokens.css','utf8')+'\n:root{--z-menu:3100}.desktop-dialog-surface{translate:-50% -50%}\n'+await readFile('src/components/desktop/novel-import.css','utf8')
  const browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'no-preference'})
    let errors=0
    page.setDefaultTimeout(6000)
    page.on('pageerror',()=>errors++)
    await page.route('**/*',route=>route.abort())
    await page.setContent('<html class="ink"><body><div id="app"></div></body></html>')
    await page.exposeFunction('dispatchImport',(action:ImportAction)=>{
      assert.ok(['current','classify','pause','resume'].includes(action.type))
      return controller.act(action)
    })
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    type Bridge=Window&{mountRecognition:(v:ImportView)=>void;pushImport:(v:ImportView)=>void}
    await page.evaluate(v=>(window as unknown as Bridge).mountRecognition(v),initial)
    return {
      push:(view:ImportView)=>{void page.evaluate(v=>(window as unknown as Bridge).pushImport(v),view).catch(()=>errors++)},
      click:(name:string)=>page.getByRole('button',{name,exact:true}).click(),
      visible:(text:string)=>page.getByText(text,{exact:true}).first().waitFor(),
      async noPrematureRetry(){
        assert.equal(await page.locator('.ni-main .ni-alert').count(),0)
        assert.equal(await page.getByRole('button',{name:'重试识别'}).count(),0)
      },
      async progress(done:number,total:number){
        const meter=page.getByRole('progressbar',{name:'处理文件片段'})
        await meter.waitFor()
        assert.equal(await meter.getAttribute('aria-valuenow'),String(done))
        assert.equal(await meter.getAttribute('aria-valuemax'),String(total))
        assert.equal(await page.getByText('导入正在处理，请先暂停').count(),0)
      },
      async moving(){
        const pageTurn=page.locator('.ni-rec-turn').last()
        await pageTurn.waitFor()
        const position=()=>pageTurn.evaluate(el=>getComputedStyle(el).transform)
        const before=await position()
        for(let i=0;i<8;i++){await sleep(100);if(await position()!==before)return}
        assert.fail('page turn did not advance')
      },
      check:()=>assert.equal(errors,0),
      close:()=>browser.close(),
    }
  }catch(error){await browser.close();throw error}
}

async function run(){
  process.env.SHAKEINK_IMPORT_DEBUG='0'
  const path=await realpath(process.argv[2]),original=await readFile(path)
  const base=await realpath(await mkdtemp(join(tmpdir(),'recognition-recovery-')))
  const root=join(base,'data'),target=join(base,'empty')
  let controller:NovelImportController|undefined
  let ui:Awaited<ReturnType<typeof openDialog>>|undefined
  const held=new Map<string,ReturnType<typeof Promise.withResolvers<void>>>()
  try{
    await mkdir(root);await mkdir(target)
    const info=await stat(target,{bigint:true})
    const accepted=new Set<string>(),cancelled=new Set<string>()
    const updates:NonNullable<ImportView['recognition']>[]=[]
    let classifyCalls=0,structureCalls=0,lateId='',pauseId='',repeated=false
    const ai=async(r:ImportAiRequest):Promise<ImportAiResult>=>{
      assert.equal(r.phase,'classify')
      if(r.intent==='structure'){structureCalls++;return allCuts(r)}
      const n=++classifyCalls
      if(n===1||n===2||n===4){
        if(n===2)pauseId=r.operationId
        if(n===4)lateId=r.operationId
        const gate=Promise.withResolvers<void>()
        held.set(r.operationId,gate)
        try{await gate.promise}finally{held.delete(r.operationId)}
      }
      // The fourth reply deliberately arrives after cancellation. It must earn no credit.
      if(n!==4)for(const unit of r.units){
        if(accepted.has(unit.id))repeated=true
        accepted.add(unit.id)
      }
      return {classifications:r.units.map(u=>({unitId:u.id,kind:'body'}))}
    }
    const c=controller=new NovelImportController({
      root,wizard:true,recognitionTimeoutMs:1800,recognitionStopMs:120,
      choose:async()=>[path],protectedDirectories:async()=>[],
      chooseTarget:async()=>({path:target,device:String(info.dev),inode:String(info.ino)}),
      models:async()=>({text:model,review}),
      ai,cancelAi:async id=>{
        cancelled.add(id)
        if(id!==lateId)held.get(id)?.reject(new DOMException('cancelled','AbortError'))
      },
      changed:view=>{if(view?.recognition)updates.push({...view.recognition});if(view)ui?.push(view)},
      publish:async()=>{throw Error('unexpected publication')},
    })
    const current=async()=> (await deadline(c.act({type:'current'}))).view!
    async function send(type:string,extra:Record<string,unknown>={}){
      const v=await current()
      return (await deadline(c.act({type,id:v.id,revision:v.revision,...extra}))).view!
    }
    async function authorize(type:'classify'|'resume'){
      const v=await current()
      assert.ok(v.recognitionModelKey)
      return (await deadline(c.act({type,id:v.id,revision:v.revision,modelKey:v.recognitionModelKey,
        consent:true,...(type==='classify'?{mode:'ai'}:{})}))).view!
    }
    const start=performance.now()
    await deadline(c.initialize())
    stage='scan'
    const source=(await deadline(c.act({type:'choose',mode:'files'}))).view!
    assert.equal(source.files.length,1)
    const file=source.files[0],initialTotal=file.unitCount
    assert.equal(file.format,'txt')
    assert.equal(file.bytes,original.length)
    assert.equal(file.unknownCount,initialTotal)
    assert.ok(initialTotal>0)
    await send('wizard-next');await send('choose-target')
    const initial=await send('wizard-next')
    assert.equal(initial.wizard?.step,'kinds')
    assert.equal(initial.sourceReady,false)
    const scanMs=Math.round(performance.now()-start)
    console.log(JSON.stringify({stage,characters:file.characters,total:initialTotal,scanMs}))
    if(process.argv.includes('--ui')){
      stage='mount-ui'
      ui=await openDialog(c,initial)
    }

    stage='first-batch'
    if(ui)await ui.click('允许识别')
    else await authorize('classify')
    await until(()=>held.size===1)
    const first=await current()
    assert.equal(first.phase,'recognizing')
    assert.equal(first.recognition?.state,'running')
    assert.equal(first.recognition.stage,'classify')
    assert.equal(first.recognition.done,0)
    // A verified catalogue is excluded after consent, before the first dispatch.
    const total=first.files[0].unknownCount
    assert.ok(total>0&&total<=initialTotal)
    assert.equal(first.recognition.total,total)
    await ui?.moving()
    await sleep(350)
    const waiting=await current()
    assert.equal(waiting.recognition?.done,0)
    assert.ok(waiting.recognition.elapsedMs>first.recognition.elapsedMs)
    assert.equal(waiting.recognition.lastProgressAt,first.recognition.lastProgressAt)
    assert.equal(classifyCalls,1)
    held.values().next().value!.resolve()

    stage='pause'
    await until(()=>!!pauseId)
    const firstDone=accepted.size
    assert.ok(firstDone>0&&firstDone<total)
    assert.equal((await current()).recognition?.done,firstDone)
    if(ui){await ui.progress(firstDone,total);await ui.click('暂停识别')}
    else await send('pause')
    await until(()=>!c.active)
    const paused=await current()
    assert.ok(cancelled.has(pauseId))
    assert.equal(paused.phase,'paused')
    assert.equal(paused.recognition?.state,'paused')
    assert.equal(paused.recognition.done,firstDone)
    await ui?.visible('识别已暂停')
    await sleep(120)
    assert.equal((await current()).recognition?.elapsedMs,paused.recognition.elapsedMs)
    console.log(JSON.stringify({stage,done:firstDone,elapsedMs:paused.recognition.elapsedMs}))

    stage='resume'
    if(ui)await ui.click('继续识别')
    else await authorize('resume')
    await until(()=>!!lateId)
    const secondDone=accepted.size,resumed=await current()
    assert.ok(secondDone>firstDone&&secondDone<total)
    assert.equal(resumed.recognition?.state,'running')
    assert.equal(resumed.recognition.done,secondDone)
    await ui?.progress(secondDone,total)
    assert.ok(resumed.recognition.elapsedMs>=paused.recognition.elapsedMs)

    stage='unconfirmed-stop'
    await until(()=>cancelled.has(lateId)&&updates.some(p=>p.state==='uncertain'))
    const blocked=await current()
    assert.equal(blocked.recognition?.state,'uncertain')
    assert.equal(blocked.recognition.done,secondDone)
    await ui?.visible('暂时无法确认请求是否已停止')
    await ui?.noPrematureRetry()
    await assert.rejects(deadline(c.act({type:'resume',id:blocked.id,revision:blocked.revision,
      modelKey:resumed.recognitionModelKey,consent:true})),e=>e instanceof Error&&e.message!=='deadline')
    assert.equal(classifyCalls,4)
    const late=held.get(lateId)
    assert.ok(late)
    late.resolve()
    stage='timeout'
    await until(()=>!c.active&&updates.some(p=>p.state==='timeout'))
    const timedOut=await current()
    assert.equal(timedOut.recognition?.state,'timeout')
    await ui?.visible('识别超时')
    assert.equal(timedOut.recognition.done,secondDone)
    assert.equal(timedOut.files[0].unknownCount,total-secondDone)
    assert.equal(cancelled.size,2)
    console.log(JSON.stringify({stage,done:secondDone,elapsedMs:timedOut.recognition.elapsedMs}))

    stage='retry'
    if(ui)await ui.click('重试识别')
    else await authorize('resume')
    await until(()=>classifyCalls>4)
    await until(()=>!c.active)
    const complete=await current()
    assert.equal(complete.wizard?.step,'kinds')
    assert.equal(complete.wizard.stepState.kinds,'waiting')
    assert.equal(complete.phase,'select')
    assert.equal(complete.sourceReady,true)
    assert.equal(complete.files[0].unknownCount,0)
    assert.ok(complete.selected.includes('body'))
    assert.ok(!complete.error&&!complete.wizard.stepError&&!complete.recognition)
    assert.equal(held.size,0)
    assert.equal(accepted.size,total)
    assert.equal(repeated,false)
    assert.ok(classifyCalls>4&&structureCalls>0&&complete.chapters.length>0)
    assert.ok(updates.some(p=>p.stage==='structure'&&p.state==='running'))
    const counts=updates.filter(p=>p.stage==='classify').map(p=>p.done)
    assert.ok(counts.every((n,i)=>n>=0&&n<=total&&(!i||n>=counts[i-1])))
    assert.ok(counts.includes(total))
    await ui?.visible('从文件导入')
    ui?.check()
    assert.ok(original.equals(await readFile(path)))
    console.log(JSON.stringify({stage:'complete',mode:'controlled-replies',react:!!ui,classifyCalls,structureCalls,
      classified:accepted.size,chapters:complete.chapters.length,updates:updates.length,active:c.active,
      elapsedMs:Math.round(performance.now()-start),sourceUnchanged:true}))
  }finally{
    for(const gate of held.values())gate.reject(new DOMException('cleanup','AbortError'))
    try{if(controller)await deadline(controller.close())}
    finally{try{await ui?.close()}finally{await rm(base,{recursive:true,force:true})}}
  }
}

// Keep any assertion diagnostics, paths, payloads and source text out of the terminal.
run().catch(error=>{
  const line=error instanceof Error?error.stack?.match(/verify-import-recognition-recovery\.ts:(\d+):/)?.[1]:undefined
  console.error(JSON.stringify({stage,failed:true,line:line?Number(line):undefined,deadline:error instanceof Error&&error.message==='deadline'}))
  process.exitCode=1
})
