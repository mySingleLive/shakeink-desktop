"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Feather, Info, LoaderCircle, LockKeyhole, RotateCcw, ScanText, X } from "lucide-react"
import { TaskModelPicker } from "@/components/chat/ModelPicker"
import { useChatModels } from "@/components/chat/use-chat-models"
import { changedText, count, reviewChanges, rate, rewriteItems, scopeFields, zhuqueFindings,
  type Change, type Field, type Finding, type Kind, type Range } from "@/lib/ai-flavor/core"
import { isEffectiveDraft, mergeFlavorReport, readFlavorReport, readFlavorRequests, rewriteFlavor, rewriteFlavorRequests } from "@/lib/ai-flavor/llm"
import { detectZhuque, zhuqueChanged, zhuqueRequest } from "@/lib/ai-flavor/zhuque"
import { MAKERS_GATEWAY, type ActiveZhuqueGateway } from "@desktop/shared/zhuque"
import { blockedReason, Detail, FlavorReading, focusDraft, focusMark, Legend, methods, RateHeader, type DraftPreview, type Method, type Report } from "./FlavorReading"
import { Issue, protections, Refine, Setup, type Version } from "./FlavorControls"
import "./ai-flavor.css"

type Values = Record<string,string>
type Props = {
  novelId: string; objectId: string; kind: Kind; fields: Field[]; disabled?: boolean
  sourceRevision?: string
  getSelection?: () => Range | null
  onApply: (next: Values, expected: Values) => void | Promise<void>
}
type Page = "setup" | "results" | "confirm" | "retry" | "compare"
type Choice = { modelId:string; effort:string|null }
type Model = Choice & { authRevision?:number; name:string }
type Analysis = Report & { reader?:Model; gateway?:string }
type Draft = Change & { writer: Model }
type Batch = Record<string,Version<Draft>>
type Job = "检测中" | "生成改稿中" | "优化中" | "正在采用" | "正在撤销"
const toggle = (ids:string[],id:string) => ids.includes(id) ? ids.filter(i => i!==id) : [...ids,id]
const match = (a:Field[],b:Field[]) => a.length === b.length && a.every((f,i) =>
  f.field === b[i].field && f.label === b[i].label && f.text === b[i].text)

export function useAiFlavor({ novelId, objectId, kind, fields, disabled, sourceRevision, getSelection, onApply }: Props) {
  const [open,setOpen] = useState(false)
  const [page,setPage] = useState<Page>("setup")
  const [scope,setScope] = useState("all")
  const [selection,setSelection] = useState<Range|null>(null)
  const captured = useRef<Range|null>(null)
  const [method,setMethod] = useState<Method>("llm")
  const [reader,setReader] = useState<Choice>()
  const [writer,setWriter] = useState<Choice>()
  const [gateway,setGateway] = useState<ActiveZhuqueGateway|null>(null)
  const [job,setJob] = useState<Job>()
  const [error,setError] = useState("")
  const [report,setReport] = useState<Analysis>()
  const [selected,setSelected] = useState("")
  const readingPane = useRef<HTMLDivElement>(null)
  // Each explicit click requests focus again, even for the already active card.
  const [target,setTarget] = useState<{id:string}>()
  useLayoutEffect(() => {
    if (target) focusDraft(readingPane.current,target.id)
  },[target])
  const [checked,setChecked] = useState<string[]>([])
  const [detail,setDetail] = useState<Finding>()
  const [batch,setBatch] = useState<Batch>()
  const [original,setOriginal] = useState(false)
  const [accept,setAccept] = useState<string[]>([])
  const [refine,setRefine] = useState<Draft>()
  const [visibleCount,setVisibleCount] = useState(60)
  const [undo,setUndo] = useState<{before:Values; after:Values; snapshot:Field[]}>()
  const task = useRef<AbortController|null>(null)
  const [prev,setSnapshot] = useState({ novelId,objectId,kind,fields,sourceRevision })
  const currentRevision = useRef(sourceRevision)
  const swapped = prev.novelId !== novelId || prev.objectId !== objectId || prev.kind !== kind
  const tracking = open || job || report || selection || undo
  const stale = swapped || (tracking && (prev.sourceRevision !== sourceRevision || !match(fields,prev.fields)))
  const applying = job === "正在采用" || job === "正在撤销"
  const {data} = useChatModels()
  const models = data?.models ?? []
  const resolveModel = (choice?: Choice):Model | undefined => {
    const m = models.find(m => m.id === (choice?.modelId ?? data?.defaultModelId))
    if (!m || (choice?.effort && !m.thinkingEfforts.some(t => t.value === choice.effort))) return
    return {modelId:m.id, name:m.name, effort:choice?.effort ?? null, authRevision:m.authRevision}
  }
  const readModel = resolveModel(reader), writeModel = resolveModel(writer)
  function stop() {
    task.current?.abort()
    task.current = null
    setJob(undefined)
  }
  function clearReport() {
    setPage("setup")
    setTarget(undefined)
    setReport(undefined)
    setDetail(undefined)
    setBatch(undefined)
    setRefine(undefined)
    setScope("all")
    setSelection(null)
    setChecked([])
    setAccept([])
  }
  useLayoutEffect(() => () => { task.current?.abort(); task.current = null }, [])
  useLayoutEffect(() => {
    currentRevision.current = sourceRevision
    captured.current = null
    if (!job) {
      task.current?.abort()
      task.current = null
    }
  },[prev,job,sourceRevision,disabled])
  // Clear invalid ranges before rendering the new document. Only cancel I/O
  // after React commits the replacement state (never during a speculative render).
  if (stale) {
    setSnapshot({novelId,objectId,kind,fields,sourceRevision})
    if (swapped) {
      setOpen(false); setReader(undefined); setWriter(undefined); setMethod("llm")
    }
    if (!applying || swapped) setJob(undefined)
    clearReport(); setError("")
    if (swapped || prev.sourceRevision !== sourceRevision || (undo && !match(fields,undo.snapshot))) setUndo(undefined)
  }
  if (disabled && !applying && (open || job)) { setJob(undefined); setOpen(false) }
  // A report is bound to its original provider revision. Changing the picker alone
  // leaves the previous review available until another successful manual check.
  if (!stale && report?.reader && data && (!resolveModel(report.reader) || report.reader.authRevision !== resolveModel(report.reader)?.authRevision)) {
    if (job && job!=="检测中" && !applying) setJob(undefined)
    clearReport(); setError("检测模型配置已变化，请重新检测。")
  }
  useLayoutEffect(() => {
    if (!report?.gateway) return
    let alive = true
    const check = () => {
      void zhuqueRequest({type:"status"}).then(({status}) => {
        if (alive && status.revision !== report.gateway) {
          if (job && job!=="检测中" && !applying) stop()
          clearReport(); setError("朱雀配置已变化，请重新检测。")
        }
      }).catch(() => {})
    }
    window.addEventListener(zhuqueChanged,check)
    check()
    return () => { alive=false; window.removeEventListener(zhuqueChanged,check) }
  },[report,job,applying])

  async function run(label:Job, work:(signal:AbortSignal)=>Promise<void>) {
    if (disabled || task.current) return
    const controller = new AbortController()
    task.current = controller
    setError("")
    setJob(label)
    try { await work(controller.signal) }
    catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "操作失败，请重试。")
    } finally {
      if (task.current === controller) { task.current=null; setJob(undefined) }
    }
  }

  function hide() {
    setOpen(false); setDetail(undefined); setRefine(undefined); setTarget(undefined)
  }
  function show() {
    if (!report && !job) {
      setSnapshot({novelId,objectId,kind,fields,sourceRevision})
      const range = captured.current ?? getSelection?.()
      const valid = range && fields[0]?.text.slice(range.start,range.end).trim() && range.end <= fields[0].text.length
      setSelection(valid ? range : null); setScope(valid ? "selection" : "all")
    }
    captured.current = null
    setOpen(true)
  }
  const button = <button type="button" className="af-toggle" aria-pressed={open} aria-expanded={open} disabled={disabled || applying}
    onPointerDown={()=>{ if (!open) captured.current=getSelection?.() ?? null }}
    onClick={()=>open ? hide() : show()}><ScanText size={16}/>AI 味</button>
  if (!open || disabled || stale) return {button, open:false, applying, preview:null, panel:null}

  const go = (next:Page) => {setPage(next);setTarget(undefined);setError("")}
  const allName = fields.length===1 ? fields[0].label : "全部文字"
  const ranges: {value:string;name:string;field?:Field}[] = [{value:"all",name:allName},
    ...(selection ? [{value:"selection",name:"当前选区"}] : []),
    ...(fields.length>1 ? fields.map(f=>({value:f.field,name:f.label,field:f})) : [])]
  const choices = ranges.map(r => {
    const scoped = scopeFields(r.field ? [r.field] : fields,r.value,selection)
    const total = scoped.reduce((sum,f)=>sum+count(f.text),0)
    return {...r,scoped,total,label:`${r.name} · ${total} 字`}
  })
  const range = choices.find(c=>c.value===scope) ?? choices[0]
  const {scoped,total} = range
  const picker = (read:boolean) => <div className="af-picker">
    <span>{read ? "检测模型" : "改稿模型"}</span>
    <TaskModelPicker key={read?"reader":"writer"} models={models}
      modelChoice={(read ? reader : writer) ?? {modelId:data?.defaultModelId ?? null,effort:null}}
      onChoice={read ? setReader : setWriter}/>
  </div>
  const detect = () => run("检测中",async signal => {
    let findings: Finding[] = []
    let reading: Report["reading"]
    let chapterSource: Report["chapterSource"]
    let localIds: Report["localIds"]
    if (!total) throw new Error("所选范围内还没有可检测的文字。")
    if (method==="llm") {
      if (!readModel) throw new Error("请先选择检测模型。")
      const chapterId = kind==="chapter" && range.value==="all" ? objectId : undefined
      const result = await readFlavorReport({ novelId,kind,...readModel,fields:scoped,chapterId },signal)
      reading = result.reading
      chapterSource = result.chapterSource
      const merged = mergeFlavorReport(scoped,result.issues)
      findings = merged.findings
      localIds = merged.localIds
    } else {
      if (!gateway) throw new Error("请先配置腾讯朱雀。")
      for (const f of scoped) findings.push(...zhuqueFindings(f,await detectZhuque(f.text,gateway.revision,signal)))
    }
    signal.throwIfAborted()
    const hits = findings.filter(h=>h.label!==0)
    setReport({ method,scope,name:range.name,scoped,findings,hits,stats:rate(scoped,findings),
      ...(method==="llm" && {reader:readModel,model:readModel?.name,reading,chapterSource,localIds}),
      ...(method==="zhuque" && gateway && {gateway:gateway.revision}) })
    setChecked(hits.map(h=>h.id))
    setVisibleCount(60)
    setSelected(hits[0]?.id ?? "")
    setBatch(undefined)
    go("results")
  })
  const checkedIds = new Set(checked)
  const acceptedIds = new Set(accept)
  const numbers = new Map(report?.hits.map((h,i)=>[h.id,i+1]))
  const chosen = report?.hits.filter(h=>checkedIds.has(h.id)) ?? []
  const drafts: Draft[] = [], changes: Change[] = [], previews: DraftPreview[] = [], missing: Finding[] = []
  // Keep previews in document order. Temporary comparisons must never affect counts or writeback.
  if (batch) for (const hit of chosen) {
    const version = batch[hit.id]
    const draft = version.list[version.at]
    if (!draft) {
      missing.push(hit)
      if (target?.id === hit.id) previews.push({...hit,text:null,blocked:version.blocked})
      continue
    }
    drafts.push(draft)
    if (acceptedIds.has(hit.id)) {
      changes.push(draft)
      previews.push(draft)
    } else if (target?.id === hit.id) previews.push({...draft,previewOnly:true})
  }
  const retrying = page==="retry"
  const targets = retrying ? missing : chosen
  const modelNames = new Set(drafts.map(d=>d.writer.name))
  const generate = (item?:Draft,instruction="") => run(item ? "优化中" : "生成改稿中",async signal=>{
    setRefine(undefined)
    const model = item ? item.writer : writeModel
    if (!report || !model || !resolveModel(model) || model.authRevision!==resolveModel(model)?.authRevision) {
      throw new Error("改稿模型不可用或配置已变化，请返回重新选择。")
    }
    const hits = item ? [item] : targets
    const items = rewriteItems(report.scoped,hits,item && {current:item.text,instruction})
    const result = await rewriteFlavor({novelId,kind,...model,items},signal)
    signal.throwIfAborted()
    // rewriteFlavor checks the entire ID set and orders replies before we separate failures.
    const ready = result.filter(r=>"text" in r).filter(r=>
      !batch?.[r.id].list.some(v=>!isEffectiveDraft(v.quote,r.text,v.text)))
    const readyIds = new Set(ready.map(r=>r.id))
    const unchecked = new Set(drafts.filter(d=>!acceptedIds.has(d.id)).map(d=>d.id))
    const {safe:pending,blocked} = reviewChanges(fields,hits.filter(h=>readyIds.has(h.id)),ready,kind,changes,unchecked)
    for (const r of result) if ("unchanged" in r && r.blocked) blocked.set(r.id,r.blocked)
    const conflict = item && blocked.get(item.id)
    if (conflict) throw new Error(`本次优化${blockedReason[conflict]}，已拦截。原有版本未变。`)
    if (item && !pending.length) throw new Error("本次优化没有生成区别于原文和已有版本的改稿，请调整要求后重试。")

    // Retries append to history. Only the first usable version is selected for adoption by default.
    const versions: Batch = batch ? {...batch} : {}
    for (const {id} of hits) {
      const previous = batch?.[id]
      versions[id] = {list:previous?.list ?? [],at:previous?.at ?? 0,blocked:blocked.get(id)}
    }
    const accepted = batch ? [...accept] : []
    for (const draft of pending) {
      const history = versions[draft.id].list
      if (!history.length) accepted.push(draft.id)
      versions[draft.id] = {list:[...history,{...draft,writer:model}],at:history.length}
    }
    setBatch(versions)
    setAccept(accepted)
    setSelected(pending[0]?.id ?? (batch ? selected : hits[0].id))
    setOriginal(false)
    go("compare")
    if (item) setTarget({id:item.id})
    if (batch && pending.length<hits.length) {
      setError(`有 ${hits.length-pending.length} 处未生成有效的新版本，已有改稿和勾选状态已保留。`)
    }
  })
  const apply = (revert:boolean) => run(revert ? "正在撤销" : "正在采用",async signal=>{
    if (revert && (!undo || !match(fields,undo.snapshot))) throw new Error("原文已变化，无法撤销。")
    const next = revert && undo ? undo.before : changedText(fields,changes,kind)
    const expected = revert && undo ? undo.after : Object.fromEntries(fields.filter(f=>Object.hasOwn(next,f.field)).map(f=>[f.field,f.text]))
    if (!Object.keys(next).length) throw new Error("请先选择有变化的改稿。")
    const snapshot = fields.map(f=>({...f,text:next[f.field] ?? f.text}))
    await onApply(next,expected)
    signal.throwIfAborted()
    setUndo(revert || currentRevision.current!==sourceRevision ? undefined : {before:expected,after:next,snapshot})
    clearReport()
  })

  const comparing = page==="compare"
  const reviewing = page==="results"
  const uncertain = report?.reading?.uncertain ?? 0
  const unavailable = uncertain > 0 && !report?.hits.length
  const issues = comparing ? chosen : report?.hits ?? []
  const selectable = comparing ? drafts : issues
  const ids = comparing ? accept : checked
  const allChecked = ids.length===selectable.length
  // A different subset or historical version can create a conflict at a boundary.
  // Check the actual combination again before switching and once more at writeback.
  const selectDrafts = (next:string[], versions:Batch) => {
    try {
      changedText(fields,next.map(id=>versions[id].list[versions[id].at]),kind)
      setBatch(versions)
      setAccept(next)
      setError("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "这组改稿无法一起采用，请检查所选版本。")
    }
  }
  const setIds = (next:string[]) => comparing && batch ? selectDrafts(next,batch) : setChecked(next)
  const cancel = () => {
    stop()
    if (job==="生成改稿中") go(batch ? "compare" : "results")
    setError("已停止。已提交给服务的请求仍可能计费。")
  }
  const resultVisible = !!report && page!=="setup"
  const close = <button type="button" className="af-x" disabled={applying} aria-label="关闭 AI 味" onClick={hide}><X size={16}/></button>
  const headline = {setup:"检测 AI 味",results:"检测结果",confirm:"去除 AI 味",retry:"重试未改项",compare:"改稿对照"}[page]
  let body:ReactNode, note:ReactNode, actions:ReactNode
  if (job) {
    body = <div role="status" className="af-wait"><LoaderCircle className="animate-spin" size={25}/>{job}…</div>
    if (!applying) actions = <button type="button" className="af-secondary flex-1" onClick={cancel}>停止</button>
  } else if (page==="setup" || !report) {
    const ready = total > 0 && (method==="llm" ? !!readModel : !!gateway)
    body = <>
      {undo && <div className="af-undo">已采用改稿{kind==="foreshadow" && "，记得保存"}
        <button type="button" className="af-link" onClick={()=>apply(true)}><RotateCcw size={13}/>撤销</button>
      </div>}
      <Setup {...{kind,scope,choices,method}} picker={picker(true)} onStatus={setGateway}
        onScope={s=>{setScope(s);setError("")}} onMethod={m=>{setMethod(m);setError("")}}/>
    </>
    const units = scoped.reduce((sum,f)=>sum+Math.ceil(Array.from(f.text).length/1000),0)
    note = !total ? "所选范围内还没有可检测的文字。" :
      method==="llm" ? readModel ? `将发送至 ${readModel.name}，预计 ${readFlavorRequests(scoped)} 次请求，可能计费。` : "请在检测模型菜单中选择或添加文本模型。" :
      !gateway ? "请先配置并启用朱雀检测。" :
      gateway.gateway === MAKERS_GATEWAY ? `仅发送所选文字，预计 ${scoped.length} 次请求，消耗 Makers 额度。仅供技术验证。` :
      `仅发送所选文字，预计 ${scoped.length} 次请求，约 ￥${(units*0.04).toFixed(2)}，以网关实际计费为准。`
    actions = <>
      {report && <button type="button" className="af-secondary" onClick={()=>{
        setScope(report.scope); setMethod(report.method); if (report.reader) setReader(report.reader); go("results")
      }}>返回结果</button>}
      <button type="button" className="af-primary" disabled={!ready} onClick={detect}><ScanText size={16}/>开始检测</button>
    </>
  } else if (page==="confirm" || retrying) {
    body = <>
      <h4>{retrying ? "只重试未改的" : "只改勾选的"} {targets.length} 处</h4>
      {targets.map(h=>{
        const reason = batch?.[h.id].blocked
        return <div key={h.id} className="af-summary"><span className="af-no">{numbers.get(h.id)}</span>
          <span>{h.title}{reason && <small> · 上次{blockedReason[reason]}</small>}</span></div>
      })}
      <p className="af-line"><LockKeyhole size={13}/>{protections[kind]}</p>
      <h4>定点改写</h4>
      <div className="af-box">{picker(false)}
        {batch && drafts.length>0 && <p>已有版本和勾选状态会保留。</p>}
        <p>{report.method==="zhuque" && "朱雀只负责检测。"}将以上条目的原文、问题、建议及范围内前后各至多 300 个字符发送给所选模型。</p>
      </div>
      <p className="af-line"><Info size={14}/>先预览差异，采用后才会更改原文。</p>
    </>
    note = writeModel ? `将由 ${writeModel.name} 生成，预计 ${rewriteFlavorRequests(rewriteItems(report.scoped,targets))} 次请求，可能计费。` : "请在改稿模型菜单中选择或添加文本模型。"
    actions = <><button type="button" className="af-secondary" onClick={()=>go(batch ? "compare" : "results")}>返回</button>
      <button type="button" className="af-primary" disabled={!writeModel || !targets.length} onClick={()=>generate()}>生成改稿</button></>
  } else {
    body = <>
      {reviewing && (report.model ? <p>{report.name} · 检测模型 · {report.model}</p> : <Legend report={report}/>)}
      {reviewing && !!report.localIds?.size && <p>模型命中 {report.hits.length-report.localIds.size} 处 · 本机补充 {report.localIds.size} 处</p>}
      {reviewing && uncertain > 0 && <p>精读的 {report.reading?.groups} 组中有 {uncertain} 组依据不足。</p>}
      <h4>{comparing ? <span className="af-modes" role="group" aria-label="阅读模式">
        <button type="button" aria-pressed={original} onClick={()=>{setTarget(undefined);setOriginal(true)}}>看原文</button>
        <button type="button" aria-pressed={!original} onClick={()=>setOriginal(false)}>看改稿</button>
      </span> : <b>待复查段落　{issues.length}</b>}
        {selectable.length>0 && <button type="button" className="af-link" onClick={()=>{setTarget(undefined);setIds(allChecked ? [] : selectable.map(h=>h.id))}}>
          {allChecked ? "取消全选" : "全选"}
          <span aria-hidden className="af-all">{allChecked ? "✓" : ids.length ? "−" : ""}</span>
        </button>}
      </h4>
      {!issues.length && <p>{unavailable ? "本次没有可定位的标记。可换用其他模型复查。"
        : report.method==="llm" ? "0% 表示本次精读没有标记可疑表达。仅凭这一结果无法判断文字是否由 AI 生成。"
        : "本次检查没有发现需要复查的表达。结果仅供参考。"}</p>}
      {issues.slice(0,visibleCount).map(h=><Issue key={h.id} number={numbers.get(h.id)!} hit={h} report={report} selected={selected===h.id}
        checked={(comparing ? acceptedIds : checkedIds).has(h.id)} detail={()=>setDetail(h)}
        choose={()=>{
          setSelected(h.id)
          if (reviewing) focusMark(readingPane.current,numbers.get(h.id)!)
          else {setOriginal(false); setTarget({id:h.id})}
        }}
        toggle={()=>{setTarget(undefined);setIds(toggle(ids,h.id))}} version={comparing ? batch?.[h.id] : undefined}
        switchTo={at=>{if (batch) selectDrafts(accept,{...batch,[h.id]:{...batch[h.id],at}})}}
        refine={()=>{if(batch){const v=batch[h.id];setRefine(v.list[v.at])}}}/>)}
      {visibleCount<issues.length && <button type="button" className="af-secondary" onClick={()=>setVisibleCount(n=>n+60)}>加载更多</button>}
    </>
    if (comparing) {
      note = <>
        {missing.some(h=>batch?.[h.id].blocked) && <span>已拦截 {missing.filter(h=>batch?.[h.id].blocked).length} 处改稿，可在重试前查看原因。</span>}
        {missing.length>0 && <button type="button" className="af-link" onClick={()=>go("retry")}><RotateCcw size={13}/>仅重试未改项（{missing.length} 处）</button>}
        {kind==="foreshadow" ? "仅更新伏笔草稿，采用后仍需点击「保存」。" : "请核对事实、口吻和前后文。只采用已勾选且有变动的版本。"}
      </>
      actions = <><button type="button" className="af-secondary" onClick={()=>{setBatch(undefined);go("results")}}>放弃</button>
        {drafts.length>0 && <button type="button" className="af-secondary" onClick={()=>go("confirm")}>{chosen.length>1?"整批重试":"重试"}</button>}
        <button type="button" className="af-primary" disabled={!changes.length} onClick={()=>apply(false)}>采用改稿（{changes.length} 处）</button></>
    } else if (!issues.length) {
      actions = <button type="button" className="af-secondary flex-1" onClick={hide}>关闭</button>
    } else {
      note = "勾选需要改写的段落，下一步选择自己的文本模型。"
      actions = <><button type="button" className="af-secondary" onClick={hide}>关闭</button>
        <button type="button" className="af-primary" disabled={!chosen.length} onClick={()=>go("confirm")}><Feather size={15}/>去除 AI 味（{chosen.length} 处）</button></>
    }
  }
  const preview = resultVisible && !unavailable && <FlavorReading paneRef={readingPane} {...{fields,report,selected}}
    choose={id=>{setSelected(id);if (target?.id!==id) setTarget(undefined)}} detail={setDetail} changes={comparing ? original ? [] : previews : undefined}/>
  const panel = <aside className="af-panel" aria-label="AI 味面板">
    <header>
      <div className="af-line">
        <i><ScanText size={18}/></i>
        <b>{headline}</b>
        {page==="setup" && <small className="af-pending">{job==="检测中"?"检测中":"AI 率待测"}</small>}
        {resultVisible && <small title={report.model}>{methods[report.method]}</small>}
        {reviewing && !job && <button type="button" className="af-link ml-auto" onClick={()=>go("setup")}><RotateCcw size={13}/>重新检测</button>}
        {close}
      </div>
      {page==="setup" && <p>仅给出建议，原文保持不变。</p>}
      {reviewing && report && <RateHeader report={report}/>}
      {(comparing || page==="confirm" || retrying) && report && <p>{report.name} · {report.stats.total} 字{comparing && <>
        {" → "}{changes.reduce((n,c)=>n-count(c.quote)+count(c.text),report.stats.total)} 字
        {modelNames.size>0 && " · "+(modelNames.size===1 ? drafts[0].writer.name : "多个改稿模型")} · 原文未改动
      </>}</p>}
    </header>
    <div className="af-scroll" key={page}>{body}</div>
    <footer>
      {error && <p role="alert">{error}</p>}
      {note && <p>{note}</p>}
      <div className="af-actions">{actions}</div>
    </footer>
    {detail && report && <Detail hit={detail} report={report} close={()=>setDetail(undefined)}/>}
    {refine && batch && <Refine chapter={kind==="chapter"} item={refine} model={refine.writer.name}
      close={()=>setRefine(undefined)} submit={instruction=>generate(refine,instruction)}/>}
  </aside>
  return {button,open,applying,panel,preview:preview || null}
}
