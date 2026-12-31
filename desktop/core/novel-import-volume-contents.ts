import type {EditionLayout} from './novel-import-editions'

type Line={start:number;end:number;value:string}
type Entry={label:string;number:number;style:string;subtitle:string}
type Section={heading:Entry;chapters:Entry[]}

const fold=(s:string)=>s.trim().replace(/\s+/gu,' ').toLowerCase()
const ordinals='first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ')
const cardinals='one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')
const romanValues:Record<string,number>={I:1,V:5,X:10,L:50,C:100,D:500,M:1000}
function ordinal(raw:string){
 if(/^[1-9]\d{0,4}$/u.test(raw))return {number:Number(raw),style:'decimal'}
 const word=ordinals.indexOf(raw.toLowerCase())
 if(word>=0)return {number:word+1,style:'word'}
 const cardinal=cardinals.indexOf(raw.toLowerCase())
 if(cardinal>=0)return {number:cardinal+1,style:'cardinal'}
 const s=raw.toUpperCase()
 if(!/^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/u.test(s))return
 let number=0
 for(let i=0;i<s.length;i++){
  const n=romanValues[s[i]]
  number+=n<romanValues[s[i+1]]?-n:n
 }
 return {number,style:'roman'}
}

function entry(value:string):Entry|undefined{
 const match=/^(chapter|volume|part|book)\s+(?:the\s+)?([a-z]+|\d+)(?=$|[\s.:—–-])(.*)$/iu.exec(value)
 if(!match)return
 const n=ordinal(match[2])
 if(!n)return
 const label=match[1].toLowerCase()
 let subtitle=match[3].trim().replace(/^(?:\.|:|--?|—|–)\s*/u,'')
 if(label!=='chapter')subtitle=subtitle.replace(/\.$/u,'')
 return {label,...n,subtitle}
}

export function isPrintedChapterLabel(value:string){
 const item=entry(value)
 return item?.label==='chapter'&&!item.subtitle
}
const matches=(a:Entry,b:Entry)=>a.label===b.label&&a.number===b.number&&a.style===b.style
const terminal=/^(?:FINIS|THE END)\.?$/iu
function closesVolume(line:string,volume:Entry){
 const match=/^(?:the\s+)?end\s+of\s+(?:the\s+)?(?:(book|part|volume)\s+([a-z]+|\d+)|([a-z]+|\d+)\s+(book|part|volume))\.?$/iu.exec(line)
 return !!match&&(match[1]??match[4]).toLowerCase()===volume.label&&ordinal(match[2]??match[3])?.number===volume.number
}
const headingLike=(s:string)=>{
 const value=s.replace(/^["“‘'«]\s*/u,'')
 return /^(?:chapter\b|(?:book|part|volume)\s+(?:the\s+)?(?:\d+|[ivxlcdm]+)\b|(?:prologue|epilogue|preface|introduction|foreword|afterword|contents|appendix)(?:$|:|\s+[—–-]))/iu.test(value)||
  !!entry(value)||terminal.test(value)
}

/** A directory ends at the second appearance of the first volume label.
 * A single pass then reconciles every chapter against actual source headings,
 * retaining the complete physical lines at the start of each volume. */
export function volumeContents(lines:Line[],index:number,stop:number):EditionLayout|undefined{
 const sections:Section[]=[],names=new Set<string>()
 while(index<stop){
  const item=entry(lines[index].value)
  if(!item)return
  if(item.label==='chapter'){
   const list=sections.at(-1)?.chapters
   if(!list||item.number!==list.length+1||list.length&&item.style!==list[0].style)return
   list.push(item)
  }else{
   if(item.number===1&&sections.length)break
   if(item.number!==sections.length+1)return
   if(sections.length&&(item.label!==sections[0].heading.label||item.style!==sections[0].heading.style))return
   if(item.subtitle){
    const key=fold(item.subtitle)
    if(names.has(key))return
    names.add(key)
   }
   sections.push({heading:item,chapters:[]})
  }
  index++
 }
 if(index>=stop||sections.length<2||sections.some(s=>!s.chapters.length))return

 const start=lines[index].start,end=lines[stop].start,cuts:EditionLayout['cuts']=[]
 const volumeEndings:{start:number;end:number}[]=[]
 let terminator:number|undefined
 if(terminal.test(lines[stop-1].value)){
  stop--
  terminator=lines[stop].start-start
 }
 for(const section of sections){
  if(index>=stop)return
  const volumeLine=lines[index++],volume=volumeLine.value,printed=entry(volume)
  if(!printed||!matches(printed,section.heading)||fold(printed.subtitle)!==fold(section.heading.subtitle))return
  if(volume.length>300||/[\u0000-\u001f]/u.test(volume))return
  for(const chapter of section.chapters){
   if(index>=stop)return
   const line=lines[index++],heading=entry(line.value)
   if(!heading||!matches(heading,chapter))return
   let title=line.value,headingEnd=line.end
   if(!heading.subtitle&&chapter.subtitle){
    if(index>=stop||headingLike(lines[index].value)||fold(lines[index].value)!==fold(chapter.subtitle))return
    title+=' '+lines[index].value
    headingEnd=lines[index++].end
   }else if(fold(heading.subtitle)!==fold(chapter.subtitle))return
   if(title.length>300||/[\u0000-\u001f]/u.test(title))return
   const first=chapter.number===1?volumeLine:line
   cuts.push({start:first.start-start,title,volume,headingEnd:headingEnd-start})
   let letters=0
   while(index<stop&&!headingLike(lines[index].value)){
    // An independently matched closing line belongs to the preceding volume.
    // Do not count it as prose or remove it from the published chapter.
    if(chapter.number===section.chapters.length&&(index+1===stop||headingLike(lines[index+1].value))&&
       closesVolume(lines[index].value,section.heading)){
     volumeEndings.push({start:lines[index].start-start,end:lines[index].end-start})
     index++
     break
    }
    if(letters<10)letters+=lines[index].value.match(/\p{L}/gu)?.length??0
    index++
   }
   if(letters<10)return
  }
 }
 if(index!==stop)return
 return {start,end,cuts,...(terminator===undefined?{}:{terminator}),...(volumeEndings.length?{volumeEndings}:{})}
}
