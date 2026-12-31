import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {stat,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {RpcPeer} from '../../desktop/service/rpc'
import type {LocalResponse} from '../../desktop/shared/ipc'
import {defaultState} from '../../desktop/core/settings'
import {freezeTaskDefaults} from '../../desktop/shared/task-defaults'
async function main(){
const [appRoot,root,directory,phase,previousId='']=process.argv.slice(2)
const identity=await stat(directory,{bigint:true})
let novelId=previousId
 // Keep every service process inside the actual package. Only this harness
 // adds instrumentation to the initializer's otherwise clean argument list.
 const profilePath=join(root,'..',`packaged-cache-${phase}.jsonl`)
 const preload=join(root,'..',`observe-${phase}.cjs`)
 const bootstrap=String.raw`
 const {registerHooks,isBuiltin}=require('node:module'),{realpathSync,appendFileSync}=require('node:fs'),{fileURLToPath}=require('node:url'),{sep,join}=require('node:path'),{threadId}=require('node:worker_threads');
 const appRoot=${JSON.stringify(appRoot)},profilePath=${JSON.stringify(profilePath)};
 registerHooks({resolve(specifier,context,next){const result=next(specifier,context);if(result.url.startsWith('file:')){const p=realpathSync(fileURLToPath(result.url));if(p!==appRoot&&!p.startsWith(appRoot+sep))throw Error('Module escaped package: '+specifier)}else if(!isBuiltin(result.url))throw Error('Unexpected module '+specifier);return result}});
 const ipc=threadId===0 && typeof process.send==='function' && process.connected===true;
 if(!ipc){
   process.env.NODE_OPTIONS='--no-warnings';
   const cp=require('node:child_process'),fork=cp.fork,assert=require('node:assert/strict');
   cp.fork=function(file,args,options){
     assert.equal(realpathSync(file),join(appRoot,'dist/service/index.cjs'));
     assert.deepEqual(args,[]);
     assert.deepEqual(options.execArgv,[]);
     assert.equal(options.env.NODE_OPTIONS,undefined);
     assert.equal(options.env.ELECTRON_RUN_AS_NODE,'1');
     assert.equal(options.serialization,'advanced');
     assert.ok(!options.shell);
     return fork(file,args,{...options,execArgv:['--require',__filename]});
   };
   require('node:module').syncBuiltinESMExports();
 }
 const {PGlite}=require(join(appRoot,'node_modules/@electric-sql/pglite'));
 const create=PGlite.create,defaults=[...PGlite.defaultStartParams];
 function record(row){appendFileSync(profilePath,JSON.stringify({pid:process.pid,threadId,ipc,hasNodeOptions:process.env.NODE_OPTIONS!==undefined,...row})+'\n')}
 PGlite.create=async function(...args){
   const engine=await Reflect.apply(create,this,args),options=args[0];
   // Count internal bootstrap engines, but never issue SQL against them.
   if(options.noInitDb){record({noInitDb:true});return engine;}
   const settings=await engine.query("SELECT name,setting,unit,source FROM pg_settings WHERE name IN ('server_version','shared_buffers','wal_buffers','transaction_buffers','subtransaction_buffers') ORDER BY name");
   record({options:{relaxedDurability:options.relaxedDurability,startParams:options.startParams,loadDataDir:options.loadDataDir instanceof Blob},defaults,settings:settings.rows,wasmBytes:engine.mod.HEAPU8.byteLength});
   return engine;
 };
 `
   await writeFile(preload,bootstrap,{flag:'wx',mode:0o600})
   const worker=new Worker(join(appRoot,'dist/service/index.cjs'),{execArgv:['--require',preload],workerData:{root,migrations:join(appRoot,'prisma/migrations'),databaseSeed:join(appRoot,'prisma/empty-database.json')}})
   const rpc=new RpcPeer(worker,async method=>{if(method==='model.defaults')return freezeTaskDefaults(defaultState.settings.agent,0);throw Error('Unexpected model/network call: '+method)})
   worker.on('error',()=>rpc.dispose());worker.on('exit',()=>rpc.dispose())
   async function request(path:string,method='GET',body?:unknown){
    const id=randomUUID(),reply=await rpc.call<LocalResponse>('start',{version:1,id,path,method,headers:body?{'content-type':'application/json'}:{},body:body?Array.from(Buffer.from(JSON.stringify(body))):undefined})
    const chunks:Uint8Array[]=[]
    for(;;){const chunk=await rpc.call<{done:boolean;bytes:Uint8Array}>('read',id);if(chunk.done)break;chunks.push(chunk.bytes)}
    return {status:reply.status,body:JSON.parse(Buffer.concat(chunks).toString())}
   }
   try{
    await rpc.call('ready')
    if(phase==='write'){
     const initial=(await readFile(profilePath,'utf8')).trim().split('\n').map(line=>JSON.parse(line))
     assert.equal(initial.length,1)
     assert.notEqual(initial[0].pid,process.pid)
     assert.equal(initial[0].threadId,0)
     assert.equal(initial[0].ipc,true)
     assert.equal(initial[0].hasNodeOptions,false)
     assert.throws(()=>process.kill(initial[0].pid,0),{code:'ESRCH'})
     const created=await rpc.call<{novel:{id:string}}>('create-work',{selection:{path:directory,device:String(identity.dev),inode:String(identity.ino)},input:{title:'独立包事务测试',requestId:'optimization-work'}})
     novelId=created.novel.id
     const first=await request('/api/admin/prompts','POST',{key:'optimization.persist',name:'事务测试',content:'原始中文内容'})
     assert.equal(first.status,201)
     const duplicate=await request('/api/admin/prompts','POST',{key:'optimization.persist',name:'不应写入',content:'禁止覆盖'})
     assert(duplicate.status>=400)
    }
    const list=await request('/api/novels');assert.equal(list.status,200);assert.equal(list.body.novels.length,1);assert.equal(list.body.novels[0].id,novelId)
    const theme=await request(`/api/novels/${novelId}/theme`);assert.equal(theme.status,200);assert.equal(theme.body.theme.title,'独立包事务测试')
    const prompts=await request('/api/admin/prompts'),saved=prompts.body.prompts.filter((row:{key:string})=>row.key==='optimization.persist')
    assert.equal(saved.length,1);assert.equal(saved[0].content,'原始中文内容')
    assert.equal(await rpc.call('close'),true)
   }finally{await rpc.call('close').catch(()=>{});rpc.dispose();await worker.terminate()}
const profiles=(await readFile(profilePath,'utf8')).trim().split('\n').map(line=>JSON.parse(line))
assert(profiles.length>=2,'actual packaged inbox and work engines must both be observed')
assert.equal(profiles.some((profile:{noInitDb?:boolean})=>profile.noInitDb),false,'packaged seed must avoid all temporary initdb engines')
assert.equal(profiles.filter((profile:{options:{loadDataDir:boolean}})=>profile.options.loadDataDir).length,phase==='write'?2:0,'only the two new databases receive the seed, not reopened databases')
assert.equal(new Set(profiles.map(p=>p.threadId)).size,phase==='write'?2:1,'only initial creation uses a transient engine worker')
assert.equal(new Set(profiles.map(p=>p.pid)).size,phase==='write'?2:1)
assert.equal(profiles.filter(p=>p.pid!==process.pid).length,phase==='write'?1:0)
assert.ok(profiles.filter(p=>p.pid===process.pid).every(p=>p.threadId>0&&!p.ipc))
for(const profile of profiles){
 assert.equal(profile.options.relaxedDurability,false)
 assert.deepEqual(profile.options.startParams,[...profile.defaults,'-c','shared_buffers=32MB'])
 assert.equal(profile.settings.find((x:{name:string})=>x.name==='shared_buffers').setting,'4096')
 assert(profile.wasmBytes>0)
}
console.log(JSON.stringify({passed:true,phase,novelId,cacheProfiles:profiles}))

}
void main().catch(error=>{console.error(error);process.exitCode=1})
