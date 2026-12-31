import {serialContents} from './novel-import-serial-contents'
import {serialEdition} from './novel-import-serial-edition'
import {printedSeries,type PrintRow as Row} from './novel-import-printed-series'
import {mergeRanges} from './novel-import-cleaning'

type Range=[number,number]
type Heading={row:Row;unit:string;ordinals:number[];subtitle:string}
type Volume={row:Row;name:string;number:number;part?:string}
type Entry={heading:Heading;volume?:Volume}
export type ChineseCut={
 start:number;end:number;title:string;volume?:string
 fileOffset:number;printedLines:number[]
}
export type ChineseEdition={
 body:string;cuts:ChineseCut[];excluded:Range[];roster?:Range;printed?:true;serialCatalogue?:true
}

const digits='零一二三四五六七八九'
const compact=(value:string)=>value.replace(/\s/gu,'')
const numberPattern='[0-9零〇一二三四五六七八九十百千廿卅两]'
function ordinal(raw:string){
 if(/^\d{1,5}$/u.test(raw))return Number(raw)
 const s=raw.replace('廿','二十').replace('卅','三十').replaceAll('〇','零').replaceAll('两','二')
 if(!/^(?:[一二三四五六七八九]?千)?(?:零?[一二三四五六七八九]?百)?(?:零?[一二三四五六七八九]?十)?零?[一二三四五六七八九]?$/u.test(s))return 0
 let sum=0,digit=0
 for(const c of s){
  const scale=c==='千'?1000:c==='百'?100:c==='十'?10:0
  if(scale){sum+=(digit||1)*scale;digit=0}
  else digit=digits.indexOf(c)
 }
 return sum+digit
}

// Critical editions print both an original and a correction. Never rewrite
// the printed label. Only accept a reading corroborated by the sequence.
function readings(raw:string){
 const clean=compact(raw),bracket=/[〖【｛]([^〗】｝]+)[〗】｝]/u
 const alternatives=[clean.replace(bracket,''),clean.replace(bracket,'$1'),clean.replace(/.[〖【｛]([^〗】｝]+)[〗】｝]/u,'$1')]
 return [...new Set(alternatives.map(ordinal).filter(n=>n>0))]
}
const chapterPattern=new RegExp('^【?(第?)(['+numberPattern.slice(1,-1)+'\\s〖〗【】｛｝]{1,24})([回章节])(?:[\\s：:]+([^。！？!?；;]{1,100}))?$','u')
function chapter(row:Row,catalogue=false):Heading|undefined{
 if(row.value.length>150||row.value.includes('\t'))return
 const match=chapterPattern.exec(row.value)
 if(!match||!catalogue&&!match[1])return
 const ordinals=readings(match[2])
 if(ordinals.length)return {row,ordinals,unit:match[3],subtitle:compact(match[4]??'')}
}
const bare=new RegExp('^(?:[\\p{Script=Han}]{1,36}卷之|卷之?)('+numberPattern+'{1,10})$','u')
const labelled=new RegExp('^(第?)('+numberPattern+'{1,10})[卷部册]$','u')
const paired=/^([前后上下])([\p{Script=Han}]{2,20}?(?:演义|传记|纪事|外传|正传|传|志))\s*(?:[\[（【]?[\p{Script=Han}]{1,4}[\]）】])?[\p{Script=Han}]{1,12}[撰著编辑]$/u
function volume(row:Row,catalogue=false):Volume|undefined{
 const name=row.value
 if(name.length>64||name.includes('\t'))return
 const s=compact(name),left=bare.exec(s),right=labelled.exec(s)
 const number=left?ordinal(left[1]):right&&(right[1]||catalogue)?ordinal(right[2]):0
 if(number)return {row,name,number}
 const match=paired.exec(name)
 if(match)return {row,name:match[1]+match[2],number:/[前上]/u.test(match[1])?1:2,part:match[1]}
}

function directory(rows:Row[],first:number){
 const entries:Entry[]=[]
 let label:Volume|undefined,i=first
 for(;i<rows.length;i++){
  const v=volume(rows[i],true)
  if(v){
   if(label||v.number===1&&entries.length)break
   label=v
   continue
  }
  const heading=chapter(rows[i],true)
  if(!heading)break
  entries.push({heading,volume:label});label=undefined
 }
 if(entries.length<3)return
 const last=entries.at(-1)!.heading.row.index
 return {entries,last}
}
function sections(rows:Row[],begin:number){
 const entries:Entry[]=[]
 let label:Volume|undefined
 for(const row of rows.slice(begin)){
  const v=volume(row)
  if(v){
   if(label)return
   label=v
   continue
  }
  const heading=chapter(row)
  if(!heading)continue
  const previous=entries.at(-1)?.heading.row
  // An immediate echo cannot by itself establish a second chapter.
  if(!label&&previous?.index===row.index-1&&previous.value===row.value)continue
  entries.push({heading,volume:label});label=undefined
 }
 if(!label&&entries.length>=3&&entries.length<=5000)return entries
}

function corresponding(a:string,b:string){
 if(a===b)return true
 if(a.length!==b.length||a.length<8)return false
 let differences=0
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])differences++
 return differences===1
}
function align(entries:Entry[],toc:Entry[]|undefined,text:string){
 const volumes=new Map<number,Volume>()
 const kind=entries[0].heading.unit
 let expected=1
 for(const [i,{heading,volume:printed}] of entries.entries()){
  const listed=toc?.[i],prior=entries[i-1]?.heading
  if(heading.unit!==kind)return
  // A duplicated terminal entry needs identical full prose at both offsets.
  if(toc&&!listed){
   if(i!==toc.length||i!==entries.length-1||printed||!prior||
      text.slice(prior.row.start,heading.row.start).trimEnd()!==text.slice(heading.row.start).trimEnd())return
   continue
  }
  const v=printed??listed?.volume
  if(v){
   if(v.number!==volumes.size+1||listed?.volume&&listed.volume.number!==v.number)return
   if(v.part&&(!printed||!heading.ordinals.includes(1)))return
   if(!printed){
    if(!listed||!heading.subtitle||listed.heading.subtitle!==heading.subtitle||
       i>0&&(!prior?.subtitle||toc![i-1].heading.subtitle!==prior.subtitle))return
    // A non-standard heading or end marker before the printed chapter
    // may put a volume introduction on the other side of this boundary.
    if(prior&&/^[ \t　]*(?:第[一二三四五六七八九十百千万廿卅\d]+[卷部册]|.{0,36}卷之[一二三四五六七八九十百千万廿卅\d]+)/mu.test(text.slice(prior.row.end,heading.row.start)))return
   }
   volumes.set(i,v)
   if(heading.ordinals.includes(1))expected=1
  }
  if(!heading.ordinals.includes(expected)||listed&&(listed.heading.unit!==kind||!listed.heading.ordinals.includes(expected)))return
  expected++
 }
 if(toc&&toc.length>entries.length||!volumes.has(0)||volumes.size<2)return
 if(toc&&toc.filter(({heading},i)=>corresponding(heading.subtitle,entries[i].heading.subtitle)).length<toc.length*.5)return
 const printed=entries.flatMap(({volume:v})=>v?[compact(v.name)]:[])
 const named=printed.filter(n=>n.indexOf('卷之')>0).map(n=>n.split('卷之')[0])
 if(named.length){
  if(named.length!==printed.length)return
  const reference=named[0]
  // A short sentence ending in 卷之二 alone is insufficient evidence.
  if(named.some(p=>p!==reference&&(!toc||p[0]!==reference[0]||p.at(-1)!==reference.at(-1)||
     [...p].filter(ch=>reference.includes(ch)).length<Math.max(reference.length,p.length)*.65)))return
 }
 const parts=[...volumes.values()].filter(v=>v.part)
 if(parts.length){
  if(parts.length!==volumes.size||!['前后','上下'].includes(parts.map(v=>v.part).join('')))return
  const [a,b]=parts.map(v=>v.name)
  if(a.slice(1,3)!==b.slice(1,3)||a.at(-1)!==b.at(-1))return
 }
 return volumes
}

const titleOf=(row:Row)=>compact(row.value.replace(/^#\s+/u,'').replace(/[《》]/gu,''))
const catalogMarker=/(?:目录|目次|回目|目錄)$/u
const preface=/^(?:原序|自序|序|前言|引子|楔子|序言|序章|小引)$/u
function titlePage(rows:Row[],first:number,hasDirectory:boolean){
 if(first===0)return true
 const prefix=rows.slice(0,first)
 const book=titleOf(prefix[0])
 if(!book||book.length>64||/[。！？，“”]/u.test(book))return false
 const simple=(row:Row)=>{
  const label=titleOf(row)
  return label===book||label.length>=2&&book.startsWith(label)&&/^[初一二三四五六七八九十上下前后续][集册部编卷]$/u.test(book.slice(label.length))||
   label.startsWith(book)&&/^(?:[·\[\]（）\p{Script=Han}]{1,14}[撰著编辑])$/u.test(label.slice(book.length))||
   hasDirectory&&row.index===1&&row.value.startsWith(book)&&/^\s+(?:(?:汉|唐|宋|元|明|清)\s+)?[\p{Script=Han}]{2,3}$/u.test(row.value.slice(book.length))
 }
 if(!hasDirectory)return prefix.length<=4&&prefix.every(simple)&&
  (prefix.slice(1).some(r=>titleOf(r)===book)||prefix.length===1&&/^#\s+/u.test(rows[0].value))
 if(prefix.length>100||prefix.some(r=>r.value.length>1000||chapter(r)||preface.test(r.value)))return false
 if(prefix.every(r=>simple(r)||catalogMarker.test(compact(r.value))))return true
 // A title/edition description explicitly giving both counts before a
 // marked contents list. Never extend it past a narrative heading.
 const marker=compact(prefix.at(-1)!.value)
 const count=/[一二三四五六七八九十百千\d]+卷[　，, ]*[一二三四五六七八九十百千\d]+[回章节]/u
 const describesBook=(t:string)=>{
  const match=count.exec(t)
  if(!match)return false
  const label=compact(t.slice(0,match.index).replace(/[《》，,]/gu,''))
  const tail=t.slice(match.index+match[0].length)
  return label.length>=2&&book.includes(label)&&(!tail||/^[，。]/u.test(tail)&&/(?:刊本|版本|序本|书名|校本)/u.test(tail))
 }
 const description=prefix.slice(1,5).find(r=>describesBook(r.value))
 if(!catalogMarker.test(marker)||!/^#\s+/u.test(rows[0].value)||!description)return false
 const shortTitle=description.value.split(/\s/u)[0],style=prefix.findIndex(r=>/^(?:体例|凡例|校例)[：:]?$/u.test(r.value))
 const glossary=prefix.findIndex(r=>/^注[：:]$/u.test(r.value))
 const signedNote=style>0&&glossary>style+3&&shortTitle.length>=3&&
  prefix[glossary-3].value.endsWith(shortTitle)&&prefix[glossary-3].value.length<=shortTitle.length+3&&
  /^.{1,12}日.{0,12}书.{0,12}$/u.test(prefix[glossary-1].value)
 return prefix.slice(1,-1).every((row,index)=>{
  const i=index+1,t=row.value
  if(simple(row)||describesBook(t))return true
  if(style>0&&i>=style){
   if(i===style)return true
   if(signedNote&&i>=glossary-3)return i<=glossary||gloss.test(t)
   return /^(?:[a-z0-9一二三四五六七八九十]+[、.]|[^，。]{0,10}字.{0,8}。$)/iu.test(t)
  }
  return /(?:刊本|版本|校本|底本|书名|原本|整理|编辑|评点|序文|一名.{1,12}字|小说)/u.test(t)&&
   (t.includes(book)||/^(?:此书|本书|【|.{1,6}，一名|.{1,16}（.{0,24}刊本)/u.test(t))
 })
}

const byline=/^[\[【（][\p{Script=Han}]{1,5}[\]】）]([\p{Script=Han}]{2,10})[撰著编辑]$/u
const production=/^本书由[\w、\p{Script=Han} ]{2,32}(?:制作|整理|校对)$/u
const promotion=/^更多[\p{Script=Han}]{1,24}(?:网|站|书库)[（(](?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}[）)][！!。]?$/iu
function repeatedNotices(rows:Row[],entries:Entry[],first:number){
 const excluded:Range[]=[],counts=new Map<string,number>()
 const add=(row:Row,count:number,key:string)=>{
  if((counts.get(key)??0)>=3)excluded.push([row.start,rows[row.index+count].start])
 }
 const incoming=new Set(entries.flatMap(e=>e.volume?[e.volume.row.index,e.heading.row.index]:[e.heading.row.index]))
 const credits:Row[]=[],ads:Row[]=[]
 const count=(key:string)=>counts.set(key,(counts.get(key)??0)+1)
 for(const i of incoming){
  if(!i)continue
  let previous=i-1
  const credit=rows[previous],author=byline.exec(credit.value)?.[1]
  if(author&&rows.slice(0,Math.min(first,5)).some(r=>r.value.includes(author))){
   credits.push(credit);count(credit.value);previous--
  }
  if(previous<1)continue
  const a=rows[previous-1],b=rows[previous]
  if(production.test(a.value)&&promotion.test(b.value)){ads.push(a);count(a.value+'\n'+b.value)}
 }
 for(const row of credits)add(row,1,row.value)
 for(const row of ads)add(row,2,row.value+'\n'+rows[row.index+1].value)
 return excluded
}

// Printed tables sometimes list the preface and roster before the first
// volume. These short entries must reappear as actual section labels.
const people=/^(?:姓氏|登场人物|人物表|人物谱|人物小传)(?:\s+[\p{Script=Han}]{1,12})?$/u
const gloss=/^([\p{Script=Han}、]{1,6})：(.{1,60})$/u
function catalogNote(text:string,headings:string){
 if(comparison.test(text))return true
 const note=gloss.exec(text)
 if(!note||!note[1].split('、').some(term=>term&&headings.includes(term)))return false
 return /^[^，。！？]{1,6}。?$/u.test(note[2])||/(?:原文|正文|回目|本文|文中.{0,4}作|文.{0,12}作|字|误|原作|应作)/u.test(note[2])
}
const comparison=/^(?:目录|第?[一二三四五六七八九十百千廿卅\d]+回.{0,8}(?:回目|作|改|目录)|“[^”]{1,12}”.{0,4}目录)/u
const member=/^[\p{Script=Han}]{1,10}[，、：]/u
function frontMatter(rows:Row[],first:number,contents:ReturnType<typeof directory>,opening:number,excluded:Range[]){
 const labels=new Set<string>()
 let begin=first
 if(contents){
  while(begin>1&&(preface.test(rows[begin-1].value)||people.test(rows[begin-1].value))){
   begin--;labels.add(compact(rows[begin].value))
  }
 }
 if(!titlePage(rows,begin,!!contents))return
 let next=contents?contents.last+1:first
 if(contents&&next<opening&&/目录终$/u.test(rows[next].value)&&/^注[：:]$/u.test(rows[next+1]?.value)){
  const notes=rows.slice(next+2,opening)
  const headings=rows.slice(first,contents.last+1).map(row=>row.value).join('\n')
  if(notes.length<2||!notes.every(r=>r.value.length<=150&&catalogNote(r.value,headings)))return
  next=opening
 }
 if(next>opening)return
 if(rows[next].start>0)excluded.push([0,rows[next].start])
 const before=rows.slice(next,opening).filter(r=>!excluded.some(([a,b])=>r.start>=a&&r.start<b))
 for(const label of labels)if(!before.some(r=>compact(r.value)===label))return
 const i=before.findIndex(r=>people.test(r.value))
 let roster:Range|undefined
 if(i>=0){
  const members=before.slice(i+1)
  if(!labels.has(compact(before[i].value))||members.length<5||
     members.some(r=>r.value.length>120||preface.test(r.value)||/[“”「」]/u.test(r.value))||
     !member.test(members[0].value)||!member.test(members.at(-1)!.value)||
     members.filter(r=>member.test(r.value)).length<members.length*.9)return
  roster=[before[i].start,rows[members.at(-1)!.index+1].start]
 }
 return {roster}
}

function project(text:string,ranges:Range[]){
 let cursor=0,body=''
 const edges=ranges.map(([start,end])=>{
  body+=text.slice(cursor,start)
  cursor=end
  return {end,gap:end-body.length}
 })
 body+=text.slice(cursor)
 function offset(position:number){
  let lo=0,hi=edges.length
  while(lo<hi){
   const mid=(lo+hi)>>>1
   if(edges[mid].end<=position)lo=mid+1
   else hi=mid
  }
  return position-(edges[lo-1]?.gap??0)
 }
 return {body,offset}
}

/** A verified hierarchy needs both a series of chapter numbers and an
 * independent volume sequence. A short run of consecutive headings may be
 * the catalogue, never the novel on its own. */
export function chineseEdition(text:string,mode:'auto'|'legacy'|'printed'='auto'):ChineseEdition|undefined{
 if(!text.includes('第')||!/[集卷部册]|章完|[前上].{1,30}[撰著编辑]/u.test(text))return
 const rows:Row[]=[]
 for(const m of text.matchAll(/[^\r\n]+/gu)){
  const value=m[0].trim()
  if(value)rows.push({value,start:m.index,end:m.index+m[0].length,index:rows.length})
 }
 if(mode!=='legacy'){
  const catalogue=serialContents(text,rows,ordinal)
  const series=catalogue??serialEdition(text,rows,ordinal)??printedSeries(rows,ordinal)
  if(series){
   const excluded=mergeRanges(series.drops)
   const {body,offset}=project(text,excluded)
   const cuts:ChineseCut[]=[]
   for(const [i,{title,volume,lines}] of series.entries.entries()){
    const start=i?offset(lines[0].start):0
    const end=offset(lines.at(-1)!.end)
    const next=series.entries[i+1]
    const limit=next?offset(next.lines[0].start):body.length
    if(body.slice(end,limit).trim().length<100||
       lines.some(l=>body.slice(offset(l.start),offset(l.end)).trim()!==l.value))return
    const fileOffset=i?lines[0].start:excluded[0]?.[0]===0?excluded[0][1]:0
    cuts.push({start,end,title,volume,fileOffset,printedLines:lines.map(l=>offset(l.start)-start)})
   }
   return {body,cuts,excluded,printed:true,...(catalogue?{serialCatalogue:true as const}:{})}
  }
  if(mode==='printed')return
 }
 const first=rows.findIndex(r=>volume(r)?.number===1)
 if(first<0)return
 const contents=directory(rows,first)
 const entries=sections(rows,contents?contents.last+1:first)
 if(!entries)return
 const volumes=align(entries,contents?.entries,text)
 if(!volumes)return
 const opening=entries[0].volume?.row??entries[0].heading.row
 const drops=repeatedNotices(rows,entries,first)
 const front=frontMatter(rows,first,contents,opening.index,drops)
 if(!front)return
 const excluded=mergeRanges(drops)
 const gaps=excluded.map(([a,b]):Range=>[a,b])
 if(front.roster)gaps.push([...front.roster])
 const {body,offset}=project(text,mergeRanges(gaps))
 const cuts:ChineseCut[]=[]
 let name=''
 for(const [i,entry] of entries.entries()){
  const {heading,volume:printed}=entry,volume=volumes.get(i)
  if(volume)name=volume.name
  const row=heading.row,next=entries[i+1]
  const start=i?offset((printed?.row??row).start):0
  const end=offset(row.end)
  const limit=next?offset((next.volume?.row??next.heading.row).start):body.length
  const prose=body.slice(end,limit).trim()
  if(prose.length<100&&(prose||!contents||!next||!corresponding(contents.entries[i].heading.subtitle,heading.subtitle)))return
  const lines=printed?[printed.row,row]:[row]
  if(lines.some(l=>body.slice(offset(l.start),offset(l.end)).trim()!==l.value))return
  const fileOffset=i?(printed?.row??row).start:gaps[0]?.[0]===0?gaps[0][1]:0
  cuts.push({start,end,title:row.value,volume:name,fileOffset,printedLines:lines.map(l=>offset(l.start)-start)})
 }
 return {body,cuts,excluded,roster:front.roster}
}
