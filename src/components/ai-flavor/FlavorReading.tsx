"use client"

import { Fragment, type ReactNode, type KeyboardEvent, type Ref } from "react"
import { Crosshair, Info } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { count, level, rate, type Field, type Finding, type RewriteConflict, type Scoped } from "@/lib/ai-flavor/core"
import type { ChapterSource, ReadingSummary } from "@/lib/ai-flavor/llm-contract"

export const methods = { llm: "上下文精读", zhuque: "腾讯朱雀" }
export type Method = keyof typeof methods
export type Report = {
  method: Method
  scope: string
  name: string
  model?: string
  reading?: ReadingSummary
  chapterSource?: ChapterSource
  localIds?: ReadonlySet<string>
  scoped: Scoped[]
  findings: Finding[]
  hits: Finding[]
  stats: ReturnType<typeof rate>
}
export function RateHeader({ report }: { report: Report }) {
  const source = report.method === "llm" && report.scope === "all" && report.chapterSource
  return <>
    <StyleRate report={report}/>
    {source && <p>项目记录 · 本章曾采用 AI 写手候选稿 {source.adoptions} 次。{source.exact
      ? "本次正文与其中一稿一致。"
      : source.matchedChars && source.matchedChars >= 20 && source.matchedChars <= report.stats.total
        ? `与已采用稿相同的文字共 ${source.matchedChars} 字（连续至少 20 字，忽略空白）。这些文字可能来自早期底稿。相同文字与文风标记可重叠，分开统计。`
        : "仅反映采用历史，不计入文风覆盖率。"}</p>}
  </>
}

function StyleRate({ report }: { report: Report }) {
  if (report.method === "llm" && report.reading?.uncertain && report.hits.length === (report.localIds?.size ?? 0)) {
    return <p>AI 率暂不可用</p>
  }
  const { total, marked, percent } = report.stats
  const grade = level(percent)
  const title = (report.method === "zhuque" ? "朱雀标为 AI 特征和疑似 AI 的文字" : "文风标记覆盖的文字") +
    "占检测范围内非空白字符的比例，含标点。不能证明作者身份。不同检测方式的结果不宜直接比较。"
  return <div className="af-rate" data-level={grade}>
    <svg width="74" height="74" viewBox="0 0 74 74" aria-hidden>
      <circle cx="37" cy="37" r="32" fill="none" stroke="var(--border)" strokeWidth="5"/>
      <circle cx="37" cy="37" r="32" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"
        transform="rotate(-90 37 37)" pathLength={100} strokeDasharray={`${percent} 100`} opacity={percent ? 1 : 0}/>
    </svg>
    <strong>{report.method === "llm" && marked && !percent ? "<0.1" : percent}%</strong>
    <div>
      <div className="af-line" title={title}><b>AI 率</b><Info size={14} aria-label={title}/><em>{grade}</em></div>
      <p>{report.method === "llm" ? "文风标记覆盖率 ·" : report.name + " · 已标记"} {marked} / {total} 字</p>
    </div>
  </div>
}

export function Legend({ report }: {report: Report}) {
  const { total, marked } = report.stats
  const ai = report.hits.reduce((n,h) => h.label === 1 ? n + count(h.quote) : n,0)
  return <div className="af-legend">
    {report.method === "zhuque" && <span>AI 特征 {ai} 字</span>}
    <span>疑似 AI {marked-ai} 字</span><span>{report.method === "llm" ? "未标记" : "人工"} {total-marked} 字</span>
  </div>
}

export const confidence = (h: Finding) => h.confidence == null ? "未提供" : h.confidence + "%"
export function Detail({hit,report,close}: {hit: Finding; report: Report; close: () => void}) {
  const mixed = !!report.localIds?.size && hit.label !== 0
  const local = mixed && report.localIds?.has(hit.id)
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className="af-dialog sm:max-w-lg">
      <DialogTitle>{hit.title}</DialogTitle>
      <DialogDescription>{mixed ? local ? "本机补充" : "模型命中" : methods[report.method]}
        {!local && report.model && " · "+report.model} · {report.name}</DialogDescription>
      <b>文字原文</b>
      <blockquote data-human={hit.label === 0}>{hit.quote}</blockquote>
      {report.method === "zhuque" ?
        <p>朱雀置信度　<b>{confidence(hit)}</b>　分类置信度不等于生成概率。</p> :
        <p>AI 指数　<b>{hit.index == null ? "暂无可靠估值" : hit.index + "%（模型估计，未经校准）"}</b></p>}
      <div><b>说明</b><p>{hit.reason}</p></div>
      {hit.hint && <div><b>{report.method === "zhuque" ? "复核提示" : "修改建议"}</b><p>{hit.hint}</p></div>}
    </DialogContent>
  </Dialog>
}

// A temporary comparison may show an unchecked draft or an unsuccessful attempt.
// Neither is part of the changes passed to the editor.
export const blockedReason: Record<RewriteConflict,string> = {
  tokens:"改动了数字或限制条件", quote:"改动了正文引语", markup:"改动了链接、代码或排版",
}
export type DraftPreview = Finding & { text:string|null; previewOnly?:boolean; blocked?:RewriteConflict }
type ReadProps = {
  paneRef: Ref<HTMLDivElement>
  fields: Field[]
  report: Report
  selected: string
  choose: (id:string)=>void
  changes?: DraftPreview[]
  detail: (hit: Finding) => void
}

function reveal(pane: HTMLDivElement | null, selector: string, align: "start" | "end") {
  if (!pane) return
  const mark = pane.querySelector<HTMLElement>(selector)
  if (!mark) return
  mark.focus({ preventScroll: true })
  const frame = pane.getBoundingClientRect()
  const box = mark.getBoundingClientRect()
  // Center normal passages. For tall ones show the original first or keep the trailing badge visible.
  const gap = (frame.height - box.height) / 2
  pane.scrollBy({top: gap < 0 && align === "end" ? box.bottom - frame.bottom : box.top - frame.top - Math.max(0,gap)})
}

export function focusMark(pane: HTMLDivElement | null, number: number) {
  reveal(pane,`.af-mark[data-issue="${number}"]`,"end")
}

export function focusDraft(pane: HTMLDivElement | null, id: string) {
  reveal(pane,`.af-pair[data-draft="${CSS.escape(id)}"]`,"start")
}

function Mark({hit, number, active, detail, unmarked}: {
  hit: Finding; number?: number; active: boolean; detail: ReadProps["detail"]; unmarked?: boolean
}) {
  const human = hit.label === 0
  const chars = Array.from(hit.quote)
  const tail = chars.splice(-4).join("")
  return <span role="button" tabIndex={0} aria-haspopup="dialog" className="af-mark" data-kind={human ? "human" : "suspect"} data-active={active}
    data-issue={number} onKeyDown={activate} onClick={() => detail(hit)}>{chars.join("")}<span className="af-ending">{tail}
    <small>{unmarked ? "未标记" : human ? "人工" : hit.label === 1 ? "AI 特征" : "疑似 AI"}{number && <b>{number}</b>}</small></span></span>
}

function activate(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Enter" && event.key !== " ") return
  event.preventDefault()
  event.currentTarget.click()
}

function renderField(f: Field, scope: Scoped, props: ReadProps, numbers: Map<string,number>, items: (Finding | DraftPreview)[]) {
  const {report, selected, changes, detail} = props
  const nodes: ReactNode[] = []
  let cursor = scope.offset
  const end = scope.offset + scope.text.length
  const gap = (to: number) => {
    const s = f.text.slice(cursor,to)
    if (changes || report.method === "zhuque") { nodes.push(s); return }
    for (const match of s.matchAll(/[^\r\n]+|[\r\n]+/g)) {
      const quote = match[0]
      if (!quote.trim()) { nodes.push(quote); continue }
      const start = cursor + match.index!
      const human: Finding = { field: f.field, start, end:start+quote.length, quote, id:"human-"+start,
        label:0, title:"未标记", hint:"",
        reason:"本次精读没有标记这段文字。仅凭文风无法确定文字来源。" }
      nodes.push(<Mark key={human.id} hit={human} active={false} detail={detail} unmarked/>)
    }
  }
  for (const item of items) {
    gap(item.start)
    if ("text" in item) {
      nodes.push(<span key={item.id} className="af-pair" data-active={selected === item.id}
        data-draft={item.id} role="button" tabIndex={0} onKeyDown={activate} onClick={()=>props.choose(item.id)}>
        <span><small>原文 {numbers.get(item.id)}</small>{item.quote}</span>
        <span><small>改稿 {numbers.get(item.id)}{item.previewOnly && " · 未勾选"}</small>
          {item.blocked ? blockedReason[item.blocked]+"，已拦截" : item.text === null ? "未生成有效改稿" : item.text || "删除此处"}</span>
      </span>)
    } else {
      nodes.push(<Mark key={item.id} hit={item} number={numbers.get(item.id)} active={item.id === selected} detail={detail}/>)
    }
    cursor = item.end
  }
  gap(end)
  return <>{f.text.slice(0,scope.offset)}{nodes}{f.text.slice(end)}</>
}

export function FlavorReading(props: ReadProps) {
  const {fields,report,changes} = props
  const numbers = new Map(report.hits.map((h,i) => [h.id,i+1]))
  const scopes = new Map(report.scoped.map(s => [s.field,s]))
  const groups = new Map<string,(Finding | DraftPreview)[]>()
  for (const h of changes ?? report.findings) {
    if (!groups.has(h.field)) groups.set(h.field,[])
    groups.get(h.field)!.push(h)
  }
  return <section className="af-reading" aria-label={changes ? "改稿对照" : "原文标注"}>
    <div ref={props.paneRef}>
      {fields.map(f => {
        const scope = scopes.get(f.field)
        if (!scope) return null
        return <Fragment key={f.field}>
          {fields.length > 1 && <h3>{f.label}</h3>}
          <article>{renderField(f,scope,props,numbers,groups.get(f.field) ?? [])}</article>
        </Fragment>
      })}
    </div>
    <footer className="af-line"><span>{report.name}　{report.stats.total} 字</span><span className="af-line"><Crosshair size={13}/>{changes ? changes.length ? "上方原文，下方改稿" : "当前显示原文" : "点击标记查看检测详情"}</span></footer>
  </section>
}
