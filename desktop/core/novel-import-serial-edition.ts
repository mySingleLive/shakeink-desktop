import {structuralLine,type PrintRow,type PrintSeries} from './novel-import-printed-series'

const serialHeading=/^#{1,2} +(第 *(\d{1,5}) *章 +([^\t]{1,100}))$/u
const endLabel=/^\*（第([〇一二三四五六七八九十百千零\d]+)章完）\*$/u
const endCount=/^\*第 *(\d{1,5}) *章完 *· *字数[：:] *约? *[\d,]+ *字(?: *· *[\p{Script=Han}]{1,8}[：:] *\d+ *个)?\*$/u
const endBook=/^\*《[^《》\r\n]{1,60}》全书完 *· *总字数[：:] *约? *[\d.,]+ *万?字(?: *· *创作时间[：:] *[\d年月日 .—-]{1,50})?\*$/u
const endText=/^\*{2}—+ *全文完 *—+\*{2}$/u
const commentary=/^# +(?:AI *)?作者(?:注释|附注|说明)[：:]/u

/** A second set of numbered titles can be notes or an entire second
 * novel. Require an explicit closing signature, an author-note heading
 * and a replay of the same titles before excluding those notes. */
export function serialEdition(text:string,rows:PrintRow[],ordinal:(raw:string)=>number):PrintSeries|undefined{
 if(!text.includes('章完')||!rows.length)return
 const notes=rows.findIndex(r=>commentary.test(r.value))
 const body=notes<0?rows:rows.slice(0,notes)
 const heads=body.filter(r=>structuralLine.test(r.value)&&!endCount.test(r.value))
 if(heads.length<3||heads.length>5000)return
 const first=heads[0]
 const drops:PrintSeries['drops']=[],entries:PrintSeries['entries']=[]
 let end:number
 const numbered=notes<0
 if(numbered){
  if(first.index!==0)return
  let last=body.length-1
  if(/^\*感谢(?:阅读|支持|(?:参与|共同|陪伴|一同)?创作)[！!。]?\*$/u.test(body[last].value))last--
  if(!endBook.test(body[last]?.value)||body[last-1]?.value!=='---')return
  end=last-1
 }else{
  const title=/^# +([\p{Script=Han}]{2,30})$/u.exec(rows[first.index-1]?.value)?.[1]
  const signature=/^\*《([^《》]+)》 *· *[^*。！？]{1,60} *· *\d{4}年[^*。！？]{0,12}\*$/u.exec(body.at(-1)!.value)
  if(!title||signature?.[1]!==title||!endText.test(body.at(-2)?.value??'')||
     first.index>1&&!/^# +(作者序|序言|前言)[：: ]/u.test(rows[0].value))return
  drops.push([rows[first.index-1].start,first.start])
  end=body.length-2
  const appendix=rows.slice(notes+1)
  if(!/^\*\d{4}年\d{1,2}月\d{1,2}日\*$/u.test(appendix.at(-1)?.value??'')||
     !/^—— *[^。！？，：]{1,24}$/u.test(appendix.at(-2)?.value??''))return
  // Reject other sections, dialogue or untitled sequels in the appendix.
  for(const {value} of appendix){
   if(/^"[\p{Script=Han}a-zA-Z]{1,12}"(?:是|指|意为|表示)/u.test(value))continue
   if(serialHeading.test(value)||/^## (?:总论|导读|后记|结语)[：:]/u.test(value))continue
   if(/^(?:#|[“「『"]|番外|后续篇|续篇)/u.test(value)||structuralLine.test(value))return
  }
  const repeated=appendix.filter(r=>/^#+\s*第\s*[\d一二三四五六七八九十百千〇零 ]+章/u.test(r.value))
  if(repeated.length!==heads.length||repeated.some((r,i)=>{
   const m=serialHeading.exec(r.value)
   return !m||Number(m[2])!==i+1||m[3]!==serialHeading.exec(heads[i].value)?.[3]
  }))return
 }
 for(const [i,row] of heads.entries()){
  const m=serialHeading.exec(row.value)
  if(!m||Number(m[2])!==i+1)return
  const next=heads[i+1]
  let boundary=end
  if(next){
   const closing=rows[next.index-1]
   const n=numbered?endCount.exec(closing.value):endLabel.exec(closing.value)
   if(!n||ordinal(n[1])!==i+1)return
   boundary=closing.index
   if(numbered&&rows[--boundary]?.value!=='---')return
  }
  if(boundary<=row.index)return
  for(let p=row.index+1;p<boundary;p++){
   const value=rows[p].value
   if(endCount.test(value)||endLabel.test(value)||endText.test(value)||endBook.test(value))return
  }
  drops.push([rows[boundary].start,next?.start??text.length])
  entries.push({title:m[1],lines:[row]})
 }
 return {entries,drops}
}
