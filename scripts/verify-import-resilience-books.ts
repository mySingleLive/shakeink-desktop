// Opt-in desktop acceptance. All source bytes and model configuration remain outside the repository.
// Run via Node 24 --import tsx scripts/verify-import-resilience-books.ts [--ai-sample] <file> ...
// --ai-sample accepts one GB18030 TXT and copies at most 1800 characters into the isolated application's source.
import { _electron } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { Workspaces } from '../desktop/service/workspaces'
import { loadDatabaseSeed } from '../desktop/service/database/seed'
import { prisma } from '../src/lib/db'
import { readNovelImportRecord } from '../desktop/service/novel-import-publish'
import { storedChapterProse } from '../tests/helpers/import-stored-prose'
import type { ImportView, ImportSession } from '../desktop/shared/novel-import'

const ai=process.argv[2]==='--ai-sample'
const paths=process.argv.slice(ai?3:2)
const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
const requireCheck=(passed:unknown)=>{if(!passed)throw new Error('check failed')}
let stage='init',book=0
async function run(){
 requireCheck(paths.length>0&&(!ai||paths.length===1))
 const dir=await realpath(await mkdtemp(join(tmpdir(),'shakeink-import-abandon-')))
 const root=join(dir,'data'),statePath=join(root,'state.json')
 let app:Awaited<ReturnType<typeof _electron.launch>>|undefined
 const saved:{target:string;hashes:string[];titles:string[];index:number}[]=[]
 try{
  stage='seed'
  execFileSync(process.execPath,['--import','tsx','scripts/seed-import-abandon.ts',dir],{stdio:'pipe'})
  if(ai){
   const isolated=JSON.parse(await readFile(statePath,'utf8'))
   const current=JSON.parse(await readFile(join(homedir(),'.shakeink','state.json'),'utf8')).value
   const model=current.models.find((m:{id:string})=>m.id===current.settings.agent.textModelId)
   requireCheck(model?.enabled&&model.kind==='TEXT'&&model.encryptedKey)
   isolated.value.models=[model]
   Object.assign(isolated.value.settings.agent,{textModelId:model.id,reviewModelId:model.id,imageModelId:null})
   await writeFile(statePath,JSON.stringify(isolated),{mode:0o600})
  }
  const env:Record<string,string>={}
  for(const [key,value] of Object.entries(process.env))if(value!==undefined&&key!=='ELECTRON_RUN_AS_NODE')env[key]=value
  env.SHAKEINK_TEST_ROOT=root
  env.SHAKEINK_IMPORT_DEBUG='0'
  stage='launch'
  // Playwright appends Chromium's mock keychain flag. The opt-in live run needs
  // the regular desktop OS keychain and the application's own model repository.
  const args=[resolve('.')]
  if(ai&&process.platform==='darwin'){
   const prelude=join(dir,'native-keychain.cjs')
   await writeFile(prelude,"const {app}=require('electron');app.commandLine.removeSwitch('use-mock-keychain');app.commandLine.removeSwitch('password-store')",{flag:'wx'})
   args.unshift('--require',prelude)
  }
  app=await _electron.launch({args,env,timeout:90000})
  const page=await app.firstWindow({timeout:90000})
  requireCheck(await app.evaluate(()=>process.env.SHAKEINK_TEST_ROOT)===root)
  const send=async(type:string,extra:Record<string,unknown>={})=>page.evaluate(async({type,extra})=>{
   const bridge=window.desktop
   if(!bridge)throw Error('desktop bridge unavailable')
   const state=['choose','current'].includes(type)?null:(await bridge.novelImport({type:'current'})).view
   return bridge.novelImport({type,...(state?{id:state.id,revision:state.revision}:{}),...extra} as Parameters<typeof bridge.novelImport>[0])
  },{type,extra})
  const until=async(check:(v:ImportView)=>boolean)=>{
   const end=Date.now()+300000
   while(Date.now()<end){
    const v=(await send('current')).view
    if(v&&check(v))return v
    if(v?.phase==='failed')throw Error(v.error??'failure')
    await wait(150)
   }
   throw Error('timeout')
  }
  stage='ready'
  for(let i=0;;i++){
   try{await send('current');break}catch(e){if(i>=240)throw e;await wait(250)}
  }
  for(const path of paths){
   book++;let source=await realpath(path)
   if(ai){
    stage='excerpt'
    const text=new TextDecoder('gb18030',{fatal:true}).decode(await readFile(source))
    const chapter=text.search(/^第[一1]章/mu)
    requireCheck(chapter>=0)
    const sample=text.slice(chapter,chapter+1800).replace(/[^\n]+$/u,'')
    requireCheck(sample.length>300&&sample.length<=1800)
    source=join(dir,'正文.txt');await writeFile(source,sample,{flag:'wx',mode:0o600})
   }
   const target=join(dir,'work-'+book);await mkdir(target)
   await app.evaluate(({dialog},{source,target})=>{
    dialog.showOpenDialog=async(first:Electron.BaseWindow|Electron.OpenDialogOptions,second?:Electron.OpenDialogOptions)=>{
     const options=second??first
     if(!('properties' in options)||!options.properties)throw Error('unexpected chooser')
     const path=options.properties.includes('openFile')?source:options.properties.includes('openDirectory')?target:undefined
     if(!path)throw Error('unexpected chooser')
     return {canceled:false,filePaths:[path]}
    }
   },{source,target})
   if(ai){
    stage='keychain'
    if(process.platform==='darwin')requireCheck(!await app.evaluate(({app})=>app.commandLine.hasSwitch('use-mock-keychain')))
   }
   stage='read'
   const read=(await send('choose',{mode:'files'})).view!
   requireCheck(read.files.length===1&&read.files[0].included&&!read.files[0].error&&read.sourceReady)
   requireCheck(ai?read.models.text&&read.files[0].characters<=1800:!read.models.text)
   stage='choose'
   await send('wizard-next');await send('set-title',{title:'隔离导入 '+book});await send('choose-target');await send('wizard-next')
   await send('select',{selected:['body'],targets:ai?['character']:[],infer:ai})
   stage='structure'
   await send('wizard-next',{consent:ai})
   const tree=await until(v=>v.wizard?.step==='tree')
   const count=tree.wizard!.structure!.length
   if(read.files[0].format==='txt'&&!ai)requireCheck(count===213)
   if(read.files[0].format==='epub')requireCheck(count>1)
   stage='preview'
   for(const index of new Set([0,Math.floor(count/2),count-1])){
    const preview=(await send('wizard-read-chapter',{index})).preview
    requireCheck(preview&&preview.total>0&&preview.text.length>0)
   }
   console.log(JSON.stringify({book,ai,stage,chapters:count,characters:read.files[0].characters}))
   stage='materialize'
   await send('wizard-next',{consent:ai})
   if(ai){
    stage='roster'
    const roster=await until(v=>v.wizard?.step==='detect-char'&&v.wizard.stepState['detect-char']!=='running')
    const entries=roster.wizard!.candidates.character?.filter(c=>c.selected)??[]
    if(!entries.length)throw Error(roster.wizard!.stepError??'no candidates')
    if(entries.length>1)await send('wizard-select-candidates',{kind:'character',ids:entries.slice(1).map(c=>c.id),selected:false})
    stage='extract'
    await send('wizard-next')
   }
   stage='verify'
   const v=await until(v=>v.wizard?.step==='verify'&&v.wizard.stepState.verify!=='running'||v.wizard?.step==='import-char'&&v.wizard.stepState['import-char']==='waiting')
   if(v.wizard!.step!=='verify')throw Error(v.wizard!.tasks.find(t=>t.state==='failed')?.error??'failure')
   if(ai){
    const entity=v.wizard!.tasks.find(t=>t.kind==='entity'&&t.state==='done')
    requireCheck(entity?.candidateId&&(await send('wizard-read-artifact',{candidateId:entity.candidateId})).preview?.text)
    console.log(JSON.stringify({ai,entities:1,retries:entity?.autoRetries??0,reviewFailures:v.wizard?.verify?.failedPackets.length??0}))
   }
   const snapshot=JSON.parse(await readFile(join(root,'novel-imports',v.id,'session.json'),'utf8')) as ImportSession
   requireCheck(snapshot.chapters.map(ch=>ch.content).join('')===snapshot.workingProse)
   if(read.files[0].format==='epub')requireCheck(snapshot.workingProse===snapshot.files[0].text)
   const stored=storedChapterProse(snapshot)
   if(!ai&&read.files[0].format==='txt'){
    const lines=new TextDecoder('gb18030').decode(await readFile(source)).split(/\r?\n/u)
    const expected:string[][]=[]
    for(const line of lines){
     const s=line.trim()
     if(/^第一部总结/u.test(s))break
     if(/^第[\d零〇一二三四五六七八九十百千万两]+章/u.test(s))expected.push([])
     else if(s&&expected.length)expected.at(-1)!.push(s)
    }
    const squash=(s:string)=>s.replace(/[\s　\\]/gu,'')
    requireCheck(expected.length===213&&stored.every((s,i)=>squash(s)===squash(expected[i].join(''))))
   }
   stage='save'
   await send('wizard-next')
   const done=await until(v=>v.phase==='completed')
   requireCheck(done.publication?.novelId)
   saved.push({target,index:book,titles:snapshot.chapters.map(c=>c.title),hashes:stored.map(digest)})
   console.log(JSON.stringify({book,stage,chapters:stored.length}))
  }
  stage='close';await app.close();app=undefined
  stage='reopen'
  const works=new Workspaces(root,resolve('prisma/migrations'),await loadDatabaseSeed(resolve('prisma/empty-database.json')))
  try{
   await works.initialize()
   for(const entry of saved){
    book=entry.index
    const info=await stat(entry.target,{bigint:true})
    const work=await works.open({path:entry.target,device:String(info.dev),inode:String(info.ino)})
    await works.run(work.id,async()=>{
     const novelId=work.novelId
     const volumes=await prisma.volume.findMany({where:{novelId},orderBy:{index:'asc'},include:{chapters:{orderBy:{index:'asc'}}}})
     const chapters=volumes.flatMap(v=>v.chapters)
     requireCheck(chapters.length===entry.hashes.length&&chapters.every((c,i)=>c.title===entry.titles[i]&&digest(c.content)===entry.hashes[i]))
     requireCheck((await readNovelImportRecord(novelId)).record)
     if(ai)requireCheck(await prisma.character.count({where:{novelId}})===1)
     console.log(JSON.stringify({book,stage,ai,volumes:volumes.length,chapters:chapters.length,record:true,orderedTextVerified:true}))
    })
   }
  }finally{await works.close()}
 }finally{
  try{if(app)await app.close()}finally{await rm(dir,{recursive:true,force:true})}
 }
}
run().catch(error=>{
 // Only known, fixed categories can leave this script. No provider response, prompt, path or text.
 const message=String(error?.message??'')
 const category=message.match(/HTTP [45]\d\d|timeout|卷章候选元数据无效|卷章结构需要模型识别|请选择|模型配置或授权已变化|模型返回结构不完整|未找到|未识别|模型接口请求失败|密钥|连接失败|模型服务|模型未返回|导入处理失败|当前模型|来源文件|来源单元|未完成|服务不可用|无法访问|请先允许|请重新允许|未配置|证据|超时|预算|保存失败|权限|导入操作参数无效|check failed|no candidates/u)?.[0]??'unexpected'
 const line=String(error?.stack??'').match(/verify-import-resilience-books\.ts:(\d+)/u)?.[1]
 console.error(JSON.stringify({book,stage,category,line}));process.exitCode=1
})
