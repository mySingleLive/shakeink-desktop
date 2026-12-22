import type {RefinementCtx} from 'zod'
import {importFactFields} from '../core/novel-import-semantics'
import {decodeImportContainer} from './novel-import-json-container'

export const IMPORT_ITEM_FACT_GUIDANCE='物品facts只用本次目录允许的键，外键只引用已知同类对象。reliability,attribution,temporalScope,appearance,acquisition,effects,aliases,tags。后三项用原生JSON数组，其余为字符串。effects≤20项，仅含name（字符串≤100字）、description（非空字符串≤2000字）。aliases≤10个非空字符串，每个≤50字，tags≤8个，每个≤20字。未知省略，保留有据内容'

const itemFields=new Set(importFactFields('item',2))
const record=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype

/** The panel tolerates legacy aliases/tags by clipping. New generations must
 * fit before that mapping, without discarding a word, element, or extra key. */
function completeArray(key:string,raw:unknown){
 let entries:unknown
 try{entries=typeof raw==='string'?decodeImportContainer(raw):raw}catch{return false}
 if(!Array.isArray(entries))return false
 if(key==='effects')return entries.length<=20&&entries.every(e=>record(e)&&Object.keys(e).length===2&&
  Object.hasOwn(e,'name')&&Object.hasOwn(e,'description')&&typeof e.name==='string'&&typeof e.description==='string')
 const [count,width]=key==='aliases'?[10,50]:[8,20]
 return entries.length<=count&&entries.every(v=>typeof v==='string'&&v.trim()&&[...v].length<=width)
}

/** Generation only, before the original strict wire and semantic checks.
 * Encoded fields retain their bytes. Neither IDs nor evidence are inferred. */
export function recoverItemReply(value:unknown,ctx:RefinementCtx,targetId:string,unitIds:ReadonlySet<string>):unknown{
 if(!record(value)||!Array.isArray(value.artifacts)||value.artifacts.length!==1)return value
 const item=value.artifacts[0]
 if(!record(item)||item.kind!=='item'||item.origin!=='inferred'||item.id!==targetId||!record(item.facts))return value
 if(Array.isArray(item.sourceUnitIds)&&item.sourceUnitIds.some(id=>!unitIds.has(id))){
  ctx.addIssue({code:'custom',path:['artifacts',0,'sourceUnitIds'],message:'来源单元必须全部属于本次输入。引用核验选项时无需填写sourceUnitIds'})
  return value
 }
 const reject=()=>{
  ctx.addIssue({code:'custom',path:['artifacts',0,'facts'],message:IMPORT_ITEM_FACT_GUIDANCE})
  return value
 }
 // Diagnose unsupported own keys before a string dictionary can drop them.
 if(Object.hasOwn(value,'__proto__')||Object.hasOwn(item,'__proto__'))return reject()
 const facts={...item.facts}
 for(const [key,raw] of Object.entries(facts)){
  if(!itemFields.has(key))return reject()
  if(key==='aliases'||key==='tags'||key==='effects'){
   if(raw==='')continue // Existing empty text fields already have a canonical decoder.
   if(!completeArray(key,raw))return reject()
   if(Array.isArray(raw))facts[key]=JSON.stringify(raw)
  }else if(typeof raw!=='string')return reject()
 }
 return {...value,artifacts:[{...item,facts}]}
}
