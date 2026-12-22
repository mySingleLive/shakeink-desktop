import {isDeepStrictEqual} from 'node:util'
import type {ImportArtifact,ImportConflict,ImportEvidence,ImportUnit} from '../shared/novel-import'
import {WIZARD_REVIEW_TEXT} from '../core/novel-import-conflict-choices'
import {WORLD_TEXT_SETTING_TYPES} from '../core/novel-import-semantics'
import {decodeImportContainer} from '../service/novel-import-json-container'

// The native setting and the editor body must have exactly the same source.
export function mirroredWorldBody(a:ImportArtifact){
 return a.kind==='world'&&a.origin==='inferred'&&a.facts.entityType==='SETTING'&&WORLD_TEXT_SETTING_TYPES.has(a.facts.settingType)&&
  !!a.text.trim()&&a.facts.content===JSON.stringify({text:a.text})
}

function faction(value:string,name:string){
 try{
  const parsed=decodeImportContainer(value) as {factions:Record<string,unknown>[]}
  if(!parsed||Object.keys(parsed).length!==1||!Array.isArray(parsed.factions)||parsed.factions.length!==1)return
  const item=parsed.factions[0]
  if(typeof item?.name==='string'&&item.name.includes(name)&&typeof item.description==='string'&&item.description.trim()&&typeof item.relations==='string'&&
   Object.keys(item).every(k=>['name','description','relations'].includes(k)))return item
 }catch{/* Do not compare damaged structured fields. */}
}

const codes=(text:string)=>[...text.matchAll(/(?<![\w-])\d{1,4}-\d{3,8}(?![\w-])/gu)]
export function changesMapCode(a:ImportArtifact,value:string){
 if(a.facts.settingType!=='MAP'||!mirroredWorldBody(a))return false
 const identifiers=(s:string)=>codes(s).map(m=>m[0])
 return !isDeepStrictEqual(identifiers(a.text),identifiers(value))
}
function anchor(text:string,at:number,length:number){
 const quote=Array.from(text.slice(0,at)).slice(-16).join('')+Array.from(text.slice(at)).slice(0,length+16).join('')
 const words=new Set([...quote.matchAll(/(?=(\p{Script=Han}{3}))/gu)].map(m=>m[1]))
 return {quote,words}
}

// Never choose a spelling by frequency. Require literal support on both
// sides, and an independent contextual review of the qualified article.
function mapVariant(a:ImportArtifact,c:ImportConflict,sources:ImportUnit[]){
 const text=a.text,proposal=c.candidate.value
 if(text.includes('**原文异文**'))return
 let fence=''
 for(const line of text.split('\n')){
  if(!fence)fence=/^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1]??''
  else if(line.trim().startsWith(fence)&&/^ {0,3}(`+|~+)\s*$/u.test(line))fence=''
 }
 if(fence)return
 const left=codes(text),right=codes(proposal)
 if(!left.length||left.length!==right.length)return
 const changed=left.flatMap((m,i)=>m[0]===right[i][0]?[]:[i])
 if(changed.length!==1)return
 const old=left[changed[0]],from=old[0],to=right[changed[0]][0]
 if(from.length!==to.length||from.split('-')[0]!==to.split('-')[0]||text.includes(to)||proposal.includes(from)||
    text.split(from).length!==2||text.replace(from,to).replace(/\s+/gu,'')!==proposal.replace(/\s+/gu,''))return
 const ref=c.evidence.find(e=>codes(e.quote).some(m=>m[0]===to))
 if(!ref)return
 const support=sources.find(u=>u.id===ref.unitId)
 if(!support?.text.includes(a.name)||!a.sourceUnitIds.includes(support.id))return
 const at=support.text.indexOf(ref.quote),match=codes(ref.quote).filter(m=>m[0]===to)
 if(match.length!==1||support.text.indexOf(ref.quote,at+1)>=0||
   !codes(support.text).some(m=>m.index===at+match[0].index&&m[0]===to))return
 const before=sources.filter(u=>u.id!==support.id&&u.text.includes(a.name)&&codes(u.text).some(m=>m[0]===from))
 if(before.length!==1)return
 const origins=codes(before[0].text).filter(m=>m[0]===from)
 if(origins.length!==1)return
 const original=anchor(before[0].text,origins[0].index,from.length)
 const reported=anchor(ref.quote,match[0].index,to.length)
 const body=anchor(text,old.index,from.length)
 if(![...body.words].some(w=>original.words.has(w)&&reported.words.has(w)))return
 const added:ImportEvidence={unitId:before[0].id,quote:original.quote}
 const next=structuredClone(a)
 next.text+='\n\n> **原文异文**　相关段落分别使用了编号「'+from+'」和「'+to+'」。两种写法均保留，是否指同一对象尚待核实。'
 next.facts.content=JSON.stringify({text:next.text})
 next.evidence=[...new Map([...a.evidence,...c.evidence,added].map(e=>[e.unitId+'\0'+e.quote,e])).values()]
 return next
}

export interface WorldReviewPlan {
 action:'echo'|'faction'|'variant'|'context'|'exact'|'inspect'
 original:ImportArtifact
 proposed:ImportArtifact
 conflict:ImportConflict
 sources:ImportUnit[]
}

export function shortWorldObjection(a:ImportArtifact,c:ImportConflict){
 if(a.kind!=='world'||!c.reason?.trim()||c.candidate.artifactId||!a.name.trim())return false
 if(a.facts.settingType==='GEOGRAPHY'&&c.field==='text'){
  return a.text.length>=200&&c.candidate.value.length*2<a.text.length&&c.reason.includes(c.candidate.value)&&
   c.evidence.some(e=>e.quote.includes(a.name))
 }
 if(a.facts.settingType!=='CONCEPT'||c.field!=='content'||!c.candidate.value.includes(a.name)||/^\s*[[{]/u.test(c.candidate.value))return false
 try{
  const value=decodeImportContainer(a.facts.content) as {concepts:{term:string;explanation:string}[]}
  return Array.isArray(value.concepts)&&value.concepts.length===1&&value.concepts[0].term===a.name&&
   value.concepts[0].explanation.length>c.candidate.value.length
 }catch{return false}
}

export function worldReviewSources(a:ImportArtifact,c:ImportConflict,units:Iterable<ImportUnit>,includeMentions:boolean){
 const ids=new Set([...a.sourceUnitIds,...c.evidence.map(e=>e.unitId)])
 return [...units].filter(u=>ids.has(u.id)||includeMentions&&u.text.includes(a.name))
}

/** Validate the model's source before the wizard binds the display field.
 * The in-memory plan is good only for this review and these exact inputs. */
export function worldReviewPlan(a:ImportArtifact,c:ImportConflict,fragment:ImportArtifact,units:ReadonlyMap<string,ImportUnit>,packet=false):WorldReviewPlan|undefined{
 const objection=packet&&!!c.reason?.trim()&&!!c.source.value&&c.source.text===c.source.value&&
  (c.field==='text'||c.field==='content'&&!!fragment.facts.content)
 if(a.kind!=='world'||a.origin!=='inferred'||a.facts.entityType!=='SETTING'||!a.facts.content||
  c.kind!==a.kind||c.status!=='pending'||c.type!=='setting-body'||(c.field!=='content'&&!(c.field==='text'&&(mirroredWorldBody(a)||objection)))||
  c.source.artifactId!==a.id||c.candidate.artifactId&&c.candidate.artifactId!==a.id||
  !c.candidate.value.trim()||c.candidate.text!==c.candidate.value||
  fragment.id!==a.id||!fragment.text||!a.text.startsWith(fragment.text)||!a.evidence.length||!c.evidence.length)return
 const body=a.facts.content,mirror=mirroredWorldBody(a)
 if(fragment.facts.content!==body&&!(fragment.facts.content===undefined&&(mirror||objection&&c.field==='text')))return
 const bound=c.field==='text'?a.text:body
 const match=(v:string)=>v===bound||mirror&&v===a.text
 const projection=mirror&&!!c.reason?.trim()&&a.text.startsWith(c.candidate.value)&&
  (c.candidate.value===fragment.text||c.candidate.value.length>=64&&fragment.text.startsWith(c.candidate.value))
 if(!projection&&!objection&&fragment.text!==a.text)return
 if(packet&&!(c.source.value&&c.source.text))return
 const raw=[c.source.value,c.source.text].filter(Boolean)
 if(raw.length?!raw.every(v=>match(v)||(projection||objection&&c.field==='text')&&v===fragment.text):c.field==='text'||fragment.facts.content!==undefined)return
 const context=projection||shortWorldObjection(a,c)||objection&&
  (c.field==='text'&&!changesMapCode(a,c.candidate.value)||mirror&&match(c.candidate.value))
 const ids=new Set(a.sourceUnitIds)
 if(ids.size!==new Set(a.evidence.map(e=>e.unitId)).size||
  !a.evidence.every(e=>ids.has(e.unitId))||!context&&!c.evidence.every(e=>ids.has(e.unitId))||
  ![...a.evidence,...c.evidence].every(e=>e.quote.trim()&&units.get(e.unitId)?.text.includes(e.quote)))return
 // The roster may have many more direct mentions than the final citations.
 // Do not judge a faction's history from a subset of its named passages.
 const sources=worldReviewSources(a,c,units.values(),context||a.facts.settingType==='FACTION')
 if(sources.length>(projection?64:24))return
 const plan=(action:WorldReviewPlan['action'],proposed=a):WorldReviewPlan=>structuredClone({
  action,original:a,proposed,sources,conflict:{...c,entity:a.name,source:{...c.source,value:bound,text:bound}},
 })
 if(context)return plan('context')
 if(mirror&&match(c.candidate.value)&&!c.reason?.trim())return plan('echo')
 if(a.facts.settingType==='FACTION'&&(c.reason?.trim()||c.evidence.some(e=>e.quote.includes(a.name)))){
  const original=faction(body,a.name),candidate=faction(c.candidate.value,a.name)
  if(original&&candidate&&original.name===candidate.name&&!isDeepStrictEqual(original,candidate)&&
    (original.name===a.name||original.description===candidate.description&&c.reason?.trim()))return plan('faction')
 }
 if(mirror&&a.facts.settingType==='MAP'){
  const proposed=mapVariant(a,c,sources)
  if(proposed)return plan('variant',proposed)
 }
}

// Scope a source qualification to a single statement in a simple history
// table. Neither the challenger's replacement nor the excerpt is copied.
function historyWarrant(a:ImportArtifact,c:ImportConflict,all:ImportUnit[]){
 if(a.facts.settingType!=='WORLD_HISTORY'||!mirroredWorldBody(a)||!c.reason?.trim()||
    !['content','text'].includes(c.field)||c.candidate.artifactId||!c.evidence.length||
    c.candidate.text!==c.candidate.value||!c.candidate.value.trim())return
 const lines=a.text.split('\n'),rows:{i:number;label:string;start:number;keys:string[]}[]=[]
 let fence=''
 for(const [i,line] of lines.entries()){
  const mark=/^\s*(`{3,}|~{3,})(.*)$/u.exec(line)
  if(mark){
   if(!fence)fence=mark[1]
   else if(mark[1].startsWith(fence)&&!mark[2].trim())fence=''
   continue
  }
  if(fence)continue
  const row=/^\| *\*\*([\p{Script=Han}·]{2,32})\*\* *\| *([^|<>\[\]{}\x60*_\\]{4,240})\| *$/u.exec(line)
  if(!row||!c.reason.includes(row[1])||!c.candidate.value.includes(row[1])||
     /据说|说法|传闻|未证实|无法|据称|相传|可能|传说|存疑|据传|尚未|有待/u.test(row[2]))continue
  let head=i-1
  while(head>=0&&/^\|[^|]+\|[^|]+\| *$/u.test(lines[head])&&!/^\| *:?-{3,}:? *\| *:?-{3,}:? *\| *$/u.test(lines[head]))head--
  if(head<1||!/^\| *:?-{3,}:? *\| *:?-{3,}:? *\| *$/u.test(lines[head])||!/^\|[^|]+\|[^|]+\| *$/u.test(lines[head-1]))continue
  const keys=[...row[2].matchAll(/(?=(\p{Script=Han}{4}))/gu)].map(m=>m[1]).filter(k=>
   c.reason!.includes(k)&&c.candidate.value.includes(k)&&a.text.indexOf(k)===a.text.lastIndexOf(k))
  if(!keys.length)continue
  const clause=(key:string)=>Math.max(line.lastIndexOf('|',line.indexOf(key)),line.lastIndexOf('，',line.indexOf(key)))+1
  const start=clause(keys[0])
  if(keys.some(k=>clause(k)!==start)||/[；。！？]/u.test(line.slice(start)))return
  rows.push({i,label:row[1],start,keys})
 }
 if(fence||rows.length!==1)return
 const {i,label,start,keys}=rows[0]
 const references:ImportEvidence[]=[]
 for(const u of all){
  if(!u.text.includes(label)||!keys.some(k=>u.text.includes(k)))continue
  for(const m of u.text.matchAll(/[^。！？；\r\n]+[。！？；]?/gu)){
   const sentence=m[0],pos=sentence.indexOf(label)
   if(pos<0||!keys.some(k=>sentence.includes(k,pos+label.length)))continue
   // Require explicit doubt about this account in the same statement.
   // A second topic or a repeated source is ambiguous.
   if(sentence.length>180||/(?:另有|另一方面|另外|至于|然而|已经证实|并非无法|并非未经)/u.test(sentence)||
      !/(?:说法|传言|传闻|传说)[，、 ]{0,2}[^。！？；，]{0,18}(?:无法|未能|尚未)(?:验证|证实|核实|确认|考证|查证)[。！？]?[”」]?$/u.test(sentence)||
      !keys.some(k=>sentence.slice(pos+label.length,sentence.search(/说法|传言|传闻|传说/u)).includes(k)))return
   references.push({unitId:u.id,quote:sentence})
  }
 }
 if(references.length!==1)return
 const originalRow=lines[i],source=references[0].quote
 // Extend left only across consecutive clauses with distinct literal
 // anchors, in the same order and inside this subject's account.
 const begin=source.indexOf(label)+label.length
 const anchorAt=Math.min(...keys.map(k=>source.indexOf(k,begin)).filter(k=>k>=0))
 let before=anchorAt
 let offset=start
 while(originalRow[offset-1]==='，'){
  const left=Math.max(originalRow.lastIndexOf('|',offset-2),originalRow.lastIndexOf('，',offset-2))+1
  const clause=originalRow.slice(left,offset-1)
  if(/[；。！？]/u.test(clause))break
  const match=[...clause.matchAll(/(?=(\p{Script=Han}{4}))/gu)].map(m=>m[1])
   .find(k=>source.slice(begin,before).includes(k)&&source.indexOf(k)===source.lastIndexOf(k))
  if(!match)break
  before=source.indexOf(match)
  offset=left
 }
 offset+=originalRow.slice(offset).match(/^ */u)![0].length
 // Name the speaker and time only when both are explicit, the whole
 // cell is in scope and the text refers back to that single period.
 const body=originalRow.slice(offset).split('|',1)[0].trimEnd()
 const speaker=/(?:这|以上)(?:都|均)是([\p{Script=Han}·]{2,12})的说法，[^，。]{0,14}暂时无法/u.exec(source)?.[1]
 const periods=(s:string)=>s.match(/第[一二三四五六七八九十百零〇\d]{1,6}(?:纪元|纪|王朝|世纪|年)/gu)??[]
 const times=periods(body),refs=periods(source),[period]=times
 const shift=/后来|随后|如今|现在|此前|之后|之前|至今|此后|次年|年后|[。！？；]/u
 if(speaker&&period&&times.length===1&&refs.length===1&&refs[0]===period&&source.indexOf(period)>=begin&&
    /那时|当时/u.test(source.slice(source.indexOf(period)+period.length,anchorAt))&&originalRow.slice(0,offset).trimEnd().endsWith('|')&&
    !shift.test(body)&&!shift.test(source.slice(begin,source.indexOf('说法')))){
  const qualified='据'+speaker+'的说法（当时尚未证实），'+body+'。这段转述仅涉及'+period+'，不能据此推断其他时期的情况。'
  lines[i]=originalRow.slice(0,offset)+qualified+originalRow.slice(offset+body.length)
 }else lines[i]=originalRow.slice(0,offset)+'据未经证实的说法，'+originalRow.slice(offset)
 return {text:lines.join('\n'),originalRow,qualifiedRow:lines[i],source:references[0]}
}

// A numbered pair can be attached to the preceding category when several
// are described in one passage. Keep the author's two names and ranks, only
// detach that clause if the same unit explicitly names the other category.
function historyRankWarrant(a:ImportArtifact,c:ImportConflict,all:ImportUnit[]){
 if(c.field!=='text'||!c.reason||c.candidate.artifactId||a.facts.settingType!=='WORLD_HISTORY'||
    !mirroredWorldBody(a)||c.candidate.text!==c.candidate.value)return
 const categories=[...c.reason.matchAll(/“([\p{Script=Han}·]{2,24})”(途径|体系|类别|分支|职业)/gu)]
 if(categories.length!==2||categories[0][2]!==categories[1][2])return
 const [prior,owner]=categories
 if(prior[1]===owner[1]||a.text.includes(owner[0])||!c.reason.includes('但'))return
 const names=(str:string)=>[...str.matchAll(/(序列|等级|层级)(\d{1,3})(?:的)?(?:名称)?(?:则)?(?:为|是)“([\p{Script=Han}·]{2,24})”/gu)]
 const lines=a.text.split('\n')
 const index=lines.findIndex(line=>line.includes(prior[0])&&line.includes('；'))
 const line=lines[index]
 if(!line||line.length>480||!/^\p{Script=Han}/u.test(line)||/[|<>_~*{}\[\]\\\x60]/u.test(line)||
    lines.slice(0,index).some(row=>/^\s*(?:\x60{3,}|~{3,})/u.test(row))||
    lines[index+1]?.trim()||line.split('；').length!==2)return
 const [first,last]=line.split('；')
 const clause=last.split('。')[0],rows=names(clause)
 if(!first.includes(prior[0])||!last.includes('。')||rows.length!==2||clause!==rows[0][0]+'，'+rows[1][0]||
    rows[0][1]!==rows[1][1]||rows[0][2]===rows[1][2]||rows[0][3]===rows[1][3]||
    rows.some(m=>!c.reason!.includes('“'+m[3]+'”')||a.text.split(m[3]).length!==2))return
 const matches=c.evidence.filter(e=>{
  const ref=names(e.quote)
  return ref.length===2&&ref.every((m,i)=>m.slice(1).every((v,j)=>v===rows[i][j+1]))&&
   e.quote.endsWith(ref[0][0]+'，'+ref[1][0])
 })
 if(matches.length!==1)return
 const ref=matches[0],unit=all.find(u=>u.id===ref.unitId)
 if(!unit||!a.evidence.some(e=>e.unitId===unit.id&&e.quote.includes('“'+prior[1]+'”'))||
    !unit.text.includes(owner[0])||unit.text.split(ref.quote).length!==2)return
 const at=unit.text.indexOf(ref.quote)
 const prefix=unit.text.slice(0,at).split(/[。！？；\r\n]/u).at(-1)!.trimStart()
 const quote=prefix+ref.quote
 const subject=quote.slice(0,prefix.length+names(ref.quote)[0].index!)
 if(!subject.includes('“'+owner[1]+'”')||quote.length>160||/[。！？；\r\n]/u.test(quote)||
    subject.split('“').length!==2||subject.split('”').length!==2||
    /并非|不属于|不是|另有|据称|传说|例如|譬如|可能|但|而是|其他|另一|否认|错误/u.test(quote))return
 const originalRow=line
 lines[index]=first+last.slice(clause.length)+'\n\n另据原文，'+owner[0]+'的'+clause+'。'
 return {text:lines.join('\n'),originalRow,qualifiedRow:lines[index],source:{unitId:ref.unitId,quote},relation:true}
}

export function historyAttribution(plan:WorldReviewPlan,units:ImportUnit[]){
 const {original:a,conflict:c}=plan
 if(plan.action!=='inspect'||c.source.artifactId!==a.id||c.source.value!==c.source.text||
    c.source.value!==(c.field==='text'?a.text:a.facts.content))return
 const proof=historyWarrant(a,c,units)??historyRankWarrant(a,c,units)
 if(!proof||!plan.sources.some(u=>u.id===proof.source.unitId&&u.text.includes(proof.source.quote)))return
 const next=structuredClone(a)
 next.text=proof.text
 next.facts.content=JSON.stringify({text:next.text})
 for(const ref of [proof.source,...c.evidence]){
  if(!plan.sources.some(u=>u.id===ref.unitId&&u.text.includes(ref.quote)))return
  if(!next.sourceUnitIds.includes(ref.unitId))next.sourceUnitIds.push(ref.unitId)
  if(!next.evidence.some(e=>e.unitId===ref.unitId&&e.quote===ref.quote))next.evidence.push({...ref})
 }
 const {originalRow,qualifiedRow,source}=proof
 return {next,warrant:{originalRow,qualifiedRow,source,...('relation' in proof?{relation:true}:{})}}
}

// Evidence from either side is mandatory. Other literal mentions are
// context only. Spread a bounded sample across the authorized volume.
export function issueSources(a:ImportArtifact,c:ImportConflict,units:Iterable<ImportUnit>){
 const all=[...units],required=new Set([...a.sourceUnitIds,...c.evidence.map(e=>e.unitId)])
 const warrant=historyWarrant(a,c,all)
 if(warrant)required.add(warrant.source.unitId)
 const mentions=all.filter(u=>!required.has(u.id)&&u.text.includes(a.name))
 const snippet=c.field==='text'&&a.text.includes(c.candidate.value)?c.candidate.value:''
 const places=[...snippet.matchAll(/\*\*([\p{Script=Han}·]{2,24})\*\*/gu)].map(m=>m[1])
 for(const name of places){
  if(required.size>=32)break
  const joint=mentions.find(u=>u.text.includes(name))
  if(joint)required.add(joint.id)
 }
 const remaining=mentions.filter(u=>!required.has(u.id))
 const n=Math.min(32-required.size,remaining.length)
 for(let i=0;i<n;i++)required.add(remaining[Math.floor(i*remaining.length/n)].id)
 return all.filter(u=>required.has(u.id))
}

// A short, incomplete excerpt may identify an objection but cannot be
// compared or written back. Only a unique shared phrase locates it.
function visibleObjection(text:string,fragment:string,c:ImportConflict){
 if(fragment.length!==WIZARD_REVIEW_TEXT||text.length<=fragment.length||!c.reason)return false
 for(const m of c.reason.slice(0,300).matchAll(/(?=(\p{Script=Han}{4}))/gu)){
  const phrase=m[1]
  if(c.candidate.value.includes(phrase)&&fragment.includes(phrase)&&text.indexOf(phrase)===text.lastIndexOf(phrase))return true
 }
 return false
}

export function worldPacketIssue(a:ImportArtifact,c:ImportConflict,fragment:ImportArtifact,units:ReadonlyMap<string,ImportUnit>):WorldReviewPlan|undefined{
 if(a.kind!=='world'||a.origin!=='inferred'||!a.name.trim()||!['WORLD','SETTING'].includes(a.facts.entityType)||
    c.type!=='setting-body'||c.status!=='pending'||c.kind!=='world'||c.source.artifactId!==a.id||
    c.candidate.artifactId&&c.candidate.artifactId!==a.id||!c.candidate.value.trim()||
    fragment.id!==a.id||!fragment.text||!a.text.startsWith(fragment.text)||!['text','content','temporalScope'].includes(c.field))return
 const body=c.field==='text',value=body?a.text:a.facts[c.field]
 const seen=body?fragment.text:fragment.facts[c.field]
 // The review packet omits a redundant {text} mirror. A challenge to
 // that mirror may only trigger an independent read of the whole article.
 const hiddenMirror=c.field==='content'&&seen===undefined&&mirroredWorldBody(a)&&
   (fragment.text===a.text||visibleObjection(a.text,fragment.text,c))&&
   fragment.facts.settingType===a.facts.settingType&&fragment.facts.worldId===a.facts.worldId&&
   !!c.reason?.trim()&&c.candidate.text===c.candidate.value&&
   c.source.text===fragment.text&&c.source.value===fragment.text
 if(!value||!hiddenMirror&&(!seen||!body&&seen!==value||c.source.text!==seen||c.source.value!==seen))return
 const cited=new Set(a.evidence.map(e=>e.unitId))
 if(!c.evidence.length||!cited.size||cited.size!==a.sourceUnitIds.length||!a.sourceUnitIds.every(id=>cited.has(id))||
   ![...a.evidence,...c.evidence].every(e=>e.quote.trim()&&units.get(e.unitId)?.text.includes(e.quote)))return
 const same=c.candidate.text===c.candidate.value&&(value===c.candidate.value||
   body&&value.endsWith('\n')&&!value.endsWith('\n\n')&&value.slice(0,-1)===c.candidate.value)
 const exact=seen===value&&same&&!c.reason?.trim()&&c.evidence.every(e=>cited.has(e.unitId))&&
   (!c.candidate.unitId||c.evidence.some(e=>e.unitId===c.candidate.unitId))
 const sources=issueSources(a,c,units.values())
 if(sources.length>32)return
 return structuredClone({action:exact?'exact':'inspect',original:a,proposed:a,sources,
  conflict:{...c,entity:a.name,source:{...c.source,text:value,value}}})
}

// Only one ordinary prose occurrence may be changed. A single second
// occurrence can mirror a bold name in a quoted Mermaid label, never an ID.
function replaceIssueTerm(value:string,from:string,to:string){
 const rows=value.split('\n')
 let fence='',diagram=false,prose=0,label=0,bold=false
 for(let i=0;i<rows.length;i++){
  const line=rows[i],mark=/^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
  if(mark){
   if(!fence){fence=mark[1];diagram=mark[2].trim()==='mermaid'}
   else if(mark[1].startsWith(fence)&&!mark[2].trim()){fence='';diagram=false}
   if(line.includes(from))return
   continue
  }
  const at=line.indexOf(from)
  if(at<0)continue
  if(at!==line.lastIndexOf(from))return
  const left=line.slice(0,at),right=line.slice(at+from.length)
  if(fence){
   if(!diagram||!/^\s*[A-Za-z]\w*\s+-->\s+[A-Za-z]\w*\["$/u.test(left)||
    !/^(?: \/ [\p{Script=Han}·]{1,32})*"\]\s*$/u.test(right)||!/^[\p{Script=Han}·]{2,24}$/u.test(from)||
    !/^[\p{Script=Han}·]{2,24}$/u.test(to))return
   label++
  }else{
   if(/[`|<>\[\]{}]/u.test(line)||/^\s*(?:#|>)/u.test(line)||
     (/^\d|\d$/u.test(from)||/^\d|\d$/u.test(to))&&(/\d$/u.test(left)||/^\d/u.test(right)))return
   prose++
   bold=left.endsWith('**')&&right.startsWith('**')
  }
  rows[i]=left+to+right
 }
 if(fence||prose!==1||label>1||label&&!bold)return
 return rows.join('\n')
}

// A proposed edit can never replace a document or a native object. Keep all
// non-prose tokens, require a literal witness, then send the result for review.
export function issueCorrection(plan:WorldReviewPlan,edit:ImportConflict){
 const {original:a,conflict:c,sources}=plan
 const body=c.field==='text',value=c.source.value,from=edit.source.value,to=edit.candidate.value
 if(plan.action!=='inspect'||!c.reason?.trim()||!edit.reason?.trim()||edit.kind!=='world'||
    edit.type!=='setting-body'||edit.status!=='pending'||edit.field!==c.field||edit.source.artifactId!==a.id||
    edit.candidate.artifactId||edit.source.text!==from||edit.candidate.text!==to||edit.evidence.length!==1||
    !(body&&(mirroredWorldBody(a)||a.facts.entityType==='WORLD')||c.field==='temporalScope')||
    from===to||![from,to].every(v=>/^[\p{L}\p{N}·]{1,32}$/u.test(v))||
    !c.reason.includes(from)||!value.includes(from)||from===value||to.length>from.length+8||
    body&&Math.max(from.length,to.length)>value.length/4)return
 const anchor=edit.evidence[0],unit=sources.find(u=>u.id===anchor.unitId)
 if(!unit||!anchor.quote.includes(to)||anchor.quote.trim().length<6||!unit.text.includes(anchor.quote)||
    !c.evidence.some(e=>e.unitId===unit.id&&e.quote.includes(to)&&(e.quote.includes(anchor.quote)||anchor.quote.includes(e.quote)))||
    unit.text.indexOf(anchor.quote)!==unit.text.lastIndexOf(anchor.quote))return
 if(/\d/u.test(to)){
  const at=unit.text.indexOf(anchor.quote)+anchor.quote.indexOf(to)
  if(!/^\d+$/u.test(to)||!/^[0-9]+$/u.test(from)||/\d/u.test(unit.text[at-1]??'')||/\d/u.test(unit.text[at+to.length]??''))return
 }
 const replacement=replaceIssueTerm(value,from,to)
 if(!replacement||changesMapCode(a,body?replacement:a.text))return
 const next=structuredClone(a)
 if(body){
  next.text=replacement
  if(mirroredWorldBody(a))next.facts.content=JSON.stringify({text:replacement})
 }else next.facts.temporalScope=replacement
 if(!next.evidence.some(e=>e.unitId===anchor.unitId&&e.quote===anchor.quote))next.evidence.push({...anchor})
 if(!next.sourceUnitIds.includes(anchor.unitId))next.sourceUnitIds.push(anchor.unitId)
 return next
}

// A calendar date for one event may have been grafted onto another
// event for which the book gives only relative time. Never compute a year.
export function issueTimeProposal(plan:WorldReviewPlan){
 const {conflict:c,original:a,sources}=plan
 if(plan.action!=='inspect'||c.field!=='temporalScope'||!c.reason)return
 const field=a.facts.temporalScope
 const date=/^第([一二三四五六七八九十]+纪[0-9]{3,5}年前后)(，[^，。\n]{2,60})$/u.exec(field)
 if(!date||!c.reason.includes(date[1]))return
 const offsets=(s:string)=>[...s.matchAll(/[一二三四五六七八九零两十百千万0-9]+[多余]?年前(?!后)/gu)]
 const times=(s:string)=>offsets(s).map(m=>m[0])
 const values=new Set(times(a.text))
 if(values.size!==1)return
 const [when]=values
 if(!times(c.reason).includes(when)||field.includes(when))return
 const evidence=c.evidence.filter(e=>times(e.quote).includes(when))
 if(evidence.length!==1||new Set(c.evidence.flatMap(e=>times(e.quote))).size!==1)return
 const ref=evidence[0],unit=sources.find(u=>u.id===ref.unitId)
 if(!unit?.text.includes(a.name)||!a.sourceUnitIds.includes(ref.unitId)||!unit.text.includes(ref.quote)||
    unit.text.indexOf(ref.quote)!==unit.text.lastIndexOf(ref.quote)||!offsets(unit.text).some(m=>
     m[0]===when&&m.index===unit.text.indexOf(ref.quote)+ref.quote.indexOf(when))||
    ![...date[2].matchAll(/(?=(\p{Script=Han}{2}))/gu)].some(m=>ref.quote.includes(m[1])))return
 const next=structuredClone(a)
 next.facts.temporalScope=when+date[2]
 if(!next.evidence.some(e=>isDeepStrictEqual(e,ref)))next.evidence.push({...ref})
 return next
}
