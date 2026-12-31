import type {ImportSession,ImportUnit} from '../shared/novel-import'
import {classifyLocalUnits,importParentPaths,importSourceUnits,safeImportBoundary} from './novel-import'
import {exclusionId,splitCleanedUnits} from './novel-import-cleaning'
import {annotatedEdition} from './novel-import-annotated-edition'
import {tocEdition} from './novel-import-toc-edition'
import {chineseEdition,type ChineseEdition} from './novel-import-chinese-edition'
import {editionHeadingEnd,formatImportChapterProse} from './novel-import-prose'

// Original UTF-16 interval [start,end). All other offsets are relative to start.
export type EditionLayout = {
 start:number
 end:number
 cuts:{start:number;title:string;volume?:string;headingEnd?:number}[]
 generatedOpening?:boolean
 colophon?:number
 terminator?:number
 volumeEndings?:{start:number;end:number}[]
}

const version='edition-v1:'
const printVersion='edition-zh-print-v1:'
const chineseVersion='edition-zh-v1:'
type CheckedHeading={start:number;end:number;title:string;volume?:string;fileOffset?:number;printedLines?:number[]}
function eligible(s:ImportSession){
 const file=s.files[0]
 if(s.files.length===1&&file.included&&!file.error&&!file.requiresEncodingConfirmation&&!file.parts?.length&&
    ['txt','md'].includes(file.format)&&s.workingRevision===0)return file
}
function identify(s:ImportSession){
 const file=eligible(s)
 if(!file)return
 const layout=annotatedEdition(file.text)??tocEdition(file.text)
 if(!layout)return
 const {start,end,cuts}=layout
 if(start<=0||end>=file.text.length||start>=end||!safeImportBoundary(file.text,start)||!safeImportBoundary(file.text,end)||
    cuts[0]?.start!==0||cuts.length>5000)return
 const body=file.text.slice(start,end)
 const headings:CheckedHeading[]=[]
 for(const [i,cut] of cuts.entries()){
  const next=cuts[i+1]?.start??body.length
  if(cut.start>=next||!safeImportBoundary(body,cut.start)||!cut.title||cut.title.length>300||
     !cut.title.isWellFormed()||/[\u0000-\u001f]/u.test(cut.title))return
  const generated=i===0&&layout.generatedOpening
  const content=body.slice(cut.start,next)
  const length=generated?0:editionHeadingEnd(content,cut.title,cut.volume)
  const boundary=cut.start+length
  if(!generated&&!length||!content.slice(length).trim()||cut.headingEnd!==undefined&&cut.headingEnd!==boundary)return
  if(cut.volume!==undefined&&(!cut.volume.trim()||cut.volume.length>300||!cut.volume.isWellFormed()||
     /[\u0000-\u001f]/u.test(cut.volume)||cut.volume!==cut.volume.trim()))return
  headings.push({start:cut.start,end:boundary,title:cut.title,volume:cut.volume})
 }
 return {file,layout,headings,body}
}

const sameRange=(a:ImportUnit,b:ImportUnit)=>a.id===b.id&&a.fileId===b.fileId&&a.start===b.start&&a.end===b.end&&a.part===b.part&&a.text===b.text
// A short paragraph (often just a scene label) needs its neighbours for
// classification. The new marker freezes both grouping and excluded edges.
// Original offsets, kind changes and all chapter boundaries remain exact.
function groupPrintedUnits(file:ImportSession['files'][number],source:ImportUnit[],edition:ChineseEdition){
 const out:ImportUnit[]=[]
 const starts=edition.cuts.map(c=>c.fileOffset)
 let index=0
 for(const u of source){
  if(u.kind==='excluded'){out.push(u);continue}
  for(let start=u.start;start<u.end;){
   while(index<starts.length&&starts[index]<=start)index++
   const end=Math.min(u.end,starts[index]??u.end)
   const previous=out.at(-1)
   const join=previous&&previous.end===start&&previous.kind===u.kind&&previous.part===u.part&&
    starts[index-1]!==start&&end-previous.start<=1000
   const from=join?previous.start:start
   const unit={...u,id:file.id+':'+from+':'+end,start:from,end,text:file.text.slice(from,end)}
   if(join)out[out.length-1]=unit
   else out.push(unit)
   start=end
  }
 }
 return out
}
function chineseUnits(file:ImportSession['files'][number],original:ImportUnit[],edition:ChineseEdition){
 const marker=edition.printed?printVersion:chineseVersion
 let split=splitCleanedUnits(file,original,edition.excluded,marker)
 if(original.some(u=>u.kind!=='unknown'&&u.kind!=='body')){
  // A field on a verified title page can otherwise classify the entire
  // following manuscript. Recheck only inherited labels, before grouping.
  if(!edition.serialCatalogue||original.some(u=>u.kind==='excluded'))return
  const first=edition.cuts[0].fileOffset
  const label=original.find(u=>u.kind!=='unknown'&&u.kind!=='body')!
  if(label.start>=first||!label.start||original.some(u=>u.start>label.start&&u.kind!==label.kind))return
  const retained=split.filter(u=>u.kind!=='excluded')
  const reset=classifyLocalUnits([{...file,name:'source.txt'}],retained)
  if(reset.some(u=>u.kind!=='unknown'&&u.kind!=='body'))return
  split=split.map(u=>u.kind==='excluded'?u:{...u,kind:'unknown'})
 }
 const units=edition.printed?groupPrintedUnits(file,split,edition):split
 // Even a book without a title page needs a marker. A pre-existing session
 // with the same words must not acquire a different interpretation on replay.
 if(units[0].kind!=='excluded')units[0].id=exclusionId(file,units[0].start,units[0].end,marker)
 const roster=edition.roster
 if(roster&&(!units.some(u=>u.start===roster[0])||!units.some(u=>u.end===roster[1])))return
 return units
}
/** Apply only to the original local classification, after consent and source
 * verification. Enclose the surviving contiguous text in versioned exclusions. */
export function prepareEdition(s:ImportSession){
 if(s.chapterDetection?.mode==='manual')return false
 const file=eligible(s)
 if(!file)return false
 const edition=identify(s)
 const chinese=edition?undefined:chineseEdition(file.text)
 if(!edition&&!chinese)return false
 if(!chinese?.serialCatalogue&&s.units.some(u=>u.kind!=='unknown'&&u.kind!=='body'))return false
 const original=importSourceUnits(file)
 if(original.length!==s.units.length||original.some((u,i)=>!sameRange(u,s.units[i])||u.kind!==s.units[i].kind))return false
 if(edition){
  const {layout}=edition
  s.units=splitCleanedUnits(file,original,[[0,layout.start],[layout.end,file.text.length]],version)
 }else{
  const units=chineseUnits(file,original,chinese!)
  if(!units)return false
  s.units=units
 }
 return true
}

function chineseMarker(s:ImportSession){
 const id=s.units[0]?.id
 return id?.startsWith(printVersion)?'printed':id?.startsWith(chineseVersion)?'legacy':undefined
}
function verifiedChinese(s:ImportSession){
 const file=eligible(s)
 const marker=chineseMarker(s)
 if(!file||!marker)return
 const edition=chineseEdition(file.text,marker)
 if(!edition)return
 const original=chineseUnits(file,importSourceUnits(file),edition)
 if(!original||original.length!==s.units.length)return
 const {roster,body,cuts}=edition
 for(const [i,u] of s.units.entries()){
  if(!sameRange(original[i],u))return
  if(original[i].kind==='excluded'){if(u.kind!=='excluded')return}
  else if(roster&&u.start>=roster[0]&&u.end<=roster[1]){
   if(u.kind!=='character'&&u.kind!=='unknown')return
  }else if(u.kind!=='unknown'&&u.kind!=='body')return
 }
 const layout:EditionLayout={start:cuts[0].fileOffset,end:file.text.length,cuts}
 return {file,body,layout,headings:cuts as CheckedHeading[],chinese:edition}
}

/** Never promote an old draft, manual exclusion or changed source to a
 * verified edition. Committed local outlines replay in manual mode. */
export function verifiedEdition(s:ImportSession):{
 file:ImportSession['files'][number];layout:EditionLayout;body:string;headings:CheckedHeading[];chinese?:ChineseEdition
}|undefined{
 if(chineseMarker(s))return verifiedChinese(s)
 if(!s.units[0]?.id.startsWith(version))return
 const edition=identify(s)
 if(!edition)return
 const {file,layout}=edition
 let cursor=0
 for(const u of s.units){
  if(u.fileId!==file.id||u.start!==cursor||u.end<=u.start||u.part!==s.units[0].part||u.text!==file.text.slice(u.start,u.end))return
  const base=file.id+':'+u.start+':'+u.end
  if(u.end<=layout.start||u.start>=layout.end){
   if(u.kind!=='excluded'||u.id!==exclusionId(file,u.start,u.end,version))return
  }else if(u.start<layout.start||u.end>layout.end||u.id!==base||u.kind!=='body'&&u.kind!=='unknown')return
  cursor=u.end
 }
 if(cursor===file.text.length)return edition
}

/** Only resolve structural fragments after every retained unit has a result
 * and there is independent evidence of prose. Unknown prose stays reviewable. */
export function resolveEdition(s:ImportSession,covered:ReadonlySet<string>){
 const edition=verifiedEdition(s)
 if(!edition||s.chapterDetection?.mode==='manual')return
 if(edition.chinese){
  resolveChinese(s,edition.chinese,covered)
  return
 }
 const {layout,headings,body}=edition
 const markers=layout.volumeEndings?[...headings,...layout.volumeEndings].sort((a,b)=>a.start-b.start):headings
 const structural:ImportUnit[]=[]
 let prose=false,i=0
 for(const u of s.units){
  if(u.kind==='excluded')continue
  if(!covered.has(u.id))return
  const start=u.start-layout.start+u.text.length-u.text.trimStart().length
  const end=u.start-layout.start+u.text.trimEnd().length
  while(i<markers.length&&markers[i].end<=start)i++
  if(start>=end||markers[i]?.start<=start&&end<=markers[i].end||
     layout.colophon!==undefined&&start>=layout.colophon||layout.terminator!==undefined&&start>=layout.terminator){
   if(u.kind==='unknown')structural.push(u)
  }else if(u.kind==='body'&&/[\p{L}]{2}/u.test(body.slice(start,end)))prose=true
 }
 if(prose)for(const unit of structural)unit.kind='body'
}

function resolveChinese(s:ImportSession,edition:ChineseEdition,covered:ReadonlySet<string>){
 const {roster,cuts}=edition
 const retained=s.units.filter(u=>u.kind!=='excluded')
 if(!retained.every(u=>covered.has(u.id)))return
 const pending:ImportUnit[][]=cuts.map(()=>[]),confirmed=cuts.map(()=>0)
 let position=0,index=0
 for(const unit of retained){
  if(roster&&unit.start>=roster[0]&&unit.end<=roster[1])continue
  const end=position+unit.text.length
  while(index+1<cuts.length&&cuts[index+1].start<=position)index++
  const cut=cuts[index],next=cuts[index+1]?.start??edition.body.length
  if(unit.kind==='body'&&end>cut.end){
   confirmed[index]+=edition.body.slice(Math.max(position,cut.end),Math.min(end,next)).trim().length
  }
  if(unit.kind==='unknown'&&end<=next)pending[index].push(unit)
  position=end
 }
 if(position!==edition.body.length||!confirmed.some(n=>n>=50))return
 // Resolve only passages inside a corroborated chapter, never a whole
 // unclassified chapter. A verified title-only entry has no prose to send.
 for(const [i,units] of pending.entries()){
  const next=cuts[i+1]?.start??position
  if(confirmed[i]>=50||!edition.body.slice(cuts[i].end,next).trim()){
   for(const unit of units)unit.kind='body'
  }
 }
 // A roster may end in unlabelled prose or verse. Never infer a missing
 // character classification from the majority of its neighbours.
}

/** Selection materializes new chapter offsets. Look up each source span in
 * the frozen outline and verify its text before removing a printed heading. */
export function formatPublishedImportChapters(s:ImportSession){
 const edition=verifiedEdition(s)
 const chinese=chineseMarker(s)
 // Verified editions already identify their printed lines. Do not infer
 // another hierarchy while replaying an edition before content selection.
 const paths=edition||chinese?undefined:importParentPaths(s)
 const headings=new Map(edition?.headings.map((heading,i)=>[heading.start,{...heading,next:edition.headings[i+1]?.start??edition.body.length}]))
 return s.chapters.map((c,i)=>{
  const selected=s.wizard?.chapterSelection?.[i]
  const start=selected===undefined?c.start:s.wizard?.structure?.[selected]?.start
  const heading=start!==undefined?headings.get(start):undefined
  const verified=heading&&heading.title===c.title&&heading.volume===c.volume&&edition?.body.slice(heading.start,heading.next)===c.content
  const parents=c.volume?paths?.get(c.volume):undefined
  // The first range can own blank lines before its printed outer heading.
  // Never strip a title from another chapter or a nonempty preface.
  const delta=parents?.length===2&&start!==undefined?parents[0].start-start:-1
  const confirmedOuter=delta>=0&&delta<c.content.length&&!c.content.slice(0,delta).trim()?parents?.[0].title:undefined
  return formatImportChapterProse(c.content,{title:c.title,confirmedOuter,...(c.volume!==undefined?{volume:c.volume}:{}),
   ...(verified?{editionHeading:heading.end===heading.start?'generated':'source',printedLines:heading.printedLines}:
    chinese?{editionHeading:'generated'}:{})})
 })
}
