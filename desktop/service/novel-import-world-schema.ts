import type {JSONSchema7 as Schema} from '@ai-sdk/provider'
import {isOriginRootEndpoint} from '../../src/lib/ai/local-runtime'
import {ERA_MAX_YEAR} from '../../src/lib/planning/era-calendar'
import {indexedWorldEvents} from '../core/novel-import-world-spans'
import {IMPORT_RELIABILITIES} from '../core/novel-import-semantics'
import {IMPORT_JSON_WRAPPER_RESERVE_BYTES,serializeImportAiPayload} from '../core/novel-import-ai-payload'
import {IMPORT_FIXED_PROMPT_RESERVE_BYTES} from '../core/novel-import-budget-policy'
import {supportsNativeSceneJsonModel} from '../core/novel-import-scene-roster-native'
import {WORLDLINE_CATEGORY_VALUES} from '../core/novel-import-worldline-facts'
import type {ImportAiRequest} from '../shared/novel-import'
import type {LocalRuntime} from './models'

const object=(properties:Record<string,Schema>,required=Object.keys(properties)):Schema=>
 ({type:'object',properties,required,additionalProperties:false})
const nullable=(item:Schema):Schema=>({anyOf:[item,{type:'null'}]})
const list=(items:Schema,minItems:number,maxItems:number):Schema=>({type:'array',items,minItems,maxItems})
// Ollama uses prefixItems for positional arrays. The SDK's JSONSchema7 type
// predates that keyword, but the transport forwards this schema unchanged.
const tuple=(...prefixItems:Schema[]):Schema=>({type:'array',prefixItems,minItems:prefixItems.length,maxItems:prefixItems.length} as Schema)
const choice=(...values:string[]):Schema=>({type:'string',enum:values})
const integer=(maximum:number):Schema=>({type:'integer',minimum:1,maximum})

/** Shape guidance only. The model chooses the permutation, dates, grades and
 * members. Coverage, conflicts and calendar validity are checked after decoding. */
function catalogueShape(intent:'timeline'|'grouping',size:number):Schema{
 const text:Schema={type:'string'},id=choice(...Array.from({length:size},(_,i)=>'e'+(i+1)))
 if(intent==='timeline'){
  const num:Schema={type:'number'},year=integer(ERA_MAX_YEAR)
  const era=object({name:text,aliases:list(text,0,5),years:nullable(num),startAgo:nullable(num)},['name'])
  const present=object({era:text,year:nullable(num)},['era'])
  const calendar=nullable(object({eras:list(era,0,20),present:nullable(present)},['eras']))
  const date=object({era:text,year,month:integer(12),day:integer(31)},[])
  const past=object({ago:{type:'number',exclusiveMinimum:0,maximum:ERA_MAX_YEAR}})
  const phase=choice('主线','前史')
  const event={anyOf:[tuple(id,phase),tuple(id,phase,date),tuple(id,choice('前史'),past)]}
  return object({calendar,timeline:list(event,size,size)})
 }
 const grade=choice(...WORLDLINE_CATEGORY_VALUES),importance:Schema={type:'integer',enum:[1,2,3]}
 const group=object({name:text,summary:text,category:grade,importance,members:list(id,2,Math.max(2,size))})
 return object({groups:list(group,0,Math.floor(size/2)),grades:list(tuple(id,grade,importance),size,size)})
}

export const worldCatalogueLocalEndpoint=(model:Pick<ImportAiRequest['models']['text'],'provider'|'protocol'|'endpoint'>)=>
 model.provider==='custom'&&model.protocol==='openai'&&isOriginRootEndpoint(model.endpoint)

/** DeepSeek injects the schema into the system message. Native Ollama sends
 * it in format instead. Reserve the existing output allowance in both cases. */
export function worldCatalogueSchema(request:ImportAiRequest,size:number,runtime:LocalRuntime|undefined,prompt:string,payload:string):Schema|undefined{
 const model=request.models.text,budget=request.executionBudget
 if(!size||!budget||(request.intent!=='timeline'&&request.intent!=='grouping'))return
 const native=runtime?.native&&runtime.kind==='ollama'&&worldCatalogueLocalEndpoint(model)
 if(!native&&!supportsNativeSceneJsonModel(model))return
 const capacity=native?runtime.contextWindow:model.contextWindow
 if(!Number.isSafeInteger(capacity)||capacity<=0)return
 const schema=catalogueShape(request.intent,size)
 const overhead=(native?0:Buffer.byteLength(JSON.stringify(schema)))+128
 const bytes=Buffer.byteLength(prompt)+overhead
 // Native chat defaults to one quarter of the window, capped at 8192.
 const reserve=native?Math.max(6000,Math.min(8192,Math.floor(capacity/4))):6000
 if(bytes+reserve>capacity||bytes-Buffer.byteLength(payload)+IMPORT_JSON_WRAPPER_RESERVE_BYTES>IMPORT_FIXED_PROMPT_RESERVE_BYTES||
    payload.length+overhead>budget.characters*3)return
 return schema
}

/** Only the app-generated reference keys enter the system schema. Keep user
 * names and quotations in the untrusted source block. All checks run again
 * against the submitted request, including when the provider ignores JSON mode. */
export function worldEventSchema(request:ImportAiRequest,prompt:string,reserve:number,wire?:{packet:string;payload:string}):Schema|undefined{
 const model=request.models.text,budget=request.executionBudget
 if(!model||!budget||!supportsNativeSceneJsonModel(model)||!indexedWorldEvents(request))return
 const payload=wire?.payload??serializeImportAiPayload(request)
 const {actors,chapterEvidence}=JSON.parse(payload) as {actors:[string,string][];chapterEvidence:[number,number[]][]}
 if(!chapterEvidence.length)return
 const sections=chapterEvidence.map(([,refs]):Schema=>({type:'array',minItems:1,items:{type:'integer',enum:refs}}))
 const text:Schema={type:'string',minLength:1}
 const people:Schema=actors.length?{type:'array',items:choice(...actors.map(([key])=>key))}:{type:'array',items:text,maxItems:0}
 const event=object({name:text,text,people,reliability:choice(...IMPORT_RELIABILITIES),attribution:text,temporalScope:text,time:text,
  category:choice(...WORLDLINE_CATEGORY_VALUES),importance:integer(3),
  evidence:sections.length===1?sections[0]:{anyOf:sections}},['name','text','people','reliability','evidence'])
 if(wire){
  event.properties!.chapterIndex={type:'integer',enum:chapterEvidence.map(([chapter])=>chapter)}
  event.required!.push('chapterIndex')
 }
 const schema=object({events:{type:'array',items:event},notFound:{type:'boolean'}},['events'])
 if(wire){
  schema.properties!.packet=choice(wire.packet)
  schema.required!.push('packet')
 }
 const overhead=Buffer.byteLength(JSON.stringify(schema))+128
 const total=Buffer.byteLength(prompt)+overhead+IMPORT_JSON_WRAPPER_RESERVE_BYTES
 if(total+reserve>model.contextWindow||total-Buffer.byteLength(payload)>IMPORT_FIXED_PROMPT_RESERVE_BYTES||
    payload.length+overhead>budget.characters*3)return
 return schema
}
