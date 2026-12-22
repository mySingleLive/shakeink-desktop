// No transport or key is available here. Only a copy of a private acceptance draft can be published.
import {mkdtemp,mkdir,readFile,realpath,rm,stat} from 'node:fs/promises'
import {isDeepStrictEqual as same} from 'node:util'
import {assertOutlines} from './recheck-import-integrity'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as pause} from 'node:timers/promises'
import {NovelImportController} from '../desktop/main/novel-import'
import {publishNovelImport} from '../desktop/service/novel-import-publish'
import {Workspaces} from '../desktop/service/workspaces'
import {loadDatabaseSeed} from '../desktop/service/database/seed'
import {verifyVolumeStorage} from './verify-import-volume-storage'
import type {ImportSession} from '../desktop/shared/novel-import'
const {reason}=require('./observe-import-volume.cjs')
const emit=(event:string,data:object)=>console.log(JSON.stringify({event,...data}))
let stage='init'
async function run(){
 const path=await realpath(process.argv[2]),finish=process.argv[3]==='--publish-verified'
 if(finish){
  const info=await stat(path)
  if(!(path.startsWith('/private/tmp/shakeink-audit.')||/^\/private\/tmp\/shakeink-reliability\.[\w-]+\/full\/supplement\.json$/.test(path)||/^\/private\/tmp\/shakeink-clean\.[\w-]+\/protected\.json$/.test(path))||!info.isFile()||info.mode&0o077)throw Error('private checkpoint')
 }else
 if(!path.startsWith('/private/')||!path.includes('/shakeink-import-abandon-')||!path.includes('/data/novel-imports/')||!path.endsWith('/session.json'))throw Error('private')
 const s:ImportSession=JSON.parse(await readFile(path,'utf8')),grant=s.analysisGrant
 if(!grant||!s.wizard||s.files.length!==1||s.chapters.length!==213||s.files[0].text.length!==741482||s.publication)throw Error('input')
 if(finish&&(s.wizard.step!=='verify'||s.wizard.stepState.verify!=='waiting'||s.wizard.verify?.failedPackets.length!==0||s.wizard.grantedChapters?.length!==213||!s.wizard.checks?.length||s.wizard.checks.some(c=>!c.ok&&c.key!=='consistency')||new Set(s.coverage.review).size!==s.workingUnits?.length))throw Error('unverified')
 const checked=finish&&(path.endsWith('/protected.json')||path.endsWith('/supplement.json'))?structuredClone(s):undefined
 if(checked){
  assertOutlines(checked)
  if(!checked.wizard?.grantedChapters?.every((n,i)=>n===i)||!checked.workingUnits?.length||
   !same(new Set(checked.coverage.review),new Set(checked.workingUnits.map(u=>u.id))))throw Error('unverified scope')
 }
 const work=await realpath(await mkdtemp(join(tmpdir(),'shakeink-651-offline-'))),root=join(work,'root'),target=join(work,'work')
 await mkdir(root);await mkdir(target)
 const info=await stat(target,{bigint:true})
 const selection={path:target,device:String(info.dev),inode:String(info.ino)}
 const works=new Workspaces(root,resolve('prisma/migrations'),await loadDatabaseSeed(resolve('prisma/empty-database.json')))
 let snapshot:ImportSession|undefined,blocked=0
 try{
  await works.initialize()
  const c=new NovelImportController({root,wizard:true,choose:async()=>[s.files[0].path],chooseTarget:async()=>selection,protectedDirectories:async()=>[],
   models:async()=>({text:grant.textModel,review:grant.reviewModel}),
   ai:async()=>{blocked++;throw Error('模型接口请求失败（HTTP 402）')},cancelAi:async()=>{},
   publish:async input=>{
    if(input.selection.path!==target)throw Error('target')
    stage='publish'
    snapshot=structuredClone(input.session)
    return publishNovelImport(works,input)
   }})
  await c.initialize()
  const local=(await c.act({type:'choose',mode:'files'})).view
  if(!local)throw Error('local')
  s.id=local.id;s.target=selection
  const host=c as unknown as {session:ImportSession;verify(s:ImportSession):Promise<void>}
  host.session=s
  await host.verify(s)
  const limit=Date.now()+180000,done=new Set<string>()
  for(;;){
   if(Date.now()>limit)throw Error('timeout')
   const v=(await c.act({type:'current'})).view!
   if(v.phase==='completed')break
   const w=v.wizard!,step=w.step
   if(!done.has(step)&&step!=='done'){
    if(!['worldline','narrative','outline','foreshadow','verify'].includes(step))throw Error('unexpected')
    stage=step
    if(w.stepState[step]==='running'){await pause(120);continue}
    emit('offline',{step,blocked,phase:v.phase,state:w.stepState[step],error:v.error||w.stepError?reason(v.error??w.stepError):null})
    done.add(step)
    if(finish){
     if(step!=='verify'||blocked)throw Error('unexpected call')
     await c.act({type:'wizard-next',id:v.id,revision:v.revision})
    }else await c.act({type:'wizard-skip',id:v.id,revision:v.revision,step})
   }else if(v.phase==='failed')throw Error(v.error)
   await pause(100)
  }
  if(!snapshot)throw Error('snapshot')
  if(checked){
   const pending=checked.conflicts.filter(x=>x.status==='pending'),saved:ImportSession=snapshot
   const retained=pending.filter(x=>saved.conflicts.some(y=>y.id===x.id&&y.status==='resolved'&&y.resolution==='kept'&&y.hash===x.hash)&&
    saved.decisions.some(d=>d.conflictId===x.id&&d.hash===x.hash&&d.choice==='kept')).length
   const unchanged=same(checked.artifacts,saved.artifacts)&&checked.decisions.every(d=>saved.decisions.some(other=>same(d,other)))
   emit('preservation',{unchanged,retained,pending:pending.length,blocked})
   if(blocked||!unchanged||retained!==pending.length||saved.decisions.length!==pending.length+checked.decisions.length)throw Error('decisions')
  }
  await works.close()
  stage='reopen'
  await verifyVolumeStorage(root,target,snapshot,s.files[0].text,emit)
 }finally{await works.close();await rm(work,{recursive:true,force:true})}
}
run().catch(e=>{emit('failed',{stage,error:reason(e),line:String(e.stack).match(/verify-import-offline-copy\.ts:(\d+)/)?.[1]});process.exitCode=1})
