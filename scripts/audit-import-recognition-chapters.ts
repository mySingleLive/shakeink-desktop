// Independent audit for TXT sources with numbered star headings. No application
// parser or model output is used to determine the expected sequence.
// node --import tsx scripts/audit-import-recognition-chapters.ts <source.txt> [actual.json]
// actual.json, if supplied privately, has {body, chapters:[{start,end,title,volume?}]}.
// JS string offsets refer to the exact body supplied, not to the formatted editor.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

type Span={start:number;end:number;title:string;volume?:string}
type Marker={start:number;number:number;text:string;suffix:string;volume?:string}
const compact=(s:string)=>s.normalize('NFKC').replace(/\s+/gu,'')
const heading=/^[☆★]\s*[、.．]\s*(\d{1,6})(?!\d)(.{0,120})$/u
const volume=/^(?:第[零〇一二三四五六七八九十百千两\d]+[卷部册]|卷[零〇一二三四五六七八九十百千两\d]+)(?:[\s：:].{1,40})?$/u
const appendix=/^(?:楔子|序章|尾声|番外|后记|附记)(?:[零〇一二三四五六七八九十\d]+)?(?:[\s：:].{1,24})?$/u

function scan(text:string,sourceFooter?:string){
 const lines=Array.from(text.matchAll(/[^\r\n]+/gu),m=>({start:m.index!,text:m[0].trim()})).filter(l=>l.text)
 const markers:Marker[]=[],extra:number[]=[]
 let label:string|undefined,volumes=0,contents=0,notes=0
 for(const line of lines){
  const match=line.text.match(heading)
  if(match)markers.push({...line,number:Number(match[1]),suffix:match[2].trim(),volume:label})
  if(volume.test(line.text)){label=line.text;volumes++}
  if(appendix.test(line.text))extra.push(line.start)
  if(/^目\s*录[：:]?$/u.test(line.text))contents++
  if(/作者有话/u.test(line.text))notes++
 }
 // Only the original source establishes a repeated notice at BOTH extremes.
 // Classification may remove its front matter while retaining the trailing notice.
 let end=text.length
 if(sourceFooter===undefined){
  for(let n=1;n<=Math.min(8,Math.floor(lines.length/2));n++){
   if(lines[lines.length-n].start<=(markers.at(-1)?.start??0))break
   if(lines.slice(0,n).every((line,i)=>line.text===lines[lines.length-n+i].text))end=lines[lines.length-n].start
  }
 }else if(sourceFooter&&text.endsWith(sourceFooter)){
  const offset=text.length-sourceFooter.length
  if(offset===0||/[\r\n]/u.test(text[offset-1]))end=offset
 }
 const seen=new Set<number>(),duplicate:number[]=[],outOfOrder:number[]=[],missing:number[]=[]
 for(const [i,h] of markers.entries()){
  if(seen.has(h.number))duplicate.push(h.number)
  if(i&&h.number<markers[i-1].number)outOfOrder.push(h.number)
  seen.add(h.number)
 }
 for(let i=1,last=markers.reduce((n,h)=>Math.max(n,h.number),0);i<=last;i++)if(!seen.has(i))missing.push(i)
 const summary={
  characters:text.length,numbered:markers.length,firstNumber:markers[0]?.number,lastNumber:markers.at(-1)?.number,
  firstOffset:markers[0]?.start,lastOffset:markers.at(-1)?.start,missing,duplicate,outOfOrder,explicitVolumes:volumes,
  titleVariants:new Set(markers.map(m=>m.suffix)).size,contents,unnumberedHeadingOffsets:extra,authorNoteLines:notes,
  mirroredFooterCharacters:text.length-end,
 }
 return {markers,end,extra,summary}
}

export function sourceChapterSummary(source:string){
 return scan(source.replace(/^\uFEFF/u,'')).summary
}

function labelNumber(label:string){
 if(/^\d+$/u.test(label))return Number(label)
 let sum=0,current=0
 for(const c of label){
  const digit='零一二三四五六七八九'.indexOf(c==='〇'?'零':c==='两'?'二':c)
  if(digit>=0)current=10*current+digit
  else{sum+=(current||1)*({十:10,百:100,千:1000}[c]??0);current=0}
 }
 return sum+current
}

/** Report only counts, ordinal numbers and offsets. Never include text, paths or titles. */
export function auditImportChapters(source:string,body:string,chapters:readonly Span[]){
 source=source.replace(/^\uFEFF/u,'')
 const original=scan(source),actual=scan(body,source.slice(original.end))
 if(!original.markers.length)throw Error('Unsupported source heading format')
 const expected=original.markers,found=actual.markers
 const lookup=new Map(found.map((h,i)=>[h.number,i]))
 const seen=new Set(expected.map(h=>h.number))
 const missingFromBody=expected.filter(h=>!lookup.has(h.number)).map(h=>h.number)
 const unexpectedInBody=found.filter(h=>!seen.has(h.number)).map(h=>h.number)
 const malformedSpans:number[]=[],preludeSpans:number[]=[],appendixSpans:number[]=[],footerSpans:number[]=[],extraSplits:number[]=[]
 const merged:number[]=[],startMismatch:number[]=[],endMismatch:number[]=[],payloadDifferences:number[]=[]
 const missingTitleNumber:number[]=[],wrongTitleNumber:number[]=[],wrongTitleText:number[]=[],wrongVolume:number[]=[]
 const volumeStarts:number[]=[],labels=new Set<string>()
 const supplementary=new Set(actual.extra)
 const boundary=(a:number,b:number)=>a===b||!body.slice(Math.min(a,b),Math.max(a,b)).trim()
 for(const [i,c] of chapters.entries()){
  if(!Number.isInteger(c.start)||!Number.isInteger(c.end)||c.start!==(chapters[i-1]?.end??0)||
    c.end<=c.start||c.end>body.length||(i===chapters.length-1&&c.end!==body.length))malformedSpans.push(i+1)
  if(c.volume)labels.add(c.volume)
  if(!i||c.volume!==chapters[i-1].volume)volumeStarts.push(i+1)
  if(found.some(h=>h.start>=c.start&&h.start<c.end))continue
  if(found.length&&c.end<=found[0].start)preludeSpans.push(i+1)
  else if(c.start>=actual.end&&actual.end<body.length)footerSpans.push(i+1)
  else if(supplementary.has(c.start))appendixSpans.push(i+1)
  else extraSplits.push(i+1)
 }
 let exactTitles=0,aligned=0,previousOwner=-1
 for(const [i,h] of expected.entries()){
  const j=lookup.get(h.number)
  if(j===undefined)continue
  const mark=found[j],to=found[j+1]?.start??actual.end
  const sourcePart=source.slice(h.start,expected[i+1]?.start??original.end)
  if(compact(sourcePart)!==compact(body.slice(mark.start,to)))payloadDifferences.push(h.number)
  const owner=chapters.findIndex(c=>c.start<=mark.start&&mark.start<c.end)
  if(owner<0||previousOwner===owner){merged.push(h.number);continue}
  previousOwner=owner
  const c=chapters[owner]
  const startOK=boundary(c.start,mark.start)
  // Appended source credits retained in the final chapter are reported separately.
  const endOK=boundary(c.end,to)||(!found[j+1]&&c.end===body.length)||supplementary.has(c.end)
  if(!startOK)startMismatch.push(h.number)
  if(!endOK)endMismatch.push(h.number)
  if(startOK&&endOK)aligned++
  if(c.title.trim()===h.text)exactTitles++
  const title=compact(c.title).replace(/^[☆★][、.]?/u,'')
  const number=title.match(/^(?:第)?(\d+|[零〇一二三四五六七八九十百千两]+)(?:[章节回])?/u)
  if(!number)missingTitleNumber.push(h.number)
  else if(labelNumber(number[1])!==h.number)wrongTitleNumber.push(h.number)
  const subtitle=title.slice(number?.[0].length??0).replace(/^[、.:·\-—]+/u,'')
  if(subtitle!==compact(h.suffix))wrongTitleText.push(h.number)
  if(h.volume&&compact(h.volume)!==compact(c.volume??''))wrongVolume.push(h.number)
 }
 const unsubstantiatedVolumes=original.summary.explicitVolumes===0&&labels.size>1
 const boundariesOK=aligned===expected.length&&![malformedSpans,extraSplits,unexpectedInBody,
  ...[original.summary,actual.summary].flatMap(s=>[s.duplicate,s.missing,s.outOfOrder])].some(list=>list.length)
 const titlesOK=missingFromBody.length+merged.length+missingTitleNumber.length+wrongTitleNumber.length+wrongTitleText.length===0
 return {
  source:original.summary,body:actual.summary,spans:chapters.length,aligned,exactTitles,boundariesOK,titlesOK,
  volumes:{distinctNames:labels.size,spanStarts:volumeStarts,wrongVolume,unsubstantiatedVolumes},
  malformedSpans,preludeSpans,appendixSpans,footerSpans,extraSplits,missingFromBody,unexpectedInBody,
  merged,startMismatch,endMismatch,missingTitleNumber,wrongTitleNumber,wrongTitleText,payloadDifferences,
  mirroredFooterPresent:actual.end<body.length,
  mirroredFooterInLastChapter:actual.end<body.length&&chapters.at(-1)?.end===body.length&&chapters.at(-1)!.start<actual.end,
 }
}

function selfTest(){
 const a='☆、1晨\n甲。\n',b='☆、2暮\n乙。\n',body=a+b,source='\uFEFF来源\n简介\n'+body+'来源\n'
 const two=[{start:0,end:a.length,title:'第一章 晨'},{start:a.length,end:body.length,title:'☆、2暮'}]
 const full=auditImportChapters(source,body,two)
 assert.ok(full.boundariesOK&&full.titlesOK&&full.aligned===2&&!full.payloadDifferences.length)
 assert.equal(full.mirroredFooterInLastChapter,false)
 assert.equal(full.mirroredFooterPresent,false)
 const retained=body+'来源\n',spans=[two[0],{...two[1],end:retained.length}]
 const withFooter=auditImportChapters(source,retained,spans)
 assert.deepEqual(withFooter.payloadDifferences,[])
 assert.equal(withFooter.body.mirroredFooterCharacters,3)
 assert.equal(withFooter.mirroredFooterInLastChapter,true)
 const separate=auditImportChapters(source,retained,[...two,{start:body.length,end:retained.length,title:'标记'}])
 assert.deepEqual(separate.footerSpans,[3])
 assert.equal(separate.mirroredFooterPresent,true)
 assert.equal(separate.mirroredFooterInLastChapter,false)
 assert.deepEqual(auditImportChapters(source,retained.replace('乙','丙'),spans).payloadDifferences,[2])
 const different=auditImportChapters(source,body+'其他\n',spans)
 assert.equal(different.body.mirroredFooterCharacters,0)
 assert.deepEqual(different.payloadDifferences,[2])
 // Identical trimmed lines with a modified trailing byte do not pass exact suffix matching.
 assert.equal(auditImportChapters(source,'来源\n'+body+'来源 ',[]).body.mirroredFooterCharacters,0)
 const prelude=auditImportChapters(source,'序\n'+body,[{start:0,end:2,title:'序'},...two.map(c=>({...c,start:c.start+2,end:c.end+2}))])
 assert.ok(prelude.boundariesOK&&prelude.preludeSpans.length===1)
 assert.deepEqual(auditImportChapters(source,body,[{...two[0],end:body.length}]).merged,[2])
 assert.deepEqual(auditImportChapters(source,a,[two[0]]).missingFromBody,[2])
 assert.deepEqual(auditImportChapters(source,body,[{...two[0],end:5},{start:5,end:a.length,title:'误切'},two[1]]).extraSplits,[2])
 const wrong=auditImportChapters(source,body,[{...two[0],title:'第3章 误',volume:'甲'},{...two[1],volume:'乙'}])
 assert.ok(wrong.volumes.unsubstantiatedVolumes&&!wrong.titlesOK)
 assert.deepEqual(wrong.wrongTitleNumber,[1])
 assert.deepEqual(wrong.wrongTitleText,[1])
 assert.deepEqual(sourceChapterSummary(a+a).duplicate,[1])
 const after=body+'后记\n附言'
 assert.deepEqual(auditImportChapters(source,after,[...two,{start:body.length,end:after.length,title:'后记'}]).appendixSpans,[3])
}

async function main(){
 const [, ,input,file]=process.argv
 if(input==='--self-test'){selfTest();console.log(JSON.stringify({selfTest:true}));return}
 const source=new TextDecoder('utf-8',{fatal:true}).decode(await readFile(input))
 if(!file){console.log(JSON.stringify(sourceChapterSummary(source)));return}
 const {body,chapters}=JSON.parse(await readFile(file,'utf8')) as {body:string;chapters:Span[]}
 console.log(JSON.stringify(auditImportChapters(source,body,chapters)))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(()=>{console.error(JSON.stringify({auditFailed:true}));process.exitCode=1})
}
