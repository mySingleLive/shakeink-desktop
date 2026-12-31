"use client"

import {useEffect,useId,useRef,useState,type ReactNode} from 'react'
import {ChevronLeft,CircleAlert,Clock3,FileText,Info,Pause,Play,RefreshCw,RotateCcw,ShieldCheck,Sparkles} from 'lucide-react'
import {IMPORT_LABELS,IMPORT_TARGETS,type ImportKind,type ImportRecognitionView,type ImportView} from '@desktop/shared/novel-import'
import {mutateNovelRecognition,refreshNovelRecognition,useNovelImportStore} from '@/lib/desktop/novel-import'
import {Button} from '@/components/ui/button'
import {SelectField} from '@/components/ui/select-field'
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog'

function Book({badge,warning}:{badge?:ReactNode;warning:boolean}){
 const id=useId()
 return <div className="ni-rec-art" aria-hidden="true">
  <svg viewBox="0 0 320 144">
   <defs>
    <linearGradient id={id+'range'} x1="0" y1="0" x2="0" y2="1">
     <stop stopColor="var(--ni-mountain)" stopOpacity=".24"/><stop offset="1" stopColor="var(--ni-mountain)" stopOpacity="0"/>
    </linearGradient>
    <linearGradient id={id+'mist'}>
     <stop stopColor="var(--ni-mountain)" stopOpacity="0"/><stop offset=".26" stopColor="var(--ni-mountain)" stopOpacity=".52"/>
     <stop offset=".74" stopColor="var(--ni-mountain)" stopOpacity=".52"/><stop offset="1" stopColor="var(--ni-mountain)" stopOpacity="0"/>
    </linearGradient>
    <linearGradient id={id+'moon'} x2="0" y2="1">
     <stop stopColor="var(--ni-sun)" stopOpacity=".36"/><stop offset="1" stopColor="var(--ni-sun)" stopOpacity=".03"/>
    </linearGradient>
    <g id={id+'page'} strokeLinejoin="round" strokeLinecap="round">
     <path d="M160 62Q175 49 204 52L204 101Q180 98 160 110Z" stroke="currentColor" fill="var(--ni-leaf-top)" strokeWidth="1.85"/>
     <path d="M169 68Q178 62 195 62M169 76Q181 70 195 70M169 84Q177 80 189 79" fill="none" stroke="currentColor" strokeOpacity=".7" strokeWidth="1.55"/>
    </g>
    <path id={id+'star'} d="M0 -6Q1 -1 5 0Q1 1 0 6Q-1 1 -5 0Q-1 -1 0 -6Z" fill="var(--ni-sun)"/>
   </defs>
   <circle cx="202" cy="41" r="21" fill={'url(#'+id+'moon)'}/>
   <g fill={'url(#'+id+'range)'} stroke={'url(#'+id+'mist)'} strokeWidth=".8" strokeLinejoin="round">
    <path d="M8 104L29 98 50 84 58 87 82 69 90 71 111 50 128 66 143 65 160 76 180 61 196 72 215 58 232 73 242 71 258 85 267 83 280 93 309 104"/>
    <path d="M23 109L54 98 61 99 87 83 95 88 107 84 121 93 172 85 201 86 218 76 226 82 232 80 254 96 262 94 298 109"/>
   </g>
   <g fill="none" stroke={'url(#'+id+'mist)'} strokeLinecap="round">
    <path d="M20 110H300M33 115H94M229 115H290M82 120H236M133 125H191"/>
    <path className="ni-rec-air" d="M46 59H85M64 55H96M215 47H255M238 42H270"/>
   </g>
   <path d="M92 33Q97 32 100 36Q101 31 106 30M108 41Q111 40 113 43Q114 40 117 39" opacity=".8" stroke="var(--ni-sun)" strokeWidth="1.2" fill="none" strokeLinecap="round"/>
   <g color="var(--ni-bookline)" strokeLinejoin="round" strokeLinecap="round">
    <path d="M160 75Q139 56 108 61V109Q133 106 156 115H164Q187 106 212 109V61Q182 56 160 75Z" fill="var(--ni-leaf)" stroke="var(--ni-edge)" strokeWidth="2"/>
    <path d="M160 70Q139 54 112 57V105Q135 102 160 113Q185 102 208 105V57Q180 54 160 70Z" fill="var(--ni-leaf)" stroke="var(--ni-edge)" strokeWidth="1.5"/>
    <use href={'#'+id+'page'} transform="translate(320 0) scale(-1 1)"/>
    <use href={'#'+id+'page'}/>
    <path d="M128 52V69L132 65 136 68V53" fill="var(--primary)" stroke="var(--ni-edge)" strokeWidth=".6"/>
    <use href={'#'+id+'page'} className="ni-rec-turn ni-rec-back"/>
    <use href={'#'+id+'page'} className="ni-rec-turn"/>
    <path d="M160 64V110" stroke="var(--ni-edge)" strokeWidth="1.6"/>
   </g>
   <g transform="translate(126 26)"><use href={'#'+id+'star'} className="ni-rec-speck"/></g>
   <g transform="translate(230 62) scale(.85)"><use href={'#'+id+'star'} className="ni-rec-speck ni-rec-late"/></g>
   <g transform="translate(87 78) scale(.7)"><use href={'#'+id+'star'} className="ni-rec-speck"/></g>
  </svg>
  {badge&&<span className="ni-rec-badge" data-warning={warning}>{badge}</span>}
 </div>
}

function Note({children,warning=false}:{children:ReactNode;warning?:boolean}){
 return <div className="ni-rec-note" data-warning={warning}>{warning?<CircleAlert/>:<Info/>}<span>{children}</span></div>
}
function format(ms:number){
 const seconds=Math.floor(Math.max(ms,0)/1000)
 return [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
}
function localTime(ms:number){
 const d=new Date(ms)
 return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':')
}

// Only the clock runs locally. Confirmed counts and the last batch time come from the controller.
function Meter({run,active}:{run:ImportRecognitionView;active:boolean}){
 const {elapsedMs,done,total,stage,runId,lastProgressAt}=run
 const [clock,setClock]=useState({elapsed:elapsedMs,now:Date.now()})
 useEffect(()=>{
  if(!active)return
  const start=performance.now()
  const tick=()=>setClock({elapsed:elapsedMs+performance.now()-start,now:Date.now()})
  tick()
  const handle=setInterval(tick,500)
  return ()=>clearInterval(handle)
 },[active,runId,elapsedMs])
 const structure=stage==='structure',proseCheck=stage==='classify'?run.proseCheck:undefined
 const progress=structure?run.structure:proseCheck??run
 const count=progress?.done??0,max=progress?.total??0,fixed=max>0&&(structure||count>0)
 const pendingCount=structure&&active?run.structure?.pendingCount:undefined
 const wait=clock.now-lastProgressAt,slow=active&&wait>=30000
 return <>
  <div className="ni-rec-meter">
   <div className="ni-rec-stats">
    <span>{structure
     ?fixed?<>已确认 <strong>{count}</strong> / {max} 个卷章候选</>:'文件内容已分类'
     :proseCheck?<>模型已核对 <strong>{count}</strong> / {max} 个片段</>
     :!total?'正在核对片段':!done&&active?'等待首批结果':<>已处理 <strong>{done}</strong> / {total} 个片段</>}</span>
    <span className="ni-rec-clock"><Clock3/>已用时 <time>{format(active?Math.max(clock.elapsed,elapsedMs):elapsedMs)}</time></span>
   </div>
   {(active||fixed)&&<div className="ni-rec-track" role="progressbar" aria-label={structure?'核对卷章':proseCheck?'模型核对正文片段':'处理文件片段'}
    aria-valuenow={fixed?count:undefined} aria-valuemax={fixed?max:undefined} aria-valuemin={fixed?0:undefined}>
    <div style={fixed?{width:100*count/max+'%'}:undefined}/>
   </div>}
   {!!pendingCount&&<div className="ni-rec-batch">
    <span>本批正在核对 {pendingCount} 个候选</span>
    <span>已等待 {format(wait)}</span>
   </div>}
   {structure&&run.structure&&<div className="ni-rec-confirmations">
    {total>0&&<span>已处理 {done} / {total} 个片段</span>}
    {run.structure.lastConfirmedAt?<span>最近确认 {localTime(run.structure.lastConfirmedAt)}</span>:
     active&&!count&&!pendingCount&&<span>等待首批确认</span>}
    {run.structure.retries>0&&<span>已重试 {run.structure.retries} 次</span>}
   </div>}
  </div>
  <div className="ni-rec-live" role="status" aria-atomic="true">{slow?'暂未收到新结果。你可以继续等待或暂停识别。':''}</div>
  {slow&&<Note warning>{!pendingCount&&<>已等待 {format(wait)}，</>}尚未收到{count||structure?'新的识别结果':'首批结果'}。你可以继续等待或暂停识别。</Note>}
 </>
}

type UnitChoice=ImportKind|'excluded'
const otherKinds=IMPORT_TARGETS.map(value=>({value,label:IMPORT_LABELS[value]}))
/** Keyed by revision and range. Neither the selection nor a delayed source read can move to the next unit. */
function ReviewUnit({view,unit,disabled,onConfirm,onCancel}:{view:ImportView;unit:NonNullable<ImportView['reviewUnit']>;disabled:boolean;onConfirm(kind:UnitChoice):void;onCancel():void}){
 const {id,revision}=view,{fileId,start,end}=unit
 const [text,setText]=useState<string>()
 const [failed,setFailed]=useState(false)
 const [attempt,setAttempt]=useState(0)
 const [kind,setKind]=useState<UnitChoice>()
 const error=useNovelImportStore(s=>s.error)
 useEffect(()=>{
  let live=true
  const fail=()=>{if(live){live=false;setFailed(true)}}
  const timer=setTimeout(fail,8000)
  void (async()=>{
   const result=await window.desktop?.novelImport({type:'read-source',id,fileId,offset:start,limit:end-start})
   const source=result?.source
   if(result?.view?.id!==id||result.view.revision!==revision||source?.fileId!==fileId||source.offset!==start||source.text.length!==end-start)return fail()
   if(live)setText(source.text)
  })().catch(fail).finally(()=>clearTimeout(timer))
  return ()=>{live=false;clearTimeout(timer)}
 },[id,revision,fileId,start,end,attempt])
 const blocked=disabled||text===undefined
 return <>
  <DialogHeader>
   <DialogTitle>核对待分类片段</DialogTitle>
   <DialogDescription>{view.files.find(f=>f.id===fileId)?.name} · 第 {start+1}–{end} 个字符</DialogDescription>
  </DialogHeader>
  {failed?<div role="alert">暂时无法读取片段。<Button variant="ghost" onClick={()=>{setFailed(false);setAttempt(n=>n+1)}}>重新读取</Button></div>:
   <pre className="ni-review-text" tabIndex={0}>{text===undefined?'正在读取片段…':text.trim()?text:'此片段仅含空白字符。'}</pre>}
  <div className="ni-review-choices" role="group" aria-label="片段类别">
   {(['body','excluded'] as const).map(value=><Button key={value} variant={kind===value?'default':'outline'} aria-pressed={kind===value} disabled={blocked} onClick={()=>setKind(value)}>{value==='body'?'正文':'排除'}</Button>)}
   <SelectField ariaLabel="其他类别" value={kind&&kind!=='body'&&kind!=='excluded'?kind:''} placeholder="其他类别" options={otherKinds} disabled={blocked} onValueChange={value=>setKind(value as ImportKind)}/>
  </div>
  <p className="ni-review-hint">{kind==='excluded'?'排除后，此片段不会导入作品。原文件保持不变。':'请为当前片段选择类别。确认后会显示下一个待分类片段。'}</p>
  {error&&<div role="alert">{error}</div>}
  <DialogFooter>
   <Button variant="outline" disabled={disabled} onClick={onCancel}>取消</Button>
   <Button disabled={blocked||!kind} onClick={()=>kind&&onConfirm(kind)}>确认分类</Button>
  </DialogFooter>
 </>
}

/** Only step 4 owns these authorizations. A pause here must resume classification, never analysis. */
export function NovelImportRecognition({view,busy,onClose,onPending}:{view:ImportView;busy:boolean;onClose():void;onPending(value:boolean):void}){
 const {id,recognition:run,recognitionIncomplete:partial}=view
 const files=view.files.filter(f=>f.included),unknown=files.reduce((n,f)=>n+f.unknownCount,0)
 const model=view.models.text,unit=view.reviewUnit,local=view.canUseWholeBody&&files.length===1&&!unit
 const [confirmation,setConfirmation]=useState<ImportView>()
 const [reviewing,setReviewing]=useState(false)
 useEffect(()=>{if(!unit||run)setReviewing(false)},[unit,run])
 const submitting=useRef(false)
 const [pending,setPending]=useState('')
 const send=async(change:Parameters<typeof mutateNovelRecognition>[1],scope=view)=>{
  if(submitting.current||busy)return
  submitting.current=true
  onPending(true)
  setPending(change.type)
  try{await mutateNovelRecognition(scope,change)}
  finally{submitting.current=false;onPending(false);setPending('')}
 }
 const disabled=busy||!!pending
 const state=pending==='pause'&&run?.state==='running'?'pausing':run?.state
 const active=state==='running',structure=run?.stage==='structure'
 const proseCheck=run?.stage==='classify'?run.proseCheck:undefined
 const polling=active||state==='pausing'||state==='uncertain'
 const [refreshing,setRefreshing]=useState(false)
 const [refreshMessage,setRefreshMessage]=useState('')
 useEffect(()=>{
  setRefreshMessage('')
  if(!polling)return
  let waiting=false,disposed=false
  const handle=setInterval(async()=>{
   if(waiting)return
   waiting=true
   const ok=await refreshNovelRecognition(id)
   waiting=false
   if(!disposed)setRefreshMessage(ok?'':'暂未获取到最新状态，稍后会自动刷新。')
  },5000)
  return ()=>{disposed=true;clearInterval(handle)}
 },[id,polling,state])
 const refresh=async()=>{
  if(refreshing)return
  setRefreshing(true)
  const ok=await refreshNovelRecognition(id)
  setRefreshing(false)
  setRefreshMessage(ok?'已刷新，仍在等待停止确认。':'暂未获取到最新状态，请稍后重试。')
 }
 const back=<Button variant="ghost" disabled={disabled} onClick={()=>void send({type:'wizard-review-sources'})}><ChevronLeft/>返回核对文件</Button>
 const safe=<span><ShieldCheck/>原文件不会被修改</span>
 let title:string,detail:string,note:ReactNode,buttons:ReactNode,badge:ReactNode
 const warning=state==='uncertain'||state==='failed'||state==='timeout'
 if(!run&&view.recognitionNeedsStructure){
  title='文件内容已分类'
  detail='还需要确认卷名和章节边界。仅按本地结果继续时，部分章节可能合并。'
  note=<Note>{model?`允许后，将向文本模型「${model.name}」发送核对卷章所需的内容，可能产生费用。已确认的片段无需重新分类。`:'尚未配置文本模型，可以使用本地卷章结果继续导入。'}</Note>
  buttons=<>{back}
   <Button variant="outline" disabled={disabled} onClick={()=>void send({type:'wizard-keep-local'})}>仅按本地结果继续</Button>
   {model&&<Button disabled={disabled||!view.recognitionModelKey} onClick={()=>void send({type:'classify',mode:'ai',consent:true,structureOnly:true})}><Sparkles/>{pending==='classify'?'正在启动…':'允许识别卷章'}</Button>}
  </>
 }else if(!run){
  title=partial?`还有 ${unknown} 个片段待分类`:'需要确认文件内容'
  detail=unit?'可以逐一确认片段类别，或排除不需要导入的内容。':partial?'部分片段未能确定类别。你可以返回核对文件'+(model?'，或重新识别。':'。'):
   !unknown?'请返回核对文件，确认来源可读且已完成必要的检查。':
   `还有 ${unknown} 个片段尚未分类。`+(model?'识别后，你可以选择要导入的内容。':local?'如果这份文件只有正文，可以直接在本机归类。':'请返回核对文件，或配置文本模型后再识别。')
  note=<>
   <div className="ni-rec-file"><FileText/><span>{files.length===1&&files[0].name+' · '}{files.length} 个文件</span></div>
   {!model?<Note>尚未配置文本模型。</Note>:unknown>0&&<Note>{partial?
    `将向文本模型「${model.name}」重新发送未确定的片段。必要时会重发纳入的文件内容并核对卷章，可能重复计费。`:
    `允许后，长篇作品会先在本机检查。应用会向文本模型「${model.name}」发送部分片段或纳入文件的全部内容，用于分类和识别卷章，可能产生费用。若模型不可用，只有本机能完整核验正文和章节时才会采用本机结果。`}</Note>}
  </>
  buttons=<>{back}
   {unit&&<Button variant="outline" disabled={disabled} onClick={()=>setReviewing(true)}><FileText/>核对待分类片段</Button>}
   {local&&<Button variant="outline" disabled={disabled} onClick={()=>setConfirmation(view)}><FileText/>整篇设为正文</Button>}
   {model&&unknown>0&&<Button disabled={disabled||!view.recognitionModelKey} onClick={()=>void send({type:'classify',mode:'ai',consent:true})}><Sparkles/>{pending==='classify'?'正在启动…':partial?'允许重新识别':'允许识别'}</Button>}
  </>
 }else if(active){
  title=structure?'正在核对卷章结构':proseCheck?'正在核对正文片段':'正在识别文件内容'
  detail=structure?'核对卷名和章节边界后，即可选择要导入的内容。':proseCheck?
   '本机已检查原文，模型正在核对开头、中段和结尾的片段。':'完成后，你可以选择要导入的正文、大纲和设定。'
  buttons=<>{safe}<Button variant="outline" disabled={disabled} onClick={()=>void send({type:'pause'})}><Pause/>暂停识别</Button></>
 }else if(state==='pausing'){
  title='正在暂停识别'
  detail='正在停止当前请求，已处理的结果会保留在本次导入中。'
  badge=<Pause/>
  buttons=<>{safe}<Button variant="outline" disabled><Pause/>正在暂停…</Button></>
 }else if(state==='uncertain'){
  title='暂时无法确认请求是否已停止'
  detail='为避免重复调用，暂时无法重试。你可以查看最新状态，或结束这次导入。'
  badge=<CircleAlert/>
  note=<Note warning>已发出的请求仍可能产生费用。结束导入将删除本次进度。</Note>
  buttons=<><Button variant="ghost" onClick={onClose}>结束导入</Button><Button variant="outline" disabled={refreshing} onClick={()=>void refresh()}><RefreshCw/>{refreshing?'正在刷新…':'查看最新状态'}</Button></>
 }else{
  const paused=state==='paused'
  title=paused?'识别已暂停':state==='timeout'?'识别超时':'识别已中断'
  badge=paused?<Pause/>:state==='timeout'?<Clock3/>:<CircleAlert/>
  detail=run.done||run.structure?.done||proseCheck?.done?'已处理的结果保留在本次导入中。':'还没有收到首批结果。'
  note=<>
   {!paused&&<Note warning>{view.error||view.wizard?.stepError||(state==='timeout'?'模型未能及时返回结果。':'当前请求未完成，请重试或返回核对文件。')}</Note>}
   <Note>{!model?'尚未配置文本模型。请先配置模型，再继续识别。':structure?
    `继续后，将向文本模型「${model.name}」重新发送核对卷章所需的内容，可能重复计费。`:
    `继续后会向文本模型「${model.name}」发送未完成的片段，必要时核对卷章。无法沿用进度时会重发纳入的文件内容，可能重复计费。`}</Note>
  </>
  buttons=<>{back}<Button disabled={disabled||!model||!view.recognitionModelKey} onClick={()=>void send({type:'resume',consent:true})}>
   {paused?<Play/>:<RotateCcw/>}{pending==='resume'?'正在启动…':paused?'继续识别':'重试识别'}
  </Button></>
 }
 return <>
  <div className="ni-body ni-recognition" data-active={active}>
   <div className="ni-rec-center">
    <Book warning={warning} badge={badge}/>
    <div role="status" aria-atomic="true"><h3>{title}</h3></div>
    <p>{detail}</p>
    {run&&<Meter run={run} active={active}/>}
    {note}
    {polling&&refreshMessage&&<div role="status"><Note>{refreshMessage}</Note></div>}
   </div>
  </div>
  <footer className="ni-footer ni-rec-footer">{buttons}</footer>
  {reviewing&&unit&&!run&&<Dialog open onOpenChange={open=>{if(!open&&!disabled)setReviewing(false)}}>
   <DialogContent className="ni-close-confirm ni-review-unit" showCloseButton={false} forceOverlay>
    <ReviewUnit key={JSON.stringify([id,view.revision,unit.fileId,unit.start,unit.end])} view={view} unit={unit} disabled={disabled}
     onCancel={()=>setReviewing(false)} onConfirm={kind=>void send({type:'wizard-resolve-unit',fileId:unit.fileId,start:unit.start,end:unit.end,kind})}/>
   </DialogContent>
  </Dialog>}
  {local&&!run&&confirmation&&confirmation.revision===view.revision&&<Dialog open onOpenChange={open=>{if(!open)setConfirmation(undefined)}}>
   <DialogContent className="ni-close-confirm ni-confirm-body" showCloseButton={false} forceOverlay>
    <DialogHeader>
     <DialogTitle>整篇设为正文？</DialogTitle>
     <DialogDescription>将「{files[0].name}」中所有内容作为正文，包括可能存在的简介和附记。如果无法在本机识别卷章，将按一章导入。<br/><br/>这一步不会向模型发送内容。默认关闭根据正文补充设定与剧情。</DialogDescription>
    </DialogHeader>
    <DialogFooter>
     <Button variant="outline" onClick={()=>setConfirmation(undefined)}>取消</Button>
     <Button disabled={disabled} onClick={()=>{setConfirmation(undefined);void send({type:'wizard-use-body',confirm:true},confirmation)}}>设为正文</Button>
    </DialogFooter>
   </DialogContent>
  </Dialog>}
 </>
}
