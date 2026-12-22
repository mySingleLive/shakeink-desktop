/** Only for JSON embedded inside model strings that we need to re-encode.
 * A parsed object cannot tell us if a second spelling overwrote a key.
 * After syntax validation, each colon outside a string must have survived
 * as one own property (also detects escaped and nested duplicate keys). */
export function decodeImportContainer(raw:string):unknown{
 let keys=0
 const decoded:unknown=JSON.parse(raw,(_k,v)=>{
  if(v&&typeof v==='object'&&!Array.isArray(v))keys+=Object.keys(v).length
  if(typeof v==='number'&&!Number.isFinite(v))throw Error('数值越界')
  return v
 })
 let quoted=false
 for(let i=0;i<raw.length;i++){
  if(quoted&&raw[i]==='\\'){i++;continue}
  if(raw[i]==='"')quoted=!quoted
  else if(!quoted&&raw[i]===':')keys--
 }
 if(keys)throw Error('嵌套字段重复')
 return decoded
}

// Some world responses close the outer object twice. Accept only a whole
// unique-key document with surplus close tokens. No opening token, string,
// inner field or array element can be inserted or discarded here.
export function completeWorldEnvelope(raw:string):string{
 return completeEnvelope(raw,false)
}

export function completeEnvelope(raw:string,direct:boolean):string{
 if(!/^[ \n\r\t]*\{/u.test(raw))return raw
 let end=raw.length
 for(let count=0;count<3;count++){
  while(end&&/[ \n\r\t]/u.test(raw[end-1]))end--
  if(!end||!/[\]}]/u.test(raw[end-1]))return raw
  end--
  while(end&&/[ \n\r\t]/u.test(raw[end-1]))end--
  if(raw[end-1]!=='}')continue
  const candidate=raw.slice(0,end)
  try{
   const value=decodeImportContainer(candidate) as {artifacts:unknown[]}
   if(direct&&Object.hasOwn(value,'evidence')&&(Object.hasOwn(value,'text')||Object.hasOwn(value,'notes')))return candidate
   if(Object.keys(value).length===1&&Array.isArray(value.artifacts)&&value.artifacts.length===1)return candidate
  }catch{/* The inner object may still be missing its outer array. */}
 }
 return raw
}

// Preserve literal newlines from a model only inside Markdown lines. A
// placeholder lets the decoder tell us exactly which field contained them.
// The normal selected-artifact validator still checks every label and quote.
function singleLinesObject(raw:string,allowText:boolean){
 const breaks:string[]=[]
 let quoted=false
 const safe=raw.replace(/\\[\s\S]|"|[\r\n\t]/gu,token=>{
  if(token==='"')quoted=!quoted
  else if(quoted&&token.length===1){breaks.push(token);return '\\u0000'}
  return token
 })
 const root=decodeImportContainer(safe) as Record<string,unknown>
 if(!root||typeof root!=='object'||Array.isArray(root))throw Error('逐行设定结构无效')
 const wrapped=Object.hasOwn(root,'artifacts')
 if(wrapped&&(Object.keys(root).length!==1||!Array.isArray(root.artifacts)||root.artifacts.length!==1))throw Error('逐行设定数量无效')
 const row=(wrapped?(root.artifacts as unknown[])[0]:root) as Record<string,unknown>
 if(!row||typeof row!=='object'||Array.isArray(row))throw Error('设定字段无效')
 const prose=allowText&&typeof row.text==='string'
 const field=prose?'text':'lines'
 if(!wrapped&&(!prose&&!Array.isArray(row.lines)||Object.keys(row).some(k=>![field,'facts','evidence'].includes(k))))throw Error('设定字段无效')
 if(prose){
  const facts=typeof row.facts==='string'?decodeImportContainer(row.facts):row.facts
  if(Object.hasOwn(row,'lines')||!(row.text as string).trim())throw Error('社会设定正文无效')
  if(facts&&typeof facts==='object'&&'content' in facts){
   const value=typeof facts.content==='string'?decodeImportContainer(facts.content):facts.content
   // Full legacy artifacts carry a separate summary in text. They still
   // go through the original identity, content and ownership validators.
   const legacy=row.kind==='world'&&typeof row.id==='string'&&typeof row.name==='string'&&
    row.origin==='inferred'&&'entityType'in facts&&facts.entityType==='SETTING'&&'settingType'in facts&&facts.settingType==='SOCIETY'&&
    'worldId'in facts&&typeof facts.worldId==='string'&&!!facts.worldId.trim()
   if(!wrapped||!value||typeof value!=='object'||!('text' in value)||!legacy&&value.text!==row.text)throw Error('社会设定正文重复或不一致')
  }
 }
 if(breaks.length){
  if(/\\u0000/u.test(raw))throw Error('设定换行无法定位')
  let offset=0
  const restore=(v:string)=>v.replace(/\u0000/gu,()=>breaks[offset++])
  if(prose)row.text=restore(row.text as string)
  else if(Array.isArray(row.lines))row.lines=row.lines.map(v=>typeof v==='string'?restore(v):v)
  if(offset!==breaks.length)throw Error('逐行设定正文以外的换行')
 }
 return JSON.stringify({artifacts:[row]})
}

export function worldLinesEnvelope(raw:string,allowText=false){
 // Never extract the first object out of a longer response. Only redundant
 // trailing closers after an already complete object can be removed.
 let text=raw
 for(let i=0;i<=3;i++){
  try{return singleLinesObject(text,allowText)}catch{
   const tail=/[}\]][ \t\r\n]*$/u.exec(text)
   if(!tail)break
   text=text.slice(0,tail.index)
  }
 }
 throw Error('逐行设定响应不完整')
}
