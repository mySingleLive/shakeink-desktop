// Physical rows are kept until the entire sequence has been verified.
// Offsets used for publication always refer to the surviving copy.
export type PrintRow={value:string;start:number;end:number;index:number}
export type PrintEntry={volume?:string;title:string;lines:PrintRow[]}
export type PrintSeries={entries:PrintEntry[];drops:[number,number][]}
type Token={row:PrintRow;type:'chapter'|'volume';number:number;style:string;echo?:PrintRow}
export const structuralLine=/^(?:#{1,6}\s*)?(?:\*{1,2}|_{1,2}|【)?(?:[◆◇●○★☆]|第[\d零〇一二三四五六七八九十百千万廿卅两壹贰貳叁參肆伍陆陸柒捌玖拾佰仟 　]{1,20}[章回节卷部]|(?:[\p{Script=Han}]{1,5}字)?卷之?[一二三四五六七八九十壹贰貳叁參肆伍陆陸柒捌玖拾佰仟\d—])/u
const numbered=/^([◆◇●○★☆]?)(?:([\p{Script=Han}]{1,5}字)?卷之?([一二三四五六七八九十百千〇零两廿卅\d]+|—)|第([零〇一二三四五六七八九十百千两廿卅\d]+)([章回节])([^，,。！；;！？!?：:“”「」\t]{0,90}))$/u
const book=/^#\s+([\p{Script=Han}]{2,24})$/u
const byline=/^([\p{Script=Han}]{2,24})\s+(?:唐|宋|元|明|清|民国|近代)\s+[\p{Script=Han}]{2,12}$/u
const collection=/^[\p{Script=Han}]{1,6}集$/u
function caption(rows:PrintRow[],i:number){
 const line=rows[i]
 if(!line||!/^(?:诗|词|詩|詞)(?:曰)?[：:]$/u.test(rows[i+1]?.value))return
 if(!/^[\p{Script=Han} 　]{12,32}$/u.test(line.value))return
 const [a,...b]=line.value.split(/\s+/u)
 return a.length>=6&&a.length<=10&&a.length===b.join('').length
}
// A separate line of verse is not enough to infer a missing heading.
// Require the surrounding ordinal gap, the same paired caption followed
// by a poetry label and a signed introduction at a new volume.
export function printedSeries(rows:PrintRow[],ordinal:(s:string)=>number):PrintSeries|undefined{
 if(rows.length<8)return
 const name=book.exec(rows[0].value)?.[1]
 const credit=byline.exec(rows[name?1:0].value)?.[1]
 const named=!!name&&credit!==name
 if(!name&&!credit)return
 const tokens:Token[]=[],drops:[number,number][]=[]
 const labels=new Set<string>()
 let groups=0,chapters=0,vEcho=0,cEcho=0
 for(const row of rows){
  const x=row.value
  const m=x.length<=120?numbered.exec(x):null
  let token:Token
  if(named&&collection.test(x)){
   if(rows[row.index-1]?.value!==name||labels.has(x))return
   labels.add(x)
   drops.push([rows[row.index-1].start,row.start])
   token={row,type:'volume',number:groups+1,style:'named'}
  }else{
   if(!m){
    // Reject a partial outline, even when the unsupported heading comes
    // after the last numbered chapter and cannot create a detectable gap.
    if(structuralLine.test(x))return
    continue
   }
   const raw=m[3]??m[4]
   const number=raw==='—'?1:/^[〇零一二三四五六七八九]{2,5}$/u.test(raw)?
    Number([...raw].map(c=>'零一二三四五六七八九'.indexOf(c==='〇'?'零':c)).join('')):ordinal(raw)
   if(!number||named&&(m[3]||m[1]||m[6]))return
   token={row,type:m[3]?'volume':'chapter',number,style:m[1]+(m[3]?(m[2]?'字卷':'卷'):m[5])}
  }
  const last=tokens.at(-1)
  if(last&&last.row.index===row.index-1&&last.row.value===x){
   if(last.echo||named)return
   last.echo=row
   if(last.type==='chapter')cEcho++;else vEcho++
   continue
  }
  if(token.type==='volume')groups++;else chapters++
  tokens.push(token)
  if(chapters>5000||groups>5000)return
 }
 if(groups<2||chapters<3||tokens[0]?.type!=='volume'||tokens.at(-1)?.type!=='chapter')return
 if(!named){
  if(tokens[0].row.index!==(name?2:1))return
  if(!tokens[0].style.endsWith('字卷')&&!(vEcho>=2&&cEcho>=2))return
 }
 // A lone echo can also be the first line of the story. Only systematic
 // multiple printing warrants removing a copy, independently for each kind.
 const repeated={volume:vEcho>=2&&vEcho*2>=groups,chapter:cEcho>=2&&cEcho*2>=chapters}
 drops.unshift([0,rows[named?1:tokens[0].row.index].start])
 const entries:PrintEntry[]=[]
 let pending:PrintRow|undefined,volume='',v=0,n=0,recovered=false
 const styles=new Map<string,string>()
 for(const token of tokens){
  const {type,number,style,echo}=token
  let row=token.row
  if(styles.has(type)&&styles.get(type)!==style)return
  styles.set(type,style)
  if(echo&&repeated[type]){
   drops.push([row.start,echo.start])
   row=echo
  }
  if(type==='volume'){
   if(pending||number!==++v||echo&&!repeated.volume)return
   pending=row;volume=row.value
   continue
  }
  if(named&&pending){
   const possible=rows.slice(pending.index+1,row.index).filter(r=>caption(rows,r.index))
   if(possible.length){
    const candidate=possible[0]
    if(recovered||possible.length!==1||!n||number!==n+2||
       !/^[\p{Script=Han}]{2,12}[题題署]$/u.test(rows[candidate.index-1].value))return
    entries.push({volume,title:candidate.value,lines:[pending,candidate]})
    recovered=true;n++;pending=undefined
   }
  }
  if(number!==n+1&&!(pending&&number===1&&!recovered))return
  n=number
  const lines=pending?[pending,row]:[row]
  let title=row.value
  if(named){
   if(!caption(rows,row.index+1))return
   const subtitle=rows[row.index+1]
   lines.push(subtitle)
   title+=' '+subtitle.value
  }
  entries.push({volume,title,lines})
  pending=undefined
 }
 if(entries.length<=5000)return {entries,drops}
}
