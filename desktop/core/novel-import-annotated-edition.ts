import type {EditionLayout} from './novel-import-editions'

type Line={start:number;text:string;indent:number;gap:boolean}
const numberMarks=/[\u2460-\u249b\u3220-\u3229\u3280-\u3289]/gu
const noteHeading=/^[□■]?\s*注释[：:]?$/u
const named=/^第([一二三四五六七八九十百千零〇\d]+)([章节回卷部册])(?:\s+[^。？！]{1,60})?$/u
const section=/^[一二三四五六七八九十百千零〇]{1,10}$/u
const uncertainHeading=/^(?:第\s*[一二三四五六七八九十百千零〇两\s\d０-９]+[章回节卷部册篇]|[上下中前后][卷部册篇]|卷\s*[一二三四五六七八九十上下中\d]|序章|尾声|序言|楔子|番外|终章|前言|引子|后记|后序|序幕|终幕|附录|[\d０-９]+(?:[、.．\s]|$)|(?:chapter|volume|book|part)\b)/iu

function readLines(text:string){
 const lines:Line[]=[]
 let end=0
 for(const m of text.matchAll(/[^\r\n]+/gu)){
  const content=m[0].trim()
  if(!content)continue
  const start=m.index!
  const gap=(text.slice(end,start).match(/\r\n|[\r\n]/gu)?.length??0)>1
  lines.push({start,text:content,indent:m[0].length-m[0].trimStart().length,gap})
  end=start+m[0].length
 }
 return lines
}

// ⑴, ①, ㈠ and ⒈ may identify different footnotes in the same edition.
// Compare the original symbols, and allow a new numbering family only at 1.
function ordered(notes:string[]){
 const families=new Set<number>()
 let family=-1,ordinal=0
 for(const symbol of notes){
  const code=symbol.charCodeAt(0)
  const base=[0x3280,0x3220,0x2488,0x2474,0x2460].find(b=>code>=b)!
  if(family!==base){
   if(families.has(base))return false
   families.add(base)
   family=base;ordinal=0
  }
  if(code-base!==ordinal++)return false
 }
 return true
}

function verifiedEndnotes(notes:Line[],before:string){
 const numbers:string[]=[]
 const wraps:number[]=[]
 for(const [index,line] of notes.entries()){
  const content=line.text.replace(/^(?:（?[\u2460-\u249b\u3220-\u3229\u3280-\u3289]）?)\s*/u,'')
  if(uncertainHeading.test(content)||section.test(content)||/^[“「『].+[”」』]$/u.test(content))return false
  const marks=line.text.match(numberMarks)??[]
  if(marks.length){
   const symbol=marks[0]
   if(!symbol||marks.length!==1||!(line.text.startsWith(symbol)||line.text.startsWith('（'+symbol+'）'))||line.text.length<3)return false
   numbers.push(symbol)
  }else{
   // A continuation is credible only for a consistently hard-wrapped block.
   // Any independent paragraph, section or return to narrative invalidates the trim.
   if(!index||line.gap||line.indent||/^(?:正文|续前|接上文|以下正文)/u.test(line.text))return false
   const previous=notes[index-1].text
   wraps.push(previous.length*2-(previous.match(/[\x00-\x7f]/gu)?.length??0))
  }
 }
 if(wraps.length){
  const width=wraps[0]
  if(wraps.length<2||width<32||wraps.some(n=>Math.abs(n-width)>1))return false
 }
 if(numbers.length<2||!ordered(numbers))return false
 const references=before.match(numberMarks)??[]
 // A publication-history note may apply to the whole work without an inline marker.
 const skip=numbers.length-references.length
 if(skip!==0&&!(skip===1&&/^(?:[（(]?\S[）)]?)(?:本篇|本文|此文|本书).{0,12}(?:发表|刊载|最初|原载|初载)/u.test(notes[0].text)))return false
 return references.every((mark,i)=>mark===numbers[i+skip])
}

function ordinal(value:string){
 if(/^\d+$/u.test(value))return Number(value)
 let n=0,digit=0
 for(const c of value){
  const multiplier=({十:10,百:100,千:1000} as Record<string,number>)[c]
  if(multiplier){n+=(digit||1)*multiplier;digit=0}
  else digit=10*digit+'〇一二三四五六七八九'.indexOf(c==='零'?'〇':c)
 }
 return n+digit
}

function isDate(line:Line){
 if(!line.gap)return false
 const text=line.text.normalize('NFKC').replace(/[〇○零O一二三四五六七八九]/gu,c=>String(Math.max(0,'〇一二三四五六七八九'.indexOf(c))))
 const match=/^([1-9]\d{3})年(\d\d?|[12]?十[1-9]?)月(?:(\d\d?|[123]?十[1-9]?)日)?[。.]?$/u.exec(text)
 if(!match)return false
 const parse=(n:string)=>n.includes('十')?Number(n.split('十')[0]||1)*10+Number(n.split('十')[1]):Number(n)
 const year=Number(match[1]),month=parse(match[2]),day=match[3]?parse(match[3]):1
 if(month<1||month>12||day<1||day>31)return false
 return new Date(Date.UTC(year,month-1,day)).getUTCDate()===day
}

function chapterCuts(body:Line[],title:string){
 const cuts:EditionLayout['cuts']=[]
 let style:string|undefined
 for(const [i,line] of body.entries()){
  const match=named.exec(line.text)
  if(!match&&!section.test(line.text)){
   if(uncertainHeading.test(line.text))return
   continue
  }
  const kind=match?.[2]??'number'
  if(style&&style!==kind||/^[卷部册]$/u.test(kind)||i&&!line.gap||!body[i+1]?.gap)return
  if(ordinal(match?.[1]??line.text)!==cuts.length+1)return
  style=kind
  cuts.push({start:line.start-body[0].start,title:line.text})
 }
 if(!cuts.length)return {cuts:[{start:0,title}],generatedOpening:true as const}
 if(cuts.length<2)return
 if(cuts[0].start)return {cuts:[{start:0,title:'正文序言'},...cuts],generatedOpening:true as const}
 return {cuts}
}

/** Recognize a complete plain-text transcription enclosed in one Markdown fence.
 * Failure at any stage leaves every byte for the ordinary import workflow. */
export function annotatedEdition(text:string):EditionLayout|undefined{
 if(!/^\s*(?:`{3,}|~{3,})/u.test(text))return
 const lines=readLines(text)
 const fence=lines[0]?.text.match(/^(`{3,}|~{3,})\s*(?:text|txt|plaintext)?$/iu)?.[1]
 if(!fence||lines.at(-1)?.text!==fence||lines.slice(1,-1).some(l=>/^(?:`{3,}|~{3,})/u.test(l.text)))return
 const index=lines.findIndex(l=>noteHeading.test(l.text))
 if(index<3||!lines[index].gap||lines.slice(index+1).some(l=>noteHeading.test(l.text)))return
 const book=lines[1],candidate=lines[2]
 const title=book.text.replace(/[\u2460-\u249b\u3220-\u3229\u3280-\u3289]$/u,'').trim()
 if(!/^[\p{L}\d·\s]{1,32}$/u.test(title)||uncertainHeading.test(title)||section.test(title)||!candidate.gap)return
 if(!verifiedEndnotes(lines.slice(index+1,-1),text.slice(book.start,lines[index].start)))return

 // An isolated name alone is insufficient. Require an explicit label, or a
 // footnoted title and byline sharing a distinct centre axis above the prose.
 const explicit=/^作(?:者|家)\s*[：:]/u.test(candidate.text)
 if(explicit&&!/^作(?:者|家)\s*[：:]\s*[\p{Script=Han}·]{2,10}$/u.test(candidate.text))return
 const centered=!section.test(candidate.text)&&!uncertainHeading.test(candidate.text)&&title!==book.text&&book.indent>=6&&candidate.indent>=6&&
  /^\p{Script=Han}{2,4}$/u.test(candidate.text)&&
  2*book.indent+book.text.length===2*candidate.indent+candidate.text.length&&
  lines[3]?.indent<candidate.indent&&lines[3]?.gap
 const body=lines.slice(explicit||centered?3:2,index)
 if(!body.length||!body[0].gap||!body.some(l=>/^[\p{Script=Han}“‘「（『]/u.test(l.text)&&/[。！？]/u.test(l.text)))return
 const start=body[0].start,end=lines[index].start
 const structure=chapterCuts(body,title)
 if(!structure)return
 const last=body.at(-1)!
 const stamp=/^[。\u2460-\u249b\u3220-\u3229\u3280-\u3289]$/u.test(last.text)?body.at(-2):last
 const colophon=stamp&&isDate(stamp)?stamp.start-start:undefined
 if(centered&&colophon===undefined)return
 return {start,end,...structure,...(colophon===undefined?{}:{colophon})}
}
