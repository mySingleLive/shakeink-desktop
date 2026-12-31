"use client"

import {createContext,useContext,useEffect,useState,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {BookOpenText,Check,ChevronDown,ChevronRight,Layers3,ListTree,Minus,X} from 'lucide-react'
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog'
import {Button} from '@/components/ui/button'
import {WIZARD_STEP_TITLES,WIZARD_STEPS,type WizardStep} from '@desktop/shared/novel-import-wizard'
import {wizardStageText,wizardStepNumber,wizardState} from '@/lib/desktop/novel-import-wizard'
import type {ImportView} from '@desktop/shared/novel-import'

const stages=['准备','结构与正文','角色 · 场景 · 物品','世界观','创作设定','剧情','校验与完成']
const stageByStep:Record<WizardStep,number>={
 entry:0,files:0,work:0,kinds:0,'detect-struct':1,tree:1,'import-struct':1,'import-body':1,
 'detect-char':2,'import-char':2,'detect-scene':2,'import-scene':2,'detect-item':2,'import-item':2,
 'detect-world':3,'import-world':3,
 'import-theme':4,'import-style':4,'import-goldenFinger':4,'import-thrill':4,'import-tear':4,
 worldline:5,narrative:5,outline:5,foreshadow:5,verify:6,done:6,
}
const stageSteps=stages.map((_,stage)=>WIZARD_STEPS.filter(step=>stageByStep[step]===stage))
const labels={pending:'待处理',running:'进行中',waiting:'待确认',done:'已完成',skipped:'已跳过',failed:'失败'}

// The step owns selection and task counts, including filtered trees and image tasks.
const CountSlot=createContext<HTMLSpanElement|null>(null)
export function ImportCount({children}:{children:ReactNode}){
 const slot=useContext(CountSlot)
 return slot?createPortal(children,slot):null
}

export function NovelImportFrame({step,view,onClose,children,closeLabel,disabled,error}:{
 step:WizardStep;view?:ImportView|null;onClose?():void;closeLabel?:string;disabled?:boolean;error?:string|null;children:ReactNode
}){
 const stage=stageByStep[step],current=wizardStepNumber(step),w=view?.wizard
 const [opened,setOpened]=useState(stage),[overview,setOverview]=useState(false)
 const [slot,setSlot]=useState<HTMLSpanElement|null>(null)
 useEffect(()=>{setOpened(stage)},[stage])
 const files=view?.files.filter(f=>f.included&&!f.error)??[]
 const format=[...new Set(files.map(f=>f.format.toUpperCase()))]
 const stateOf=(s:WizardStep)=>s==='done'&&view?.phase==='completed'?'done':w?.stepState[s]==='skipped'?'skipped':s===step?step==='entry'?'waiting':w?.stepState[s]??'waiting':wizardStepNumber(s)<current?'done':'pending'
 const recognition=step==='kinds'?view?.recognition:undefined
 const recognitionLabel=recognition&&({
  running:recognition.stage==='structure'?'核对卷章中':'识别中',pausing:'正在暂停',uncertain:'停止未确认',paused:'已暂停',timeout:'已超时',failed:'已中断'
 } as const)[recognition.state]
 const stepLabel=(s:WizardStep)=>s===step&&recognitionLabel?recognitionLabel:labels[stateOf(s)]
 const state=view?.phase==='completed'?(view.publication?'已保存':'未保存'):view?.phase==='paused'?'已暂停':view?.phase==='failed'||w?.stepState[step]==='failed'?'处理失败':
  w?.tasks.some(t=>wizardState(t)==='retrying')?'自动重试中':w?.tasks.some(t=>wizardState(t)==='retryWait')?'等待重试':
  w?.stepState[step]==='running'?'进行中':undefined
 return <>
  <aside className="ni-sidebar">
   <div className="ni-brand"><BookOpenText/>导入作品</div>
   <div className="ni-book"><span><Layers3/></span><div><b>{view?.title||'未命名作品'}</b><small>{files.length?[(format.length>2?'多种格式':format.join('、')),files.length+' 个文件'].join(' · '):'尚未选择来源'}</small></div></div>
   <ol className="ni-w-stages" aria-label="导入阶段">{stages.map((label,k)=>{
    const expanded=opened===k,skipped=stageSteps[k].every(s=>stateOf(s)==='skipped')
    return <li key={label} aria-current={k===stage?'step':undefined} data-done={k<stage&&!skipped}>
     <button type="button" aria-expanded={expanded} onClick={()=>setOpened(expanded?-1:k)}>
      <span>{skipped?<Minus/>:k<stage?<Check/>:k+1}</span>{label}{expanded?<ChevronDown/>:<ChevronRight/>}
     </button>
     {expanded&&<div>{stageSteps[k].map(s=><div key={s} className="ni-substep" data-state={stateOf(s)} data-current={s===step} title={stepLabel(s)}>
      {stateOf(s)==='done'?<Check/>:stateOf(s)==='skipped'?<Minus/>:<i/>}{WIZARD_STEP_TITLES[s]}
     </div>)}</div>}
    </li>
   })}</ol>
   <div className="ni-landscape" aria-hidden="true"><i/><svg width="226" height="110" viewBox="0 0 226 110"><path d="M0 85L12 76 30 80 50 63 64 67 78 56 94 49 100 40 125 53 147 56 157 72 181 64 194 77 214 75 226 55V110H0"/><path d="M0 75L22 82 50 88 78 72 108 67 123 56 146 64 170 55 184 48 202 46 226 22V110H0"/><path d="M0 99L42 78 54 84 78 92 106 90 126 97 140 86 164 72 190 67 205 73 226 93V110H0"/></svg></div>
   <button type="button" className="ni-overview" onClick={()=>setOverview(true)}><ListTree/>全部步骤</button>
  </aside>
  <div className="ni-main">
   <header className="ni-header">
    <div><DialogTitle>{step==='done'&&view?.phase!=='completed'?'保存作品':step==='done'&&!view?.publication?'导入结束':WIZARD_STEP_TITLES[step]}</DialogTitle>
     <DialogDescription className="ni-w-stage-now">{wizardStageText(step,stage,stages[stage])}</DialogDescription>
    </div>
    <span ref={setSlot} className="ni-w-count" aria-live="polite"/>
    {state&&!recognition&&<span className="ni-phase">{state}</span>}
    <button type="button" className="ni-step-button" onClick={()=>setOverview(true)} aria-label={`第 ${current} / ${WIZARD_STEPS.length} 步 · ${WIZARD_STEP_TITLES[step]}`}>第 {current} / {WIZARD_STEPS.length} 步 <ChevronDown/></button>
    {onClose&&<Button variant="ghost" size="icon-sm" aria-label={closeLabel??'关闭导入窗口'} disabled={disabled} onClick={onClose}><X/></Button>}
   </header>
   {error&&<div role="alert" className="ni-alert">{error}</div>}
   <CountSlot.Provider value={slot}>{children}</CountSlot.Provider>
   <Dialog open={overview} onOpenChange={setOverview}>
    <DialogContent className="ni-dialog ni-step-dialog chatpane" showCloseButton={false}>
     <header className="ni-header"><DialogTitle>全部步骤</DialogTitle><Button variant="ghost" size="icon-sm" aria-label="关闭全部步骤" onClick={()=>setOverview(false)}><X/></Button></header>
     <div className="ni-body"><DialogDescription>第 {current} / {WIZARD_STEPS.length} 步 · {WIZARD_STEP_TITLES[step]}</DialogDescription>
      <ol className="ni-w-steps">{WIZARD_STEPS.map((s,index)=><li key={s} data-s={s===step?'now':stateOf(s)==='skipped'?'skip':stateOf(s)}><b>{index+1}</b>{WIZARD_STEP_TITLES[s]}<small>{stepLabel(s)}</small></li>)}</ol>
     </div>
    </DialogContent>
   </Dialog>
  </div>
 </>
}
