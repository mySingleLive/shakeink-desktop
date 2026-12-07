"use client"
import {useEffect,useRef} from "react"
import {useQueryClient,type QueryClient} from "@tanstack/react-query"
import {toast} from "sonner"
import type {ImportImageRunResult,ImportImageStatus} from "@desktop/service/import-image-queue-store"
import {useNovelImportStore} from "@/lib/desktop/novel-import"
import {IMPORT_IMAGE_PACE,createRefreshThrottle,importImageQueryKeys,nextImportImageDelay} from "@/lib/desktop/import-image-queue"
import {clearImportImageNotices,removeImportImageNotice,showImportImageNotice} from "@/lib/desktop/import-image-notices"
import {ImportImageNotices,type ImportImageControl} from "@/components/desktop/ImportImageNotices"

/** docs/617: makes the images chosen in saved imports in the background, one at a time, when the app is idle.
 * It only paces requests and shows notices; the service decides what runs and keeps the list in the work.
 * docs/619: notices are shown by the bottom-right dock (ImportImageNotices), not sonner; only failed actions use toast.error. */
type Control=ImportImageControl
async function request<T>(novelId:string,body?:{action:"run"}|Control):Promise<T>{
 const response=await fetch(`/api/novels/${encodeURIComponent(novelId)}/import-images`,body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:undefined)
 const data=await response.json().catch(()=>null) as {error?:string}|null
 if(!response.ok)throw new Error(data?.error??"后台图片读取失败，请重试")
 return data as T
}
const wait=(ms:number,signal:AbortSignal)=>new Promise<void>(resolve=>{const t=setTimeout(resolve,ms);signal.addEventListener("abort",()=>{clearTimeout(t);resolve()},{once:true})})
const idle=(signal:AbortSignal)=>new Promise<void>(resolve=>{if(signal.aborted||typeof requestIdleCallback!=="function")return resolve();const id=requestIdleCallback(()=>resolve(),{timeout:IMPORT_IMAGE_PACE.idleTimeoutMs});signal.addEventListener("abort",()=>{cancelIdleCallback(id);resolve()},{once:true})})
const importRunning=()=>{const view=useNovelImportStore.getState().view;return !!view&&["running","recognizing","publishing"].includes(view.phase)}

class Scheduler{
 private queue:string[]=[];private titles=new Map<string,string>();private wake?:()=>void
 private readonly controller=new AbortController()
 constructor(private readonly client:QueryClient){}
 stop(){this.controller.abort();this.wake?.();clearImportImageNotices()}
 add(novelId:string,title?:string){if(title)this.titles.set(novelId,title);if(!this.queue.includes(novelId))this.queue.push(novelId);this.wake?.()}
 private title(novelId:string){return this.titles.get(novelId)??""}
 private show(novelId:string,status:ImportImageStatus){if(!this.controller.signal.aborted)showImportImageNotice(novelId,this.title(novelId),status)}
 act(novelId:string,control:Control){void request<{status:ImportImageStatus}>(novelId,control).then(({status:next})=>{this.show(novelId,next);if(control.action!=="pause"&&control.action!=="dismiss")this.add(novelId)}).catch(error=>toast.error(error instanceof Error?error.message:"操作失败"))}
 async scan(){
  // Once per start: works saved earlier may still have queued images.
  try{
   await wait(10000,this.controller.signal)
   const {novels}=await fetch("/api/novels").then(r=>r.ok?r.json() as Promise<{novels:{id:string;title:string}[]}>:{novels:[]}).catch(()=>({novels:[]}))
   for(const novel of novels){if(this.controller.signal.aborted)return;this.titles.set(novel.id,novel.title)
    await idle(this.controller.signal)
    const status=await request<ImportImageStatus>(novel.id).catch(()=>null)
    // Lists left with only failed images are offered again (重试失败项); finished lists are removed by the service.
    if(status&&status.state!=="none"){if(status.state==="active")this.add(novel.id);else this.show(novel.id,status)}}
  }catch{/* a later start scans again */}
 }
 async run(){
  const signal=this.controller.signal
  while(!signal.aborted){
   const novelId=this.queue[0]
   if(!novelId){await new Promise<void>(resolve=>{this.wake=resolve});this.wake=undefined;continue}
   const refresh=createRefreshThrottle(()=>{for(const key of importImageQueryKeys(novelId))void this.client.invalidateQueries({queryKey:[...key]})})
   let errors=0,shown=false,produced=false
   for(;;){
    if(signal.aborted)return
    if(importRunning()){await wait(nextImportImageDelay({importRunning:true})!,signal);continue}
    await idle(signal);if(signal.aborted)return
    let result:ImportImageRunResult,status:ImportImageStatus
    try{({result,status}=await request<{result:ImportImageRunResult;status:ImportImageStatus}>(novelId,{action:"run"}));errors=0}
    // After six failures in a row the loop gives up until restart; its notice would only show stale numbers.
    catch{errors++;await wait(nextImportImageDelay({errors})!,signal);if(errors>=6){if(!signal.aborted)removeImportImageNotice(novelId);break}continue}
    if(result==="done"){produced=true;refresh.hit()}
    if(!shown||status.state!=="active"||result==="done"||result==="skipped"||result==="failed"){shown=true;this.show(novelId,status)}
    const delay=nextImportImageDelay({result})
    if(delay===null||status.state!=="active")break
    await wait(delay,signal)
   }
   if(produced)refresh.flush()
   this.queue.shift()
  }
 }
}

export function ImportImageQueue(){
 const client=useQueryClient(),current=useRef<Scheduler|null>(null)
 useEffect(()=>{
  const scheduler=new Scheduler(client);current.current=scheduler
  void scheduler.run();void scheduler.scan()
  let last:string|null=null
  const unsubscribe=useNovelImportStore.subscribe(state=>{const v=state.view;const id=v?.phase==="completed"?v.publication?.novelId??null:null
   if(id&&id!==last){last=id;scheduler.add(id,v!.title)}})
  return ()=>{unsubscribe();scheduler.stop();if(current.current===scheduler)current.current=null}
 },[client])
 return <ImportImageNotices onAct={(novelId,control)=>current.current?.act(novelId,control)}/>
}
