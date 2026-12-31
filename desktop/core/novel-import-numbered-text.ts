import {cleanedProjection,novelCleaningRanges,preserveBodySpacing,splitCleanedUnits} from './novel-import-cleaning'
import type {ImportSession,ImportUnit} from '../shared/novel-import'
import type {ImportChapterCut} from './novel-import-chapters'

/** Only a continuous series with substantial prose after every heading counts.
 * The same test runs before source selection and when validating chapter cuts. */
export function numberedStarHeadings(body:string,units:ImportUnit[],offset:number):ImportChapterCut[]|undefined{
 let unitIndex=0
 const cuts:ImportChapterCut[]=[]
 let proseStart=0
 const substantial=(to:number)=>body.slice(proseStart,to).replace(/\s/gu,'').length>=100
 for(const line of body.matchAll(/^[\t 　]*[☆★]、[^\r\n]*/gmu)){
  const start=line.index,title=line[0].trim(),match=/^([☆★]、)(\d{1,6})(?!\d)(.{1,60})$/u.exec(title)
  if(!match||match[1]!==body.slice(0,2)||Number(match[2])!==cuts.length+1||/[。！？!?；;]$/u.test(title))return
  if(line[0].length>300||start>0&&!/[\r\n]/u.test(body[start-1])||cuts.length&&!substantial(start))return
  proseStart=start+line[0].length
  // Candidates cannot span two source units.
  while(unitIndex<units.length&&units[unitIndex].end<=offset+start)unitIndex++
  if(!units[unitIndex]||units[unitIndex].end<offset+proseStart)return
  cuts.push({start,title})
 }
 if(cuts.length>=3&&substantial(body.length))return cuts
}

const referenceHeading=/^[\t 　【#\[（(*_]*(?:大纲|剧情大纲|细纲|人物|人物表|角色|角色卡|设定集|主题|文风|写作风格|世界观|世界|场景|地点|物品|道具|伏笔|伏笔表|金手指|爽点|泪点|叙事线|世界线|附录|附件|目录)(?:设定|档案|[：:】\]）)*_\s]|$)/mu
const chapterLabel=/^[\t 　【#\[（(*_]*(?:[☆★]、|第[\d零〇一二三四五六七八九十百千万两]+[章回节卷部]|序章|序言|楔子|正文|前言|引子|番外|尾声|后记|chapter\s+\d)/imu
const separator=/^[=*_—-]{4,}$/u

export function numberedTextLabel(line:string){
 return chapterLabel.test(line)||referenceHeading.test(line)||/^(?:[【\[「*#＃_☆★]|[（(]?(?:前传|外传|[上中下终末]?卷|[上中下终末]部|作者(?:有话|的话|附言|按)))/u.test(line)
}

/** A short, explicitly delimited catalogue entry. A bare title, ordinary preface,
 * unsignalled synopsis or any mixed unit at the boundary remains reviewable. */
function cataloguePrefix(text:string){
 if(!text||text.length>4096||chapterLabel.test(text)||referenceHeading.test(text))return false
 const lines=text.split(/\r\n|\r|\n/u).map(l=>l.trim()).filter(Boolean)
 const title=lines.findIndex(l=>/^书名[：:]\s*\S/u.test(l))
 if(title<0||title>2||lines.length<title+6)return false
 if(lines.slice(0,title).some(l=>l.length>80||!/(?:网|下载|更新|整理|阅读|https?:\/\/)/iu.test(l)))return false
 return /^作者[：:]\s*\S/u.test(lines[title+1])&&/^(?:备注|文案|简介|内容简介|作品简介)[：:]/u.test(lines[title+2])&&
  /^内容标签[：:]\s*\S/u.test(lines.at(-3)!)&&/^(?:搜索|检索)关键[字词][：:]\s*\S/u.test(lines.at(-2)!)&&separator.test(lines.at(-1)!)
}

function isNotice(line:string){
 return line.length<=120&&/^(?:更多|免费|欢迎|请|访问|下载|阅读)/u.test(line)&&!/[“”「」]/u.test(line)&&/[a-z0-9-]+\.[a-z]{2,}\b/iu.test(line)
}

function hardCut(unit:ImportUnit,source:string){
 return (unit.text.length===1000||unit.text.length===999&&/[\uD800-\uDBFF]/u.test(source[unit.end]))&&
  !/\r?\n[\t ]*\r?\n$/u.test(unit.text)
}

function narrative(text:string){
 return text.replace(/\s/gu,'').length>=200&&(text.match(/[。！？!?]/gu)?.length??0)>=3
}

/** A standalone repeated notice can share a full-size unit with the beginning
 * or middle of a passage. Require an independently confirmed continuation. */
function mixedNotice(units:ImportUnit[],index:number,source:string,titles:Set<number>,notices:Map<string,Set<number>>){
 const u=units[index],left=units[index-1],right=units[index+1]
 if(left?.kind!=='body'||right?.kind!=='body'||!hardCut(u,source))return false
 const firstLine=left.start+(left.text.match(/^\s*[\r\n]/u)?.[0].length??0)
 // Ignore a leading title for prose credit, and never cross a later title
 // within the same unit to gather evidence from the preceding chapter.
 const prior=titles.has(firstLine)?left.text.slice(firstLine-left.start).replace(/^[^\r\n]+/u,''):left.text
 const opening=titles.has(firstLine)&&!prior.trim()
 if(!opening&&!hardCut(left,source))return false
 const relevant=(opening?'':prior)+u.text+right.text
 if(/\r?\n[\t ]*\r?\n/u.test(relevant.trim())||/^[\t 　]*(?:作者有话要说|[-—=*]{3,})/mu.test(relevant))return false
 if(chapterLabel.test(u.text+right.text)||!narrative(right.text))return false
 if(!opening&&(chapterLabel.test(prior)||!narrative(prior)))return false
 for(const m of u.text.matchAll(/[^\r\n]+/gu)){
  const start=u.start+m.index,end=start+m[0].length
  if((notices.get(m[0].trim())?.size??0)<3||!(/[\r\n]/u.test(source[start-1])&&/[\r\n]/u.test(source[end])))continue
  if(opening&&u.text.slice(0,m.index).trim())return false
  return narrative(u.text.slice(0,m.index)+u.text.slice(m.index+m[0].length))
 }
 return false
}

type Source=Pick<ImportSession,'files'|'units'|'workingRevision'|'chapterDetection'>
/** Both passes must see the same complete source geometry. Only the first
 * pass can narrow the requested scope, before any model classification. */
function numberedContext(s:Source,pass:'catalogue'|ReadonlySet<string>){
 const files=s.files.filter(f=>f.included),file=files[0]
 if(files.length!==1||file.format!=='txt'||file.error||file.requiresEncodingConfirmation||file.parts?.length||
    s.workingRevision!==0||s.chapterDetection?.mode==='manual'||referenceHeading.test(file.name.replace(/\.txt$/iu,'')))return
 const units=s.units.filter(u=>u.fileId===file.id)
 if(!units.some(u=>u.kind==='unknown'&&u.text.trim())||units.at(-1)?.end!==file.text.length)return
 const first=file.text.search(/^[☆★]、0*1(?!\d)/mu)
 if(first<0||first>0&&!cataloguePrefix(file.text.slice(0,first)))return
 const start=units.findIndex(u=>u.start===first)
 if(start<0)return
 for(const [index,u] of units.entries()){
  if(u.part!==units[0].part||u.start!==(units[index-1]?.end??0)||u.end<=u.start||u.text!==file.text.slice(u.start,u.end))return
  if(pass==='catalogue'){if(u.kind!=='unknown')return}
  else if(index<start){if(u.kind!=='excluded')return}
  else if(!pass.has(u.id)||u.kind!=='unknown'&&u.kind!=='body')return
 }
 const body=file.text.slice(first),cuts=numberedStarHeadings(body,units,first)
 if(!cuts)return
 const titles=new Set(cuts.map(c=>first+c.start))
 const notices=new Map<string,Set<number>>()
 const notes=new Set<number>()
 let i=start
 for(const [index,cut] of cuts.entries()){
  const from=first+cut.start,to=first+(cuts[index+1]?.start??body.length)
  let confirmed=0,inNote=false
  // Read logical source lines, not the fragments created by the batch limit.
  // Blank lines split paragraphs even when a CRLF straddles two units.
  for(const match of file.text.slice(from,to).matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/gu)){
   const pos=from+match.index,line=match[0].trim()
   if(!line||/^[-—=*]{3,}[^\r\n]*正文[^\r\n]*[-—=*]{3,}$/u.test(line)){inNote=false;continue}
   if(titles.has(pos))continue
   if(referenceHeading.test(line))return
   if(/^作者有话要说[：:]/u.test(line))inNote=true
   if(isNotice(line)){
    const chapters=notices.get(line)??new Set<number>()
    chapters.add(index);notices.set(line,chapters)
    continue
   }
   const end=pos+match[0].trimEnd().length
   while(i<units.length&&units[i].end<=pos)i++
   for(let j=i;j<units.length&&units[j].start<end;j++){
    const u=units[j]
    if(inNote){
     // Keep a note only at the beginning of a unit or after an established
     // hard-cut continuation. A separately headed section isn't an aside.
     const previous=units[j-1]
     if((u.start<=pos&&!u.text.slice(0,pos-u.start).trim())||
        (previous&&hardCut(previous,file.text)&&(previous.kind==='body'||notes.has(j-1))))notes.add(j)
    }else if(pass==='catalogue'||u.kind==='body'){
     confirmed+=file.text.slice(Math.max(u.start,pos),Math.min(end,u.end)).replace(/\s/gu,'').length
    }
   }
  }
  if(confirmed<100)return
 }

 return {file,units,start,titles,notices,notes,cuts}
}

export function excludeVerifiedCatalogue(s:Source){
 const context=numberedContext(s,'catalogue')
 if(context)for(const unit of context.units.slice(0,context.start))unit.kind='excluded'
 return context
}

export function prepareNumberedText(s:Source){
 const context=excludeVerifiedCatalogue(s)
 if(!context)return
 const {file,units,start,titles}=context
 const first=units[start].start
 const ranges=novelCleaningRanges(file.text,[...titles]).filter(([a])=>a>=first)
 if(!ranges.length)return
 const next=splitCleanedUnits(file,s.units,ranges)
 const projection=cleanedProjection(file,next.filter(u=>u.fileId===file.id),first)
 if(!projection)return
 const cuts=numberedStarHeadings(projection.text,projection.units,0)
 if(!cuts||cuts.length!==context.cuts.length||cuts.some((cut,i)=>cut.title!==context.cuts[i].title))return
 s.units=next
}

/** Only fill unknowns on a complete pass. Don't use newly inferred text as
 * evidence, or accept any chapter solely on its title or its boilerplate. */
export function resolveNumberedTextUnits(s:Source,covered:ReadonlySet<string>){
 const included=s.files.filter(f=>f.included)
 if(included.length===1&&s.units.some(u=>u.id.startsWith('clean-v1:'))){
  const file=included[0],units=s.units.filter(u=>u.fileId===file.id)
  const first=file.text.search(/^[☆★]、0*1(?!\d)/mu)
  const projected=cleanedProjection(file,units,first)
  if(!projected||!projected.units.every(u=>covered.has(u.id)))return
  resolveNumberedTextUnits({...s,files:[{...file,text:projected.text}],units:projected.units},covered)
  preserveBodySpacing(projected.units,new Set(covered))
  // When a removed terminal line alone separated the last blank run
  // from verified prose there is no right neighbour to consult.
  let tail=units.length
  while(tail>0&&units[tail-1].kind==='unknown'&&!units[tail-1].text.trim())tail--
  let left=tail
  while(left>0&&units[left-1].kind==='excluded')left--
  if(left<tail&&units[left-1]?.kind==='body')for(const u of units.slice(tail))u.kind='body'
  const kept=new Set(projected.units.filter(u=>u.kind==='body').map(u=>u.id))
  for(const u of units)if(u.kind==='unknown'&&kept.has(u.id))u.kind='body'
  return
 }
 const context=numberedContext(s,covered)
 if(!context)return
 const {file,units,start,titles,notices,notes}=context
 const keep:ImportUnit[]=[]
 for(let j=start;j<units.length;j++){
  const u=units[j]
  if(u.kind!=='unknown'||!u.text.trim())continue
  const headerOrNotice=[...u.text.matchAll(/[^\r\n]+/gu)].every(m=>{
   const line=m[0].trim(),pos=u.start+m.index
   if(!line)return true
   if(titles.has(pos))return true
   return (notices.get(line)?.size??0)>=3&&(pos===0||/[\r\n]/u.test(file.text[pos-1]))&&
    (pos+m[0].length===file.text.length||/[\r\n]/u.test(file.text[pos+m[0].length]))
  })
  if(headerOrNotice||notes.has(j)||mixedNotice(units,j,file.text,titles,notices))keep.push(u)
 }
 for(const u of keep)u.kind='body'
}
