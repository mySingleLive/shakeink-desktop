"use client"

import { BookOpen, ChevronRight, Cloud, LockKeyhole, RefreshCw } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FLAVOR_LIMITS } from "@/lib/ai-flavor/llm-contract"
import { canRefineNarrative, narrativePreference, requestsNarrativeEdit } from "@/lib/ai-flavor/narrative"
import type { Change, Finding, Kind, RewriteConflict } from "@/lib/ai-flavor/core"
import type { ActiveZhuqueGateway } from "@desktop/shared/zhuque"
import { blockedReason, confidence, methods, type Method, type Report } from "./FlavorReading"
import { ZhuqueSetup } from "./ZhuqueSetup"

export const protections: Record<Kind,string> = {
  chapter:"保留章名、人物、叙述视角和事件先后。",
  character:"保留姓名、身份、人物关系和角色口吻。",
  item:"保留名称、数量、用途与使用限制。",
  world:"保留世界规则、因果和例外。",
  scene:"保留地点、空间方位和事件顺序。",
  setting:"保留专有名词、层级与限制条件。",
  foreshadow:"仅检查伏笔内容，排除备注和回收状态。",
}
const options = [
  ["llm",BookOpen,"用自己的模型标出可疑片段并说明原因。"],
  ["zhuque",Cloud,"按段检测 AI 特征，返回分类和置信度。"],
] as const

export function Setup({scope,choices,onScope,kind,method,onMethod,picker,onStatus}:{
  scope:string; choices:{value:string;label:string}[]; onScope:(v:string)=>void
  kind:Kind; method:Method; onMethod:(m:Method)=>void; picker:ReactNode; onStatus:(value: ActiveZhuqueGateway | null)=>void
}) {
  return <>
    <h4>检测范围</h4>
    <Select items={choices} value={scope} onValueChange={s => { if(s) onScope(s) }}>
      <SelectTrigger className="af-scope" aria-label="检测范围"><BookOpen/><SelectValue/></SelectTrigger>
      <SelectContent>{choices.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
    </Select>
    <p className="af-line"><LockKeyhole size={13}/>{protections[kind]}</p>
    <h4>检测方式<span>每次选择一种</span></h4>
    <div role="radiogroup" aria-label="检测方式">
      {options.map(([id,Icon,copy]) =>
        <div key={id} className="af-source" data-active={method === id}>
          <button type="button" role="radio" aria-checked={method === id} onClick={() => onMethod(id)}>
            <i><Icon size={17}/></i><span><b>{methods[id]}</b><small>{copy}</small></span><em/>
          </button>
          {method === id && <div>
            {id === "llm" ? <>{picker}<p className="af-line"><LockKeyhole size={13}/>发送所选文字及范围内的相邻上下文。</p></> :
              <ZhuqueSetup onStatus={onStatus}/>}
          </div>}
        </div>)}
    </div>
  </>
}

export type Version<T extends Change = Change> = { list: T[]; at: number; blocked?:RewriteConflict }
export function Issue({hit,number,report,selected,checked,version,choose,toggle,detail,switchTo,refine}:{
  hit:Finding; number:number; report:Report; selected:boolean; checked:boolean; version?: Version
  choose:()=>void; toggle:()=>void; detail:()=>void; switchTo:(i:number)=>void; refine:()=>void
}) {
  const item = version?.list[version.at]
  const missing = !!version && !item
  const field = report.scoped.find(f => f.field === hit.field)!
  const title = (report.scoped.length > 1 ? field.label+" · " : "")+hit.title
  return <div className="af-issue" data-active={selected} onClick={choose}>
    <div className="af-line">
      <button type="button" className="af-line" aria-pressed={selected}>
        <span className="af-no">{number}</span><b>{title}</b>
      </button>
      <span onClick={e => e.stopPropagation()}>
        <Checkbox checked={checked} disabled={missing} onCheckedChange={toggle} aria-label={`${version?"采用":"改写"}第 ${number} 处`}/>
      </span>
    </div>
    <blockquote>{item ? item.text || "删除此处" : hit.quote}</blockquote>
    {item?.retainedLines && <p>已保留 {item.retainedLines} 行原文，避免改动引语、数字或限制条件。</p>}
    {version?.blocked && <p>本次改稿{blockedReason[version.blocked]}，已拦截。{item && "仍显示已有版本。"}</p>}
    {missing ? !version.blocked && <div>未生成有效改稿</div> : version ? <div className="af-line" onClick={e=>e.stopPropagation()}>
      <Select value={String(version.at)} onValueChange={v => { if(v!=null) switchTo(Number(v)) }}>
        <SelectTrigger size="sm" aria-label="改稿版本" onClick={e=>e.stopPropagation()}>第 {version.at+1} 版</SelectTrigger>
        <SelectContent>{version.list.map((_,i) => <SelectItem key={i} value={String(i)}>第 {i+1} 版</SelectItem>)}</SelectContent>
      </Select>
      <button type="button" className="af-link" onClick={e => {e.stopPropagation(); refine()}}><RefreshCw size={13}/>继续优化</button>
    </div> : <div className="af-line">
      <span>{report.method === "zhuque" ? "朱雀置信度 "+confidence(hit) : hit.hint}</span>
      <button type="button" className="af-link" onClick={e => {e.stopPropagation(); detail()}}>详情<ChevronRight size={13}/></button>
    </div>}
  </div>
}

export function Refine({item,model,chapter,close,submit}:{
  chapter:boolean; item:Change; model:string; close:()=>void; submit:(v:string)=>void
}) {
  const [instruction,update] = useState("")
  const available = useMemo(() => chapter && canRefineNarrative(item.quote,item.text), [chapter,item.quote,item.text])
  const active = available && requestsNarrativeEdit(instruction)
  const withPreference = [narrativePreference,instruction].filter(Boolean).join("\n")
  const tooLong = withPreference.length > FLAVOR_LIMITS.instruction
  const append = (text:string) => [instruction,text].filter(Boolean).join(
    active && !instruction.includes("\n") ? "\n" : "，"
  )
  return <Dialog open onOpenChange={open=>{if (!open) close()}}>
    <DialogContent className="af-dialog sm:max-w-lg">
      <DialogTitle>继续优化</DialogTitle>
      <DialogDescription>只修改这一处，保留已有版本。</DialogDescription>
      <b>原文</b><blockquote>{item.quote}</blockquote>
      <b>当前改稿</b><blockquote data-human>{item.text || "删除此处"}</blockquote>
      <label>优化要求
        <textarea value={instruction} onChange={e=>update(e.target.value)} maxLength={FLAVOR_LIMITS.instruction} placeholder="例如，写得再克制一些，保留停顿。"/>
      </label>
      <div className="af-line flex-wrap">
        {["更贴近原文","少解释，多动作","保留人物口吻"].map(t =>
          <button type="button" className="af-secondary" key={t} disabled={append(t).length>FLAVOR_LIMITS.instruction}
            onClick={()=>update(append(t))}>{t}</button>)}
        {available && <button type="button" className="af-secondary" disabled={active || tooLong}
          onClick={()=>update(withPreference)}>叙事深改（实验）</button>}
      </div>
      {available && (active || tooLong) && <p>{active
        ? "将尝试调整叙事重心和信息顺序，请对照原文核实细节。删除首行即可关闭。"
        : "优化要求过长，请缩短后再添加叙事深改。"}</p>}
      <p>将原文、当前版本、问题、相邻文字及要求发送至 {model}，预计 1 次请求，可能计费。</p>
      <div className="af-actions"><button type="button" className="af-secondary" onClick={close}>取消</button>
        <button type="button" className="af-primary" onClick={()=>submit(instruction)}>生成新版本</button></div>
    </DialogContent>
  </Dialog>
}
