import type {ImportFile,ImportUnit} from '../shared/novel-import'

type Line={start:number;end:number;text:string}
type Range=[number,number]
const label=/^作者有话要说[：:]/u
const returnToStory=/^[-—=*_]{3,}\s*正文\s*[-—=*_]{3,}$/u
const redirect=/^[（(](?:另一半|下半(?:章|部分)?|剩余(?:部分|正文)?|后半(?:章|部分)?|正文|下文)(?:在|见|放在)作者有话要说[）)]$/u
const heading=/^[【\[（(「*_]*(?:[☆★]、|第\s*[0-9０-９一二三四五六七八九十百千万零〇两]+\s*[卷章节回部篇目册编]|番外(?=$|[篇卷章节】\]）)\s：:（(\d一二三四五六七八九十])|序章|楔子|后记|尾声|附录|正文|chapter\s+\d|#{1,6}\s)/iu
const newChapter=/^[（(]?(?:新章|本章|本次更新|更新)\s*\d+\s*字[。！!]?[）)]?$/u
const promotion=/^(?:更多|免费|欢迎(?:访问|阅读)?(?:本站|本书|本网站)|请(?:到|前往)?(?:本站|本书|本网站))(?:[\p{Script=Han}，,：: ]{0,24})(?:访问|阅读|下载|点击|登录|登陆|前往)[：: \t　]*(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[a-z0-9_./-]*)?[！!。]?$/iu
function linesOf(text:string){
 const out:Line[]=[]
 for(const m of text.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/gu)){
  if(m[0])out.push({start:m.index,end:m.index+m[0].length,text:m[0].trim()})
 }
 return out
}
function siteSignature(lines:Line[]){
 const start=lines.findIndex(l=>!!l.text)
 let end=lines.length
 while(end>0&&!lines[end-1].text)end--
 if(start<0||end-start<5)return
 const name=lines[start].text,prompt=lines[start+1].text
 if(!/^【[^。！？」“”]{0,12}(?:全网|网站|小说网|阅读网|书库|在线阅读)[^。！？」“”]{0,16}$/u.test(name)||
    !/^[\p{Script=Han}]{0,6}更新[，,]?[\p{Script=Han}]{1,8}(?:看看|阅读|访问|下载)[。！!]?$/u.test(prompt))return
 if(name===lines[end-2].text&&prompt===lines[end-1].text)return {start,end}
}
export function mergeRanges(ranges:Range[]){
 const out:Range[]=[]
 for(const [start,end] of ranges.sort((a,b)=>a[0]-b[0])){
  const last=out.at(-1)
  if(last&&start<=last[1])last[1]=Math.max(end,last[1])
  else out.push([start,end])
 }
 return out
}

const postscript=/^P\.?S\.?\s{0,6}(\d{0,3})\s{0,6}[：:]\s*(\S.*)$/iu
const correspondence=/(?:来信|[写回读寄]信|信[件纸上中笺里封]|一封信|邮件|明信片|电报|便[条笺]|纸条|字条|日记|笔记|写道|写下|亲爱的|此致|敬礼|署名|落款)/u
const readerMessage=/^(?:感谢|谢谢|多谢|求)(?:[^，,：:]{0,16}(?:追更|打赏|月票|推荐票|各位读者)|(?:各位|所有|每位)?读者(?:朋友|们)?(?:对本书)?的?(?:支持|订阅|留言)|(?:大家|各位)?对本书的(?:支持|订阅|留言))[！!。]?$/u
const publication=/^(?:(?:本章|上一?章|下一?章|今天|明[天日]|今晚|明晚)(?:照常|正常|暂停|恢复|继续|暂不|不|会|再|晚点)?(?:更新|更文|加更|补更|断更|修订)|(?:番外|本书|全书)(?:已经|到此|写到这里|就此)?(?:写完|完结|结束)|(?:修正|修订|改正|更正).{0,16}(?:错别字|错字|笔误))[了啦]?[！!。]?$/u
const classification=/^([^，,。]{4,24}?)(?:有两种|可分为|分成两|两类).{0,50}[，,]前者[^，。]+[，,]后者/u
const definition=/(?:对应|针对|表示|指代|代表|简称|意为|指的是|译作)/u
function explanatory(text:string,group:Line[],i:number){
 if(/(?:文中|本章|原文|译名|注释).{0,16}(?:是指|分别指|译作|意为|解释|译名|译法|注音)/u.test(text))return true
 // A glossary comparison must refer back to a term in the chapter.
 const term=classification.exec(text)?.[1]
 if(!term||!group.some((line,index)=>index<i&&line.text.includes(term)))return false
 const parts=text.split(/[，,](?:前者|后者)/u)
 return parts.length===3&&definition.test(parts[1])&&definition.test(parts[2])
}
const creativeComment=/(?:彩蛋|创作|写作|构思|取材|虚构|灵感|原型|剧情安排)|(?:涉及|提及|出场).{0,60}(?:属于|算是|仅为|纯属)/u
const closing=/^[（(][^（）()。！？]{1,48}完[）)]$/u
function noteLine(text:string){
 const m=postscript.exec(text)
 if(!m||m[2].length>200||heading.test(m[2])||/(?:第\s*[\d一二三四五六七八九十百千万零〇两]+\s*[章卷回部节篇目册编]|[☆★]、|chapter\s+\d)/iu.test(m[2]))return
 if(/[“”「」『』"]|[。！？!?；;].|(?:随即|随后|转身|转过身|说道|写道)/u.test(m[2]))return
 return {number:Number(m[1]),message:m[2]}
}

// PS also occurs in letters and dialogue. Accept a single editorial line or
// a corroborated numbered pair, never the unlabelled text that follows it.
function postscriptEnd(group:Line[],i:number){
 const note=noteLine(group[i].text)
 if(!note)return
 const before=group.slice(Math.max(0,i-12),i).map(l=>l.text).join('\n')
 if(correspondence.test(before)||(before.match(/"/gu)?.length??0)%2||before.lastIndexOf('“')>before.lastIndexOf('”')||
    before.lastIndexOf('「')>before.lastIndexOf('」')||before.lastIndexOf('『')>before.lastIndexOf('』'))return
 const next=note.number&&i+1<group.length?noteLine(group[i+1].text):undefined
 const direct=readerMessage.test(note.message)||publication.test(note.message)
 if(next&&next.number===note.number+1){
  if(direct&&/^(?:还有|另有|补充).{0,16}(?:想法|说明|安排)[。！!]?$/u.test(next.message))return i+1
  // A creative aside may introduce more story with a colon. Preserve it.
  if(closing.test(group[i-1]?.text??'')&&(direct||creativeComment.test(note.message))&&
     /(?:如果|假如|人物|角色|结局|故事).{0,60}写.*[：:]$/u.test(next.message))return i+1
 }
 if(direct)return i
 // A comparison alone is too weak unless it is the author's final note.
 if(explanatory(note.message,group,i)){
  let j=i+1
  while(j<group.length&&!group[j].text)j++
  if(j===group.length||/^第[一二三四五六七八九十百\d]+[部卷]总结$/u.test(group[j].text))return i
 }
}

/** Inspect complete source lines before chunking. Keep the terminator of the
 * preceding story line and every untouched blank line, including CRLF. */
export function novelCleaningRanges(text:string,starts:number[]):Range[]{
 if(!starts.length||!/(?:作者有话要说|访问|下载|阅读|更新|点击|登录|登陆|前往|P\.?S\.?\s{0,6}\d{0,3}\s{0,6}[：:])/iu.test(text))return []
 const lines=linesOf(text),positions=new Map(lines.map((l,i)=>[l.start,i]))
 const indexes=starts.map(start=>positions.get(start))
 if(indexes.some(i=>i===undefined))return []
 const marks=siteSignature(lines),ranges:Range[]=[]
 let end=lines.length
 if(marks&&lines[marks.start+1].end<=starts[0]&&lines[marks.end-2].start>starts.at(-1)!){
  end=marks.end-2
  ranges.push([lines[marks.start].start,lines[marks.start+1].end],[lines[end].start,lines[end+1].end])
 }
 const ads=new Map<string,Set<number>>()
 const groups=starts.map((_,i)=>lines.slice(indexes[i]!+1,indexes[i+1]??end))
 for(const [chapter,group] of groups.entries())for(const {text:line} of group){
  if(line.length>120||!promotion.test(line))continue
  const seen=ads.get(line)??new Set<number>()
  seen.add(chapter);ads.set(line,seen)
 }
 // A short final block with a repeated, multi-blank chapter separator
 // is a common serialisation format. A single marker cannot establish it.
 const hasSeparator=(g:Line[])=>g.length>=4&&g.slice(-3).every(l=>!l.text)
 const repeatedNotes=groups.filter(g=>hasSeparator(g)&&g.some(l=>label.test(l.text))).length>=3
 for(const group of groups){
  const drops:Range[]=[]
  let prose=0
  const isAd=(l:Line)=>(ads.get(l.text)?.size??0)>=3
  for(let i=0;i<group.length;i++){
   const l=group[i]
   if(isAd(l)){drops.push([l.start,l.end]);continue}
   if(prose>=100&&/^[pP]/u.test(l.text)){
    const last=postscriptEnd(group,i)
    if(last!==undefined){drops.push([l.start,group[last].end]);i=last;continue}
   }
   if(!label.test(l.text)){prose+=l.text.replace(/\s/gu,'').length;continue}
   const rest=l.text.replace(label,'').trim(),previous=group[i-1]
   const prefixEnd=l.start+text.slice(l.start,l.end).search(/作者有话要说[：:]/u)+'作者有话要说：'.length
   // Authors sometimes put the remaining prose in the site's note field.
   if(previous&&redirect.test(previous.text)){
    drops.push([previous.start,rest?prefixEnd:l.end]);continue
   }
   if(newChapter.test(rest)){drops.push([l.start,l.end]);continue}
   let stop=i+1
   while(stop<group.length&&!heading.test(group[stop].text)&&!label.test(group[stop].text)&&!returnToStory.test(group[stop].text))stop++
   if(stop<group.length&&returnToStory.test(group[stop].text)){
    drops.push([l.start,group[stop].end]);i=stop;continue
   }
   // A leading note without an end marker must not consume the chapter.
   const callout=/^(?:P\.?S\.?.{0,16}小剧场.{0,16}|[\p{Script=Han}]{0,6}小剧场(?:[（(][一二三四五六七八九十\d]+[）)])?)$/iu
   let skit=callout.test(rest)
   // Only standalone mini-scene titles in the introduction count. Never
   // search forward through a story paragraph for an incidental mention.
   for(let j=i+1;!skit&&j<stop&&j<=i+8;j++){
    const t=group[j].text
    if(callout.test(t)){skit=true;break}
    if(t.length>90||/[“”「」]/u.test(t)||!t&&j===i+1)break
   }
   if(!skit&&!rest){drops.push([l.start,l.end]);continue}
   const message=/(?:感谢|谢谢|多谢|读者|留言|收藏|催更|更文|请假|明天更|明日更|更新|写作安排|晚安|鞠躬)/u
   if(prose<100){drops.push([l.start,message.test(rest)&&rest.length<80?l.end:prefixEnd]);continue}
   let last=i
   // Without an explicit end, treat a reader message as one line. A
   // repeated chapter-end note format can have a multi-line final paragraph.
   const tail=repeatedNotes&&hasSeparator(group)&&stop===group.length&&
    group[stop-1].end-l.start<=1200&&group.slice(i+1,stop).every((v,k)=>v.text||!group[i+k+2]?.text)&&
    (!message.test(rest)||/[^\p{Script=Han}a-z0-9。！？!?,，：: ]$/iu.test(rest))
   if(skit||tail){
    while(last+1<stop&&(skit||group[last+1].text))last++
   }
   while(last>i&&!group[last].text)last--
   drops.push([l.start,group[last].end])
   i=last
  }
  if(!drops.length)continue
  const from=group[0].start,to=group.at(-1)!.end
  let kept='',at=from
  for(const [start,end] of drops){kept+=text.slice(at,start);at=end}
  kept+=text.slice(at,to)
  if(kept.replace(/\s/gu,'').length>=100)ranges.push(...drops)
 }
 return mergeRanges(ranges)
}

/** A gap participates in coordinate translation only when it is a new,
 * automatically excluded interval. A user exclusion never gets this ID. */
export const exclusionId=(f:ImportFile,start:number,end:number,prefix='clean-v1:')=>prefix+f.id+':'+f.hash+':'+start+':'+end
export function splitCleanedUnits(file:ImportFile,units:ImportUnit[],ranges:Range[],prefix='clean-v1:'){
 const out:ImportUnit[]=[]
 let r=0
 for(const unit of units){
  if(unit.fileId!==file.id||unit.kind==='excluded'){out.push(unit);continue}
  for(let start=unit.start;start<unit.end;){
   while(r<ranges.length&&ranges[r][1]<=start)r++
   const range=ranges[r],drop=!!range&&range[0]<=start
   const end=range?Math.min(unit.end,range[drop?1:0]):unit.end
   const id=drop?exclusionId(file,start,end,prefix):file.id+':'+start+':'+end
   out.push({...unit,start,end,id,text:file.text.slice(start,end),kind:drop?'excluded':unit.kind})
   start=end
  }
 }
 return out
}

/** Rebuild offsets in the contiguous cleaned body without mutating source
 * offsets. Never bridge manually removed text or change an older decision. */
export function cleanedProjection(file:ImportFile,units:ImportUnit[],first:number){
 if(!units.some(u=>u.id.startsWith('clean-v1:')))return
 const kept:ImportUnit[]=[]
 let cursor=0,offset=0
 for(const u of units){
  if(u.start!==cursor||u.end<=u.start||u.text!==file.text.slice(u.start,u.end)||u.part!==units[0].part)return
  cursor=u.end
  if(u.end<=first){if(u.kind!=='excluded')return;continue}
  if(u.start<first)return
  if(u.kind==='excluded'){
   if(u.id!==exclusionId(file,u.start,u.end))return
   continue
  }
  if(u.id.startsWith('clean-v1:')||u.kind!=='body'&&u.kind!=='unknown')return
  kept.push({...u,start:offset,end:offset+u.text.length})
  offset+=u.text.length
 }
 if(cursor!==file.text.length||kept[0]?.start!==0)return
 return {units:kept,text:kept.map(u=>u.text).join('')}
}

/** Whitespace between two confirmed passages belongs to their body. Only inspect
 * complete adjacent runs in the same source part. Never discard or trim text. */
export function preserveBodySpacing(units:ImportUnit[],covered:Set<string>){
 const blank=(u:ImportUnit)=>u.kind==='unknown'&&!u.text.trim()
 for(let i=0;i<units.length;){
  if(!blank(units[i])){i++;continue}
  const first=i
  while(i<units.length&&blank(units[i]))i++
  const left=units[first-1],right=units[i]
  if(left?.kind!=='body'||right?.kind!=='body')continue
  const run=units.slice(first-1,i+1)
  if(run.every((u,j)=>covered.has(u.id)&&u.fileId===left.fileId&&u.part===left.part&&
      (j===0||run[j-1].end===u.start))){
   for(let j=first;j<i;j++)units[j].kind='body'
  }
 }
}
