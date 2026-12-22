"use client"
import {useEffect,useLayoutEffect,useRef,useState} from "react"
import {Check,ChevronDown,ImageIcon,Pause} from "lucide-react"
import {Tooltip,TooltipContent,TooltipTrigger} from "@/components/ui/tooltip"
import {IMPORT_IMAGE_DOCK,importImageNotice,importImagePillLabel,importImageProcessed,importImageProgress,resolveDockBottom,type DockObstacle,type DockRect} from "@/lib/desktop/import-image-queue"
import {collapseImportImageNotice,expandImportImageNotice,removeImportImageNotice,useImportImageNotices,type ImportImageNoticeEntry} from "@/lib/desktop/import-image-notices"
import "./import-image-notices.css"

/** docs/619: import-image notices in the app's bottom-right corner. The top-right arrow (隐藏) shrinks any card into a pill
 * in place; clicking the pill expands it again. 取消 ends the work's background images. The column lifts above controls under it (chat composer, panel buttons). */
export type ImportImageControl={action:"pause"}|{action:"resume";useCurrentModel?:true}|{action:"retry"}|{action:"dismiss"}
type Act=(novelId:string,control:ImportImageControl)=>void

const CONTROL='button,a[href],input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"],[role="button"],[role="textbox"]'
const COLS=8,ROWS=4,EDGE=4,GROW=96
function scrollsInside(el:Element){
 for(let p=el.parentElement;p&&p!==document.body&&p!==document.documentElement;p=p.parentElement){const y=getComputedStyle(p).overflowY;if((y==="auto"||y==="scroll")&&p.scrollHeight>p.clientHeight+1)return true}
 return false
}
/** The control plus its outermost ancestor no more than GROW px taller, so a whole composer frame counts, not just its text box. */
function obstacleOf(control:Element){
 const c=control.getBoundingClientRect();let best=control
 // Only ancestors that really enclose the control (fixed or zero-size wrappers do not) and are at most GROW px taller.
 for(let p=control.parentElement;p&&p!==document.body;p=p.parentElement){const r=p.getBoundingClientRect()
  if(r.height<=c.height+GROW&&r.top<=c.top+1&&r.bottom>=c.bottom-1&&r.left<=c.left+1&&r.right>=c.right-1)best=p;else break}
 return best
}
/** The smallest ancestor of a non-control hit that holds a control and is at most BOX px tall, e.g. the chat input box. */
const BOX=160
function controlBox(hit:Element){
 for(let p:Element|null=hit;p&&p!==document.body;p=p.parentElement){if(p.getBoundingClientRect().height>BOX)return null;if(p.querySelector(CONTROL))return p}
 return null
}
/** Controls under the dock rectangle. Content that scrolls, editor internals and tiny hidden inputs are not obstacles. */
function probeControls(dock:HTMLElement,rect:DockRect,found:Set<Element>):DockObstacle[]{
 const w=window.innerWidth,h=window.innerHeight,left=w-rect.right-rect.width-EDGE,top=h-rect.bottom-rect.height-EDGE,width=rect.width+2*EDGE,height=rect.height+2*EDGE
 const seen=new Set<Element>(),out:DockObstacle[]=[]
 for(let i=0;i<COLS;i++)for(let j=0;j<ROWS;j++){
  const x=left+width*(i+.5)/COLS,y=top+height*(j+.5)/ROWS
  const hit=document.elementsFromPoint(x,y).find(el=>!dock.contains(el))
  // A control, or a small box that holds controls (the padding and border of the chat input box between its buttons).
  const control=hit?.closest(CONTROL)??(hit?controlBox(hit):null)
  if(!control||seen.has(control)||dock.contains(control))continue
  seen.add(control)
  const r=control.getBoundingClientRect()
  if(r.width<4||r.height<4||control.closest(".monaco-editor")||scrollsInside(control))continue
  const box=obstacleOf(control),b=box.getBoundingClientRect();found.add(box);out.push({top:b.top,height:b.height})
 }
 return out
}
/** A modal is open (project Dialog/AlertDialog are Base UI; some have no overlay element). The dock then stays put and is inert. */
const modalOpen=()=>!!document.querySelector('[data-slot="dialog-content"],[data-slot="dialog-overlay"],[role="alertdialog"]')||getComputedStyle(document.body).pointerEvents==="none"

export function ImportImageNotices({onAct}:{onAct:Act}){
 const entries=useImportImageNotices(state=>state.entries)
 const dock=useRef<HTMLDivElement>(null),bottomRef=useRef<number>(IMPORT_IMAGE_DOCK.margin)
 const [bottom,setBottom]=useState<number>(IMPORT_IMAGE_DOCK.margin)
 const [blocked,setBlocked]=useState(false)
 // Each new notice is announced once; progress updates and removals never change the text.
 const [live,setLive]=useState(""),lastSeq=useRef(0)
 useLayoutEffect(()=>{const newest=entries.reduce<ImportImageNoticeEntry|null>((a,e)=>!a||e.seq>a.seq?e:a,null)
  if(newest&&newest.seq>lastSeq.current){lastSeq.current=newest.seq;setLive(newest.announcement)}},[entries])
 const has=entries.length>0
 // Where focus was before it entered the dock, so a card that goes away (取消, auto close) does not leave focus on <body>.
 const returnTo=useRef<HTMLElement|null>(null)
 useEffect(()=>{const node=dock.current;if(!node)return
  const enter=(event:FocusEvent)=>{const from=event.relatedTarget;if(from instanceof HTMLElement&&!node.contains(from))returnTo.current=from}
  node.addEventListener("focusin",enter);return ()=>node.removeEventListener("focusin",enter)},[])
 useLayoutEffect(()=>{if(document.activeElement!==document.body||!returnTo.current)return
  const target=returnTo.current.isConnected?returnTo.current:document.querySelector<HTMLElement>(".chat-composer-editable");returnTo.current=null
  target?.focus({preventScroll:true})},[entries])
 useEffect(()=>{
  const node=dock.current;if(!node||!has)return
  let frame=0;const watched=new Set<Element>()
  const obstacles=new ResizeObserver(()=>schedule())
  const run=()=>{
   frame=0;const modal=modalOpen();setBlocked(modal);if(modal)return
   const r=node.getBoundingClientRect();if(!r.width||!r.height)return
   const found=new Set<Element>()
   const next=resolveDockBottom({viewportHeight:window.innerHeight,dockWidth:r.width,dockHeight:r.height,previous:bottomRef.current,probe:rect=>probeControls(node,rect,found)})
   for(const el of watched)if(!found.has(el)){obstacles.unobserve(el);watched.delete(el)}
   for(const el of found)if(!watched.has(el)){obstacles.observe(el);watched.add(el)}
   if(next!==bottomRef.current){bottomRef.current=next;setBottom(next)}
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(run)}
  const self=new ResizeObserver(schedule);self.observe(node)
  const timer=setInterval(schedule,1000)
  // Dialogs mount as portals on <body>; react to them at once instead of waiting for the poll.
  const portals=new MutationObserver(schedule);portals.observe(document.body,{childList:true})
  window.addEventListener("resize",schedule);schedule()
  return ()=>{cancelAnimationFrame(frame);clearInterval(timer);self.disconnect();obstacles.disconnect();portals.disconnect();window.removeEventListener("resize",schedule)}
 },[has])
 return <div ref={dock} className="iin-dock" style={{bottom}} aria-label="后台导入图片" role="region" inert={blocked&&has}>
  <div className="iin-live" aria-live="polite">{live}</div>
  {entries.map(entry=><NoticeCard key={entry.novelId} entry={entry} onAct={onAct}/>)}
 </div>
}

const R=8,C=2*Math.PI*R
function Ring({value,kind}:{value:number;kind:ImportImageNoticeEntry["kind"]}){
 const Glyph=kind==="active"?ImageIcon:kind==="finished"?Check:Pause
 return <span className="iin-ring" aria-hidden="true"><svg viewBox="0 0 20 20"><circle className="iin-ring-track" cx="10" cy="10" r={R}/><circle className="iin-ring-value" cx="10" cy="10" r={R} strokeDasharray={C} strokeDashoffset={C*(1-value)}/></svg><Glyph/></span>
}

function NoticeCard({entry,onAct}:{entry:ImportImageNoticeEntry;onAct:Act}){
 const notice=importImageNotice(entry.title,entry.status)!,{status,kind,collapsed,novelId}=entry
 const full=useRef<HTMLDivElement>(null),pillText=useRef<HTMLSpanElement>(null),pill=useRef<HTMLButtonElement>(null),hide=useRef<HTMLButtonElement>(null),focusNext=useRef<"pill"|"hide"|null>(null)
 const [fullHeight,setFullHeight]=useState<number>()
 const [pillWidth,setPillWidth]=useState<number>(IMPORT_IMAGE_DOCK.pillWidth)
 const [cardWidth,setCardWidth]=useState<number>(IMPORT_IMAGE_DOCK.cardWidth)
 const [hovered,setHovered]=useState(false),[focused,setFocused]=useState(false),held=hovered||focused
 const card=useRef<HTMLDivElement>(null),focusInside=useRef(false),lastKind=useRef(kind)
 useEffect(()=>{if(lastKind.current===kind)return;lastKind.current=kind
  // Status changes never take focus; focus already in this card moves to its main action, never to 取消 (one Enter would
  // delete the queue), else to the collapse arrow.
  if(focusInside.current&&!card.current?.contains(document.activeElement))([...card.current?.querySelectorAll<HTMLButtonElement>(".iin-actions button:not([data-dismiss])")??[]].at(-1)??hide.current)?.focus({preventScroll:true})},[kind])
 useLayoutEffect(()=>{
  const node=full.current;if(!node)return
  const measure=()=>{setFullHeight(node.offsetHeight+2);setCardWidth(Math.min(IMPORT_IMAGE_DOCK.cardWidth,window.innerWidth-2*IMPORT_IMAGE_DOCK.margin))}
  measure();const observer=new ResizeObserver(measure);observer.observe(node)
  window.addEventListener("resize",measure)
  return ()=>{observer.disconnect();window.removeEventListener("resize",measure)}
 },[])
 useLayoutEffect(()=>{
  const text=pillText.current;if(!text)return
  // ring 20 + gap 6 + text + left 4 / right 10 padding + 2 border
  const measure=()=>setPillWidth(Math.max(IMPORT_IMAGE_DOCK.pillWidth,Math.ceil(text.scrollWidth)+42))
  measure();const observer=new ResizeObserver(measure);observer.observe(text);return ()=>observer.disconnect()
 },[])
 useEffect(()=>{const target=focusNext.current==="pill"?pill.current:focusNext.current==="hide"?hide.current:null;focusNext.current=null
  if(target)requestAnimationFrame(()=>target.focus({preventScroll:true}))},[collapsed])
 // A finished notice without failures closes after 8 s, like the former toast; hovering or focusing holds it.
 const autoClose=kind==="finished"&&!status.failed
 useEffect(()=>{if(!autoClose||held)return;const t=setTimeout(()=>removeImportImageNotice(novelId),IMPORT_IMAGE_DOCK.finishedMs);return ()=>clearTimeout(t)},[autoClose,held,novelId,entry.seq])
 const label=importImagePillLabel(entry.title,status),act=(control:ImportImageControl)=>onAct(novelId,control)
 const buttons:[string,()=>void][]=
  // 取消 (dismiss) ends the work's background images for good: the list is deleted and the image in flight is aborted.
  kind==="active"?[["取消",()=>act({action:"dismiss"})],["暂停",()=>act({action:"pause"})]]
  :kind==="paused-user"?[["取消",()=>act({action:"dismiss"})],["继续",()=>act({action:"resume"})]]
  :kind==="paused-model-current"?[["取消",()=>act({action:"dismiss"})],[`使用 ${status.currentModelName} 继续`,()=>act({action:"resume",useCurrentModel:true})]]
  :kind==="paused-model"?[["取消",()=>act({action:"dismiss"})]]
  :status.failed?[["取消",()=>act({action:"dismiss"})],["重试失败项",()=>act({action:"retry"})]]:[]
 return <div className="iin-card" data-kind={kind} data-collapsed={collapsed||undefined}
  style={collapsed?{width:pillWidth,height:IMPORT_IMAGE_DOCK.pillHeight}:{width:cardWidth,height:fullHeight}}
  onPointerEnter={()=>setHovered(true)} onPointerLeave={()=>setHovered(false)} ref={card} onFocus={()=>{focusInside.current=true;setFocused(true)}} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null)){focusInside.current=false;setFocused(false)}}}>
  <div ref={full} className="iin-full" style={{width:cardWidth-2}} inert={collapsed}>
   {/* The down arrow collapses the card into the pill, in every state (user 2026-12-07). */}
   <button ref={hide} type="button" className="iin-collapse" aria-label="隐藏" title="隐藏" onClick={()=>{focusNext.current="pill";collapseImportImageNotice(novelId)}}><ChevronDown/></button>
   <div className="iin-title">{notice.title}</div>
   <div className="iin-row"><div className="iin-description">{notice.description}</div>
    {buttons.length>0&&<div className="iin-actions">{buttons.map(([text,onClick])=><button key={text} type="button" className="iin-button" data-dismiss={text==="取消"||undefined} onClick={onClick}>{text}</button>)}</div>}</div>
  </div>
  {<Tooltip><TooltipTrigger ref={pill} type="button" className="iin-pill" aria-label={label} inert={!collapsed} tabIndex={collapsed?0:-1}
    onClick={()=>{focusNext.current="hide";expandImportImageNotice(novelId)}}>
   <Ring value={importImageProgress(status)} kind={kind}/><span ref={pillText} className="iin-pill-text">{importImageProcessed(status)}/{status.total}</span>
  </TooltipTrigger><TooltipContent side="top" align="end">{label}</TooltipContent></Tooltip>}
 </div>
}
