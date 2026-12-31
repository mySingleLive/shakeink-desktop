import assert from "node:assert/strict"
import {test} from "node:test"
import {RendererCloseChannel} from "../../desktop/main/renderer-close-channel"
import type {PrepareClose} from "../../desktop/shared/close"
const owner={owner:2,sessionId:"isolation-session"},saved={status:"saved" as const,receipt:{revision:1,clientRevision:2,digest:"a".repeat(64)}}
test("only the requested owner, lifetime and token may acknowledge a pending close",async()=>{
 const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>events.push(e)),pending=channel.request(owner,"flush")
 assert.equal(events.length,1);const event=events[0];assert.equal(event.sessionId,owner.sessionId)
 assert.equal(channel.reply({...owner,owner:3},event.id,saved),false);assert.equal(channel.reply({...owner,sessionId:"later"},event.id,saved),false);assert.equal(channel.reply(owner,"old-token",saved),false)
 assert.equal(channel.reply(owner,event.id,saved),true);assert.deepEqual(await pending,saved);assert.equal(channel.reply(owner,event.id,saved),false)
})
test("malformed or action-mismatched replies cannot release the pending flush",async()=>{
 const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>events.push(e)),pending=channel.request(owner,"flush")
 const id=events[0].id;assert.equal(channel.reply(owner,id,{status:"saved",receipt:{...saved.receipt,digest:"invalid"}}),false)
 assert.equal(channel.reply(owner,id,{status:"export",snapshot:{version:1,revision:0,createdAt:new Date().toISOString(),autosaves:[],sources:{},issues:[]}}),false)
 assert.equal(channel.reply(owner,id,{status:"failed"}),true);assert.deepEqual(await pending,{status:"failed"})
})
test("timeout and window disposal settle a close without accepting late acknowledgements",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]});const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>events.push(e),50)
 const pending=channel.request(owner,"flush");t.mock.timers.tick(50);await assert.rejects(pending,/响应/);assert.equal(channel.reply(owner,events[0].id,saved),false)
 const next=channel.request(owner,"flush");channel.cancel();await assert.rejects(next,/取消/);assert.equal(channel.reply(owner,events[1].id,saved),false);t.mock.timers.reset()
})
test("a second request cannot replace the outstanding token",async()=>{
 const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>events.push(e)),pending=channel.request(owner,"flush")
 await assert.rejects(channel.request(owner,"export"),/等待/);assert.equal(events.length,1);channel.reply(owner,events[0].id,saved);await pending
})
test("synchronous send failure clears pending ownership and its timer",async()=>{
 let fail=true;const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>{if(fail)throw Error("send failed");events.push(e)})
 await assert.rejects(channel.request(owner,"flush"),/send failed/);fail=false;const pending=channel.request(owner,"export");channel.reply(owner,events[0].id,{status:"failed"});await pending
})
test("an early flush waits for its own document and sends exactly once",async()=>{
 const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>events.push(e))
 const pending=channel.request(owner,"flush",true,true)
 assert.deepEqual([...events],[])
 assert.equal(channel.receiverReady({...owner,owner:3}),false)
 assert.equal(channel.receiverReady({...owner,sessionId:"new"}),false)
 assert.equal(events.length,0)
 await assert.rejects(channel.request(owner,"flush"),/等待/)
 assert.equal(channel.receiverReady(owner),true)
 assert.equal(channel.receiverReady(owner),false)
 assert.equal(events.length,1)
 assert.deepEqual(events[0],{type:"prepare-close",action:"flush",sessionId:owner.sessionId,id:events[0].id,retryFailures:true})
 assert.equal(channel.reply(owner,events[0].id,{status:"unmodified"}),true)
 assert.deepEqual(await pending,{status:"unmodified"})
})
test("receiver registration never resets the timeout or revives a stale close",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>events.push(e),50)
 const pending=channel.request(owner,"flush",false,true)
 t.mock.timers.tick(49)
 assert.equal(channel.receiverReady(owner),true)
 t.mock.timers.tick(1)
 await assert.rejects(pending,/响应/)
 assert.equal(channel.reply(owner,events[0].id,{status:"unmodified"}),false)
 const late=channel.request(owner,"flush",false,true)
 t.mock.timers.tick(50)
 await assert.rejects(late,/响应/)
 assert.equal(channel.receiverReady(owner),false)
 const disposed=channel.request(owner,"flush",false,true)
 channel.cancel()
 await assert.rejects(disposed,/取消/)
 assert.equal(channel.receiverReady(owner),false)
 assert.equal(events.length,1)
 t.mock.timers.reset()
})
test("a deferred send error rejects its request and frees the channel",async()=>{
 const events:PrepareClose[]=[],channel=new RendererCloseChannel(e=>{if(!events.length){events.push(e);throw Error("send failed")}events.push(e)})
 const pending=channel.request(owner,"flush",false,true)
 const rejected=assert.rejects(pending,/send failed/)
 assert.equal(channel.receiverReady(owner),false)
 await rejected
 const retry=channel.request(owner,"flush")
 assert.equal(channel.reply(owner,events[0].id,saved),false)
 assert.equal(channel.reply(owner,events[1].id,saved),true)
 await retry
})
test("even the correct token cannot acknowledge a close before delivery",async()=>{
 const channel=new RendererCloseChannel(()=>{})
 const pending=channel.request(owner,"flush",false,true)
 const {id}=(channel as unknown as {pending:{id:string}}).pending
 assert.equal(channel.reply(owner,id,{status:"unmodified"}),false)
 assert.equal(channel.receiverReady(owner),true)
 assert.equal(channel.reply(owner,id,{status:"unmodified"}),true)
 assert.deepEqual(await pending,{status:"unmodified"})
})
