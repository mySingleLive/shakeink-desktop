// Acceptance only. This module is loaded by the isolated test, never by the shipped app.
const {appendFileSync}=require('node:fs')
const {join,resolve,basename,dirname}=require('node:path')
const threads=require('node:worker_threads')
const {AsyncLocalStorage}=require('node:async_hooks')
const number=v=>Number.isSafeInteger(v)&&v>=0?v:null
function counts(u){
 const input=number(u?.prompt_tokens??u?.input_tokens),output=number(u?.completion_tokens??u?.output_tokens)
 if(input===null||output===null)return null
 const hit=number(u.prompt_cache_hit_tokens)??number(u.prompt_tokens_details?.cached_tokens??u.input_tokens_details?.cached_tokens)
 const miss=number(u.prompt_cache_miss_tokens)??(hit===null?null:input-hit)
 if(hit>input||miss>input||hit!==null&&miss!==null&&hit+miss!==input)return null
 return {input,output,hit:hit??(miss===null?null:input-miss),miss}
}
function usage(frame){return counts(frame.usage??frame.response?.usage)}
function reason(e){
 const s=String(e?.message??e??'')
 const http=/HTTP[ （(]+([45]\d\d)/i.exec(s)
 if(http)return 'HTTP'+http[1]
 for(const [key,match] of Object.entries({auth:/配置|密钥|鉴权|授权/,quota:/配额|余额/,limit:/频率|限流/,budget:/预算|容量|超出上下文/,timeout:/超时|timeout/i,connection:/网络|连接|fetch failed/i,cancel:/取消|暂停|abort/i,evidence:/证据|引文/,reference:/引用|归属|关联/,format:/结构|JSON|字段|格式|不完整/i,identity:/身份|别名|重复/,empty:/空|未返回/}))if(match.test(s))return key
 return 'other'
}
// Diagnostics are enabled only for the opt-in role sample, never for a book run.
// No arbitrary field names or provider values may leave this function.
// Only the opted-in private replay uses this classifier. Never return a provider key or value.
function itemShape(text,req){
 try{
  if(!text)return ['absent']
  const data=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1)),a=data.artifacts?.[0],f=a?.facts,opts=req.entityTarget.evidenceOptions??[]
  if(!a||!f||typeof f!=='object'||Array.isArray(f))return ['missing']
  const allow=new Set(['appearance','acquisition','effects','aliases','tags','reliability','attribution','temporalScope','characterId','itemId','sceneId'])
  const tags=new Set(),add=v=>tags.add(v)
  if(Object.keys(data).some(k=>k!=='artifacts'))add('root')
  if(Object.keys(a).some(k=>!['id','kind','origin','name','text','sourceUnitIds','evidence','facts'].includes(k)))add('artifact')
  if(a.id!==req.entityTarget.id||a.kind!=='item'||a.origin!=='inferred'||req.entities.find(e=>e.id===a.id)?.name!==a.name)add('target')
  for(const [key,v] of Object.entries(f)){
   if(!allow.has(key)){add('extra-key');continue}
   if(['characterId','itemId','sceneId'].includes(key)){
    const expected=key.slice(0,-2)
    add(expected+(v===a.id?'-target':req.entities.some(e=>e.id===v&&e.kind===expected)?'-known':'-invalid'))
   }
   if(!['aliases','effects','tags'].includes(key)){if(typeof v!=='string')add('scalar');continue}
   let list;try{list=typeof v==='string'?JSON.parse(v):v}catch{add('nested');continue}
   if(!Array.isArray(list)){add('container');continue}
   if(list.length>({aliases:10,tags:8,effects:20})[key])add('count')
   for(const row of list){
    if(key==='effects'){
     if(typeof row?.name!=='string')add('name')
     if(typeof row?.description!=='string'||!row.description.trim())add('description')
     if(row&&Object.keys(row).length>2)add('effect-extra')
    }else if(typeof row!=='string'||!row.trim()||[...row].length>(key==='tags'?20:50))add('tag-or-alias')
   }
  }
  if(f.reliability&&!['客观事实','角色有限事实','人物推测','可能不可靠'].includes(f.reliability))add('reliability')
  if(f.reliability&&f.reliability!=='客观事实'&&!f.attribution)add('attribution')
  if(!a.evidence?.length)add('missing-anchor')
  for(const e of a.evidence??[]){
   if(e.optionIndex!==undefined){
    if(!Number.isSafeInteger(e.optionIndex)||!Object.hasOwn(opts,e.optionIndex)||Object.keys(e).length!==1)add('option')
   }else if(!e.quote||!req.units.some(u=>u.id===e.unitId&&u.text.includes(e.quote)))add('direct')
  }
  if(a.sourceUnitIds?.some(id=>!req.units.some(u=>u.id===id)))add('source')
  return [...tags]
 }catch{return ['parse']}
}
// Only fixed protocol keys and shape counts. Do not log unknown model keys.
function protagonistShape(text,req){
 const tags=[]
 const keys=new Set(('artifacts artifact origin notes label evidence optionIndex unitId quote text facts roleType aliases age gender occupation personality appearance clothing catchphrase growthArc relationships reliability attribution temporalScope characterId sceneId itemId height weight build faceShape tastes habits dialogueStyle sampleDialogue personalityTags motivations desires fears beliefs bigFive abilities backstory arcStages name id kind description chapterIndex tags changes markers isDebut items importance target dimension before after character profile bio role stages index sourceUnitIds mindset psychology skills other title status data type value result').split(' '))
 const describe=(obj,key)=>{
  if(!obj||typeof obj!=='object')return typeof obj
  return Object.keys(obj).slice(0,55).map(k=>{
   const value=obj[k]
   return (keys.has(k)?k:'?')+(value===null?'=null':Array.isArray(value)?'['+value.length+']':typeof value==='string'?'':typeof value==='object'?'{}':'='+typeof value)
  }).join(',')
 }
 try{
  const out=JSON.parse(text)
  const a=out?.artifacts?.[0]??out,f=a?.facts
  tags.push('root:'+describe(out),'item:'+describe(a),'facts:'+describe(f))
  if(Array.isArray(a?.notes)){
   // Count literal array keys on the wire. Parsed objects keep only the last.
   tags.push('noteArrays:'+Array.from(text.matchAll(/"notes"\s*:\s*\[/gu)).length)
   const sizes=new Map(['text','personality','desires','fears','growthArc'].map(k=>[k,{n:0,size:0}]))
   let invalid=false
   const labels=new Map([['人物','text'],['心理','personality'],['动机','desires'],['恐惧','fears'],['转折','growthArc']])
   for(const entry of a.notes){
    const split=typeof entry==='string'?entry.search(/[:：]/u):-1
    const key=split>0?entry.slice(0,split).trim():''
    const row=split>0?{label:labels.get(key)??key,text:entry.slice(split+1)}:entry
    const stats=sizes.get(row?.label)
    if(!stats||typeof row.text!=='string'||!row.text.trim()||Object.keys(row).length!==2){invalid=true;continue}
    stats.n++;stats.size+=row.text.length
   }
   for(const [label,{n,size}] of sizes)tags.push('note:'+label+':'+n+':'+size)
   if(invalid)tags.push('invalid-note')
  }
  if(a?.evidence?.length)tags.push('quote:'+describe(a.evidence[0]))
  for(const key of ['arcStages','relationships','motivations'])if(f?.[key]?.length)tags.push(key+':'+describe(f[key][0]))
  if(f?.personality)tags.push('description:'+String(f.personality).length)
  if(f?.character)tags.push('wrap:'+describe(f.character))
  if(req&&f)tags.push(...characterShape(JSON.stringify({artifacts:[a]}),req).filter(tag=>!['target','role','stage-id'].includes(tag)))
 }catch(e){
  const position=Number(e.message.match(/position (\d+)/)?.[1])
  tags.push('syntax',String(text.length),String(position),String(/unexpected end/i.test(e.message)))
 }
 return tags
}

function characterShape(text,request){
 try{
  const decode=v=>typeof v==='string'?JSON.parse(v):v
  if(!text)return ['no-text-frame']
  const a=JSON.parse(text.trim().replace(/^(?:\x60{3}|~{3})(?:json)?\s*([\s\S]*?)\s*(?:\x60{3}|~{3})$/iu,'$1'))?.artifacts
  if(a?.length!==1)return ['count']
  const f=decode(a[0]?.facts),tags=[]
  if(!f||typeof f!=='object'||Array.isArray(f))return ['facts']
  const keys=new Set('roleType aliases age gender occupation personality appearance clothing catchphrase growthArc relationships reliability attribution temporalScope characterId sceneId itemId height weight build faceShape tastes habits dialogueStyle sampleDialogue personalityTags motivations desires fears beliefs bigFive abilities backstory arcStages'.split(' '))
  if(Object.keys(f).some(k=>!keys.has(k)))tags.push('other-field')
  if(request){
   const target=request.entityTarget
   if(a[0].origin!=='inferred'||a[0].kind!=='character'||a[0].id!==target.id||a[0].name!==request.entities.find(e=>e.id===target.id)?.name)tags.push('target')
   if(f.roleType!==target.roleType)tags.push('role')
   if(Object.keys(a[0]).some(k=>!['id','name','kind','origin','text','facts','evidence','sourceUnitIds'].includes(k)))tags.push('artifact-key')
   if(!a[0].evidence?.length)tags.push('empty-anchor')
   else if(a[0].evidence.some(e=>Object.hasOwn(e,'optionIndex')?(!Number.isInteger(e.optionIndex)||!target.evidenceOptions?.[e.optionIndex]||Object.keys(e).length!==1):(!e.quote||!request.units.some(u=>u.id===e.unitId&&u.text.includes(e.quote)))))tags.push('anchor')
   if(['characterId','sceneId','itemId'].some(k=>Object.hasOwn(f,k)&&!request.entities.some(e=>e.id===f[k]&&e.kind===k.slice(0,-2))))tags.push('reference')
   const rel=decode(f.relationships)
   if(Array.isArray(rel)&&rel.some(r=>r?.characterId&&!request.entities.some(e=>e.kind==='character'&&e.id===r.characterId)))tags.push('peer')
  }
  if(typeof f.age==='number')tags.push('age-number')
  if(Object.entries(f).some(([k,v])=>!['aliases','relationships','personalityTags','motivations','beliefs','bigFive','arcStages'].includes(k)&&typeof v==='object'))tags.push('text-container')
  const b=decode(f.bigFive)
  if(!b)tags.push('no-five')
  else{
   if(Object.hasOwn(b,'extroversion'))tags.push('extroversion')
   const five='openness conscientiousness extraversion agreeableness neuroticism'.split(' ')
   if(five.some(k=>!Object.hasOwn(b,k)))tags.push('partial-five')
   if(Object.keys(b).some(k=>!five.includes(k)&&k!=='extroversion'))tags.push('other-five')
   if(Object.values(b).some(v=>typeof v==='string'))tags.push('text-five')
   if(Object.values(b).some(v=>!Number.isInteger(v)))tags.push('non-integer-five')
  }
  const points=decode(f.arcStages)
  if(Array.isArray(points)){
   if(points.some(p=>!p?.id||typeof p.id!=='string'))tags.push('stage-id')
   if(points.some(p=>!p?.name))tags.push('stage-name')
   if(points.some(p=>Object.keys(p).some(k=>!['id','name','chapterIndex','description','tags','markers','changes','isDebut'].includes(k))))tags.push('stage-field')
  }
  return tags
 }catch{return ['syntax']}
}
// An opt-in replay may diagnose the remaining level system. No values leave the worker.
function levelShape(text,request){
 try{
  const tags=new Set()
  const output=JSON.parse(text.trim().replace(/^(?:\x60{3}|~{3})(?:json)?\s*([\s\S]*?)\s*(?:\x60{3}|~{3})$/iu,'$1'))
  if(output?.artifacts?.length!==1)return ['count']
  const a=output.artifacts[0],target=request.entities.find(x=>x.id===request.entityTarget.id)
  const f=typeof a.facts==='string'?JSON.parse(a.facts):a.facts
  const v=typeof f.content==='string'?JSON.parse(f.content):f.content
  tags.add(v.form==='SINGLE'?'single':v.form==='MULTI_PATHWAY'?'multi':'form')
  if(!['GENERAL','CHARACTER','ITEM'].includes(v.scope))tags.add('scope')
  if(a.id!==target.id||a.name!==target.name||f.worldId!==target.worldId||f.settingType!=='LEVEL_SYSTEM'||f.entityType!=='SETTING')tags.add('target')
  const extra=(o,keys)=>Object.keys(o).some(k=>!keys.split(' ').includes(k))
  if(extra(a,'id name text kind origin facts evidence sourceUnitIds'))tags.add('artifact-key')
  if(extra(f,'worldId settingType entityType content reliability attribution temporalScope'))tags.add('fact-key')
  if(extra(v,'scope form description rules levels pathways'))tags.add('content-key')
  if(v.form==='SINGLE'&&v.pathways?.length||v.form==='MULTI_PATHWAY'&&v.levels?.length)tags.add('form-mismatch')
  const walk=(xs,depth)=>{
   if(!Array.isArray(xs)||depth>32){tags.add('node-list');return}
   for(const n of xs){
    if(!n||typeof n!=='object'){tags.add('node-type');continue}
    if(extra(n,'name condition description aliases tags children abilities'))tags.add('node-key')
    for(const k of ['name','condition','description'])if(typeof n[k]!=='string'&&(k==='name'||k in n))tags.add('node-text')
    for(const k of ['tags','aliases'])if(k in n&&(!Array.isArray(n[k])||n[k].some(x=>typeof x!=='string')))tags.add('node-strings')
    if('abilities'in n&&(!Array.isArray(n.abilities)||n.abilities.some(x=>!x||typeof x.name!=='string'||typeof x.description!=='string')))tags.add('ability')
    if('children'in n)walk(n.children,depth+1)
   }
  }
  if('levels'in v)walk(v.levels,0)
  for(const path of v.pathways??[]){
   if(extra(path,'name aliases tags description levels'))tags.add('path-key')
   walk(path.levels??[],0)
  }
  if(!a.evidence?.length)tags.add('no-evidence')
  for(const e of a.evidence??[]){
   const u=request.units.find(x=>x.id===e.unitId)
   if(!u)tags.add('unit')
   else if(!u.text.includes(e.quote))tags.add('quote')
   if(!a.sourceUnitIds?.includes(e.unitId))tags.add('source-list')
  }
  return [...tags]
 }catch{return ['syntax']}
}
// Diagnostic replay only. Do not serialize provider keys, text or exceptions.
function settingShape(text,request){
 try{
  const root=JSON.parse(text.trim().replace(/^(?:\x60{3}|~{3})(?:json)?\s*([\s\S]*?)\s*(?:\x60{3}|~{3})$/iu,'$1'))
  const target=request.entities.find(e=>e.id===request.entityTarget.id),container=target.entityType==='WORLD'
  const pairs=target.settingType==='CONCEPT'&&Array.isArray(root?.concepts)
  const prose=target.settingType==='SOCIETY'&&typeof root?.text==='string'
  const single=pairs||prose||['MAP','SOCIETY'].includes(target.settingType)&&Array.isArray(root?.lines)
  if(single&&'artifacts'in root)return ['duplicate']
  const rows=single?[root]:root?.artifacts
  if(rows?.length!==1)return ['count']
  const a=rows[0],f=typeof a.facts==='string'?JSON.parse(a.facts):a.facts===undefined?{}:a.facts
  if(!f||typeof f!=='object'||Array.isArray(f))return ['facts']
  const tags=new Set()
  if(single)tags.add(pairs?'single-pairs':target.settingType==='MAP'?'single-map':'single-society')
  if('id'in a&&a.id!==target.id||'name'in a&&a.name!==target.name)tags.add('identity')
  if('entityType'in f&&f.entityType!==(container?'WORLD':'SETTING')||'worldId'in f&&f.worldId!==target.worldId||'settingType'in f&&f.settingType!==target.settingType)tags.add('ownership')
  if(container)for(const k of ['content','worldId','settingType','aliases','evidence','sourceUnitIds','text','temporalScope','attribution'])if(k in f)tags.add(k)
  if(Object.keys(f).some(k=>!['entityType','worldId','settingType','content','parentId','reliability','attribution','temporalScope'].includes(k)))tags.add('extra-facts')
  if(Object.entries(f).some(([k,v])=>k!=='content'&&typeof v!=='string'))tags.add('scalar')
  if('parentId' in f)tags.add('parent')
  if('reliability' in f){
   tags.add('reliability')
   if(!['客观事实','角色有限事实','人物推测','可能不可靠'].includes(f.reliability))tags.add('category')
   if(f.reliability!=='客观事实'&&!f.attribution)tags.add('attribution')
  }
  if(!container&&Object.hasOwn(a,'lines')){
   tags.add('lines')
   if(!Array.isArray(a.lines)||a.lines.some(x=>typeof x!=='string'))tags.add('invalid-lines')
   else if(a.lines.some(x=>/[\r\n]/u.test(x)))tags.add('embedded-break')
   if('text'in a||'content'in f)tags.add('duplicate')
  }else if(prose){
   tags.add('society-text')
   if('content'in f)tags.add('duplicate')
  }else if(!container&&target.settingType==='CONCEPT'&&request.instruction?.endsWith('\n[world-concept-retry-v1]')&&typeof a.explanation==='string'){
   tags.add('single-concept')
  }else if(!container){
   const direct=target.settingType==='CONCEPT'&&Object.hasOwn(a,'concepts')
   tags.add(direct?'direct-list':typeof f.content==='string'?'encoded':f.content?'object':'missing')
   if(direct&&Object.hasOwn(f,'content'))tags.add('duplicate')
   let value=direct?{concepts:a.concepts}:f.content
   if(typeof value==='string')try{value=JSON.parse(value)}catch{tags.add('invalid-container')}
   if(target.settingType==='CONCEPT'){
    if(!value||Object.keys(value).some(k=>k!=='concepts'))tags.add('concept-root')
    if(!Array.isArray(value?.concepts)||!value.concepts.length)tags.add('concept-list')
    else for(const c of value.concepts){
     if(Array.isArray(c)){
      tags.add(c.length===2&&c.every(v=>typeof v==='string'&&v.trim())?'pairs':'invalid-pair')
      continue
     }
     if(!c||Object.keys(c).some(k=>!['term','explanation'].includes(k)))tags.add('concept-fields')
     if(typeof c?.term!=='string'||typeof c?.explanation!=='string')tags.add('concept-values')
     else if(!c.term.trim()||!c.explanation.trim())tags.add('concept-blank')
    }
   }else if(target.settingType==='FACTION'){
    if(!Array.isArray(value?.factions)||!value.factions.length)tags.add('faction-list')
    else if(value.factions.some(x=>!x||['name','description','relations'].some(key=>typeof x[key]!=='string')))tags.add('faction-values')
   }else if(target.settingType!=='LEVEL_SYSTEM'&&(!value||typeof value.text!=='string'||Object.keys(value).length!==1))tags.add('text-shape')
  }
  if(!a.evidence?.length)tags.add('no-evidence')
  for(const e of a.evidence??[]){
   if(Number.isInteger(e.optionIndex))tags.add(request.entityTarget.evidenceOptions?.[e.optionIndex]?'indexed':'bad-index')
   else tags.add(request.units.some(u=>u.id===e.unitId&&e.quote&&u.text.includes(e.quote))?'direct':'bad-quote')
  }
  return [...tags]
 }catch{return ['syntax']}
}
function feed(transfer,bytes){
 transfer.line+=transfer.decoder.decode(bytes,{stream:true})
 const lines=transfer.line.split('\n')
 transfer.line=lines.pop()
 for(const item of lines){
  if(typeof transfer.probe==='string'&&transfer.probe.length<160000&&item.startsWith('data:')){
   try{
    const frame=JSON.parse(item.slice(5))
    const part=frame.type==='response.output_text.delta'?frame.delta:frame.choices?.[0]?.delta?.content
    if(typeof part==='string')transfer.probe+=part
   }catch{}
  }
  if(!item.startsWith('data:')||!item.includes('"usage"'))continue
  try{transfer.tokens=usage(JSON.parse(item.slice(5)))??transfer.tokens}catch{}
 }
}
function runTargets(mode,replay,all){
 if(mode==='--character-ai'&&replay===undefined)return ['character']
 if(mode==='--full-ai')return all
 if((mode==='--world-ai'||mode==='--world-roster')&&replay===undefined)return ['world']
 throw Error('arguments')
}
const settingTypes=new Set(['LEVEL_SYSTEM','POWER_SYSTEM','CONCEPT','FACTION','MAP','SOCIETY','CULTURE','GEOGRAPHY','WORLD_HISTORY'])
// Count missing literal labels at the wire boundary, before any repair.
// Report only fixed category names. Keep the last roster frame per operation.
function rosterGaps(text,request){
 try{
  const raw=JSON.parse(text.trim().replace(/^(?:\x60{3}|~{3})(?:json)?\s*([\s\S]*?)\s*(?:\x60{3}|~{3})$/iu,'$1'))
  if(!Array.isArray(raw.roster))return
  const stats={children:0,missing:0,byType:{},decoration:0,hasStem:0}
  for(const row of raw.roster)for(const item of Array.isArray(row?.settings)?row.settings:[]){
   if(!settingTypes.has(item?.settingType)||typeof item.name!=='string'||!item.name.trim()||item.name.trim().length>300||Object.keys(item).length!==2)continue
   const label=item.name.trim()
   stats.children++
   if(request.units.some(u=>u.text.includes(label)))continue
   stats.missing++
   stats.byType[item.settingType]=(stats.byType[item.settingType]||0)+1
   const plain=label.replace(/[“”「」《》*· 　]/gu,'')
   if(plain.length>1&&request.units.some(u=>u.text.includes(plain)))stats.decoration++
   else if(plain.length>1&&request.units.some(u=>u.text.includes(plain.slice(0,2))))stats.hasStem++
  }
  return stats
 }catch{return}
}
// Classify unmatched spellings without recording a name, proposal, or excerpt.
function mentionShapes(text,request){
 try{
  const raw=JSON.parse(text.trim().replace(/^(?:\x60{3}|~{3})(?:json)?\s*([\s\S]*?)\s*(?:\x60{3}|~{3})$/iu,'$1'))
  const units=request.units,has=v=>units.some(u=>u.text.includes(v))
  if(Array.isArray(raw.matches))return raw.matches.slice(0,32).map(m=>{
   if(!m||typeof m.name!=='string'||typeof m.quote!=='string')return 'invalid'
   if(!has(m.name))return 'not-found'
   if(!m.quote.includes(m.name))return 'outside'
   if(!has(m.quote))return 'edited-quote'
   if(!units.some(u=>u.id===m.unitId&&u.text.includes(m.quote)))return 'unit'
   return 'literal'
  })
  const rows=(raw.roster??[]).flatMap(r=>r?.settings??[]).filter(x=>typeof x?.name==='string')
  const shapes=[]
  for(const {name} of rows){
   if(has(name)||name.length>80)continue
   let label='absent'
   for(let n=1;n<=Math.min(6,name.length-2);n++){
    const left=name.slice(0,-n),right=name.slice(n)
    const stem=has(left)?left:has(right)?right:''
    if(!stem)continue
    label=rows.some(x=>x.name===stem)?'known':stem.length<3?'short':stem===left?'suffix':'prefix'
    break
   }
   if(label==='absent'&&name.length>=4){
    for(let j=1;j<name.length-1;j++)if(has(name.slice(0,j)+name.slice(j+1))){label='inner';break}
   }
   shapes.push(label)
  }
  return shapes.slice(0,128)
 }catch{return ['invalid']}
}
// Summarize packet defects without returning unknown field names, values or prose.
function worldRosterShape(text){
 try{
  const rows=JSON.parse(text.trim().replace(/^(?:\x60{3}|~{3})(?:json)?\s*([\s\S]*?)\s*(?:\x60{3}|~{3})$/iu,'$1')).roster
  const name=n=>typeof n==='string'&&n.trim().length>0&&n.trim().length<=300
  return rows.map(row=>{
   const tags=new Set(),list=Array.isArray(row?.settings)?row.settings:[]
   if(!name(row?.name))tags.add('name')
   if(!Array.isArray(row?.settings))tags.add('settings')
   if(row?.aliases!==undefined&&(!Array.isArray(row.aliases)||row.aliases.length>20||!row.aliases.every(name)))tags.add('aliases')
   if(row?.parent!==undefined&&!name(row.parent))tags.add(row.parent===null?'null-parent':'parent')
   if(row?.parallel!==undefined&&typeof row.parallel!=='boolean')tags.add('parallel')
   if(Object.keys(row??{}).some(k=>!['name','aliases','parent','parallel','settings','evidence'].includes(k)))tags.add('extra-world')
   if(list.length>50)tags.add('over-50')
   let valid=0
   for(const s of list){
    if(!settingTypes.has(s?.settingType))tags.add('type')
    else if(!name(s?.name))tags.add('child-name')
    else if(Object.keys(s).length!==2)tags.add('extra-child')
    else valid++
   }
   return {count:list.length,valid,tags:[...tags]}
  })
 }catch{return []}
}
// The full selected catalogue stays in the worker. Only its ordinal can leave it.
function worldOperation(request){
 const position=request.entities.findIndex(e=>e.id===request.entityTarget.id)
 const own=request.entities[position]
 const section=own?.entityType==='WORLD'?(own.name==='主世界'?'main':'other'):settingTypes.has(own?.settingType)?own.settingType:'unknown'
 return {position,section}
}
function worldResults(events){
 const rows=new Map(),results=new Map(),requests=new Map()
 for(const e of events){
  if(e.event==='settled')results.set(e.op,e.error===null?'ok':e.error??'unknown')
  if(e.event==='http')requests.set(e.op,(requests.get(e.op)??0)+1)
 }
 for(const e of events){
  if(e.event!=='operation'||!Number.isInteger(e.position))continue
  const {position,section}=e,final=results.get(e.op)??'unknown'
  const row=rows.get(position)??{position,section,first:final,final,calls:0,extra:0}
  if(row.section!==section)throw Error('unstable catalogue')
  row.final=final
  row.calls++
  row.extra+=Math.max(0,(requests.get(e.op)??0)-1)
  rows.set(position,row)
 }
 return [...rows.values()].sort((a,b)=>a.position-b.position)
}
// Only the wire syntax class leaves the isolated worker. Error messages may contain text.
function worldSyntax(text){
 if(!text?.trim())return 'empty'
 try{JSON.parse(text);return 'parsed'}catch(e){
  if(/^\s*`{3}/u.test(text))return 'fenced'
  if(/,\s*[\]}]/u.test(text))return 'trailing-comma'
  if(/\["[^"\n]+"\]/u.test(text))return 'node-label'
  if(/non-whitespace/i.test(e.message))return 'tail'
  if(/property name/i.test(e.message))return 'key'
  if(/colon|after property name/i.test(e.message))return 'colon'
  if(/unexpected token/i.test(e.message)){
   const pos=Number(/position (\d+)/u.exec(e.message)?.[1])
   if(Number.isFinite(pos)){
    if(text[pos]===']'||text[pos]==='}')return 'extra-close'
    if(/[，：]/u.test(text[pos]))return 'punctuation'
   }
   return 'token'
  }
  if(/control character/i.test(e.message))return 'control'
  if(/escaped character|escape/i.test(e.message))return 'escape'
  if(/unterminated|end of JSON/i.test(e.message))return 'truncated'
  if(/after property value|after array element/i.test(e.message))return 'separator'
  return 'other'
 }
}
function reviewShape(text){
 try{
  const result=JSON.parse(text)
  if(result?.attribution==='supported'&&Object.keys(result).length===1)return ['supported']
  if(result?.attribution==='uncertain'&&['scope','subject','evidence','detail'].includes(result.cause))return [result.cause]
  const rows=result.conflicts
  if(!Array.isArray(rows))return ['other']
  return rows.slice(0,8).map(c=>['text','content','description','relations','facts.content'].includes(c?.field)?c.field:'other')
 }catch{return ['syntax']}
}
module.exports={mentionShapes,rosterGaps,reviewShape,worldSyntax,worldRosterShape,counts,reason,feed,itemShape,characterShape,protagonistShape,levelShape,settingShape,runTargets,worldOperation,worldResults}

function observe(){
 const root=process.env.SHAKEINK_TEST_ROOT,dir=process.env.SHAKEINK_IMPORT_AUDIT
 if(!root||!dir||!basename(dirname(root)).startsWith('shakeink-import-abandon-')||basename(root)!=='data')throw Error('test root required')
 const service=resolve('dist/service/index.cjs')
 const emit=(event)=>appendFileSync(join(dir,'events.ndjson'),JSON.stringify({at:Date.now(),...event})+'\n',{mode:0o600})
 if(threads.isMainThread){
  const {app}=require('electron')
  app.commandLine.removeSwitch('use-mock-keychain')
  app.commandLine.removeSwitch('password-store')
  const Base=threads.Worker
  threads.Worker=class extends Base{
   constructor(path,options){
    const ours=path===service&&options?.workerData?.root===root
    super(ours?__filename:path,options)
    const replay=process.env.SHAKEINK_AUDIT_REPLAY
    if(ours&&(replay==='1'||replay==='gaps'||replay==='outline'||replay==='disputes')){
     globalThis.cancelReplay=async value=>{
      this.postMessage({rpc:1,id:require('node:crypto').randomUUID(),method:'novel-import-cancel',value})
     }
     globalThis.replayEntity=request=>new Promise((done,fail)=>{
      const approved=replay==='disputes'
       ?request?.semanticVersion===1&&!request.intent&&request.phase==='review'&&request.executionLane==='wizard-review-v1'&&request.artifacts?.length===1
       :replay==='gaps'||replay==='outline'
       ?request?.semanticVersion===1&&!request.intent&&((request.phase==='analyze'&&request.kind===(replay==='gaps'?'narrative':'outline')&&request.executionLane==='wizard-lines-v1'&&request.instruction?.startsWith('本批目标章：'))||(request.phase==='review'&&request.executionLane==='wizard-review-v1'))
       :request?.intent==='entity'&&request.phase==='analyze'&&['character','scene','world','item'].includes(request.kind)
      if(!approved)return fail(Error('replay scope'))
      const id=require('node:crypto').randomUUID()
      const onMessage=m=>{
       if(m.id!==id||m.rpc!==1)return
       this.off('message',onMessage)
       if(m.error)fail(Error(m.error));else done(m.value)
      }
      this.on('message',onMessage)
      this.postMessage({rpc:1,id,method:'novel-import-ai',value:request})
     })
    }
   }
  }
  return
 }
 if(threads.workerData?.root!==root)throw Error('worker root mismatch')
 const context=new AsyncLocalStorage(),port=threads.parentPort,ids=new Map()
 let ordinal=0,call=0
 const gaps=new Map()
 const transfers=new Map(),pending=new Map(),levelRequests=new Map(),finalRoles=new Set()
 const finish=(t,error)=>{
  if(!transfers.delete(t.key))return
  if(!t.tokens&&t.line.includes('"usage"'))try{t.tokens=usage(JSON.parse(t.line.replace(/^data: */u,'')))}catch{}
  if(t.check)emit({event:'verdict',op:t.op,tags:reviewShape(t.probe)})
  else if(t.world)emit({event:'wire',op:t.op,syntax:worldSyntax(t.probe),tags:settingShape(t.probe,levelRequests.get(t.op))})
  else if(levelRequests.get(t.op)?.intent==='roster'){
   emit({event:'mentionShapes',op:t.op,check:!!t.checkNames,shapes:mentionShapes(t.probe,levelRequests.get(t.op))})
   if(!t.checkNames){
    gaps.set(t.op,rosterGaps(t.probe,levelRequests.get(t.op)))
    emit({event:'rosterShape',op:t.op,rows:worldRosterShape(t.probe)})
   }
  }
  else if(levelRequests.has(t.op)){
   const classify=levelRequests.get(t.op).kind==='character'?(levelRequests.get(t.op).entityTarget?.roleType==='PROTAGONIST'?protagonistShape:characterShape):levelRequests.get(t.op).kind==='item'?itemShape:process.env.SHAKEINK_AUDIT_LEVEL_SHAPE==='setting'?settingShape:levelShape
   emit({event:'shape',op:t.op,tags:classify(t.probe,levelRequests.get(t.op))})
  }
  else if(typeof t.probe==='string')emit({event:'shape',op:t.op,tags:characterShape(t.probe)})
  emit({event:'returned',seq:t.seq,op:t.op,status:t.status,tokens:t.tokens,error:error?reason(error):null})
 }
 const on=port.on,post=port.postMessage
 port.on=function(event,fn){
  if(event!=='message')return on.call(this,event,fn)
  return on.call(this,event,function(message){
   const t=pending.get(message?.id)
   if(t){
    pending.delete(message.id)
    if(message.error)finish(t,message.error)
    else if(message.value?.done)finish(t)
    else if(message.value?.bytes)feed(t,message.value.bytes)
    else if(message.value?.status)t.status=message.value.status
   }
   if(message?.method!=='novel-import-ai')return fn.call(this,message)
   const req=message.value,id=++ordinal
   if(process.env.SHAKEINK_WORLD_AUDIT==='1'&&req.kind==='world'&&['roster','entity'].includes(req.intent))levelRequests.set(id,req)
   if(['1','setting'].includes(process.env.SHAKEINK_AUDIT_LEVEL_SHAPE)&&process.env.SHAKEINK_AUDIT_REPLAY==='1'&&req.kind==='world'&&req.intent==='entity')levelRequests.set(id,req)
   if(process.env.SHAKEINK_AUDIT_REPLAY==='1'&&req.intent==='entity'&&(req.kind==='item'||req.kind==='character'&&process.env.SHAKEINK_AUDIT_CHARACTER_SHAPE==='1'))levelRequests.set(id,req)
   if((process.env.SHAKEINK_WORLD_AUDIT==='1'||process.env.SHAKEINK_AUDIT_REPLAY==='disputes')&&req.phase==='review'&&/^\[world-(?:context|attribution|issue)-v1\]/u.test(req.instruction))levelRequests.set(id,req)
   ids.set(message.id,id)
   const code=v=>/^[a-zA-Z-]{1,32}$/.test(v)?v:undefined
   const entry={op:id,phase:code(req.phase),intent:code(req.intent),kind:code(req.kind),mode:code(req.sceneIdentity?.mode),units:req.units?.length}
   if(req.intent==='entity'&&req.kind==='character'){
    entry.roleStage=req.entityTarget?.segment?'segment':req.entityTarget?.drafts?'merge':'single'
    if(entry.roleStage!=='segment')finalRoles.add(id)
   }
   if(req.intent==='entity'&&req.kind==='world'){
    entry.options=req.entityTarget?.evidenceOptions?.length??0
    if(process.env.SHAKEINK_WORLD_AUDIT==='1')Object.assign(entry,worldOperation(req))
   }
   emit({event:'operation',...entry})
   return context.run(id,()=>fn.call(this,message))
  })
 }
 port.postMessage=function(message,...args){
  if(message?.method==='model.start'){
   const key=message.value.id,op=context.getStore()??0,seq=++call
   const t={op,key,seq,decoder:new TextDecoder(),line:'',tokens:null,status:0}
   if(process.env.SHAKEINK_AUDIT_CHARACTER_SHAPE==='1'&&process.env.SHAKEINK_AUDIT_REPLAY==='1')t.probe=''
   if(process.env.SHAKEINK_WORLD_AUDIT==='1'&&levelRequests.get(op)?.intent==='entity')t.world=true
   if(levelRequests.get(op)?.phase==='review')t.check=true
   if(levelRequests.has(op))t.probe=''
   transfers.set(key,t);pending.set(message.id,t)
   let jsonMode
   if(process.env.SHAKEINK_WORLD_AUDIT==='1'||process.env.SHAKEINK_AUDIT_LEVEL_SHAPE==='setting'){
    try{jsonMode=['json_object','json_schema'].includes(JSON.parse(message.value.body).response_format?.type)}catch{}
   }
   if(levelRequests.get(op)?.intent==='roster'&&String(message.value.body).includes('<world-name-check>'))t.checkNames=true
   emit({event:'http',op,seq,...(t.checkNames?{checkNames:true}:{}),...(jsonMode===undefined?{}:{jsonMode})})
  }else if(message?.method==='model.read'&&transfers.has(message.value))pending.set(message.id,transfers.get(message.value))
  else if(message?.method==='model.cancel'&&transfers.has(message.value))finish(transfers.get(message.value),'abort')
  const op=ids.get(message?.id)
  if(op){
   const raw=gaps.get(op)
   if(raw&&!message.error&&Array.isArray(message.value?.roster)){
    const retained=message.value.roster.reduce((n,r)=>n+(r.settings?.length??0),0)
    emit({event:'rosterLocations',op,...raw,retained,unlocated:message.value.rosterRepairs?.droppedUnlocatable??0,invalid:message.value.rosterRepairs?.droppedInvalid??0})
   }
   gaps.delete(op);ids.delete(message.id);levelRequests.delete(op)
   if(finalRoles.delete(op)&&!message.error){
    const prose=message.value?.artifacts?.[0]?.facts?.personality
    if(typeof prose==='string')emit({event:'role-format',op,heading:/^#{1,6}\s+\S/mu.test(prose),strong:/\*\*[^*\n]+\*\*/u.test(prose),list:/^[-*]\s+/mu.test(prose)})
   }
   const fields=message.error?['角色结构无效','类别无效','性格','成长轨迹','恐惧','渴望','未支持','动机','信念','性格五维','成长阶段','性格标签','人物关系','可靠性','信息归属','角色资料','角色类型','角色标识','来源证据','来源单元','角色正文','别名','角色名称','未完整结束','JSON'].filter(k=>String(message.error).includes(k)):[]
   const syntax=process.env.SHAKEINK_WORLD_AUDIT==='1'&&message.error&&/未返回可解析的\s*JSON/u.test(String(message.error))
   emit({event:'settled',op,...(syntax?{syntax:true}:{}),error:message.error?reason(message.error):null,...(fields.length?{fields}:{})})
  }
  return post.call(this,message,...args)
 }
 emit({event:'observer'})
 require(service)
}
if(process.env.SHAKEINK_IMPORT_AUDIT&&process.versions.electron)observe()
