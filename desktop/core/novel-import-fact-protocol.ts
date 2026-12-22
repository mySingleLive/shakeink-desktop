import {z} from 'zod'
import {positions} from './novel-import-fact-edit'
import type {ImportAiRequest,ImportArtifact} from '../shared/novel-import'

export const REVIEW_FACT='[fact-review-v1]'

const nonblank=z.string().refine(v=>v.isWellFormed()&&!!v.trim())
const evidence=z.strictObject({unitId:nonblank,quote:nonblank})
const word=z.string().min(1).max(32).regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[ ·][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u)
const edit=z.strictObject({field:nonblank,before:word,after:z.union([word,z.literal('')])})
 .refine(v=>v.before!==v.after&&(v.field==='aliases')===(v.after===''))
const changes=z.array(edit).min(1).max(8).refine(rows=>new Set(rows.map(row=>row.field)).size===rows.length&&
 rows.every(row=>row.before===rows[0].before&&row.after===rows[0].after))

function citesChanges(rows:z.infer<typeof changes>,quotes:z.infer<typeof evidence>[]){
 return rows.every(({before,after})=>quotes.some(e=>e.quote.includes(after||before)))
}

/** No fallback from an empty or malformed decision to approval. */
export const factReviewSchema=z.strictObject({
 verdict:z.enum(['supported','correct','uncertain','confirmed','contradicted']),
 reason:nonblank.max(300),evidence:z.array(evidence).max(8),edits:changes.optional(),
}).superRefine((result,ctx)=>{
 if((result.verdict==='correct')!==Object.hasOwn(result,'edits')||result.verdict==='correct'&&!result.edits?.length)
  ctx.addIssue({code:'custom',message:'只有确证错误才须提供局部修订'})
 if(!result.evidence.length&&result.verdict!=='uncertain')
  ctx.addIssue({code:'custom',message:'缺少事实核查依据'})
 if(result.edits&&!citesChanges(result.edits,result.evidence))
  ctx.addIssue({code:'custom',message:'修订词或被移除的别名必须逐字出现在核查引文中'})
})
export type FactReview=z.infer<typeof factReviewSchema>

type Request=Pick<ImportAiRequest,'phase'|'executionLane'|'semanticVersion'|'intent'|'instruction'|'artifacts'|'units'|'reviewProjection'>
const query=z.strictObject({
 field:nonblank,check:z.boolean(),readOnly:z.literal(true).optional(),reason:z.string().optional(),suggestion:z.string().optional(),
 evidence:z.array(evidence).min(1),changes:changes.optional(),
}).refine(q=>q.check===!!q.changes&&!(q.readOnly&&q.check))
const visible=(a:ImportArtifact,field:string)=>field==='text'?a.text:Object.hasOwn(a.facts,field)?a.facts[field]:undefined

/** Only a dedicated, single-record request can receive a fact verdict. */
export function factReviewQuery(request:Request){
 if(!request.instruction?.startsWith(REVIEW_FACT))return
 const a=request.artifacts[0],line=request.instruction.split('\n',1)[0]
 if(request.semanticVersion!==1||request.phase!=='review'||request.executionLane!=='wizard-review-v1'||
  request.intent!==undefined||request.artifacts.length!==1||a.kind==='world'||a.origin!=='inferred'||
  !request.units.length||!request.instruction.includes('\n'))throw Error('事实复核阶段或目标无效')
 const p=request.reviewProjection?.[0]
 if(request.reviewProjection&&(!p||request.reviewProjection.length!==1||p.artifactId!==a.id||
   p.textRange?.start!==0||p.textRange.end!==p.fullTextLength||p.fullTextLength!==a.text.length||
   p.fullFactKeys.length!==Object.keys(a.facts).length||p.fullFactKeys.some(k=>!Object.hasOwn(a.facts,k))))throw Error('事实复核必须提供完整资料')
 let q:z.infer<typeof query>
 try{q=query.parse(JSON.parse(line.slice(REVIEW_FACT.length)))}catch{throw Error('事实复核范围无效')}
 if(!visible(a,q.field)?.trim()||q.changes&&!q.changes.some(c=>c.field===q.field))throw Error('事实复核字段无效')
 return q
}

function matches(a:ImportArtifact,{field,before}:z.infer<typeof edit>){
 const value=visible(a,field)
 if(!value)return false
 if(field==='aliases'){
  try{
   const list:unknown=JSON.parse(value)
   return a.kind==='character'&&Array.isArray(list)&&list.filter(item=>item===before).length===1
  }catch{return false}
 }
 return positions(value,before).length===1
}

export function factReviewResponse(request:Request){
 const q=factReviewQuery(request)
 if(!q)return
 const units=new Map(request.units.map(u=>[u.id,u.text]))
 const located=(e:z.infer<typeof evidence>)=>units.get(e.unitId)?.includes(e.quote)
 if(units.size!==request.units.length||!q.evidence.every(located))throw Error('事实复核引文与原文不符')
 const allowed=q.readOnly?['supported','contradicted']:q.check?['confirmed']:['supported','correct']
 return z.strictObject({factReview:factReviewSchema}).superRefine(({factReview:r},ctx)=>{
  if(r.verdict!=='uncertain'&&!allowed.includes(r.verdict))
   ctx.addIssue({code:'custom',message:'事实复核结论不适用当前阶段'})
  if(!r.evidence.every(located))ctx.addIssue({code:'custom',message:'事实复核引文必须逐字定位到声明的单元'})
  if(r.verdict==='confirmed'&&q.changes&&!citesChanges(q.changes,r.evidence))
   ctx.addIssue({code:'custom',message:'须以原文引文确认修订词或被移除的别名'})
  if(r.edits&&(!r.edits.some(e=>e.field===q.field)||!r.edits.every(e=>matches(request.artifacts[0],e))))
   ctx.addIssue({code:'custom',message:'修订须包含争议字段，原词必须在每个字段内唯一'})
 })
}
