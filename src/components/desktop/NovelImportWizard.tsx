"use client"

import {useEffect,useRef,useState,type ReactNode} from 'react'
import {AlertTriangle,Check,ChevronDown,ChevronsDownUp,ChevronsUpDown,Images,Search,ChevronRight,Info,CircleAlert,CircleCheck,CircleUserRound,FolderOpen,Gem,Globe,House,Image as ImageIcon,ArrowRight,Layers3,X,LoaderCircle,MapPin,Mountain,Pause,Play,RotateCcw,Sparkles,UserRound} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Dialog,DialogContent,DialogTitle,DialogDescription,DialogFooter} from '@/components/ui/dialog'
import {IMPORT_KINDS,IMPORT_LABELS,IMPORT_TARGETS,type ImportFileView,type ImportKind,type ImportTarget,type ImportView,type ImportWizardView} from '@desktop/shared/novel-import'
import {WIZARD_SETTING_STEPS,type WizardTropeKind,WIZARD_STEP_TITLES,WIZARD_IMAGE_KINDS,WIZARD_IMAGE_OWNER,type WizardCandidate,type WizardImageKind,type WizardStep} from '@desktop/shared/novel-import-wizard'
import {mutateNovelImport,readNovelImportWizardImage} from '@/lib/desktop/novel-import'
import {WIZARD_ENTITY_LABELS,WIZARD_IMAGE_LABELS,wizardAnalyzeButton,wizardImageOptionNote,wizardCandidateMatches,wizardImportButton,wizardProgressText,wizardState,wizardTreeRows,wizardTaskSummary,type DisplayTaskState,wizardVolumeToggle,type WizardEntityKind} from '@/lib/desktop/novel-import-wizard'
import {InfoRow,candidateInfo,Reader,PreviewButton,type PreviewItem} from './NovelImportPreview'
import {ImportCount} from './NovelImportFrame'
import {NovelImportSources} from './NovelImportSources'
import {SceneIdentityDetails} from './SceneIdentityDetails'
import {SelectField} from '@/components/ui/select-field'
import {getTabIcon} from '@/stores/tabs'
import type {SettingType} from '@/generated/prisma/enums'

const ROSTER:Partial<Record<WizardStep,WizardEntityKind>>={'detect-char':'character','detect-scene':'scene','detect-item':'item','detect-world':'world'}
const IMPORTS:Partial<Record<WizardStep,WizardEntityKind>>={'import-char':'character','import-scene':'scene','import-item':'item','import-world':'world'}
const ROLE_LABELS={PROTAGONIST:'主角',SUPPORTING:'配角',ANTAGONIST:'反派'} as const
const IMAGE_ICON:Record<WizardImageKind,typeof CircleUserRound>={avatar:CircleUserRound,portrait:ImageIcon,exterior:Mountain,interior:House,icon:Gem}
const ENTITY_ICON={character:UserRound,scene:MapPin,item:Gem,world:Globe}
/** World candidates use the workbench tree icons, so each setting type has its own icon (docs/506 3R-6). */
const worldIcon=(c?:WizardCandidate)=>c?.kind==='world-setting'&&c.settingType?getTabIcon({type:'setting',settingType:c.settingType as SettingType}):getTabIcon({type:'world'})
const worldTag=(c:WizardCandidate)=>c.kind==='world'?'世界':SETTING_LABELS[c.settingType??'']??''
const SETTING_LABELS:Record<string,string>={LEVEL_SYSTEM:'等级体系',POWER_SYSTEM:'力量体系',CONCEPT:'概念',MAP:'地图',FACTION:'势力',SOCIETY:'社会环境',CULTURE:'人文环境',GEOGRAPHY:'地理',WORLD_HISTORY:'世界历史'}

type Props={view:ImportView&{wizard:ImportWizardView};busy:boolean;onStop():void;onRevise():void;onReviewPdf(file:ImportFileView):void}
const act=(type:string,extra:Record<string,unknown>={})=>mutateNovelImport({type,...extra} as never)
function Footer({children,note}:{children:ReactNode;note?:ReactNode}){return <footer className="ni-footer">{note!==undefined&&<span aria-live="polite">{note}</span>}{children}</footer>}
function Notice({title,children,alert}:{title:ReactNode;children?:ReactNode;alert?:boolean}){return <div className="ni-notice" role={alert?'alert':undefined}><strong>{title}</strong>{children&&<p>{children}</p>}</div>}

function Progress({done,total,label}:{done:number;total:number;label:string}){return <div className="ni-w-prog"><div className="ni-w-bar" role="progressbar" aria-label="导入进度" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{width:`${total?done/total*100:0}%`}}/></div><span id="ni-w-live" aria-live="polite">{label}</span></div>}
/** Permission is never given silently on resume: the author sees what is sent and to which model (05 §3). */
export function ResumeConsent({view}:{view:Props['view']}){
 const reason=view.error&&/重新允许/u.test(view.error)?view.error:undefined
 if(view.phase!=='paused'&&!reason)return null
 const images=/图片/u.test(reason??''),structure=/卷章/u.test(reason??'')
 return <Notice title={reason?'继续导入需要授权':'导入已暂停'}>{images?`继续导入即允许把外观描述发送给图像模型 ${view.models.image?.name??'（未配置）'}。`:structure?`继续导入即允许把来源发送给文本模型 ${view.models.text?.name??'（未配置）'}识别卷章。`:view.models.text?`继续导入即允许把所选章节正文及资料发送给文本模型 ${view.models.text.name}${view.models.review?`与审核模型 ${view.models.review.name}`:''}。`:'继续导入只拷贝资料，不向模型发送内容。'}{reason&&view.phase!=='paused'&&<> <Button size="sm" variant="outline" onClick={()=>void act('resume',images?{consent:true,imageConsent:true}:{consent:true})}>允许并继续</Button></>}</Notice>
}
function SkipStep({view,busy,label='跳过此步骤',count,primary=false}:Pick<Props,'view'|'busy'>&{label?:string;count?:number;primary?:boolean}){
 const [open,setOpen]=useState(false),[skipping,setSkipping]=useState(false)
 const step=view.wizard.step
 const impact=step==='tree'?'将放弃正文、卷章和全部正文推断，只处理已选原资料。没有可保存内容时将结束且不保存。'
  :step==='detect-struct'?'将使用本地识别的结构，下一步可核对卷章。'
  :step==='verify'?'将停止复核，排除缺少必要归属复核的结果，只保存其余有效内容。没有可保存内容时将结束且不保存。'
  :step==='import-world'?'将停止剩余任务。未导入世界下的设定会一并跳过，其余有效结果将保留。'
  :ROSTER[step]?'将放弃本次识别清单，同时跳过这类内容的导入。其他类别仍可继续导入。'
  :('将停止本步剩余任务和自动重试，保留已成功导入的有效内容。'+(count?count+' 项尚未完成，将记录跳过结果。':''))
 return <>
  <Button variant={primary?'default':'outline'} disabled={busy} onClick={()=>setOpen(true)}>{skipping?'正在停止剩余任务…':label}{primary&&<ArrowRight/>}</Button>
  <Dialog open={open} onOpenChange={setOpen}><DialogContent className="ni-close-confirm" showCloseButton={false}>
   <DialogTitle>跳过「{WIZARD_STEP_TITLES[step]}」？</DialogTitle><DialogDescription>{impact}</DialogDescription>
   <DialogFooter><Button variant="outline" onClick={()=>setOpen(false)}>取消</Button><Button disabled={busy} onClick={()=>{setOpen(false);setSkipping(true);void mutateNovelImport({type:'wizard-skip',step}).finally(()=>setSkipping(false))}}>确认跳过</Button></DialogFooter>
  </DialogContent></Dialog>
 </>
}
function RunningFooter({view,busy,onStop,onRevise,extra,resume,count}:Props&{extra?:ReactNode;resume?:Record<string,unknown>;count?:number}){
 const paused=view.phase==='paused'||!!view.error&&/重新允许/u.test(view.error),images=/图片/u.test(view.error??'')
 return <footer className="ni-footer ni-running">
  <Button variant="ghost" disabled={busy} onClick={onStop} title="停止会删除这次导入">停止导入</Button>
  <Button variant="ghost" disabled={busy} onClick={onRevise}>返回修改选择</Button>
  <div className="ni-actions">{extra}
   {paused?<Button variant="outline" disabled={busy} onClick={()=>void act('resume',images?{consent:true,imageConsent:true}:{consent:true})}><Play/>允许并继续导入</Button>
    :resume?<Button variant="outline" disabled={busy} onClick={()=>void act('resume',resume)}><Play/>继续导入</Button>
    :['running','recognizing'].includes(view.phase)?<Button variant="outline" disabled={busy} onClick={()=>void act('pause')}><Pause/>暂停</Button>:null}
   <SkipStep view={view} busy={busy} label="跳过剩余并继续" count={count} primary/>
  </div>
 </footer>
}

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value,label])=>({value,label}))
function RoleTypeSelect({label,value,onChange,onBlur}:{label:string;value:string;onChange(value:string):void;onBlur():void}){
 // 基元保证：焦点进入下拉弹层不算离开，只有真正离开触发器与弹层时才触发 onBlur。
 return <SelectField autoFocus ariaLabel={label} value={value} onValueChange={onChange} onBlur={onBlur} options={ROLE_OPTIONS} className="h-8 rounded-[7px] border-border bg-background px-2 text-xs" />
}
function WorkStep({view,busy}:Props){
 const [title,setTitle]=useState(view.title)
 useEffect(()=>setTitle(view.title),[view.id,view.title])
 const save=async()=>title===view.title||!!await act('set-title',{title})
 return <><div className="ni-body"><label className="ni-field">作品名称<input aria-label="作品名称" value={title} maxLength={100} disabled={busy} onChange={event=>setTitle(event.target.value)}/></label><p>默认取第一个文件名，可修改。</p>
  <div className="ni-row ni-target-directory"><div><h3>保存到新的空目录</h3><p>{view.targetLabel??'请选择用来保存新作品的空目录。目录不能与来源文件重叠。'}</p></div><Button variant="outline" disabled={busy} onClick={async()=>{if(await save())await act('choose-target')}}><FolderOpen/>选择目录</Button></div>
  <p>作品在全部导入并校验通过后才写入此目录；中途停止会删除这次导入，原始文件不会更改。</p></div>
  <Footer><Button variant="ghost" disabled={busy} onClick={async()=>{if(await save())await act('wizard-back')}}>上一步</Button><Button disabled={busy||!title.trim()||!view.targetLabel} onClick={async()=>{if(await save())await act('wizard-next')}}>继续</Button></Footer></>
}
function KindsStep({view,busy}:Props){
 const body=view.selected.includes('body'),model=!!view.models.text,eligible=body&&model&&!!view.models.review,can=eligible&&view.infer,analyze=can&&view.targets.length>0
 const tropeKinds=view.wizard.tropeKinds??(['thrill','tear'] as WizardTropeKind[])
 const inference=(infer:boolean,targets=view.targets)=>mutateNovelImport(v=>({type:'select',selected:v.selected,targets,infer,tropeKinds}))
 const next=async()=>{
  // Older sessions can retain infer=true when a model is later removed.
  if(view.infer&&!eligible&&!await inference(false))return
  await mutateNovelImport({type:'wizard-next',consent:analyze})
 }
 const toggleTrope=(kind:WizardTropeKind,checked:boolean)=>mutateNovelImport(v=>{
  const chosen=v.wizard?.tropeKinds??(['thrill','tear'] as WizardTropeKind[])
  const next=checked?[...chosen,kind]:chosen.filter(t=>t!==kind)
  return {type:'select',selected:v.selected,targets:v.targets,infer:v.infer,tropeKinds:next}
 })
 const toggleSource=(kind:ImportKind,checked:boolean)=>mutateNovelImport(v=>({type:'select',selected:checked?[...v.selected,kind]:v.selected.filter(k=>k!==kind),targets:v.targets,infer:v.infer,tropeKinds}))
 const toggleTarget=(kind:ImportTarget,checked:boolean)=>mutateNovelImport(v=>({type:'select',selected:v.selected,targets:checked?[...v.targets,kind]:v.targets.filter(k=>k!==kind),infer:true,tropeKinds}))
 // The body's volume and chapter headings are its outline; importing the body always brings them along.
 const chapters=view.chapters.filter(c=>c.title!=='正文序言'&&c.title!=='未分章正文'),volumes=new Set(chapters.map(c=>c.volume).filter(Boolean)).size,structure=body&&chapters.length>0
 const foundText=(kind:ImportKind)=>kind==='outline'&&structure?`识别到 ${volumes?`${volumes} 卷 `:''}${chapters.length} 章`:view.found[kind]?`识别到 ${view.found[kind]} 处`:'未识别到'
 return <><div className="ni-body"><h3>从文件导入</h3><p>已在文件中识别到的内容默认勾选。</p><div className="ni-direct-options">{IMPORT_KINDS.filter(kind=>view.found[kind]||kind==='outline'&&structure).map(kind=><div className={`ni-direct-option ${view.found[kind]?'':'ni-muted'}`} key={kind}><label><input type="checkbox" disabled={busy||!view.found[kind]||kind==='outline'&&structure} checked={view.selected.includes(kind)} onChange={event=>void toggleSource(kind,event.target.checked)}/><strong>{IMPORT_LABELS[kind]}</strong></label><span>{foundText(kind)}{kind==='outline'&&structure&&' · 随正文导入卷章结构'}</span></div>)}</div>
  <section className="ni-inference">
   <div className="ni-row">
    <label className="ni-check-line"><input type="checkbox" disabled={busy||!eligible} checked={can} onChange={e=>void inference(e.target.checked)}/><b>根据正文补充设定与剧情</b></label>
    {can&&<Button variant="ghost" size="sm" disabled={busy} onClick={()=>void inference(true,view.targets.length===IMPORT_TARGETS.length?[]:[...IMPORT_TARGETS])}>{view.targets.length===IMPORT_TARGETS.length?'全不选':'全选'}</Button>}
   </div>
   <p>{!body?'未选择正文，无法推断。':!model?'尚未配置文本模型，仅拷贝已选资料。':!view.models.review?'尚未配置审核模型，仅拷贝已选资料。':analyze?'缺少的内容根据所选章节推断。资料与正文矛盾时由你决定。':'仅拷贝已选资料，不向模型发送正文。'}</p>
   <div className="ni-target-options">{IMPORT_TARGETS.map(kind=><label key={kind} className={`ni-target-card ${view.targets.includes(kind)&&can?'ni-checked':''} ${can?'':'ni-disabled'}`}><input type="checkbox" disabled={busy||!can} checked={can&&view.targets.includes(kind)} onChange={event=>void toggleTarget(kind,event.target.checked)}/><span><strong>{IMPORT_LABELS[kind]}</strong></span></label>)}</div></section>
  {(view.selected.includes('trope')||can&&view.targets.includes('trope'))&&<fieldset className="ni-w-genopts"><legend>选择导入的情节效果</legend>
   {(['thrill','tear'] as const).map(kind=><label key={kind}><input type="checkbox" checked={tropeKinds.includes(kind)} disabled={busy||tropeKinds.length===1&&tropeKinds.includes(kind)} onChange={e=>void toggleTrope(kind,e.target.checked)}/>{kind==='thrill'?'爽点':'泪点'}</label>)}
  </fieldset>}
  {analyze&&<Notice title="使用模型分析">如本地无法确定卷章，点击识别卷章将向文本模型 {view.models.text?.name} 发送来源进行识别。确认卷章后，才将所选正文与资料发给文本模型和审核模型 {view.models.review?.name}。调用可能产生费用。</Notice>}
  {!view.sourceReady&&<div className="ni-error-text"  role="status">仍有未分类的片段，请允许识别或返回核对。</div>}</div>
  <Footer><Button variant="ghost" disabled={busy} onClick={()=>void act('wizard-back')}>上一步</Button>{!view.sourceReady&&model&&<Button variant="outline" disabled={busy} onClick={()=>void act('classify',{mode:'ai',consent:true})}>允许识别</Button>}<Button disabled={busy||!view.selected.length||!view.sourceReady} onClick={()=>void next()}>{body?'识别卷章':'开始导入'}</Button></Footer></>
}

/** Search input that filters only after IME composition ends. */
function SearchBox({value,onChange,label}:{value:string;onChange(v:string):void;label:string}){
 const composing=useRef(false),input=useRef<HTMLInputElement>(null)
 const clear=()=>{
  if(!input.current)return
  input.current.value=''
  input.current.focus({preventScroll:true})
  onChange('')
 }
 return <span className="ni-list-search">
  <Search aria-hidden="true"/>
  <input ref={input} className="ni-w-search" aria-label={label} placeholder={label} defaultValue={value}
   onCompositionStart={()=>{composing.current=true}}
   onCompositionEnd={event=>{composing.current=false;onChange(event.currentTarget.value)}}
   onChange={event=>{if(!composing.current)onChange(event.target.value)}}/>
  {value&&<button type="button" aria-label="清空搜索" onClick={clear}><X/></button>}
 </span>
}
function TriBox({state,label,disabled,onChange}:{state:'checked'|'unchecked'|'mixed';label:string;disabled?:boolean;onChange(checked:boolean):void}){
 const ref=useRef<HTMLInputElement>(null);useEffect(()=>{if(ref.current)ref.current.indeterminate=state==='mixed'},[state])
 return <input ref={ref} type="checkbox" aria-label={label} checked={state==='checked'} disabled={disabled} onChange={event=>onChange(event.target.checked)}/>
}
// A new search or filter starts at the first result. Selection and live task updates keep the same DOM scroller.
function useListTop<T extends HTMLElement>(query:string,filter?:string,batch?:number){
 const ref=useRef<T>(null)
 useEffect(()=>{if(ref.current)ref.current.scrollTop=0},[query,filter,batch])
 return ref
}
function useFolds<T>(query:string,filter?:string,batch?:number){
 const filtering=!!query||!!filter||batch!==undefined
 const [normal,setNormal]=useState(new Set<T>())
 const [matched,setMatched]=useState(new Set<T>())
 useEffect(()=>{if(filtering)setMatched(new Set())},[query,filter,batch,filtering])
 const closed=filtering?matched:normal,setClosed=filtering?setMatched:setNormal
 const flip=(id:T)=>setClosed(s=>toggleBranch(s,id))
 const control=(ids:Iterable<T>)=><button className="ni-see" type="button" onClick={()=>setClosed(closed.size?new Set():new Set(ids))}>
  {closed.size?<><ChevronsUpDown/>展开全部</>:<><ChevronsDownUp/>收起全部</>}
 </button>
 return {closed,flip,control}
}
function ListDialog({title,children,onClose,trigger}:{title:string;children:ReactNode;onClose():void;trigger?:HTMLElement|null}){
 const close=useRef<HTMLButtonElement>(null)
 return <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
  <DialogContent className="ni-dialog ni-list-dialog chatpane" forceOverlay showCloseButton={false}
    initialFocus={close} finalFocus={()=>trigger?.isConnected?trigger:false}>
   <header className="ni-header"><DialogTitle>{title}</DialogTitle>
    <Button ref={close} variant="ghost" size="icon-sm" aria-label="关闭" onClick={onClose}><X/></Button>
   </header>
   <div className="ni-body">{children}</div>
  </DialogContent>
 </Dialog>
}
function TreeStep({view,busy}:Props){
 const w=view.wizard,structure=w.structure??[],selected=new Set(w.chapterSelection??[]),[query,setQuery]=useState('')
 const {closed,flip,control}=useFolds<number>(query),scroll=useListTop<HTMLUListElement>(query)
 const [range,setRange]=useState<HTMLButtonElement|null>(null)
 const groups=structure.reduce<{name?:string;items:number[]}[]>((list,c,i)=>{const last=list.at(-1);if(last&&last.name===c.volume)last.items.push(i);else list.push({name:c.volume,items:[i]});return list},[])
 const write=(next:Set<number>)=>void act('wizard-select-chapters',{indices:[...next].sort((a,b)=>a-b)})
 const n=selected.size,volumes=groups.filter(g=>g.items.some(i=>selected.has(i))).length,model=!!view.models.text&&!!view.models.review&&view.infer&&view.targets.length>0
 const previews=structure.map(({title,volume},index)=>({name:title,group:volume,index,status:selected.has(index)?'已选 · 待导入':'未选择'}))
 const [reading,setReading]=useState<number|null>(null)
 const change=(scope:number[],checked:boolean)=>{
  if(busy)return
  const next=new Set(selected)
  for(const i of scope)if(checked)next.add(i);else next.delete(i)
  write(next)
 }
 const scope=model?`发送范围：所选 ${n} 章正文及资料文件 · 文本模型 ${view.models.text?.name} 与审核模型 ${view.models.review?.name??'（未配置）'}`:`仅拷贝所选 ${n} 章正文、卷章结构和资料文件中的设定，不向模型发送内容。`
 return <>
  <ImportCount>已选 <b>{n}</b> / {structure.length} 章 · {volumes} 卷</ImportCount>
  <div className="ni-body ni-catalog ni-list-page">
   <div className="ni-w-toolbar">
    <label className="ni-check-line"><TriBox state={n===structure.length?'checked':n?'mixed':'unchecked'} label="全选章节" disabled={busy} onChange={checked=>write(new Set(checked?structure.map((_,i)=>i):[]))}/>全选</label>
    <SearchBox value={query} onChange={setQuery} label="搜索章名"/>
    {query&&<small>卷复选框仅作用于匹配章节</small>}
    {control(groups.keys())}
   </div>
   <ul ref={scroll} tabIndex={0} className="ni-w-tree" aria-label="卷章">
    {query&&!structure.some(c=>c.title.includes(query.trim()))&&<li>没有匹配的条目</li>}
    {groups.map((g,k)=>{
    const visible=wizardVolumeToggle(g.items.map(i=>({title:structure[i].title,i})),query),scope=visible.map(v=>v.i),on=scope.filter(i=>selected.has(i)).length,open=!closed.has(k)
    if(!visible.length)return null
    const name=g.name??'未分卷'
    return <li key={k}>
     <InfoRow className="ni-w-node ni-w-vol" name={name} info={visible.slice(0,3).map(x=>x.title).join(' · ')} status={on+' / '+scope.length+' 章已选'} activate={()=>flip(k)}>
      <button type="button" className="ni-w-tw" aria-expanded={open} aria-label={(open?'收起 ':'展开 ')+name} onClick={()=>flip(k)}><ChevronDown/></button>
      <TriBox state={on===scope.length?'checked':on?'mixed':'unchecked'} label={(query?'选择匹配的章节：':'选择 ')+name} disabled={busy} onChange={checked=>change(scope,checked)}/>
      <span className="ni-row-name">{name}</span>{!g.name&&<span className="ni-w-tag">无卷标题</span>}
      <span className="ni-w-sub">{on} / {scope.length} 章</span><PreviewButton name={name} onClick={()=>setReading(scope[0])}/>
     </InfoRow>
     {open&&<ul>{visible.map(({i})=><li key={i}>
      <InfoRow className={`ni-w-node ni-w-ch ${selected.has(i)?'':'ni-muted'}`} name={structure[i].title} info={name} preview={previews[i]} status={previews[i].status} activate={()=>change([i],!selected.has(i))}>
       <input type="checkbox" aria-label={'选择 '+structure[i].title} checked={selected.has(i)} disabled={busy} onChange={event=>change([i],event.target.checked)}/>
       <span className="ni-row-name">{structure[i].title}</span><PreviewButton name={structure[i].title} onClick={()=>setReading(i)}/>
      </InfoRow>
     </li>)}</ul>}
    </li>
   })}</ul>
  </div>
  {reading!==null&&<Reader items={previews} start={reading} onClose={()=>setReading(null)}/>}
  {range&&<ListDialog title="发送范围" trigger={range} onClose={()=>setRange(null)}><p>{scope}</p>未选中的卷章，其正文、细纲、推断设定与伏笔均不导入。</ListDialog>}
  <Footer><Button variant="ghost" disabled={busy} onClick={()=>void act('wizard-back')}>上一步</Button>
   {n?<button type="button" className="ni-see ni-scope" onClick={e=>setRange(e.currentTarget)} title={scope}><Info/><span>{scope}</span></button>:<span>请至少选择一章</span>}
   <SkipStep busy={busy} view={view} label="跳过正文"/><Button disabled={busy||!n} onClick={()=>void act('wizard-next',{consent:model})}>{wizardAnalyzeButton(model)}</Button></Footer></>
}

function RosterStep(props:Props&{kind:WizardEntityKind}){
 const {view,busy,kind,onRevise}=props,w=view.wizard,list=w.candidates[kind]??[],[query,setQuery]=useState(''),[editing,setEditing]=useState<string|null>(null)
 const [details,setDetails]=useState<{id:string;trigger:HTMLElement}>(),[options,setOptions]=useState<HTMLButtonElement|null>(null)
 const [pending,setPending]=useState(false)
 const folds=useFolds<string>(query),scroll=useListTop<HTMLDivElement>(query,pending?'pending':'')
 const state=w.stepState[w.step]
 if(state==='running'||view.phase==='paused'&&!list.length)return <><div className="ni-body"><div className="ni-progress-hero" data-paused={view.phase==='paused'}><LoaderCircle className="ni-spinner"/><h3>{view.phase==='paused'?'已暂停识别':'正在识别'}{WIZARD_ENTITY_LABELS[kind]}</h3><p>只返回名称清单，不在此步骤导入。</p><p className="ni-w-found" aria-live="polite">已识别 {w.rosterFound??0} 个{WIZARD_ENTITY_LABELS[kind]}</p></div></div><RunningFooter {...props}/></>
 if(state==='failed')return <><div className="ni-body"><Notice alert title={<><CircleAlert/>{WIZARD_ENTITY_LABELS[kind]}识别失败</>}>{w.stepError}</Notice></div><Footer><Button variant="ghost" onClick={onRevise}>返回修改选择</Button><SkipStep view={view} busy={busy}/><Button disabled={busy} onClick={()=>void act('wizard-redetect')}>重新识别</Button></Footer></>
 const incomplete=view.phase==='select'?w.rosterIncomplete??0:0,repair=(w.dropped??[]).find(d=>d.kind==='roster'&&d.rosterKind===kind)
 const notices=<>{incomplete>0&&<Notice title={`${incomplete} 个正文片段未完成识别`}>已保留其他{WIZARD_ENTITY_LABELS[kind]}结果，可能有遗漏。可以只重试这些片段，或明确接受遗漏后继续。<Button variant="outline" disabled={busy} onClick={()=>void act('wizard-redetect')}>重试未完成片段</Button></Notice>}{repair&&<Notice title={`部分${WIZARD_ENTITY_LABELS[kind]}结果未采用`}>{repair.reason}</Notice>}</>
 const images=WIZARD_IMAGE_KINDS.filter(k=>WIZARD_IMAGE_OWNER[k]===kind),wanted=images.filter(k=>w.images[k]),imageModel=view.models.image,sceneSummary=kind==='scene'?w.sceneIdentitySummary:undefined,unresolved=sceneSummary?list.filter(candidate=>candidate.selected&&candidate.sceneIdentityState==='unresolved').length:0
 const parents=new Set(list.map(c=>c.parentId)),leaves=kind==='world'?list.filter(c=>!parents.has(c.id)):list
 const pendingOnly=pending&&!!sceneSummary?.unresolvedCount
 const visible=kind==='world'?list:list.filter(c=>(!pendingOnly||c.sceneIdentityState==='unresolved')&&wizardCandidateMatches(c,query)),n=leaves.filter(c=>c.selected).length
 const ready=kind==='scene'&&sceneSummary?n-unresolved:n,skipScenes=!!unresolved&&!ready
 const select=(ids:string[],selected:boolean)=>void act('wizard-select-candidates',{kind,ids,selected})
 if(!list.length)return <><div className="ni-body">{notices}<Notice title={`未识别到${WIZARD_ENTITY_LABELS[kind]}`}>所选章节和资料中没有找到可导入的{WIZARD_ENTITY_LABELS[kind]}。</Notice></div><Footer><Button variant="ghost" onClick={onRevise}>返回修改选择</Button>{!incomplete&&<Button variant="outline" disabled={busy} onClick={()=>void act('wizard-redetect')}>重新识别</Button>}<Button disabled={busy} onClick={()=>void act('wizard-next')}>{incomplete?'接受遗漏并继续':'跳过'}</Button></Footer></>
 const c=details&&list.find(row=>row.id===details.id)
 return <>
 <ImportCount>已选 <b>{n}</b> / {leaves.length}</ImportCount>
 <div className="ni-body ni-list-page">
  {(incomplete>0||repair)&&<div className="ni-list-notices">{notices}</div>}
  <div className="ni-w-toolbar">
   <label className="ni-check-line"><TriBox state={n===leaves.length?'checked':n?'mixed':'unchecked'} label="全选" disabled={busy} onChange={checked=>select(list.map(c=>c.id),checked)}/>全选</label>
   <SearchBox value={query} onChange={setQuery} label={kind==='world'?'搜索世界观名称':'搜索名称或别名'}/>
   {sceneSummary&&<button type="button" className="ni-see ni-pending" aria-pressed={pendingOnly} disabled={!sceneSummary.unresolvedCount} onClick={()=>setPending(!pendingOnly)}
     title={`具体地点 ${sceneSummary.concreteCount} · 来源限定地点 ${sceneSummary.sourceScopedCount}。同名地点按各自原文提及区分。请在详情核对待确认归属，未确定上级的来源限定地点可以正常导入。`}><CircleAlert/>待确认 {sceneSummary.unresolvedCount}</button>}
   {kind==='world'?folds.control(list.flatMap(item=>item.parentId?[item.parentId]:[])):<Button type="button" variant="outline" size="sm" aria-label="图片生成设置" aria-haspopup="dialog" className="ni-image-options" onClick={e=>setOptions(e.currentTarget)}>
    <Images/><span>图片生成　{wanted.length?'已选 '+wanted.length+' 项':'关闭'}</span><ChevronDown/>
   </Button>}
  </div>
  {kind==='world'?<WorldTree list={list} busy={busy} select={select} query={query} folds={folds}/>:<div ref={scroll} role="region" aria-label={WIZARD_ENTITY_LABELS[kind]+'列表'} tabIndex={0} className="ni-w-list">
   {!visible.length&&<p>没有匹配的条目</p>}
   {visible.map(c=><div key={c.id}><InfoRow name={c.name} info={candidateInfo(c)} status={c.selected?c.sceneIdentityState==="unresolved"?"归属待确认":"已选 · 待导入":"未选择"} activate={()=>{if(!busy)select([c.id],!c.selected)}} className={`ni-w-node ${kind==='scene'&&c.parentId?'ni-w-ch':''} ${c.selected?'':'ni-muted'}`}>
   <input type="checkbox" aria-label={`选择 ${c.name}`} checked={c.selected} disabled={busy} onChange={event=>select([c.id],event.target.checked)}/>
   <span className="ni-row-name">{c.name}</span>
   {kind==='character'&&c.roleType&&(editing===c.id?<RoleTypeSelect label={`${c.name} 类型`} value={c.roleType} onChange={value=>{setEditing(null);void act('wizard-set-role',{candidateId:c.id,roleType:value})}} onBlur={()=>setEditing(null)} />:<button type="button" className="ni-w-tag" data-role={c.roleType} aria-label={`${c.name}：${ROLE_LABELS[c.roleType]}，点击修改类型`} onClick={()=>setEditing(c.id)}>{ROLE_LABELS[c.roleType]}</button>)}
   {kind==='item'&&c.itemType&&<span className="ni-w-tag">{c.itemType}</span>}
   {sceneSummary&&c.sceneHint&&<span className="ni-w-sub">{c.sceneHint}</span>}
   {sceneSummary&&c.sceneIdentityState&&<span className="ni-w-tag">{c.sceneIdentityState==='unresolved'?'待确认':c.sceneIdentityState==='source-scoped'?'来源限定':'具体地点'}</span>}
   {sceneSummary&&c.sceneExcluded&&<span className="ni-w-tag">非具体地点</span>}
   <button type="button" className="ni-see" aria-haspopup="dialog" onClick={event=>setDetails({id:c.id,trigger:event.currentTarget})}>详情<ChevronRight/></button>
   </InfoRow></div>)}</div>}
  {c&&<ListDialog title={c.name} trigger={details?.trigger} onClose={()=>setDetails(undefined)}>
   {sceneSummary?<SceneIdentityDetails view={view} identityId={c.id} busy={busy}/>:<div className="ni-w-detail">{[c.aliases.length?'别名：'+c.aliases.join('、'):'',`出场 ${c.chapterCount} 章`,'来源：'+c.sources.map(s=>s==='source'?'资料':'正文').join(' + ')].filter(Boolean).join(' · ')}{kind==='character'&&list.length>1&&!incomplete&&<MergeInto candidate={c} list={list} busy={busy}/>}</div>}
  </ListDialog>}
  {options&&<ListDialog title="图片生成设置" trigger={options} onClose={()=>setOptions(null)}>
   <fieldset className="ni-w-genopts"><legend>导入后自动生成</legend>{images.map(k=>{const Icon=IMAGE_ICON[k];return <label key={k} className={imageModel?'':'ni-muted'}><input type="checkbox" checked={w.images[k]} disabled={busy||!imageModel&&!w.images[k]} onChange={event=>void act('wizard-set-images',{[k]:event.target.checked})}/><Icon/>生成{WIZARD_IMAGE_LABELS[k]}</label>})}
   <small>{wizardImageOptionNote(kind as 'character'|'scene'|'item',imageModel?.name,w.imageQueueVersion===1,view.models.imageIssue)}</small>{!imageModel&&<Button size="sm" variant="ghost" onClick={()=>window.dispatchEvent(new CustomEvent('desktop:settings-section',{detail:view.models.imageIssue==='unselected'?'agent':'models'}))}>{view.models.imageIssue==='unselected'?'选择默认模型':'配置模型'}</Button>}</fieldset>
   <p>使用图像模型可能产生费用。</p>
   <Button onClick={()=>setOptions(null)}>完成</Button>
  </ListDialog>}
  {!!wanted.length&&!!ready&&<small className="ni-image-notice">开始导入即允许将外观描述{w.imageQueueVersion===1?'及相关简介、行为或场景背景':''}发送给图像模型 {imageModel?.name??'（未配置）'}，可能产生费用。</small>}
 </div><Footer note={unresolved?`${unresolved} 项归属待确认，不会导入，将在校验页列出；可在详情确认后再导入`:n?undefined:`未选择任何${WIZARD_ENTITY_LABELS[kind]}，将跳过导入`}><Button variant="ghost" onClick={onRevise}>返回修改选择</Button>{!!n&&<SkipStep view={view} busy={busy}/>}<Button disabled={busy} onClick={()=>void act('wizard-next',wanted.length&&ready?{imageConsent:true}:{})}>{skipScenes?'跳过导入场景':wizardImportButton(kind,ready||n,wanted)}</Button></Footer></>
}
/** Merges this character into another one; the chosen character keeps its name and gains this one as an alias. */
function MergeInto({candidate,list,busy}:{candidate:WizardCandidate;list:WizardCandidate[];busy:boolean}){
 const [target,setTarget]=useState('')
 return <div className="ni-w-merge"><label>合并到<SelectField ariaLabel={`将 ${candidate.name} 合并到`} className="max-w-[16em]" value={target} disabled={busy} onValueChange={setTarget} placeholder="选择角色" options={[{value:'',label:'选择角色'},...list.filter(x=>x.id!==candidate.id).map(x=>({value:x.id,label:x.name}))]} /></label>
  <Button size="xs" variant="outline" disabled={busy||!target} onClick={()=>{void act('wizard-merge-candidates',{keepId:target,mergeIds:[candidate.id]});setTarget('')}}>合并</Button></div>
}
function toggleBranch<T>(closed:Set<T>,id:T){
 const next=new Set(closed)
 if(next.has(id))next.delete(id);else next.add(id)
 return next
}
function treeIndent(depth:number,branch:boolean){
 return `calc(10px + ${Math.min(6,depth)+(branch?0:1)} * var(--ni-indent,25px))`
}
function WorldTree({list,busy,select,query,folds}:{folds:ReturnType<typeof useFolds<string>>;list:WizardCandidate[];busy:boolean;query:string;select(ids:string[],selected:boolean):void}){
 const scroll=useListTop<HTMLUListElement>(query)
 const rows=wizardTreeRows(list,folds.closed,query?c=>wizardCandidateMatches(c,query):undefined,true,true)
 const chosen=new Set(list.filter(c=>c.selected).map(c=>c.id))
 return <ul ref={scroll} tabIndex={0} className="ni-w-tree" aria-label="世界观">{!rows.length&&<li>没有匹配的条目</li>}{rows.map(({node:c,depth,leaves,branch,open})=>{
  const world=c.kind==='world',on=leaves.filter(id=>chosen.has(id)).length,Icon=worldIcon(c)
  const label=world?'选择 '+c.name+' 及其下全部设定':'选择 '+worldTag(c)+'：'+c.name
  const toggle=(checked:boolean)=>{if(!busy)select(query&&leaves.length?leaves:[c.id],checked)}
  return <li key={c.id}>
   <InfoRow className={'ni-w-node '+(world?'ni-w-vol':'')} name={c.name} status={c.selected?'已选 · 待导入':'未选择'} info={worldTag(c)+' · '+candidateInfo(c)}
    style={{paddingLeft:treeIndent(depth,branch)}} activate={()=>toggle(leaves.length?on!==leaves.length:!c.selected)}>
    {branch&&<button className="ni-w-tw" type="button" aria-expanded={open} aria-label={(open?'收起 ':'展开 ')+c.name} onClick={()=>folds.flip(c.id)}><ChevronDown/></button>}
    <TriBox label={label} state={leaves.length?on===leaves.length?'checked':on?'mixed':'unchecked':c.selected?'checked':'unchecked'} disabled={busy} onChange={toggle}/>
    <Icon className="ni-w-type" aria-hidden="true"/><span className="ni-row-name">{c.name}</span>
    {world?<span className="ni-w-sub">{on} / {leaves.length}</span>:<span className="ni-w-tag">{worldTag(c)}</span>}
   </InfoRow>
  </li>
 })}</ul>
}

function Thumb({taskId,kind,name}:{taskId:string;kind:WizardImageKind;name:string}){
 const [url,setUrl]=useState<string>()
 useEffect(()=>{let live=true,made:string|undefined;void readNovelImportWizardImage(taskId).then(image=>{if(!live||!image)return;made=URL.createObjectURL(new Blob([image.bytes.slice()],{type:image.mime}));setUrl(made)});return ()=>{live=false;if(made)URL.revokeObjectURL(made)}},[taskId])
 return url?<img className={`ni-w-thumb ni-w-thumb-${kind}`} src={url} alt=""/>:<span className={`ni-w-thumb ni-w-thumb-${kind}`} aria-hidden="true">{name.slice(0,1)}</span>
}
type Task=ImportWizardView['tasks'][number]
const statusLabel:Record<DisplayTaskState,string>={done:'已导入',running:'导入中',retryWait:'待重试',retrying:'重试中',failed:'失败',waiting:'待导入',skipped:'已跳过',paused:'已暂停'}
const noResult=(t:Task)=>t.state==='done'&&t.resultCount===0
const hasPreview=(t:Task)=>t.state==='done'&&!noResult(t)
const taskLabel=(t:Task)=>noResult(t)?'未发现':statusLabel[wizardState(t)]
const settingLabel=(t:Task)=>t.settingsKind==='thrill'?'爽点':t.settingsKind==='tear'?'泪点':t.settingsKind?IMPORT_LABELS[t.settingsKind]:''
function RetryClock({task}:{task:Task}){
 const [now,setNow]=useState(Date.now)
 useEffect(()=>{
  if(!task.retryAt||task.retryAt<=Date.now())return
  const timer=setInterval(()=>{setNow(Date.now());if(task.retryAt!<=Date.now())clearInterval(timer)},500)
  return ()=>clearInterval(timer)
 },[task.retryAt])
 const left=Math.ceil(((task.retryAt??now)-now)/1000)
 return <>{left>0?left+' 秒后重试':'等待重试'} · {task.autoRetries}/3</>
}
function TaskStatus({task,paused}:{task:Task;paused:boolean}){
 const state=wizardState(task)
 return <span className="ni-w-st" data-display={state}>
  {noResult(task)?'未发现':state==='done'?<><Check className="ni-w-ok"/>已完成</>:paused&&['running','retryWait','retrying'].includes(state)?'已暂停'
   :state==='retryWait'?<RetryClock task={task}/>
   :state==='running'||state==='retrying'?<><LoaderCircle className="ni-spinner"/><span className="ni-w-rm">{state==='retrying'?'重试 '+task.autoRetries+'/3':'导入中'}</span></>
   :statusLabel[state]}
 </span>
}
function TaskActions({task,busy}:{task:Task;busy:boolean}){
 if(task.state!=='failed')return null
 return <span className="ni-w-acts">
  <span className="ni-error-text">{task.error}</span>
  <Button size="sm" variant="outline" disabled={busy} onClick={()=>void act('wizard-task',{taskId:task.id,op:'retry'})}><RotateCcw/>重试</Button>
  <Button size="sm" variant="ghost" disabled={busy} onClick={()=>void act('wizard-task',{taskId:task.id,op:'skip'})}>跳过</Button>
 </span>
}
function batchSummary(tasks:Task[],summary:ReturnType<typeof wizardTaskSummary>,batch?:number){
 const groups=new Map<number,Task[]>()
 for(const t of tasks){
  if(t.batchId===undefined)continue
  if(!groups.has(t.batchId))groups.set(t.batchId,[])
  groups.get(t.batchId)!.push(t)
 }
 const active=[...groups].filter(([id,group])=>id===batch||group.some(t=>t.state==='running'||wizardState(t)==='retryWait'||t.state==='paused'))
 const running=summary.running+summary.retrying
 const ready=(summary.waiting>0||!tasks.length)&&!active.length&&!summary.failed&&!running
 return {active,running,ready}
}
function ImportStep(props:Props&{kind?:WizardEntityKind}){
 const {view,busy,kind}=props,w=view.wizard,list=kind?w.candidates[kind]??[]:[]
 const settings=WIZARD_SETTING_STEPS[w.step],byCandidate=new Map(list.map(c=>[c.id,c]))
 const tasks=w.tasks.filter(t=>settings?t.kind==='settings'&&t.settingsKind===settings:t.kind!=='settings'&&!!t.candidateId&&byCandidate.has(t.candidateId))
 const nameOf=(t:Task)=>settingLabel(t)||(byCandidate.get(t.candidateId!)?.name??'')+(t.imageKind?' · '+WIZARD_IMAGE_LABELS[t.imageKind]:'')
 const entities=tasks.filter(t=>t.kind!=='image'),images=new Map<string,Task[]>()
 for(const t of tasks)if(t.kind==='image'&&t.dependsOn){
  if(!images.has(t.dependsOn))images.set(t.dependsOn,[])
  images.get(t.dependsOn)!.push(t)
 }
 const summary=wizardTaskSummary(tasks),{failed}=summary,paused=view.phase==='paused'
 const countLabel=(state:DisplayTaskState)=>state==='done'&&tasks.some(noResult)?'未发现':statusLabel[state]
 const stuck=!failed&&(w.stepState[w.step]==='waiting'&&view.phase==='select'||w.stepState[w.step]==='failed'||view.phase==='failed')
 const [query,setQuery]=useState(''),[filter,setFilter]=useState<DisplayTaskState>(),[batch,setBatch]=useState<number>()
 const [collapsed,setCollapsed]=useState(false),[details,setDetails]=useState<{id:string;trigger:HTMLElement|null}>()
 const {active,running,ready}=batchSummary(tasks,summary,batch)
 const showBatches=!!kind&&(ready||active.length>0)
 const batchLabel=paused?'已暂停':ready?'准备导入':running?running+' 项进行中':summary.retryWait?'等待重试':summary.failed?summary.failed+' 项失败':'已处理 '+summary.finished+' 项'
 const scroll=useListTop<HTMLDivElement>(query,filter,batch)
 const folds=useFolds<string>(query,filter,batch)
 const [reader,setReader]=useState<{items:PreviewItem[];start:number}>()
 const rows=entities.map(t=>{
  const c=byCandidate.get(t.candidateId!),parentId=c?.parentId
  return {id:t.candidateId??t.id,parentId:kind==='world'?parentId:undefined,c,t,name:nameOf(t)}
 })
 const match=(row:typeof rows[number])=>(row.c?wizardCandidateMatches(row.c,query):row.name.includes(query))&&[row.t,...(images.get(row.t.id)??[])].some(t=>(filter===undefined||wizardState(t)===filter)&&(batch===undefined||t.batchId===batch))
 const shown=wizardTreeRows(rows,folds.closed,query||filter||batch!==undefined?match:undefined,false,true)
 const detail=details?rows.find(row=>row.id===details.id):undefined
 const previews:PreviewItem[]=rows.filter(r=>hasPreview(r.t)).map(r=>({candidateId:r.id,name:r.name,status:'已导入',group:byCandidate.get(r.parentId??'')?.name}))
 const show=(id:string)=>setReader({items:previews,start:previews.findIndex(item=>'candidateId'in item&&item.candidateId===id)})
 const selectBatch=(id?:number)=>{setBatch(id);setFilter(undefined)}
 const controls=(state?:DisplayTaskState)=><button type="button" key={state??'all'} aria-pressed={filter===state&&batch===undefined} data-display={state}
  onClick={()=>{setBatch(undefined);setFilter(state)}}>{state?countLabel(state):'全部'} {state?summary[state]:tasks.length}</button>
 return <>
  <ImportCount>已处理 <b>{summary.finished}</b> / {summary.total}</ImportCount>
  <div className="ni-body ni-list-page ni-tasks" data-paused={paused}>
   {w.stepError&&w.stepError!==view.error&&<div role="alert" className="ni-alert">{w.stepError}</div>}
   <div className="ni-w-toolbar">
    <SearchBox label={'搜索'+(kind?WIZARD_ENTITY_LABELS[kind]:'设定')+'名称'} value={query} onChange={setQuery}/>
    {showBatches&&<button className="ni-batches-toggle" type="button" aria-expanded={!collapsed} onClick={()=>setCollapsed(v=>!v)}>
     <Layers3/><b>并发任务</b><span>{batchLabel}</span><ChevronDown/>
    </button>}
   </div>
   <Progress done={summary.finished} total={summary.total} label={wizardProgressText(tasks,{paused,entities:entities.length})}/>
   <div className="ni-filters"><div>{controls()}{(Object.keys(statusLabel) as DisplayTaskState[]).map(state=>(summary[state]>0||filter===state)&&controls(state))}</div>
    {batch!==undefined&&<button className="ni-remove-filter" onClick={()=>selectBatch()}>仅看批次 {batch}<X/></button>}
   </div>
  {showBatches&&!collapsed&&<div className="ni-lanes">
   {ready&&<div className="ni-batch" data-display="waiting"><span>等待分派</span><b>{summary.waiting?summary.waiting+' 项准备导入':'正在整理清单'}</b></div>}
   {active.map(([id,group])=>{
    const pending=group.filter(t=>!['done','skipped','failed'].includes(t.state))
    const focus=pending.find(t=>wizardState(t)==='retrying')??pending.find(t=>t.state==='running')??pending[0]??group[0]
    const status=wizardState(focus)
    return <button type="button" key={id} className="ni-batch" title={(pending.length?pending:group).map(nameOf).join('、')} aria-pressed={batch===id} data-display={status}
      onClick={()=>selectBatch(batch===id?undefined:id)}>
     <span>批次 {String(id).padStart(2,'0')}<TaskStatus task={focus} paused={paused}/></span>
     <b>{(pending.length?pending:group).slice(0,3).map(nameOf).join('、')}</b>
    </button>
   })}
  </div>}
   <div ref={scroll} tabIndex={0} role="region" aria-label="导入任务列表" className="ni-task-list">
    {shown.map(({node:{id,c,t,name},depth,branch,open})=>{
     const Icon=kind==='world'?worldIcon(c):kind?ENTITY_ICON[kind]:Sparkles
     const state=wizardState(t)
     const description=c?candidateInfo(c):name+' · 根据已选正文和资料整理'
     const preview=hasPreview(t)?{candidateId:id,name,status:'已导入'}:undefined
     const activate=()=>{
      if(preview)return show(id)
      setDetails({id,trigger:document.activeElement instanceof HTMLElement?document.activeElement:null})
     }
     return <div key={id}>
      <InfoRow className="ni-w-ent" data-s={t.state} data-display={state} data-branch={branch} style={{paddingLeft:kind==='world'?treeIndent(depth,branch):10}}
        name={name} info={description} status={taskLabel(t)} error={t.error} preview={preview} activate={activate}>
       {branch&&<button type="button" className="ni-w-tw" aria-expanded={open} aria-label={(open?'收起 ':'展开 ')+name} onClick={()=>folds.flip(id)}><ChevronDown/></button>}
       <span className="ni-w-quill"><Icon/></span>
       <div className="ni-w-nm"><span>{name}</span>{kind==='world'&&c&&<span className="ni-w-tag">{worldTag(c)}</span>}
        {c?.sceneHint&&<span className="ni-w-sub">{c.sceneHint}</span>}
       </div>
       <TaskStatus task={t} paused={paused}/>
       <TaskActions task={t} busy={busy}/>
       {preview?<PreviewButton name={name} onClick={activate}/>:<button type="button" className="ni-see" aria-haspopup="dialog" onClick={activate}>详情<ChevronRight/></button>}
       {images.has(t.id)&&<div className="ni-w-chips">{images.get(t.id)!.map(i=>{
        const Image=IMAGE_ICON[i.imageKind!]
        return <span key={i.id} className="ni-w-chip" data-s={i.state}>{i.state==='done'?<Thumb taskId={i.id} kind={i.imageKind!} name={name}/>:<Image/>}{WIZARD_IMAGE_LABELS[i.imageKind!]}<TaskStatus task={i} paused={paused}/><TaskActions task={i} busy={busy}/></span>
       })}</div>}
      </InfoRow>

     </div>
    })}
    {!shown.length&&<p>{tasks.length?'没有匹配的条目':stuck?'该步骤未处理完成，可继续或跳过':'正在准备导入清单'}</p>}
   </div>
   {detail&&<ListDialog title={detail.name} trigger={details?.trigger} onClose={()=>setDetails(undefined)}>
    <p>{detail.c?candidateInfo(detail.c):detail.name+' · 根据已选正文和资料整理'}</p>
    <p>{taskLabel(detail.t)} · 已尝试 {detail.t.attempts} 次</p>
    {detail.t.error&&detail.t.state!=='failed'&&<p className="ni-error-text">{detail.t.error}</p>}
    <TaskActions task={detail.t} busy={busy}/>
   </ListDialog>}
   {reader&&<Reader {...reader} onClose={()=>setReader(undefined)}/>}
  </div>
  <RunningFooter {...props} count={summary.total-summary.done-summary.skipped} resume={stuck?{consent:true,...(WIZARD_IMAGE_KINDS.some(k=>WIZARD_IMAGE_OWNER[k]===kind&&w.images[k])?{imageConsent:true}:{})}:undefined}
   extra={failed?<Button variant="outline" disabled={busy} onClick={()=>void act('wizard-task',{op:'retry-failed'})}><RotateCcw/>重试失败项（{failed}）</Button>:undefined}/>
 </>
}
function LineStep(props:Props){
 const {view}=props,w=view.wizard,failed=w.stepState[w.step]==='failed'||view.phase==='failed'
 return <><div className="ni-body"><h3>{WIZARD_STEP_TITLES[w.step]}</h3>{failed?<Notice alert title={<><CircleAlert/>{WIZARD_STEP_TITLES[w.step]}失败</>}>{w.stepError}</Notice>:<div className="ni-progress-hero"><LoaderCircle className="ni-spinner"/><p>{view.phase==='paused'?'已暂停':'正在处理所选章节'}</p>{w.lineProgress&&<Progress done={w.lineProgress.done} total={w.lineProgress.total} label={`已完成 ${w.lineProgress.done} / ${w.lineProgress.total} 章`}/>}{w.foreshadowFound!==undefined&&<p className="ni-w-found" aria-live="polite">已处理 {w.foreshadowFound} 个伏笔</p>}</div>}</div>
  {failed?<Footer><Button variant="ghost" onClick={props.onRevise}>返回修改选择</Button><SkipStep view={view} busy={props.busy}/><Button onClick={()=>void act(w.step==='detect-struct'?'retry':'wizard-redetect',w.step==='detect-struct'?{consent:true}:{})}>重试</Button></Footer>:<RunningFooter {...props}/>}</>
}
function VerifyStep(props:Props){
 const {view,busy}=props,w=view.wizard,checks=w.checks??[],bad=checks.some(c=>!c.ok),running=w.stepState.verify==='running'&&view.phase!=='paused',v=w.verify
 // docs/539: chapter-review sessions record w.verify; a failed consistency or outline row can be repaired again without limit.
 const repair=(key:string)=>!!v?.repairable&&!running&&(key==='consistency'||key==='outlines')
 const [catalog,setCatalog]=useState(false)
 const [more,setMore]=useState<{label:string;trigger:HTMLButtonElement;items:string[]}>()
 const report=useRef<HTMLDivElement>(null),position=useRef(0)
 useEffect(()=>{if(!catalog&&report.current)report.current.scrollTop=position.current},[catalog])
 if(catalog)return <ResultCatalog wizard={w} expanded toggle={()=>setCatalog(false)}/>
 const changes=w.dropped.filter(d=>['parent','relationship','missingTarget'].includes(d.kind))
 const retry:Record<string,WizardEntityKind|undefined>={relationships:'character',worlds:'world'}
 return <><div ref={report} className="ni-body"><ul className="ni-w-checks">{checks.map(c=><li key={c.key}>{c.ok?<CircleCheck className="ni-w-good"/>:<AlertTriangle className="ni-w-bad"/>}<span>{({chapters:'卷章与正文完整',scope:'所选范围一致',relationships:'角色关系引用',worlds:'世界观归属',lines:'世界线与叙事线引用',outlines:'细纲覆盖',touches:'伏笔触点',consistency:'一致性复核'} as Record<string,string>)[c.key]}<span className="ni-w-sr">{c.ok?'，通过':'，有问题'}</span></span><span className="ni-w-sub">{c.detail}</span>
   {!c.ok&&repair(c.key)&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void act('wizard-verify-repair')}><RotateCcw/>修复</Button>}
   {!c.ok&&c.key==='consistency'&&view.conflicts.some(x=>x.status==='pending')&&<Button size="sm" variant="outline" disabled={running} onClick={()=>window.dispatchEvent(new CustomEvent('novel-import:conflicts'))}>处理矛盾</Button>}
   {!c.ok&&retry[c.key]&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void act('wizard-retry-kind',{kind:retry[c.key]})}><RotateCcw/>重试导入{WIZARD_ENTITY_LABELS[retry[c.key]!]}</Button>}</li>)}</ul>
  {running&&<div className="ni-progress-hero"><LoaderCircle className="ni-spinner"/><p>{checks.length?'正在复核与修复':'检查中'}</p></div>}
  {!!v?.fixed.length&&<Notice title={`已自动修复 ${v.fixed.length} 处设定`}>{v.fixed.slice(0,30).map(f=>`${f.label}·${f.field}`).join('、')}{v.fixed.length>30?' 等':''}。以正文为准修改。</Notice>}
  {!!v?.droppedConflicts&&<Notice title={`复核丢弃 ${v.droppedConflicts} 条格式无效的矛盾`}>这些条目无法对应已导入的资料或原文。</Notice>}
  {(w.dropped??[]).some(d=>d.kind==='verify')&&<Notice title="部分结构引用已修正">{(w.dropped??[]).filter(d=>d.kind==='verify').map(d=>`${d.label}：${d.reason}`).join('；')}。</Notice>}
  {!!w.sceneIdentitySummary?.deferred?.length&&<Notice title={`归属待确认，未导入 ${w.sceneIdentitySummary.deferredTotal??w.sceneIdentitySummary.deferred.length} 项`}>{w.sceneIdentitySummary.deferred.map(d=>d.name).join('、')}{(w.sceneIdentitySummary.deferredTotal??0)>w.sceneIdentitySummary.deferred.length?' 等':''}。可返回识别场景，在详情确认归属后再导入。</Notice>}
  {w.skipped.length>0&&<Notice title={`已跳过 ${w.skipped.length} 项`}>{w.skipped.slice(0,12).map(s=>s.label).join('、')}{w.skipped.length>12?' 等':''}。这些项不会保存，记入导入记录。</Notice>}
  {w.skipped.length>12&&<button className="ni-see" onClick={e=>setMore({label:'全部跳过项',trigger:e.currentTarget,items:w.skipped.map(s=>s.label)})}>查看全部跳过项</button>}
  {!!changes.length&&<button className="ni-see" onClick={e=>setMore({label:'跳过的步骤与调整的关联',trigger:e.currentTarget,items:changes.map(d=>d.label+' · '+d.reason)})}>查看跳过的步骤与调整的关联</button>}
  {more&&<ListDialog title={more.label} trigger={more.trigger} onClose={()=>setMore(undefined)}>
   {more.items.map((entry,i)=><div className="ni-w-node" key={i}>{entry}</div>)}
  </ListDialog>}
  {!running&&!checks.length&&!w.tasks.length&&!view.chapters.length&&<p role="status">没有可保存的内容。可返回修改选择，或结束本次导入。</p>}
  {(w.dropped??[]).some(d=>d.kind==='settings')&&<Notice title="部分设定条目已修正">{(w.dropped??[]).filter(d=>d.kind==='settings').map(d=>`${d.label}：${d.reason}`).join('；')}。</Notice>}
  <ResultCatalog wizard={w} expanded={false} toggle={()=>{position.current=report.current?.scrollTop??0;setCatalog(true)}}/>
  {(w.dropped??[]).some(d=>d.kind==='lines')&&<Notice title="部分剧情关联已修正">{(w.dropped??[]).filter(d=>d.kind==='lines').map(d=>`${d.label}：${d.reason}`).join('；')}。</Notice>}</div>
  <Footer note={checks.length&&!running?bad?v?'仍有未通过项，保存时只保留已成功导入的内容':'请先处理标出的问题':'全部通过':''}><Button variant="ghost" onClick={props.onRevise}>返回修改选择</Button>
   {!view.targetReady&&<Button variant="outline" disabled={busy||running} onClick={()=>void act('choose-target')}>重新选择目录</Button>}
   {view.phase==='paused'&&<Button variant="outline" disabled={busy} onClick={()=>void act('resume',{consent:true})}>允许并继续复核</Button>}
   {view.phase==='failed'&&w.stepState.verify==='failed'&&<Button variant="outline" disabled={busy} onClick={()=>void act('wizard-redetect')}>重试校验</Button>}
   {(running||bad||!checks.length||view.phase==='failed'||view.phase==='paused')&&<SkipStep view={view} busy={busy} label={checks.length||running?'只保存有效内容':'结束导入'}/>}
   <Button disabled={busy||running||!checks.length||bad&&!v||!view.targetReady||view.phase==='paused'} onClick={()=>void act('wizard-next')}>保存作品</Button></Footer></>
}

/** Shown from the moment the picker closes until the chosen files have been read. */
export function NovelImportReading(){
 return <><div className="ni-body"><div className="ni-progress-hero" role="status" aria-busy="true"><LoaderCircle className="ni-spinner"/><h3>正在读取文件</h3><p>读取完成后显示文件信息。</p></div></div>
  <Footer><Button disabled>继续</Button></Footer></>
}
export function NovelImportWizard(props:Props){
 // The final step only saves; nothing is sent to a model, so no send permission is shown (docs/560).
 return <>{props.view.wizard.step!=='done'&&<ResumeConsent view={props.view}/>}<WizardStep key={props.view.wizard.step} {...props}/></>
}
/** docs/560 save step: save to the chosen folder; the folder can be authorized again and the import stopped at any time. */
function SaveStep({view,busy,onStop}:Props){
 const saving=view.phase==='running'||view.phase==='publishing'
 if(saving)return <><div className="ni-body"><div className="ni-progress-hero" role="status" aria-busy="true"><LoaderCircle className="ni-spinner"/><p>正在将作品保存到所选目录</p></div></div>
  <Footer note="停止导入会在当前保存结束后删除这次导入"><Button variant="ghost" disabled={busy} onClick={onStop}>停止导入</Button></Footer></>
 return <><div className="ni-body">
  <div className="ni-row ni-target-directory"><div><h4>保存目录</h4><p>{view.targetLabel??'尚未选择保存目录'}</p>{!view.targetReady&&<span className="ni-error-text">需要重新选择并授权保存目录。</span>}</div><Button variant="outline" disabled={busy} onClick={()=>void act('choose-target')}><FolderOpen/>选择目录</Button></div>
  <p>保存只写入所选目录，不再向模型发送内容。</p></div>
  <Footer note="停止导入会删除这次导入，已写入目录的未完成文件一并清理"><Button variant="ghost" disabled={busy} onClick={onStop}>停止导入</Button><Button disabled={busy||!view.targetReady} onClick={()=>void act('resume',{consent:false})}><Play/>继续保存</Button></Footer></>
}
function WizardStep(props:Props){
 const step=props.view.wizard.step
 if(step==='done')return <SaveStep {...props}/>
 if(step==='files')return <NovelImportSources {...props}/>
 if(step==='work')return <WorkStep {...props}/>
 if(step==='kinds')return <KindsStep {...props}/>
 if(step==='tree')return <TreeStep {...props}/>
 const roster=ROSTER[step];if(roster)return <RosterStep {...props} kind={roster}/>
 const load=IMPORTS[step];if(load||WIZARD_SETTING_STEPS[step])return <ImportStep {...props} kind={load}/>
 if(step==='verify')return <VerifyStep {...props}/>
 return <LineStep {...props}/>
}

/** Completed steps can advance on their own. Keep every finished item reachable on the final review. */
function ResultCatalog({wizard:w,expanded,toggle}:{wizard:ImportWizardView;expanded:boolean;toggle():void}){
 const [reader,setReader]=useState<{items:PreviewItem[];start:number}>()
 const [query,setQuery]=useState(''),[type,setType]=useState('all')
 const scroll=useListTop<HTMLDivElement>(query,type),folds=useFolds<string>(query,type==='all'?undefined:type)
 const candidates=new Map(Object.values(w.candidates).flat().map(c=>[c.id,c]))
 const rows=w.tasks.flatMap(t=>{
  if(t.kind==='image')return []
  const c=candidates.get(t.candidateId??'')
  return [{id:t.candidateId??t.id,name:c?.name??settingLabel(t),c,t,parentId:c?.kind==='world'||c?.kind==='world-setting'?c.parentId:undefined}]
 })
 const completed=rows.filter(r=>hasPreview(r.t))
 const items=completed.map(({id,name,parentId})=>({name,candidateId:id,status:'已导入',group:candidates.get(parentId??'')?.name}))
 const itemIndex=new Map(items.map((item,i)=>[item.candidateId,i]))
 const settings=Object.entries(WIZARD_SETTING_STEPS).filter(([step])=>w.stepState[step as WizardStep])
 if(expanded){
  const category=(c:WizardCandidate|undefined,t:Task)=>c?WIZARD_ENTITY_LABELS[c.kind==='world-setting'?'world':c.kind]:settingLabel(t)
  const types=Array.from(new Set(completed.map(r=>category(r.c,r.t)).filter(Boolean)))
  const filtered=type==='all'?completed:completed.filter(r=>category(r.c,r.t)===type)
  const shown=wizardTreeRows(filtered,folds.closed,query?r=>r.name.includes(query):undefined,true,true)
  return <>
   <ImportCount>已导入的设定 · 共 {items.length} 项</ImportCount>
   <div className="ni-body ni-list-page">
    <div className="ni-w-toolbar">
     <SearchBox label="搜索设定与条目" value={query} onChange={setQuery}/>
     <SelectField ariaLabel="筛选设定类型" value={type} onValueChange={setType} options={[{value:'all',label:'全部类型'},...types.map(value=>({value,label:value}))]}/>
    </div>
    <div ref={scroll} tabIndex={0} role="region" aria-label="已导入的设定与条目" className="ni-task-list">
     {!shown.length&&<p>没有匹配的条目</p>}
     {shown.map(({node:{name,id,c,t},depth,branch,open:expanded})=>{
     const start=itemIndex.get(id)??-1
     return <InfoRow key={id} className="ni-w-node" name={name} info={c?candidateInfo(c):name} status={taskLabel(t)} preview={items[start]}
      style={{paddingLeft:treeIndent(depth,branch)}} activate={()=>{if(start>=0)setReader({items,start})}}>
      {branch&&<button className="ni-w-tw" aria-label={(expanded?'收起 ':'展开 ')+name} aria-expanded={expanded} onClick={()=>folds.flip(id)}><ChevronDown/></button>}
      <span className="ni-row-name">{name}</span><span className="ni-w-tag">{category(c,t)}</span><TaskStatus task={t} paused={false}/>{start>=0&&<PreviewButton name={name} onClick={()=>setReader({items,start})}/>}
     </InfoRow>
    })}
    </div>
    {reader&&<Reader {...reader} onClose={()=>setReader(undefined)}/>}
   </div>
   <Footer><Button variant="outline" onClick={toggle}>返回校验报告</Button></Footer>
  </>
 }
 if(!rows.length&&!settings.length)return null
 return <section className="ni-results">
  <h3>创作设定</h3>
  <div className="ni-result-settings">{settings.map(([step,kind])=>{
   const label=WIZARD_STEP_TITLES[step as WizardStep].slice(2)
   const t=rows.find(r=>r.t.settingsKind===kind)
   const start=itemIndex.get(t?.id??'')??-1
   const status=t?taskLabel(t.t):'已跳过'
   return <InfoRow key={step} name={label} status={status} info={t?'根据已选正文和资料整理':'本次未导入'} preview={items[start]} activate={()=>{if(start>=0)setReader({items,start})}}>
    <b>{label}</b><small>{status}</small>{start>=0&&<PreviewButton name={label} onClick={()=>setReader({items,start})}/>}
   </InfoRow>
  })}</div>
  {!!items.length&&<button type="button" className="ni-see" onClick={toggle}>查看已导入的设定与条目（{items.length}）<ChevronRight/></button>}
  {reader&&<Reader {...reader} onClose={()=>setReader(undefined)}/>}
 </section>
}

/** Only a publication receipt means the output was written. Never count candidates or the unfiltered structure as saved. */
export function NovelImportCompletion({view,wizard:w,queued}:{view:ImportView;wizard:ImportWizardView;queued:number}){
 const [open,setOpen]=useState(false)
 const saved=!!view.publication
 const candidates=new Map(Object.values(w.candidates).flat().map(c=>[c.id,c]))
 const skipped=new Map(w.skipped.map(s=>[s.taskId,{name:s.label,reason:'已跳过'}]))
 const missing:{name:string;reason:string}[]=[]
 const counts=new Map<string,number>()
 const coveredTargets=new Set<string>()
 for(const t of w.tasks){
  const c=candidates.get(t.candidateId??'')
  const name=c?c.name+(t.imageKind?'的'+WIZARD_IMAGE_LABELS[t.imageKind]:''):settingLabel(t)||'未命名条目'
  if(t.settingsKind)coveredTargets.add(['tear','thrill'].includes(t.settingsKind)?'trope':t.settingsKind)
  if(t.state==='skipped'||skipped.has(t.id)){
   skipped.set(t.id,{name:skipped.get(t.id)?.name??name,reason:t.error||'已跳过'})
  }else if(!hasPreview(t)){
   missing.push({name,reason:noResult(t)?'未发现相关内容':t.error||'没有可保存的结果'})
  }else if(saved&&t.kind!=='image'){
   const label=t.kind==='settings'?'创作设定':c?WIZARD_ENTITY_LABELS[c.kind==='world-setting'?'world':c.kind]:undefined
   if(label)counts.set(label,(counts.get(label)??0)+(t.resultCount??1))
  }
 }
 for(const k of view.notFound)if(!coveredTargets.has(k))missing.push({name:IMPORT_LABELS[k],reason:'未发现相关内容'})
 const deferred=w.sceneIdentitySummary?.deferred??[]
 const unlisted=(w.sceneIdentitySummary?.deferredTotal??deferred.length)-deferred.length
 for(const scene of deferred)missing.push({name:scene.name,reason:'场景归属待确认'})
 const missed=missing.length+unlisted
 const chapters=saved&&view.selected.includes('body')?view.chapters:[]
 const volumes=new Set(chapters.map(ch=>ch.volume).filter(Boolean)).size
 const summary=view.summary
 const totals=[
  ...(chapters.length?[['正文',(volumes?volumes+' 卷 · ':'')+chapters.length+' 章']]:[]),
  ...Array.from(counts,([name,count])=>[name,count+' 项']),
  ...(saved&&summary&&!counts.size&&summary.source+summary.inferred?[['设定及剧情',summary.source+summary.inferred+' 项']]:[]),
 ]
 const changed=w.dropped??[]
 const partial=skipped.size>0||missed>0||changed.some(d=>d.kind==='missingTarget')
 const details=[...skipped.values(),...missing,...changed.map(d=>({name:d.label,reason:d.reason}))]
 return <div className={open?"ni-body ni-completion ni-list-page":"ni-body ni-completion"}>
  <div className="ni-progress-hero">
   {saved?<><CircleCheck/><h3>《{view.title}》已保存</h3><p>作品已导入，可以在工作台继续编辑。</p><small>{view.targetLabel}</small></>
    :<><CircleAlert/><h3>已结束，未保存作品</h3><p>没有可保存的内容，原始文件保持不变。</p></>}
  </div>
  {!!totals.length&&<dl className="ni-receipt">{totals.map(([name,count])=><div key={name}><dt>{name}</dt><dd>{count}</dd></div>)}</dl>}
  <section className="ni-report" data-partial={partial}>
   <div><b>{partial?'部分内容已略过':'本次处理记录'}</b>
    <span>已跳过 {skipped.size} 项</span><span>未导入 {missed} 项</span>
    {changed.length>0&&<span>步骤与关联记录 {changed.length} 条</span>}
    <button type="button" className="ni-see" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'收起明细':'查看明细'}<ChevronDown/></button>
   </div>
   {open&&<div className="ni-report-list" role="region" aria-label="导入明细" tabIndex={0}>
    {details.map(({name,reason},i)=><div key={i}><span>{name}</span><span>{reason}</span></div>)}
    {unlisted>0&&<div>另有 {unlisted} 项场景归属待确认</div>}
    {saved&&summary&&<>{!!(summary.source||summary.inferred)&&<div><span>设定及剧情</span><span>原文 {summary.source} 项 · 推断 {summary.inferred} 项</span></div>}
     {!!(summary.decisions||summary.modified)&&<div><span>校验</span><span>确认 {summary.decisions} 项 · 正文修改 {summary.modified} 次</span></div>}</>}
    {view.files.filter(f=>f.included).map(f=><div key={f.id}><span>{f.name}</span><span>来源文件</span></div>)}
   </div>}
  </section>
  {queued>0&&<div className="ni-notice">将在后台空闲时生成 {queued} 张图片，生成进度显示在通知中，可暂停。</div>}
 </div>
}
