import {mainFunction} from "../helpers/main-function"
import assert from "node:assert/strict"
import {test} from "node:test"
import {readFileSync} from "node:fs"
import {randomUUID} from "node:crypto"
import ts from "typescript"
import {transformSync} from "esbuild"
import {z} from "zod"
import type {CloseReply,PrepareClose} from "../../desktop/shared/close"
import {RendererCloseChannel} from "../../desktop/main/renderer-close-channel"
const syntax=ts.createSourceFile("main.ts",readFileSync("desktop/main/index.ts","utf8"),ts.ScriptTarget.Latest,true)
const functions=["trusted","registerIpc","flushDraftForClose"].map(name=>syntax.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name)?.getText(syntax)??`function ${name}(){throw Error("unimplemented ${name}")}`).join("\n")
function rig(manualReceiver=false){
 const frame={url:"shakeink://app/"},contents={id:12,mainFrame:frame},event={sender:contents,senderFrame:frame},handlers=new Map<string,(...args:unknown[])=>Promise<unknown>>()
 const session={owner:12,id:randomUUID(),ready:false,closeReceiverReady:!manualReceiver,documentState:"loaded" as "loaded"|"failed"|undefined},calls:string[]=[],state={session:session as typeof session|null,closing:false,reply:{status:"unmodified"} as CloseReply},bootstrap=Promise.withResolvers<object>(),bootstrapReading=Promise.withResolvers<void>()
 const sent:PrepareClose[]=[]
 const channel=new RendererCloseChannel(message=>{
  sent.push(message)
  if(!manualReceiver)channel.reply({owner:session.owner,sessionId:session.id},message.id,state.reply)
 })
 const runtime=mainFunction("ipcMain","window","z","harnessState","draftJournal","closeChannel","repository","app","nativeTheme","restoreDraftBarrier","displayAppVersion",transformSync(functions.replace(/\bdraftSession\b/g,"harnessState.session").replace(/\bclosingFlow\b/g,"harnessState.closing"),{loader:"ts"}).code+"\nconst dataRoot='/controlled';registerIpc();return {flush:flushDraftForClose}")(
  {handle:(id:string,handler:(...args:unknown[])=>Promise<unknown>)=>handlers.set(id,handler),on(){}},{webContents:contents},z,state,
  {persist:async()=>{calls.push("persist");return{revision:1,digest:"f".repeat(64),clientRevision:2}},confirm:async()=>{calls.push("confirm")}},
  channel,{read:()=>{bootstrapReading.resolve();return bootstrap.promise}},{getVersion:()=>"0.2.0"},{shouldUseDarkColors:false},{inspect:async()=>null},(version:string)=>version)
 const reply=(message:PrepareClose)=>handlers.get("desktop:close-reply")!(event,message.sessionId,message.id,state.reply)
 return{session,state,event,contents,calls,bootstrap,bootstrapReading:bootstrapReading.promise,sent,channel,reply,flush:()=>runtime.flush({owner:session.owner,sessionId:session.id},false) as Promise<void>,call:(id:string,nonce=session.id)=>{const handler=handlers.get(id);assert.ok(handler,`registered ${id}`);return handler(event,nonce,{})}}
}
test("a renderer that has not acknowledged restoration cannot persist an empty replacement",async()=>{
 const r=rig();await assert.rejects(r.call("desktop:draft-persist"),/恢复|就绪/);assert.deepEqual(r.calls,[])
 await r.call("desktop:draft-ready");assert.equal(r.session.ready,true);await r.call("desktop:draft-persist");assert.deepEqual(r.calls,["persist"])
})
test("main rejects a late ready transition once the close barrier owns the session",async()=>{
 const r=rig();r.state.closing=true;await assert.rejects(r.call("desktop:draft-ready"),/关闭/);assert.equal(r.session.ready,false)
 r.state.closing=false;await assert.rejects(r.call("desktop:draft-ready",randomUUID()),/窗口/);assert.equal(r.session.ready,false)
})
test("only the current unready session can close without a new journal write",async()=>{
 const r=rig();await r.flush();assert.deepEqual(r.calls,[]);r.session.ready=true;await assert.rejects(r.flush(),/保存/);assert.deepEqual(r.calls,[])
})
test("saved replies still require the main durable receipt check",async()=>{
 const r=rig();r.session.ready=true;r.state.reply={status:"saved",receipt:{revision:1,clientRevision:2,digest:"f".repeat(64)}};await r.flush();assert.deepEqual(r.calls,["confirm"])
})
test("a stale owner cannot use an unmodified reply after the window lifetime changes",async()=>{
 const r=rig();r.state.session={...r.session,id:randomUUID()};await assert.rejects(r.flush(),/窗口|保存/);assert.deepEqual(r.calls,[])
})
test("bootstrap rechecks the trusted lifetime after its settings read",async()=>{
 const r=rig(),pending=r.call("desktop:bootstrap"),rejected=assert.rejects(pending,/窗口|不受信/);await r.bootstrapReading;r.state.session={...r.session,id:randomUUID()};r.bootstrap.resolve({});await rejected
})

for(const readFails of [false,true])test(`early flush is sent once before settings read settles (${readFails?"failure":"success"}) and still needs a reply`,async()=>{
 const r=rig(true)
 r.state.closing=true
 let settled=false
 const flush=r.flush().finally(()=>{settled=true})
 try{
  await new Promise(setImmediate)
  assert.equal(settled,false)
  assert.equal(r.sent.length,0)
  const boot=r.call("desktop:bootstrap")
  await r.bootstrapReading
  assert.equal(r.session.closeReceiverReady,true)
  assert.equal(r.session.ready,false)
  assert.equal(r.sent.length,1)
  assert.equal(r.sent[0].sessionId,r.session.id)
  assert.equal(r.sent[0].action,"flush")
  if(readFails){
   r.bootstrap.reject(Error("settings unavailable"))
   await assert.rejects(boot,/settings unavailable/)
  }else{
   r.bootstrap.resolve({})
   await boot
   await r.call("desktop:bootstrap")
  }
  assert.equal(settled,false)
  assert.equal(r.sent.length,1)
  assert.equal(await r.reply(r.sent[0]),true)
  await flush
  assert.equal(await r.reply(r.sent[0]),false)
  assert.deepEqual(r.calls,[])
 }finally{r.channel.cancel();await flush.catch(()=>{})}
})

test("untrusted frames, wrong owners and replaced sessions cannot release an earlier flush",async()=>{
 const r=rig(true)
 const flush=r.flush()
 try{
  r.event.senderFrame={...r.contents.mainFrame}
  await assert.rejects(r.call("desktop:bootstrap"),/不受信/)
  r.event.senderFrame=r.contents.mainFrame
  r.state.session={...r.session,owner:r.session.owner+1}
  await assert.rejects(r.call("desktop:bootstrap"),/窗口/)
  assert.equal(r.state.session.closeReceiverReady,false)
  r.state.session={...r.session,id:randomUUID()}
  r.bootstrap.resolve({})
  await r.call("desktop:bootstrap")
  assert.equal(r.state.session.closeReceiverReady,true)
  assert.equal(r.session.closeReceiverReady,false)
  assert.deepEqual(r.sent,[])
  r.channel.cancel()
  await assert.rejects(flush,/取消/)
 }finally{r.channel.cancel();await flush.catch(()=>{})}
})

test("a pending navigation or error document cannot advertise a close listener",async()=>{
 for(const documentState of [undefined,"failed"] as const){
  const r=rig(true)
  r.session.documentState=undefined
  const flush=r.flush()
  try{
   r.session.documentState=documentState
   r.bootstrap.resolve({})
   await r.call("desktop:bootstrap")
   assert.equal(r.session.closeReceiverReady,false)
   assert.deepEqual(r.sent,[])
   r.channel.cancel()
   if(documentState==="failed")await flush
   else await assert.rejects(flush,/取消/)
  }finally{r.channel.cancel();await flush.catch(()=>{})}
 }
})
