import {WORLD_CATALOGUE_LIMIT,WORLD_CATALOGUE_CAPACITY} from '../core/novel-import-world-catalogue'
import {IMPORT_AUTO_RETRIES,LINE_CONTENT_FILTERED} from '../shared/novel-import-wizard'
import type {WorldProgress} from '../shared/novel-import'
import type {WorldTimelineCalendar,WorldTimelineRanked} from '../core/novel-import-wizard-timeline'
import type {WorldGroupingEntry,WorldGroupingReply} from '../core/novel-import-wizard-grouping'

type Stage='timeline'|'grouping'
type Replies={
 timeline:{order:WorldTimelineRanked[];calendar?:WorldTimelineCalendar|null}
 grouping:{catalog:WorldGroupingEntry[];reply:WorldGroupingReply}
}
type Cache<T>={key:string;parts:Map<string,T>;splits:Set<string>;omitted:Set<string>}
const concurrency=4

/** Input budget alone allows hundreds of rows, each of which also needs a generated reply.
 * Cut a bounded window, keeping a chapter together when it fits. Never drop an oversized chapter. */
export function boundWorldSegments<T>(segments:T[][],stage:Stage,chapter?:(entry:T)=>number):T[][]{
 const limit=WORLD_CATALOGUE_LIMIT[stage]
 return segments.flatMap(segment=>{
  const out:T[][]=[]
  for(let i=0;i<segment.length;){
   let end=Math.min(segment.length,i+limit)
   if(chapter&&end<segment.length){
    const next=chapter(segment[end])
    let j=end
    while(j>i&&chapter(segment[j-1])===next)j--
    if(j>i)end=j
   }
   out.push(segment.slice(i,end));i=end
  }
  return out
 })
}

export class WorldlineTimeout extends Error {
 constructor(readonly settled=false,label='世界线整理'){super(label+'请求超时。已保留本次导入中核对过的批次。')}
}
type Options={worldTimeoutMs?:number;worldStopMs?:number;cancelAi(id:string):Promise<void>}

// Keep the cancellation barrier scoped to the step. A late reply for a skipped
// step cannot release or block a new step's requests.
export class LineRequestGuard {
 private stops=new Map<string,(superseded?:boolean)=>void>()
 private unconfirmed=new Set<string>()
 constructor(protected readonly notify:()=>void,private readonly label='世界线整理'){}
 protected get timeoutMs():number{return 240000}
 get uncertain(){return this.unconfirmed.size>0}
 stop(id:string){this.stops.get(id)?.()}
 // Once a competing path has won inside the checkpoint the loser can never
 // be adopted. Detach that wait only. The runtime still tracks the real RPC.
 supersede(id:string){this.stops.get(id)?.(true)}
 /** Always observe the provider's own promise. Cancel RPCs themselves can hang.
  * A late reply only unlocks retry, it is never taken as a successful packet. */
 watch<T>(id:string,original:Promise<T>,options:Options,retryInterrupt=false):Promise<T>{
  return new Promise<T>((resolve,reject)=>{
   let expired=false
   const stop=(superseded=false)=>{
    if(expired)return
    expired=true;clearTimeout(timer)
    void Promise.resolve().then(()=>options.cancelAi(id)).catch(()=>undefined)
    if(superseded){
     this.stops.delete(id)
     reject(new DOMException('已采用其他批次的结果','AbortError'))
     return
    }
    this.unconfirmed.add(id)
    timer=setTimeout(()=>reject(new WorldlineTimeout(false,this.label)),options.worldStopMs??3000)
   }
   let timer=setTimeout(()=>stop(),options.worldTimeoutMs??(this.timeoutMs))
   this.stops.set(id,stop)
   const settle=(error?:unknown)=>{
    clearTimeout(timer);this.stops.delete(id)
    if(this.unconfirmed.delete(id))this.notify()
    // A late success is stale. Keep a real refusal encountered during cancellation
    // so an authorization error cannot be converted into a request to split.
    if(expired){
     const cancelled=error instanceof Error&&(error.name==='AbortError'||/^导入操作已(?:取消|暂停)/u.test(error.message))
     reject(error!==undefined&&!cancelled?error:new WorldlineTimeout(true,this.label))
    }
    return expired
   }
   void original.then(result=>{if(!settle())resolve(result)},error=>{
    if(settle(error))return
    // Only a provider rejection before cancellation is a service interruption.
    // A pause/skip changes the epoch, and a superseded request is already detached.
    reject(retryInterrupt&&error instanceof Error&&error.name==='AbortError'
     ?Error('模型请求已中断，请重试。'):error)
   })
  })
 }
}

/** One session, never journaled. Only validated replies enter the cache. A real RPC may
 * remain pending beyond our cancellation grace period, so it is tracked separately. */
export class WorldlineWork extends LineRequestGuard {
 private cache:{[K in Stage]:Cache<Replies[K]>}={
  timeline:{key:'',parts:new Map(),splits:new Set(),omitted:new Set()},
  grouping:{key:'',parts:new Map(),splits:new Set(),omitted:new Set()}
 }
 private gapKey=''
 // Pause ends the retry window. Resume can retain refusals only against
 // exactly the same signed catalogue, never remap them to a new plan.
 private filteredCatalogue=new Map<string,'refused'|'unresolved'>()
 private resumingFiltered=false
 get catalogueHeld(){return this.filteredCatalogue.size>0}
 get canRetainRanges(){return ![...this.filteredCatalogue.values()].includes('unresolved')}
 retainPausedRanges(){this.resumingFiltered=this.catalogueHeld}
 allowCatalogueRetry(){this.filteredCatalogue.clear();this.resumingFiltered=false}
 private checkedGaps=new Set<string>()
 get verifiedGaps():ReadonlySet<string>{return this.checkedGaps}
 gapCoverage(key:string){
  if(this.gapKey!==key){this.gapKey=key;this.checkedGaps.clear()}
  return this.checkedGaps
 }
 private state?:WorldProgress
 private repeats=0
 // Bound world event extraction and empty-chapter checks like the catalogues.
 // Narrative and outline calls have separate guards and keep their own limits.
 protected override get timeoutMs():number{return 120000}
 view(){return this.state&&{...this.state,...(this.uncertain?{uncertain:true}:{})}}
 private update(change:Partial<WorldProgress>){
  if(this.state){Object.assign(this.state,change);this.notify()}
 }
 reset(){
  this.allowCatalogueRetry()
  for(const saved of Object.values(this.cache)){saved.parts.clear();saved.splits.clear();saved.omitted.clear()}
  this.checkedGaps.clear()
  if(!this.uncertain)this.state=undefined
  this.repeats=0
 }
 show(stage:WorldProgress['stage']){
  if(this.state?.stage===stage)return
  this.state={stage,done:0,total:0,completed:0,batches:0,active:0,startedAt:Date.now()}
  this.notify()
 }
 retry(retry:number){
  this.repeats=retry
  this.update({retry:retry||undefined})
 }
 async run<K extends Stage,T>(stage:K,key:string,segments:T[][],check:()=>void,
  dispatch:(segment:T[],track:(attempt:number)=>void)=>Promise<Replies[K]>,fatal:(error:unknown)=>boolean,confirmCredit?:()=>void,
  failed?:(attempt:number)=>void,onFiltered?:(rows:T[])=>void){
  if(this.uncertain)throw new WorldlineTimeout()
  const saved:Cache<Replies[K]>=this.cache[stage]
  const reused=saved.key===key
  if(this.resumingFiltered){
   const prefix=stage+'.'
   if(!reused||!onFiltered||confirmCredit||!this.canRetainRanges||[...this.filteredCatalogue.keys()].some(r=>!r.startsWith(prefix)))
    throw Error('模型配置或授权已变化，无法沿用已暂停的受限范围')
   for(const range of this.filteredCatalogue.keys())saved.omitted.add(range.slice(prefix.length))
   this.allowCatalogueRetry()
  }
  if(!reused){saved.parts.clear();saved.splits.clear();saved.omitted.clear();saved.key=key}
  const {parts,splits,omitted}=saved
  type Packet={id:string;rows:T[];depth:number}
  // Paths identify ranges of the original signed plan, never positions in a mutable queue.
  // Rebuild the same leaves across pause/retry, including each packet's local e1..en keys.
  const leaves=({id,rows,depth}:Packet):Packet[]=>{
   if(!splits.has(id))return [{id,rows,depth}]
   const mid=Math.ceil(rows.length/2)
   return [rows.slice(0,mid),rows.slice(mid)].flatMap((child,i)=>leaves({id:id+'.'+i,rows:child,depth:depth+1}))
  }
  const plan=()=>segments.flatMap((rows,i)=>leaves({id:String(i),rows,depth:0}))
  const initial=plan(),sameStage=this.state?.stage===stage&&reused
  if(!sameStage)this.repeats=0
  this.state={stage,startedAt:sameStage?this.state!.startedAt:Date.now(),total:segments.reduce((n,s)=>n+s.length,0),batches:initial.length,
   done:initial.reduce((n,p)=>n+(parts.has(p.id)?p.rows.length:0),0),completed:parts.size,active:0,
   ...(this.repeats?{retry:this.repeats}:{}),...(splits.size?{resized:true}:{})}
  const progress=this.state
  this.notify()
  for(;;){
   check()
   if(this.uncertain)throw new WorldlineTimeout()
   const packets=plan(),queue=packets.filter(p=>!parts.has(p.id)&&!omitted.has(p.id))
   if(!queue.length){
    // Report gaps only when every sibling has settled. A re-entry after a
    // sibling failed must report the same gaps without dispatching them again.
    if(omitted.size&&!onFiltered)throw Error(LINE_CONTENT_FILTERED)
    const results:Replies[K][]=[]
    for(const p of packets){
     if(omitted.has(p.id))onFiltered?.(p.rows)
     else results.push(parts.get(p.id)!)
    }
    return results
   }
   let halt:{error:unknown}|undefined,refused:Error|undefined
   const smaller:string[]=[]
   const fail=(error:unknown)=>{
    if(!halt||fatal(error)&&(!fatal(halt.error)||halt.error instanceof WorldlineTimeout))halt={error}
   }
   const worker=async(single=false)=>{
    while(!halt&&!smaller.length&&!this.uncertain){
     const packet=queue.shift()
     if(!packet)return
     const {id,rows,depth}=packet
     const range=stage+'.'+id
     let attempt=0
     progress.active++;this.notify()
     try{
      check()
      const reply=await dispatch(rows,n=>{
       attempt=n
       if(this.filteredCatalogue.has(range))this.filteredCatalogue.set(range,'unresolved')
      })
      check()
      parts.set(id,reply)
      this.filteredCatalogue.delete(range)
      progress.completed++;progress.done+=rows.length
     }catch(error){
      check()
      // Only a settled timeout or unusable output can benefit from smaller packets.
      // Never fan out on transport, account, grant or storage failures.
      const capacity=error instanceof Error&&error.message===WORLD_CATALOGUE_CAPACITY
      const shrink=error instanceof WorldlineTimeout?error.settled:
       !fatal(error)&&error instanceof Error&&/^模型(?:返回结构不完整|返回结构或类别无效|未返回可解析的 JSON|输出未完整结束|未返回可用的世界线)/u.test(error.message)
      if(attempt>0&&error instanceof Error&&error.message===LINE_CONTENT_FILTERED&&error.name!=='AbortError'&&!fatal(error)){
       // An exhausted refusal neither counts as a reply nor consumes the
       // retry budget of other ranges. A credit probe must still succeed.
       if(onFiltered&&!single&&attempt>IMPORT_AUTO_RETRIES){
        omitted.add(id)
        this.filteredCatalogue.delete(range)
        continue
       }
       this.filteredCatalogue.set(range,'refused')
       // A refusal of one segment does not prevent other approved
       // segments from running. Back off together after the pool drains.
       if(onFiltered&&!single){
        failed?.(attempt);refused=error;continue
       }
      }
      if(!this.filteredCatalogue.has(range)&&attempt<=IMPORT_AUTO_RETRIES&&depth<2&&(capacity?rows.length>1:shrink&&rows.length>8))smaller.push(id)
      else {failed?.(attempt);fail(error)}
     }
     finally{progress.active--;this.notify()}
     if(single){
      if(parts.has(id)){confirmCredit?.();confirmCredit=undefined}
      return
     }
    }
   }
   // Drain siblings before splitting: a simultaneous account denial takes priority.
   if(confirmCredit)await worker(true)
   const settled=await Promise.allSettled(Array.from({length:Math.min(concurrency,queue.length)},()=>worker()))
   check()
   const rejected=settled.find(r=>r.status==='rejected')
   if(rejected)throw rejected.reason
   if(halt&&fatal(halt.error))throw halt.error
   if(this.uncertain)throw new WorldlineTimeout()
   if(smaller.length){
    for(const id of smaller)splits.add(id)
    this.update({batches:progress.batches+smaller.length,resized:true})
   }
   if(halt)throw halt.error
   if(refused)throw refused
  }
 }
}
