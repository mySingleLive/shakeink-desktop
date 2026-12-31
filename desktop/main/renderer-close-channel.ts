import {randomUUID} from "node:crypto"
import {closeReplySchema,type CloseReply,type PrepareClose} from "../shared/close"
import type {CloseOwner} from "./close-coordinator"
export class RendererCloseChannel {
 private pending:{owner:CloseOwner;id:string;action:"flush"|"export";deferred:PrepareClose|null;resolve(value:CloseReply):void;reject(error:Error):void;timer:ReturnType<typeof setTimeout>}|null=null
 constructor(private send:(event:PrepareClose)=>void,private timeoutMs=20000){}
 request(owner:CloseOwner,action:"flush"|"export",retryFailures=false,waitForReceiver=false):Promise<CloseReply>{
  if(this.pending)return Promise.reject(new Error("仍在等待窗口保存响应"))
  return new Promise((resolve,reject)=>{
   const id=randomUUID(),timer=setTimeout(()=>{if(this.pending?.id===id){this.pending=null;reject(new Error("窗口保存响应超时，尚未关闭"))}},this.timeoutMs)
   const message:PrepareClose={type:"prepare-close",id,sessionId:owner.sessionId,action,retryFailures}
   this.pending={owner:{...owner},id,action,resolve,reject,timer,deferred:message}
   if(action!=="flush"||!waitForReceiver)this.receiverReady(owner)
  })
 }
 // A first paint can precede the React close listener. Keep only the existing
 // request, including its original deadline and owner. Never replay a sent one.
 receiverReady(owner:CloseOwner):boolean{
  const pending=this.pending
  if(!pending?.deferred||pending.owner.owner!==owner.owner||pending.owner.sessionId!==owner.sessionId)return false
  const message=pending.deferred
  pending.deferred=null
  try{this.send(message);return true}
  catch(error){
   if(this.pending===pending){clearTimeout(pending.timer);this.pending=null;pending.reject(error instanceof Error?error:Error("窗口关闭请求发送失败"))}
   return false
  }
 }
 reply(owner:CloseOwner,id:string,value:unknown):boolean{
  const pending=this.pending
  if(!pending||pending.deferred||pending.id!==id||pending.owner.owner!==owner.owner||pending.owner.sessionId!==owner.sessionId)return false
  const parsed=closeReplySchema.safeParse(value)
  if(!parsed.success||parsed.data.status!=="failed"&&!(pending.action==="flush"?["saved","unmodified"].includes(parsed.data.status):parsed.data.status==="export"))return false
  this.pending=null;clearTimeout(pending.timer);pending.resolve(parsed.data);return true
 }
 cancel():void{const pending=this.pending;this.pending=null;if(pending){clearTimeout(pending.timer);pending.reject(new Error("窗口保存等待已取消"))}}
}
