import type {ImportImageRunResult,ImportImageStatus} from '@desktop/service/import-image-queue-store'

/** docs/617: renderer-side pacing for the background images of saved imports. Pure, so timings and texts are testable. */
export const IMPORT_IMAGE_PACE={afterImageMs:1500,busyMs:5000,importRunningMs:10000,errorMinMs:5000,errorMaxMs:60000,refreshMs:8000,idleTimeoutMs:2000} as const

/** How long to wait before asking again; `null` stops work on this novel until the author acts or the app restarts. */
export function nextImportImageDelay(input:{result?:ImportImageRunResult;importRunning?:boolean;errors?:number}):number|null{
 if(input.importRunning)return IMPORT_IMAGE_PACE.importRunningMs
 if(input.errors)return Math.min(IMPORT_IMAGE_PACE.errorMaxMs,IMPORT_IMAGE_PACE.errorMinMs*2**(input.errors-1))
 switch(input.result){
  case 'done':case 'skipped':case 'failed':return IMPORT_IMAGE_PACE.afterImageMs
  case 'busy':case 'stopped':return IMPORT_IMAGE_PACE.busyMs
  default:return null
 }
}

export const importImageProcessed=(s:ImportImageStatus)=>s.done+s.skipped+s.failed
function skippedImages(s:ImportImageStatus){
 if(!s.skipped)return ''
 const reasons=s.skipReasons
 if(!reasons)return `跳过 ${s.skipped} 张`
 const details=[reasons.exists&&`已有图片 ${reasons.exists} 张`,reasons['no-look']&&`缺少线索 ${reasons['no-look']} 张`,reasons.missing&&`条目已删除 ${reasons.missing} 张`].filter(Boolean)
 return `跳过 ${s.skipped} 张`+(details.length?'（'+details.join('，')+'）':'')
}
/** The notice text for one novel's queue. Every number comes from the stored status. */
export function importImageNotice(title:string,s:ImportImageStatus):{title:string;description:string}|null{
 const book=`《${title||'未命名作品'}》`,progress=`${importImageProcessed(s)} / ${s.total}`
 if(s.state==='none')return null
 if(s.state==='paused'&&s.paused==='model')return {title:'图像模型配置已变化，后台生成导入图片已暂停',description:s.currentModelName?`${book}还有 ${s.pending} 张未生成。可改用当前图像模型 ${s.currentModelName} 继续。`:`${book}还有 ${s.pending} 张未生成。请先在设置中配置图像模型。`}
 if(s.state==='paused')return {title:`已暂停后台生成导入图片（${progress}）`,description:`${book}还有 ${s.pending} 张未生成。`}
 const counts=[`已生成 ${s.done} 张`,s.skipped&&`跳过 ${s.skipped} 张`,s.failed&&`失败 ${s.failed} 张`].filter(Boolean).join('，')
 if(s.state==='active')return {title:`正在后台生成${book}的导入图片 ${progress}`,description:s.skipped||s.failed?counts+'。':'空闲时逐张生成，生成的图片显示在对应面板。'}
 const extra=[s.failed?`${s.failed} 张未生成，可在对应面板重新生成`:'',skippedImages(s)].filter(Boolean).join('；')
 return {title:`${book}导入图片已生成 ${s.done} 张`,description:extra?extra+'。':'生成的图片显示在对应面板。'}
}

/** Query keys the panels read; refreshed at most once per window while images arrive. */
export const importImageQueryKeys=(novelId:string)=>[['characters',novelId],['character-images',novelId],['items',novelId],['item-images',novelId],['scenes',novelId],['scene-images',novelId]] as const
export function createRefreshThrottle(refresh:()=>void,windowMs:number=IMPORT_IMAGE_PACE.refreshMs,now:()=>number=Date.now,later:(run:()=>void,ms:number)=>unknown=setTimeout){
 let last=-Infinity,scheduled=false
 return {
  hit(){const t=now();if(t-last>=windowMs){last=t;refresh();return}if(scheduled)return;scheduled=true;later(()=>{scheduled=false;last=now();refresh()},windowMs-(t-last))},
  flush(){last=now();refresh()},
 }
}

/** docs/619: the bottom-right notice dock. Kinds match the former sonner toast ids, so a kind change means a new notice. */
export type ImportImageNoticeKind='active'|'paused-user'|'paused-model'|'paused-model-current'|'finished'
export function importImageNoticeKind(s:ImportImageStatus):ImportImageNoticeKind|null{
 if(s.state==='none')return null
 if(s.state==='paused')return s.paused==='model'?(s.currentModelName?'paused-model-current':'paused-model'):'paused-user'
 return s.state
}
/** The pill's accessible name and tooltip; every state can be collapsed (user 2026-12-07). */
export function importImagePillLabel(title:string,s:ImportImageStatus){
 const book=`《${title||'未命名作品'}》`,progress=`${importImageProcessed(s)} / ${s.total}`
 if(s.state==='paused')return s.paused==='model'?`图像模型配置已变化，${book}的导入图片已暂停 ${progress}，点击展开`:`已暂停后台生成${book}的导入图片 ${progress}，点击展开`
 if(s.state==='finished')return `${book}导入图片已生成 ${s.done} 张${s.failed?`，${s.failed} 张未生成`:''}，点击展开`
 return `正在后台生成${book}的导入图片 ${progress}，点击展开`
}
export const importImageProgress=(s:ImportImageStatus)=>s.total>0?Math.min(1,importImageProcessed(s)/s.total):0
export const IMPORT_IMAGE_DOCK={margin:16,gap:8,minTop:60,rounds:4,cardWidth:400,pillWidth:104,pillHeight:28,finishedMs:8000} as const

/** The dock as distances from the viewport's right and bottom edges. */
export type DockRect={right:number;bottom:number;width:number;height:number}
/** An obstacle in viewport coordinates; only its top edge decides the lift. */
export type DockObstacle={top:number;height:number}
/** Lifts the dock above the controls under it (design: 8 px above the control's top edge). Further rounds try to clear
 * controls the lift lands on; when that is impossible the first lift wins, since it clears what sits at the bottom edge
 * (the composer, panel footers). Only a lift into the title bar keeps the last result. */
export function resolveDockBottom(input:{viewportHeight:number;dockWidth:number;dockHeight:number;previous?:number;probe:(rect:DockRect)=>DockObstacle[]}):number{
 const {margin,gap,minTop,rounds}=IMPORT_IMAGE_DOCK,fallback=input.previous??margin
 let bottom:number=margin,firstLift:number|undefined
 for(let round=0;round<rounds;round++){
  const obstacles=input.probe({right:margin,bottom,width:input.dockWidth,height:input.dockHeight})
  if(!obstacles.length)return bottom
  const next=input.viewportHeight-Math.min(...obstacles.map(o=>o.top))+gap
  if(input.viewportHeight-next-input.dockHeight<minTop)return firstLift??fallback
  bottom=next;firstLift??=next
 }
 return firstLift??fallback
}
