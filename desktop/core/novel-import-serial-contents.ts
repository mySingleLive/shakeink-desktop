import {structuralLine,type PrintRow,type PrintSeries} from './novel-import-printed-series'

type Volume={name:string;end:number}
const chapter=/^# (第\s*(\d{1,5})\s*章\s+\S.{0,120})$/u
const possibleHeading=/^(?:#{1,6}\s*)?第\s*[\d一二三四五六七八九十百千〇零两]+\s*[章节回卷部]/u
const words=/^\*\*字数\*\*[:：]\s*(?:\d{1,7}|\d{1,3}(?:,\d{3}){1,2})\s*字$/u
const total=/^(?:约\s*)?\d{1,8}(?:\.\d+)?\s*万?\s*字$/u
const rule=/^\|(?:\s*:?-{3,}:?\s*\|){3}$/u
const decoration=/^[\p{Extended_Pictographic}\uFE0F\s]+/u
const label=(row:string)=>row?.replace(/^## /u,'').replace(decoration,'')
const compact=(value:string)=>value?.replace(/\s+/gu,'').replace('：',':')

// Require one exact link for every printed heading. Keep the preamble grammar
// deliberately narrow: a poem or an unrecognised credit is not a catalogue.
function catalogue(lines:string[]){
 const book=/^# 《([^《》]{1,80})》$/u.exec(lines[0])?.[1]
 if(!book)return
 const fields=new Map<string,string>()
 let i=1
 for(;i<lines.length&&lines[i]!=='---';i++){
  const m=/^(作者|类型|题材|主题|创作完成|完成日期|总章节|总字数)[:：]\s*([^。！？!?“”「」:：]{1,60})$/u.exec(lines[i])
  if(!m||fields.has(m[1]))return
  if((m[1]==='完成日期'||m[1]==='创作完成')&&!/^\d{4}[-年/]\d{1,2}[-月/]\d{1,2}日?$/u.test(m[2]))return
  fields.set(m[1],m[2].trim())
 }
 if(!fields.has('作者')||lines[++i]!=='## 目录')return
 const titles:string[]=[]
 while(++i<lines.length&&lines[i]!=='---'){
  const m=/^[-*] \[(# 第[^\]]{1,132})\]\(#第(\d{1,5})章\)$/u.exec(lines[i])
  if(!m||Number(m[2])!==titles.length+1||titles.length>=5000)return
  titles.push(m[1])
 }
 if(titles.length<3||compact(fields.get('总章节')??'')!==titles.length+'章')return
 const size=fields.get('总字数')
 if(!size||!total.test(size))return
 return {book,titles,size:compact(size),first:i+1}
}

// An end-of-chapter report can include spoilers, notes for future chapters
// and a writing prompt. Match the entire block, never skip to a closing line.
function report(lines:string[],n:number,count:number){
 let i=0
 if(!lines[i]?.startsWith('## '))return false
 const topic=/^(?:新增|本章|最新)?(反转|剧情|转折|情节|伏笔|线索)(?:总结|汇总|统计|梳理|报告)$/u.exec(label(lines[i++]))?.[1]
 if(!topic||!new RegExp('^\\|\\s*章节\\s*\\|\\s*'+topic+'\\s*\\|\\s*(?:出乎意料度|重要度|评级|评分|等级)\\s*\\|$','u').test(lines[i++])||!rule.test(lines[i++]))return false
 const items=new Set<string>()
 while(lines[i]?.startsWith('|')){
  const row=/^\|\s*第\s*(\d+)\s*章\s*\|\s*([^|。！？“”「」]{1,80}?)\s*\|\s*⭐{1,5}\s*\|$/u.exec(lines[i++])
  if(!row||Number(row[1])<1||Number(row[1])>n||!row[2].trim())return false
  if(Number(row[1])===n)items.add(row[2])
 }
 if(!items.size||lines[i++]!=='---')return false
 if(lines[i]?.startsWith('## ')&&/^(?:后续|后文|后续章节)(?:伏笔|线索|铺垫)$/u.test(label(lines[i]))){
  i++
  let k=0
  while(lines[i]!=='---'){
   const row=/^(\d+)\. \*\*([^*。！“”「」]{1,70})\*\* [-—] 第\s*(\d+)\s*章(?:揭示|揭晓|解答|揭开|现身|回收|出现)$/u.exec(lines[i++])
   if(!row||Number(row[1])!==++k||Number(row[3])<=n||Number(row[3])>count)return false
  }
  if(!k)return false
  i++
 }
 const status=/^\*\*(?:\p{Extended_Pictographic}\uFE0F?\s*)?(?:[\p{Script=Han}\w]{1,15}[，,]\s*)?第\s*(\d+)\s*章已完成(?:[，,](?:增加|加入|新增|设置)了?(?:多个|新的|重要|关键)?(反转|剧情|转折|情节|伏笔|线索))?[！!。]?\*\*$/u.exec(lines[i++])
 if(!status||Number(status[1])!==n||status[2]&&status[2]!==topic)return false
 if(lines[i++]?.replace(/[：:]$/u,'')!=='**主要'+topic+'**')return false
 for(const item of items){
  const bullet=/^[-*] ✅ ([^。！？“”「」]{1,80})$/u.exec(lines[i++])?.[1]
  if(!bullet)return false
  const key=bullet.replace(/（(?:最大|主要|重要|核心|关键)(?:反转|转折|剧情|情节|伏笔|线索)）$/u,'')
  if(key!==item&&!(key.startsWith(item.slice(0,4))&&key.endsWith(item.slice(-2))&&Math.abs(key.length-item.length)<=3))return false
 }
 const prompt=/^\*\*是否继续(?:创作|撰写|写作|写)第\s*(\d+)\s*章[？?]\*\*$/u.exec(lines[i++])
 if(!prompt||Number(prompt[1])!==n+1)return false
 if(/^(?:或者|还是)[您你]?想调整(?:角色设定|剧情|情节|剧情走向|情节走向)(?:或(?:剧情|情节)走向)?[？?]$/u.test(lines[i]))i++
 return lines[i]==='---'&&i+1===lines.length
}

function summary(lines:string[],book:string,size:string,count:number,ordinal:(s:string)=>number){
 let i=0
 if(!['**【总字数**:'+size+'】','**总字数**:'+size].includes(compact(lines[i++]))||lines[i++]!=='---')return
 if(!lines[i]?.startsWith('## ')||!/^(?:创作完成|全书|完结|作品)(?:总结|统计|报告|汇总)$/u.test(label(lines[i++])))return
 if(!/^\|\s*卷(?:名|数|次)\s*\|\s*章节(?:范围)?\s*\|\s*状态\s*\|$/u.test(lines[i++])||!rule.test(lines[i++]))return
 const volumes:Volume[]=[],names=new Set<string>()
 let end=0
 while(lines[i]?.startsWith('|')){
  const m=/^\|\s*第([一二三四五六七八九十百千零〇\d]+)卷[:：]\s*([^|。！？“”「」]{1,60}?)\s*\|\s*第\s*(\d+)\s*[-—–]\s*(\d+)\s*章\s*\|\s*(?:✅\s*)?已?完成\s*\|$/u.exec(lines[i++])
  if(!m||ordinal(m[1])!==volumes.length+1||!m[2].trim()||names.has(m[2])||Number(m[3])!==end+1||Number(m[4])<=end||Number(m[4])>count)return
  end=Number(m[4]);names.add(m[2]);volumes.push({name:m[2],end})
 }
 if(volumes.length<2||end!==count||compact(lines[i++])!=='**总章节**:'+count+'章'||compact(lines[i++])!=='**总字数**:'+size||lines[i++]!=='---')return
 const signed=/^\*\*(?:\p{Extended_Pictographic}\uFE0F?\s*)?《([^《》]{1,80})》(?:创作完成|全书完|已完结)[！!。]?\*\*$/u.exec(lines[i++])
 if(signed?.[1]!==book)return
 if(lines[i]==='---'&&i+1===lines.length)return volumes
}

export function serialContents(text:string,rows:PrintRow[],ordinal:(raw:string)=>number):PrintSeries|undefined{
 if(!rows[0]?.value.startsWith('# 《')||!text.includes('总章节'))return
 const lines=rows.map(r=>r.value),toc=catalogue(lines)
 if(!toc)return
 const {first,titles}=toc,count=titles.length
 const heads=rows.slice(first).filter(r=>possibleHeading.test(r.value)||structuralLine.test(r.value))
 if(heads.length!==count||heads[0].index!==first)return
 const tails:number[]=[],markers=new Map<number,{number:number;name:string}>()
 let groups:Volume[]|undefined
 for(const [i,head] of heads.entries()){
  const n=i+1,end=heads[n]?.index??rows.length
  if(head.value!==titles[i]||Number(chapter.exec(head.value)?.[2])!==n)return
  let at=head.index+1
  while(at<end&&!/^\*\*【(?:第.{1,12}[章卷]\s*完|全书完)】\*\*$/u.test(lines[at]))at++
  if(at===end||lines[at-1]!=='---'||text.slice(head.end,rows[at-1].start).trim().length<100)return
  tails.push(rows[at-1].start)
  const closed=/^\*\*【第([一二三四五六七八九十百千零〇\d]+)卷\s*完】\*\*$/u.exec(lines[at])
  if(n===count){if(lines[at++]!=='**【全书完】**')return}
  else if(closed)at++
  const finish=/^\*\*【第\s*(\d+)\s*章\s*完】\*\*$/u.exec(lines[at++])
  if(!finish||Number(finish[1])!==n||!words.test(lines[at++]))return
  if(closed){
   const label=/^\*\*【第([一二三四五六七八九十百千零〇\d]+)卷[:：](.{1,60}?)\s*[-—]\s*完】\*\*$/u.exec(lines[at++])
   if(!label||label[1]!==closed[1])return
   markers.set(n,{number:ordinal(label[1]),name:label[2]})
  }
  if(n===count)groups=summary(lines.slice(at),toc.book,toc.size,count,ordinal)
  else if(lines[at++]!=='---'||at!==end&&!report(lines.slice(at,end),n,count))return
 }
 if(!groups||markers.size!==groups.length-1)return
 const entries:PrintSeries['entries']=[],drops:PrintSeries['drops']=[[0,heads[0].start]]
 let group=0
 for(const [i,head] of heads.entries()){
  const {name,end}=groups[group]
  entries.push({volume:name,title:head.value.slice(2),lines:[head]})
  drops.push([tails[i],heads[i+1]?.start??text.length])
  if(i+1===end&&end<count){
   const mark=markers.get(end)
   if(!mark||mark.number!==group+1||mark.name!==name)return
   group++
  }
 }
 return {entries,drops}
}
