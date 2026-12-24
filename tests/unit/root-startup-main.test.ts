import assert from "node:assert/strict"
import {test} from "node:test"
import {readFileSync} from "node:fs"
import ts from "typescript"
import {transformSync} from "esbuild"
import {join} from "node:path"
import {EventEmitter} from "node:events"
import {setImmediate as turn} from "node:timers/promises"
const syntax=ts.createSourceFile("main.ts",readFileSync("desktop/main/index.ts","utf8"),ts.ScriptTarget.Latest,true)
const launch=syntax.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==="launch") as ts.FunctionDeclaration
assert(launch?.body)
const workerCreation=syntax.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==="createOrdinaryServiceWorker") as ts.FunctionDeclaration
assert(workerCreation?.body)
const workerSource=workerCreation.getText(syntax)
const statements=launch.body.statements
const boundary=statements.findIndex(node=>node.getText(syntax)==="await app.whenReady()")
assert(boundary>0)
const prefix=statements.slice(0,boundary).map(node=>node.getText(syntax)).join("\n")
type Outcome={status:string;root?:string;code?:string}
function runStartup(outcome:Outcome|Promise<Outcome>,ready:Promise<void>=Promise.resolve()){
 const trace:unknown[]=[]
 let workerData:Record<string,unknown>|undefined,lock=true
 const app=Object.assign(new EventEmitter(),{
  hasSingleInstanceLock:()=>lock,getAppPath:()=>"/bundle",
  setPath:(kind:string,path:string)=>trace.push({kind,path}),exit:(code:number)=>trace.push({exit:code}),
 })
 const events=new EventEmitter()
 const bindings={
  Worker:class{
   threadId=1
   constructor(_path:unknown,options:{workerData:Record<string,unknown>}){workerData=options.workerData;trace.push("worker")}
   on=events.on.bind(events)
   async terminate(){trace.push("terminate");this.threadId=-1;events.emit("exit",0)}
  },
  RpcPeer:class{
   async call(method:string){trace.push(method);if(method==="ready")await ready}
   dispose(){trace.push("dispose")}
  },
  app,join,createRootStartupBuffer:()=>new SharedArrayBuffer(65536),waitRootStartup:()=>{trace.push("barrier");return outcome},
  prepareSessionDirectory:(root:string)=>{const path=join(root,"session");trace.push({mkdir:path});return path},
  assertNoLegacyBackupRecovery:(bootstrap:string,guard:()=>void)=>{assert.equal(bootstrap,"/canonical/bootstrap");guard()},
  startupPaths:{bootstrap:"/canonical/bootstrap",defaultRoot:"/selected/default-root",encryptionFamily:"current"},startupSelectionError:null,
  realpathSync:(path:string)=>{assert.equal(path,'/bundle');return '/canonical/bundle'},
  applicationMetadata:{revoke(){}},conversationDirectories:{revokeAll(){},workerStopped(){}},novelImportSourcePicker:{cancel(){}},
  responseOwners:new Map(),send(){},bootstrapPath:"/canonical/bootstrap",__dirname:"/bundle/main",
 }
 const code=transformSync(`let dataRoot,worker,service,modelService,novelImport;
 let novelImportRepairing=false,failedRootCode=null,ordinaryWorkerReady=false,ordinaryWorkerExited=false;
 ${workerSource};async function launch(){${prefix};return dataRoot};return {start:launch,failure:()=>failedRootCode,create:createOrdinaryServiceWorker}`,{loader:"ts"}).code
 const api=new Function("bindings",`with(bindings){${code}}`)(bindings) as {start():Promise<string|undefined>,failure():string|null,create():{wait():Promise<Outcome>;stop():Promise<void>}}
 return{...api,trace,events,app,loseLock(){lock=false},get workerData(){return workerData}}
}
test("main startup chooses worker's resolved canonical root before any sessionData initialization",async()=>{
 const r=runStartup({status:"ready",root:"/chosen/canonical-root"})
 assert.equal(await r.start(),"/chosen/canonical-root")
 assert.equal(r.workerData?.bootstrap,"/canonical/bootstrap")
 assert.equal(r.workerData?.root,"/selected/default-root","worker must receive the selected default before its canonical root barrier")
 assert.equal(r.workerData?.migrations,'/canonical/bundle/prisma/migrations')
 assert.equal(r.workerData?.databaseSeed,'/canonical/bundle/prisma/empty-database.json')
 assert.deepEqual(r.trace,["worker","barrier",{mkdir:"/chosen/canonical-root/session"},{kind:"sessionData",path:"/chosen/canonical-root/session"},"ready"])
})
test("failed root resolution does not initialize a fallback session or open the application",async()=>{
 const r=runStartup({status:"failed",code:"ROOT_UNAVAILABLE"})
 await assert.rejects(r.start(),/ROOT_UNAVAILABLE/)
 assert.deepEqual(r.trace,["worker","barrier"])
})
const valid={status:"ready",root:"/chosen"}
test("no session or RPC is created until a live worker publishes its validated root",async()=>{
 const pending=Promise.withResolvers<Outcome>(),r=runStartup(pending.promise),started=r.start()
 await turn()
 assert.deepEqual(r.trace,["worker","barrier"])
 pending.resolve(valid)
 assert.equal(await started,valid.root)
 assert.equal(r.app.listenerCount("before-quit"),0)
})
for(const failure of ["error","exit","lock"] as const)for(const phase of ["wait","ready"] as const){
 test(`startup stops on ${failure} during ${phase}`,{timeout:2000},async()=>{
  const pending=Promise.withResolvers<Outcome>(),ready=Promise.withResolvers<void>()
  const r=runStartup(phase==="wait"?pending.promise:valid,ready.promise)
  const checked=assert.rejects(r.start(),failure==="lock"?/LOCK_REQUIRED/:/WORKER/)
  await turn()
  assert.equal(r.trace.includes("ready"),phase==="ready")
  if(failure==="lock"){r.loseLock();pending.resolve(valid)}
  else r.events.emit(failure)
  ready.resolve()
  await checked
  assert.equal(r.failure(),null)
  assert.equal(r.app.listenerCount("before-quit"),0)
  if(phase==="wait")assert.ok(!r.trace.includes("ready"))
 })
}
for(const phase of ["wait","timeout","ready"] as const){
 test(`quit during ${phase} reaps the worker without reset or window creation`,async()=>{
  const pending=Promise.withResolvers<Outcome>(),ready=Promise.withResolvers<void>()
  const r=runStartup(phase==="ready"?valid:pending.promise,ready.promise),started=r.start()
  await turn()
  let prevented=false
  r.app.emit("before-quit",{preventDefault(){prevented=true}})
  pending.resolve(phase==="timeout"?{status:"failed",code:"ROOT_STARTUP_TIMEOUT"}:valid)
  ready.resolve()
  assert.equal(await started,undefined)
  assert.ok(prevented)
  assert.equal(r.failure(),null)
  assert.equal(r.trace.includes("ready"),phase==="ready")
  assert.equal(r.trace.includes("close"),phase!=="timeout")
  assert.ok(r.trace.includes("terminate"))
  assert.deepEqual(r.trace.at(-1),{exit:0})
  assert.equal(r.app.listenerCount("before-quit"),0)
 })
}

for(const state of ["ready","timeout","disconnected"] as const){
 test(`discarding a ${state} replacement closes only live, opened data before termination`,async()=>{
  const r=runStartup(state==="timeout"?{status:"failed",code:"ROOT_STARTUP_TIMEOUT"}:valid)
  const replacement=r.create()
  await replacement.wait()
  if(state==="disconnected")r.events.emit("error")
  await replacement.stop()
  assert.deepEqual(r.trace.filter(action=>action==="close"||action==="terminate"),
   state==="ready"?["close","terminate"]:["terminate"])
 })
}
