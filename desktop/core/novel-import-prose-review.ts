import {importSourceUnits} from './novel-import'
import {verifiedEdition} from './novel-import-editions'
import {analyzeImportHierarchy,importHeadingTitle,importHeadingNarrative} from './novel-import-hierarchy'
import {numberedStarHeadings} from './novel-import-numbered-text'
import type {ImportSession,ImportUnit} from '../shared/novel-import'

// Restrict model sampling to substantial, consistently numbered manuscripts.
// A short or ambiguous source retains the ordinary per-unit classifier.
const MIN_LENGTH=24000
const MIN_CHAPTERS=6
const SECTIONS=3
const profiles=/^(?:(?:人物|角色|主角|配角)(?:介[绍紹]|[简簡]介|[设設]定|小?[档檔]案|信息|志|[资資][讯訊]|小[传傳]|[关關][系係]|[资資]料|表|卡)|[资資]料)/u
const annotations=/^(?:作者(?:按|注|附言|[声聲]明|[备備][注註]|感言|留言|附[记記]|有[话話]|[说說]明|[后後][记記]|的[话話])|附[录錄表]|[读讀]者(?:群|留言|[须須]知)|[创創]作[后後][记記]|[后後][记記]|目[录錄]|上架感言|完本感言|[创創]作[说說]明)/u
const planning=/^(?:(?:全[书書]|[剧劇]情|章[节節])?大[纲綱]|[细細章][纲綱]|[剧劇]情(?:梗概|[线線])|(?:[内內]容|作品)?[简簡]介|文案|[设設]定[集卡]|世界[观觀]|世界[设設]定|文[风風]|[写寫]作[风風]格|伏[笔筆]表|金手指|情[绪緒]坐[标標]|[时時][间間][线線]|世界[线線]|[叙敘]事[线線]|(?:[开開]篇|故事|背景|情[节節]|作品)[设設]定)/u
const field=/^(?:附件|角色|人物|姓名|年[龄齡]|性[别別]|身份|外貌|[职職][业業]|性格|[设設]定|世界|[场場]景|地[点點]|道具|物品|伏[笔筆]|主[题題]|爽[点點]|[泪淚][点點]|作者|[书書]名|[标標][签籤])(?:[资資]料|[设設]定|[档檔]案|清[单單]|列表|卡|[：:】〕）)\]\s]|$)/u
const english=/^(?:appendix|characters?|outline|synopsis|notes?|contents|worldbuilding)\b/iu
const supplemental=/^(?:(?:主要|主要登[场場]|[出登][场場])(?:角色|人物)|(?:人物|角色)(?:名[录錄]|[关關][系係][图圖]?|列表|清[单單])|(?:故事|情[节節]|[剧劇]情|全[书書]|[内內]容|作品)(?:介[绍紹]|梗概|概要|提要|摘要|[简簡]介|[规規][划劃])|(?:[书書][写寫]|[写寫]作|[创創]作|作者)(?:[笔筆][记記]|手[记記]|提[纲綱])|[资資]料[汇彙][总總]|[章卷]目表|[书書]目|[编編]者按)/u
function material(line:string){
 if(field.test(line)||english.test(line)||/^(?:作者[说說]|作[话話])(?:[：:】〕）)\]\s]|$)/u.test(line))return true
 const marker=supplemental.exec(line)??profiles.exec(line)??annotations.exec(line)??planning.exec(line)
 if(!marker)return false
 const suffix=line.slice(marker[0].length)
 return !suffix||/^[：:】〕）)\]\s]/u.test(suffix)||!/[。！？!?]/u.test(suffix)
}
const heading=/^(?:[☆★]、\d|第\s*[零〇一二三四五六七八九十百千万两\d０-９]+\s*[卷部册篇编章回节目集]|卷之?[零〇一二三四五六七八九十百千万两\d０-９]+|[上中下][部卷]|序章|楔子|尾声|番外|chapter\s+\d)/iu
const decoration=/^[●○■□「『《〈‧▷▶◇◎※\s>【〔—\[（(*_#·•◆+\-]+/u
function looksLikeHeading(line:string){
 if(!heading.test(line)||importHeadingNarrative(line))return false
 return !/^第[零〇一二三四五六七八九十百千万两\d０-９]+集[^\s，,、:：].*[。！？!?]$/u.test(line)
}
function containsReference(title:string){
 const plain=title.replace(decoration,'').replace(/^[☆★]+(?!、\d)/u,'').replace(decoration,'')
  .replace(/^[\d０-９一二三四五六七八九十]{1,6}[.、)）\]】〕]\s*/u,'').replace(decoration,'')
 const subtitle=plain.replace(heading,'').replace(/^[\d０-９\s:：、，,._\-]+/u,'').replace(decoration,'')
 return material(plain)||material(subtitle)||plain!==title&&looksLikeHeading(plain)
}
const sentences=(text:string)=>(text.match(/[。！？!?]/gu)??[]).length

/** Compare the original scanner output BEFORE deterministic catalogue/note exclusions. */
export function canReviewOriginal(s:ImportSession){
 const file=s.files[0]
 if(s.files.length!==1||!file.included||file.error||file.requiresEncodingConfirmation||file.parts?.length||
    !['txt','md'].includes(file.format)||file.text.length<MIN_LENGTH||s.workingRevision!==0||
    s.chapterDetection?.mode==='manual'||s.wizard?.structure||s.wizard?.chapterSelection||s.wizard?.grantedChapters)return false
 if(s.units.some(u=>u.kind!=='unknown'&&u.kind!=='body'&&u.kind!=='excluded'))return false
 const original=importSourceUnits(file)
 return original.length===s.units.length&&original.every((u,i)=>{
  const v=s.units[i]
  return u.id===v.id&&u.kind===v.kind&&u.fileId===v.fileId&&u.start===v.start&&u.end===v.end&&u.part===v.part&&u.text===v.text
 })
}

/** Inspect the entire retained source, including lines spanning unit boundaries.
 * The returned units are unmodified source ranges, never summaries or excerpts
 * assigned the id of a larger range. No classification changes here. */
export function analyzeProseReview(s:ImportSession){
 const file=s.files[0]
 if(s.files.length!==1||!file.included||s.workingRevision!==0||s.chapterDetection?.mode==='manual')return
 const units:ImportUnit[]=[],projected:ImportUnit[]=[]
 let cursor=0,length=0
 for(const u of s.units){
  if(u.fileId!==file.id||u.start!==cursor||u.end<=cursor||u.text!==file.text.slice(cursor,u.end))return
  cursor=u.end
  if(u.kind==='excluded')continue
  if(u.kind!=='unknown'&&u.kind!=='body')return
  units.push(u)
  projected.push({...u,start:length,end:length+u.text.length})
  length+=u.text.length
 }
 if(cursor!==file.text.length||length<MIN_LENGTH)return
 const text=units.map(u=>u.text).join('')
 const edition=verifiedEdition(s)
 if(edition&&(edition.chinese?.roster||edition.body!==text||edition.layout.generatedOpening))return
 const stars=edition?undefined:numberedStarHeadings(text,projected,0)
 const regular=edition||stars?undefined:analyzeImportHierarchy(text,true)
 const cuts=edition?.headings??stars??regular?.cuts
 if(!cuts||cuts.length<MIN_CHAPTERS||cuts[0].start!==0)return
 const starts=regular?.starts??new Set(cuts.map(c=>c.start))
 if(regular&&!starts.has(text.search(/[^\r\n]/u)))return
 // A provider outage must not lower the threshold for classification.
 // Only an unambiguous series can qualify for independent recognition.
 let independent=!edition
 for(const [i,cut] of cuts.entries()){
  const chapter=text.slice(cut.start,cuts[i+1]?.start??length)
  const compact=chapter.replace(/\s/gu,''),stops=sentences(chapter)
  if(compact.length<500||stops<6)return
  if(independent){
   const lines=chapter.split(/[\r\n]+/u).filter(line=>line.trim().length>15&&/[。！？!?]/u.test(line))
   const han=compact.match(/\p{Script=Han}/gu)??[]
   if(compact.length<1200||stops<20||lines.length<8||han.length<compact.length/2||new Set(han).size<70)independent=false
  }
 }
 const samples:ImportUnit[]=[],blocked=new Set<number>()
 let index=0,fields=0
 for(const match of text.matchAll(/^[^\r\n]+/gmu)){
  const start=match.index,raw=match[0].trim()
  if(!raw)continue
  const title=importHeadingTitle(raw)
  if(containsReference(title)||/^(?:```|~~~|\|)|\|[^|]+\||https?:\/\/|www\./iu.test(raw))return
  // Adjacent key/value rows are evidence of a table even without a label.
  fields=/^[\p{Script=Han}]{1,10}[:：](?![“「])/u.test(title)&&!/[。！？!?…]/u.test(title)?fields+1:0
  if(fields>=2)return
  const printed=looksLikeHeading(title)||/^#/u.test(raw)&&!/^#+$/u.test(raw)
  if(!edition&&!starts.has(start)&&printed)return
  if(printed||starts.has(start)){
   while(index<units.length&&projected[index].end<=start)index++
   for(let i=index;i<units.length&&projected[i].start<start+match[0].length;i++)blocked.add(i)
  }
 }
 for(const [i,u] of units.entries()){
  const start=projected[i].start
  if(blocked.has(i)||u.text.trim().length<160||sentences(u.text)<3)continue
  const section=Math.floor(start*SECTIONS/length)
  if(!samples[section]||u.text.length<samples[section].text.length)samples[section]=u
 }
 if(samples.filter(Boolean).length===SECTIONS)return {samples,independentCuts:independent?cuts:undefined}
}

export function proseReviewSamples(s:ImportSession):ImportUnit[]|undefined{
 return analyzeProseReview(s)?.samples
}
