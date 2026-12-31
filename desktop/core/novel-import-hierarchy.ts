import type {ImportChapterCut} from './novel-import-chapters'

export interface ImportHierarchy {
 cuts:ImportChapterCut[]
 starts:Set<number>
 paths:Map<string,{title:string;start:number}[]>
}

interface Heading {
 title:string
 start:number
 end:number
 kind:string
 ordinal:number
 name:string
 level?:number
 series?:'position'|'prefix'
}

const rank:Record<string,number>={集:0,部:0,卷:1,篇:1,章:2,回:3,节:3,目:3}
const numbered=/^第\s*([0-9０-９零〇一二三四五六七八九十百千万两]+)\s*([部卷篇章回节目])(.*)$/u
// A bare 集 is ambiguous (e.g. a television episode). Only the whole-book
// validator may treat it as an ancestor, never an isolated line classifier.
const collection=/^第\s*([0-9０-９零〇一二三四五六七八九十百千万两]+)\s*集$/u
const digits='零一二三四五六七八九'
const alternate=/^(?:([上中下])([部卷])|卷([0-9０-９零〇一二三四五六七八九十百千万两]+))([\s：:，,、].*|)$/u
const separator=/^[\s：:，,、]+/u
export function importHeadingTitle(raw:string):string{
 const title=raw.trim().replace(/^#{1,6}\s*/u,'').replace(/\s+#+$/u,'').trim()
 return title.replace(/^(\*\*|__|\*|_)(.+)\1$/u,'$2').trim().replaceAll('\t',' ')
}
function headingParts(title:string){
 const match=numbered.exec(title)
 if(match)return {token:match[1],kind:match[2],suffix:match[3],series:undefined}
 const other=alternate.exec(title)
 if(other)return {token:other[3]??String('上中下'.indexOf(other[1])+1),kind:other[2]??'卷',suffix:other[4],series:other[3]?'prefix' as const:'position' as const}
}
/** A chapter needs additional evidence from its children to act as a parent. */
export function isImportParentHeading(raw:string):boolean{
 if(/[\r\n]/u.test(raw))return false
 const title=importHeadingTitle(raw),parts=headingParts(title)
 if(!parts||rank[parts.kind]>=2||title.length>150||!title.isWellFormed())return false
 const {suffix,token}=parts,n=ordinal(token)
 return Number.isSafeInteger(n)&&n>0&&(!suffix||separator.test(suffix)&&!!suffix.replace(separator,'')&&!/[。！？!?，,；;\u0000-\u001f]/u.test(suffix.replace(separator,'')))
}
/** “第一回，他……” is prose. A separated subtitle may itself contain punctuation. */
export function importHeadingNarrative(title:string){
 const match=numbered.exec(title)
 if(!match)return false
 const [, ,kind,suffix]=match
 if(/^(?:回合|节目|节课|目标)/u.test(kind+suffix))return true
 if(!suffix||/^[\s：:、]/u.test(suffix))return false
 // A list separator can introduce a genuine short subtitle (第二章，雨来).
 // Skip attached prose only when it also contains sentence punctuation.
 return /[。；;]/u.test(suffix)||/[，,].+[！？!?]/u.test(suffix)
}
function ordinal(token:string){
 const value=token.normalize('NFKC').replaceAll('〇','零').replaceAll('两','二')
 if(/^\d+$/u.test(value))return Number(value)
 if(/^[零一二三四五六七八九]+$/u.test(value))return Number([...value].map(c=>digits.indexOf(c)).join(''))
 const scale:Record<string,number>={十:10,百:100,千:1000,万:10000}
 let sum=0,part=0,previous=10000,digit=0
 for(const ch of value){
  const n=digits.indexOf(ch)
  if(n>=0){
   if(digit)return NaN
   digit=n
  }else if(ch==='万'){
   if(sum||!part&&!digit)return NaN
   sum=(part+digit)*10000
   part=digit=0
   previous=10000
  }else{
   const place=scale[ch]
   if(!place||place>=previous||!digit&&(place!==10||part))return NaN
   part+=(digit||1)*place
   digit=0
   previous=place
  }
 }
 return sum+part+digit
}

export function hasSubstantiveImportPrologue(text:string){
 const lines=text.replace(/^[\t ]*#{1,6}[\t ]+[^\r\n]+$/gmu,'').split(/\r\n|\r|\n/u).map(line=>line.trim()).filter(Boolean)
 if(!lines.length)return false
 const content=lines.filter(line=>!/^(?:第[\d零〇一二三四五六七八九十百千万两]+[章节回卷部册编篇]|(?:chapter|part|volume)\s+[\dIVXLCDM]+|序章|序言|楔子|番外|尾声)/iu.test(line))
 if(!content.length)return false
 if(content.length===1&&content[0].length<=150&&!/[。！？!?，,；;]/u.test(content[0]))return false
 return true
}

/** Only numbered, consistently nested rows participate. A null result marks a
 * conflicting hierarchy that must not be reinterpreted as a flat local book. */
export function analyzeImportHierarchy(text:string,verifySingleLevel=false):ImportHierarchy|null|undefined{
 const headings:Heading[]=[],kinds=new Set<string>()
 let conflict=false,special=false
 for(const line of text.matchAll(/^[^\r\n]+/gmu)){
  const raw=line[0].trim()
  if(!raw||!/^([第#*_上中下卷]|目\s*录|番外)/u.test(raw))continue
  const level=/^(#{1,6})\s*/u.exec(raw)?.[1].length
  const title=importHeadingTitle(raw),set=collection.exec(title)
  const match=set?{token:set[1],kind:'集',suffix:'',series:undefined}:headingParts(title)
  if(!match){
   // Leave numbered bonus stories and alternating book/section markers
   // with the existing detector that also accounts for excluded notes.
   if(/^(?:番外$|第[\d零〇一二三四五六七八九十百千万两]+[册编])/u.test(title))return
   if(/^目\s*录[：:]?$/u.test(title)||headings.length&&level)conflict=true
   continue
  }
  const {token,kind,suffix,series}=match
  if(importHeadingNarrative(title))continue
  // In prose 第一部作品、第一目标 and 第一部总结 are not volume labels.
  if(suffix&&!separator.test(suffix)&&/[部卷篇目]/u.test(kind))continue
  const name=suffix.replace(separator,'').trim()
  if(series||!name&&rank[kind]<2||kind==='目'||kind==='篇'||/[０-９]/u.test(token))special=true
  kinds.add(kind)
  const number=ordinal(token)
  if(!Number.isSafeInteger(number)||number<1||title.length>150||!title.isWellFormed()||
   (rank[kind]<2?kind!=='集'&&!isImportParentHeading(raw):/[。；;\u0000-\u001f]/u.test(name)))conflict=true
  headings.push({title,kind,start:line.index,end:line.index+line[0].length,name:name||title,ordinal:number,level,series})
 }
 const levels=[...kinds].sort((a,b)=>rank[a]-rank[b]),last=levels.length-1
 if(last<0||rank[levels[last]]<2)return
 const collected=kinds.has('集')
 if(collected){
  if(levels.join('')!=='集卷回'||headings[0].kind!=='集'||headings[0].ordinal!==1||
     headings.filter(h=>h.kind==='集').length<2)return null
  for(const [i,h] of headings.entries()){
   if(h.kind==='卷'&&(h.series!=='prefix'||headings[i-1]?.kind==='集'&&h.ordinal!==1))return null
  }
 }else if(headings.some(h=>h.series)){
  const groups=headings.filter(h=>h.kind===levels[0]),mode=groups[0].series
  if(!mode||groups.length<2||groups[0].ordinal!==1||groups.some(h=>h.series!==mode)||headings.some(h=>h.series&&h.kind!==levels[0]))return null
  if(mode==='position'){
   if(groups.at(-1)?.ordinal!==3)return null
   if(groups.length===2)groups[1].ordinal=2
  }
 }
 // 部 and 卷 can be alternating labels for siblings. Only a consecutive
 // 部 → 卷 establishes that the book actually nests one inside the other.
 if(kinds.has('部')&&kinds.has('卷')&&!headings.some((h,i)=>h.kind==='卷'&&headings[i-1]?.kind==='部'))return
 if(kinds.has('章')&&last>levels.indexOf('章')||last>=2)special=true
 if(!special&&last===0&&!verifySingleLevel)return
 const ambiguous=special?null:undefined
 if(conflict||last>2||levels.some((kind,i)=>i>0&&rank[kind]===rank[levels[i-1]]))return ambiguous
 const parents:Heading[]=[],previous:Heading[]=[],starts=new Set<number>(),paths:ImportHierarchy['paths']=new Map()
 const names=new Set(headings.filter(h=>h.kind===levels[last-1]).map(h=>h.name))
 const cuts:ImportChapterCut[]=[]
 let pending:Heading|undefined,volume:string|undefined,numbering:'restart'|'continue'|undefined
 for(const [index,heading]of headings.entries()){
  const depth=levels.indexOf(heading.kind),before=headings[index-1],sibling=previous[depth]
  if(before){
   const prose=text.slice(before.end,heading.start).trim()
   if(before.kind===levels[last]){
    if(!prose)return ambiguous
   }else if(prose||depth!==levels.indexOf(before.kind)+1)return ambiguous
  }
  if(depth>parents.length)return ambiguous
  if(verifySingleLevel&&!sibling&&heading.ordinal!==1)return null
  if(collected&&heading.kind==='回'&&!sibling&&heading.ordinal!==1)return null
  if(sibling){
   const newGroup=depth>0&&parents[depth-1].start>sibling.start
   if(heading.ordinal!==sibling.ordinal+1&&!(newGroup&&heading.ordinal===1))return ambiguous
   if(collected&&newGroup&&heading.kind==='回'){
    const mode=heading.ordinal===1?'restart':'continue'
    if(numbering&&mode!==numbering)return null
    numbering=mode
   }
   if(sibling.level&&heading.level&&sibling.level!==heading.level)return ambiguous
  }
  const parent=parents[depth-1]
  if(parent?.level&&heading.level&&parent.level>=heading.level)return ambiguous
  previous[depth]=heading
  starts.add(heading.start)
  if(depth<last){
   pending??=heading
   parents.length=depth
   parents.push(heading)
   continue
  }
  if(pending){
   volume=parent.name
   if(paths.has(volume)){
    // Existing two-level imports reject duplicate volume names. In a nested
    // book, identical local labels are distinct source nodes, keyed by offset.
    if(last===1&&/[部卷]/u.test(parent.kind))return ambiguous
    volume=parent.name+'（'+parent.start+'）'
    while(names.has(volume)||paths.has(volume))volume+='·'
   }
   paths.set(volume,parents.map(({title,start})=>({title,start})))
  }
  cuts.push({start:pending?.start??heading.start,title:heading.title,...(volume?{volume}:{})})
  pending=undefined
 }
 if(pending||!cuts.length||!text.slice(headings.at(-1)!.end).trim())return ambiguous
 const prefix=text.slice(0,cuts[0].start)
 if(hasSubstantiveImportPrologue(prefix))cuts.unshift({start:0,title:'正文序言'})
 else cuts[0].start=0
 return {cuts,starts,paths}
}

export function detectImportHierarchy(text:string):ImportHierarchy|undefined{
 return analyzeImportHierarchy(text)??undefined
}
