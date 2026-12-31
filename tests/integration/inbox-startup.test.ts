import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile,stat,rename,copyFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {Worker} from 'node:worker_threads'
import {randomUUID} from 'node:crypto'
import {buildServiceWorker} from '../fixtures/build-service-worker'
import {RpcPeer} from '../../desktop/service/rpc'
import {defaultState} from '../../desktop/core/settings'
import {freezeTaskDefaults} from '../../desktop/shared/task-defaults'
import {createRootStartupBuffer,readRootStartup} from '../../desktop/shared/root-startup'
import type {LocalResponse} from '../../desktop/shared/ipc'

const build=buildServiceWorker()
after(async()=>{await (await build).close()})
interface Opening {pid:number;threadId:number;ipc:boolean;hasNodeOptions:boolean}
function assertInitializerExited(row:Opening){
 assert.notEqual(row.pid,process.pid)
 assert.equal(row.threadId,0)
 assert.equal(row.ipc,true)
 assert.equal(row.hasNodeOptions,false)
 assert.throws(()=>process.kill(row.pid,0),{code:'ESRCH'})
}
async function fixture(fault='' ){
 const dir=await realpath(await mkdtemp(join(tmpdir(),'si-idle-')))
 const root=join(dir,'data'),bootstrap=join(dir,'instance'),trace=join(dir,'engines'),preload=join(dir,'test.cjs')
 await mkdir(bootstrap);const owner=join(root,'inbox/.shakeink-lock/owner.json')
 const {entry}=await build
 // Only the test harness can add a preload to the otherwise clean fork.
 await writeFile(preload,`
 const {PGlite}=require(${JSON.stringify(require.resolve('@electric-sql/pglite'))})
 const {threadId}=require('node:worker_threads')
 const ipc=threadId===0 && typeof process.send==='function' && process.connected===true
 const fault=${JSON.stringify(fault)}
 const fs=require('node:fs')
 if(!ipc){
   process.env.NODE_OPTIONS='--no-warnings'
   const cp=require('node:child_process'),fork=cp.fork,assert=require('node:assert/strict')
   cp.fork=function(file,args,options){
     assert.equal(fs.realpathSync(file),fs.realpathSync(${JSON.stringify(entry)}))
     assert.deepEqual(args,[])
     assert.deepEqual(options.execArgv,[])
     assert.equal(options.env.NODE_OPTIONS,undefined)
     assert.equal(options.env.ELECTRON_RUN_AS_NODE,'1')
     assert.equal(options.serialization,'advanced')
     assert.ok(!options.shell)
     return fork(file,args,{...options,execArgv:['--require',__filename]})
   }
   require('node:module').syncBuiltinESMExports()
 }
 const create=PGlite.create
 PGlite.create=function(...args){
   fs.appendFileSync(${JSON.stringify(trace)},JSON.stringify({pid:process.pid,threadId,ipc,hasNodeOptions:process.env.NODE_OPTIONS!==undefined})+"\\n")
   if(ipc){
     if(fault==='exit')process.exit(43)
     if(fault==='reject-close')return create.apply(this,args).then(db=>{db.close=async()=>{throw Error('close rejected')};return db})
     if(fault==='replace-lock'){
       const lock=${JSON.stringify(owner)}
       fs.renameSync(lock,lock+'-old')
       fs.copyFileSync(lock+'-old',lock)
     }
   }
   return create.apply(this,args)
 }
 `)
 let shutdown=async()=>{}
 function start(){
  const startup=createRootStartupBuffer()
  const worker=new Worker(entry,{execArgv:['--require',preload],workerData:{root,bootstrap,databaseSeed:resolve('prisma/empty-database.json'),migrations:resolve('prisma/migrations'),startup}})
  const rpc=new RpcPeer(worker,async method=>{assert.equal(method,'model.defaults');return freezeTaskDefaults(defaultState.settings.agent,0)})
  worker.on('error',()=>rpc.dispose());worker.on('exit',()=>rpc.dispose())
  shutdown=async()=>{await rpc.call('close').catch(()=>{});rpc.dispose();await worker.terminate()}
  async function request(path:string,data?:object){
   const id=randomUUID()
   const r=await rpc.call<LocalResponse>('start',{version:1,id,path,headers:data?{'Content-Type':'application/json'}:{},method:data?'POST':'GET',body:data?Array.from(Buffer.from(JSON.stringify(data))):undefined})
   const chunks:Uint8Array[]=[]
   for(;;){const part=await rpc.call<{done:boolean;bytes:Uint8Array}>('read',id);if(part.done)break;chunks.push(part.bytes)}
   return {status:r.status,data:JSON.parse(Buffer.concat(chunks).toString())}
  }
  return {rpc,request,worker,startup}
 }
 async function engines():Promise<Opening[]>{return (await readFile(trace,'utf8')).trim().split('\n').map(line=>JSON.parse(line))}
 return {root,owner,start,stop:()=>shutdown(),engines,async openings(){return (await engines()).map(row=>row.threadId)},async finish(){await shutdown();await rm(dir,{recursive:true,force:true})}}
}

test('IDLE-01 a new inbox is fully initialized and exclusively held without a resident engine, then reconnects once',async()=>{
 const f=await fixture()
 try{
  const {rpc,worker,startup,request}=f.start()
  await rpc.call('ready')
  assert.equal(readRootStartup(startup)?.status,'ready')
  assert.equal(JSON.parse(await readFile(join(f.root,'shakeink-app.json'),'utf8')).inboxReady,true)
  assert.ok((await stat(join(f.root,'inbox/database/PG_VERSION'))).size)
  const lock=await readFile(f.owner)
  assert.equal(JSON.parse(lock.toString()).pid,process.pid)
  const first=await f.openings()
  assert.equal(first.length,1)
  assert.notEqual(first[0],worker.threadId)
  const [initializer]=await f.engines()
  assertInitializerExited(initializer)
  assert.deepEqual((await request('/api/novels')).data,{novels:[],unavailableWorks:[]})
  assert.deepEqual((await request('/api/chat/conversations')).data,{conversations:[]})
  assert.deepEqual(await f.openings(),first)
  const rows=await Promise.all(['idle_a','idle_b'].map(key=>request('/api/admin/prompts',{key,name:key,content:'本地测试'})))
  assert.deepEqual(rows.map(r=>r.status),[201,201])
  assert.deepEqual(await f.openings(),[...first,worker.threadId])
  assert.deepEqual((await f.engines()).map(engine=>engine.pid),[initializer.pid,process.pid])
  assert.deepEqual(await readFile(f.owner),lock)
  assert.ok((await request('/api/admin/prompts')).data.prompts.length>2)
  await f.stop()
  await assert.rejects(stat(f.owner),{code:'ENOENT'})
  const again=f.start()
  await again.rpc.call('ready')
  assert.equal((await f.openings()).at(-1),again.worker.threadId)
  const saved=(await again.request('/api/admin/prompts')).data.prompts
  for(const key of ['idle_a','idle_b'])assert.ok(saved.some((row:{key:string})=>row.key===key))
 }finally{await f.finish()}
})

for(const field of ['catalog.json','shakeink-app.json','inbox/database/PG_VERSION','inbox/.shakeink-lock/owner.json']){
 test('IDLE-02 detects replaced '+field+' even if bytes are identical',async()=>{
  const f=await fixture()
  try{
   const {rpc,request}=f.start()
   await rpc.call('ready')
   const file=join(f.root,field)
   await rename(file,file+'.orig')
   await copyFile(file+'.orig',file)
   await assert.rejects(request('/api/novels'))
   await assert.rejects(request('/api/chat/conversations'))
   assert.equal((await f.openings()).length,1)
  }finally{await f.finish()}
 })
}
for(const fault of ['exit','reject-close','replace-lock']){
 test('IDLE-03 a failed initializer must not publish ready or unlock on '+fault,async()=>{
  const f=await fixture(fault)
  try{
   const {rpc,startup}=f.start()
   await assert.rejects(rpc.call('ready'))
   assert.equal(readRootStartup(startup)?.status,'failed')
   assert.ok((await stat(f.owner)).isFile())
   assertInitializerExited((await f.engines())[0])
  }finally{await f.finish()}
 })
}
test('IDLE-04 close during initial creation prevents admission',async()=>{
 const f=await fixture()
 try{
  const {rpc,startup}=f.start()
  const results=await Promise.allSettled([rpc.call('ready'),rpc.call('close')])
  assert.equal(results[0].status,'rejected')
  assert.equal(readRootStartup(startup)?.status,'failed')
 }finally{await f.finish()}
})
test('IDLE-05 untouched new inbox releases its lease, existing empty roots always use the live engine',async()=>{
 const f=await fixture()
 try{
  const first=f.start()
  await first.rpc.call('ready')
  await f.stop()
  await assert.rejects(stat(f.owner),{code:'ENOENT'})
  const again=f.start()
  await again.rpc.call('ready')
  assert.equal((await f.openings()).at(-1),again.worker.threadId)
 }finally{await f.finish()}
})
test('IDLE-06 an exact path is required, concurrent reads cannot restore an expired snapshot',async()=>{
 const f=await fixture()
 try{
  const {worker,rpc,request}=f.start()
  await rpc.call('ready')
  const [variant,read]=await Promise.all([request('/api/novels?unused=1'),request('/api/novels')])
  assert.equal(variant.status,200);assert.equal(read.status,200)
  assert.equal((await f.openings()).at(-1),worker.threadId)
  assert.equal((await f.openings()).length,2)
  await rpc.call('close')
  await request('/api/novels')
  assert.equal((await f.openings()).length,3)
 }finally{await f.finish()}
})
test('IDLE-07 a business operation queued before startup invalidates both lists before later reads',async()=>{
 const f=await fixture()
 try{
  const {worker,rpc,request}=f.start()
  const pending=rpc.call('protected-directories')
  await rpc.call('ready')
  assert.deepEqual(await pending,[])
  assert.equal((await f.openings()).at(-1),worker.threadId)
  const id=randomUUID()
  const response=await rpc.call<LocalResponse>('start',{version:1,id,path:'/api/novels',method:'GET',headers:{}})
  assert.equal(response.status,200)
  await rpc.call('cancel',id)
  await assert.rejects(rpc.call('read',id))
  assert.equal((await request('/api/chat/conversations')).status,200)
  assert.equal((await f.openings()).length,2)
 }finally{await f.finish()}
})
test('IDLE-08 cancelling a buffered list leaves the inbox idle, extra headers require a live read',async()=>{
 const f=await fixture()
 try{
  const {worker,rpc}=f.start()
  await rpc.call('ready')
  for (const headers of [{},{accept:'application/json'}]){
   const id=randomUUID()
   const response=await rpc.call<LocalResponse>('start',{version:1,id,path:'/api/novels',method:'GET',headers})
   assert.equal(response.status,200)
   await rpc.call('cancel',id)
   await assert.rejects(rpc.call('read',id))
   assert.equal((await f.openings()).at(-1)===worker.threadId,!!headers.accept)
  }
 }finally{await f.finish()}
})
