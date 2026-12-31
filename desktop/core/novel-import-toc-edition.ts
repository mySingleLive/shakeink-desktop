import {detectImportChapterCuts} from './novel-import-chapters'
import {volumeContents} from './novel-import-volume-contents'
import type {EditionLayout} from './novel-import-editions'

interface Line {start:number;end:number;value:string}
const boundary=/^\*{3}\s*(START|END) OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK ([^*]+?)\s*\*{3}$/iu
const contents=/^(?:TABLE OF )?CONTENTS$/iu
const marker=/^(?:prologue|epilogue)$/iu
const roman=/^[IVXLCDM]+$/u
const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase()

// The outside matter must be identifiable even when a story quotes release markers.
// A plain double-bounded edition may have no material outside the declarations.
function paragraphs(text:string){
 return text.trim().replace(/\r\n?/gu,'\n').split(/\n[ \t]*\n+/u)
}
function releaseHeader(text:string,name:string,author:string){
 if(!text.trim())return true
 const [first,...rest]=paragraphs(text)
 const intro=/^The Project Gutenberg E-?Book of (.+)$/iu.exec(first)?.[1]
 if(!intro||!same(intro,name+', by '+author)&&!same(intro,name))return false
 let titleSeen=false,authorSeen=false
 for(const paragraph of rest){
  const notice=paragraph.replace(/\s+/gu,' ')
  if(/^This e-?Book is for the use of /iu.test(notice)&&/project gutenberg licen[cs]e/iu.test(notice)&&
     /\bgutenberg\.(?:org|net)\b/iu.test(notice))continue
  for(const row of paragraph.split('\n')){
   const value=row.trim()
   if(!value)continue
   if(/^Title:\s+/iu.test(value)){
    if(titleSeen||!same(value.replace(/^Title:\s+/iu,''),name))return false
    titleSeen=true
   }else if(/^Author:\s+/iu.test(value)){
    if(authorSeen||!same(value.replace(/^Author:\s+/iu,''),author))return false
    authorSeen=true
   }else if(/^Most recently updated: [a-z]+ \d{1,2}, \d{4}$/iu.test(value)||
            /^Other information and formats: (?:https?:\/\/)?www\.gutenberg\.org\/ebooks\/\d+$/iu.test(value))continue
   else if(!/^(?:Release Date:|Language:|Character set encoding:|\[?Last Updated:|Credits:|Produced by )/iu.test(value))return false
  }
 }
 return titleSeen&&authorSeen
}

function releaseFooter(text:string){
 if(!text.trim())return true
 const license=/^THE FULL PROJECT GUTENBERG[™®]? LICEN[CS]E[ \t]*$/imu.exec(text)
 if(!license)return false
 // Older files also have an archive notice ahead of the full license.
 const archive=text.slice(0,license.index).trim()
 if(archive){
  const blocks=paragraphs(archive).map(p=>p.replace(/\s+/gu,' '))
  const legacy=/^\*{3,}\s*This file\b[^*]*\*{3,}/iu.test(blocks[0])
  if(!legacy&&!/^Updated editions\b/iu.test(blocks[0]))return false
  if(!/^Start:?\s+full licen[cs]e$/iu.test(blocks.at(-1)!))return false
  for(const p of blocks.slice(legacy?1:0,-1)){
   if(!/^Updated editions\b/iu.test(p)&&!(/Project Gutenberg/iu.test(p)&&/copyright|licen[cs]e/iu.test(p)))return false
  }
 }
 const terms=text.slice(license.index+license[0].length).trim().replace(/\s+/gu,' ')
 return /^Please read this before you distribute or use this work\b/iu.test(terms)&&
  /\bgutenberg\.(?:org|net)\b/iu.test(terms)&&/(?:newsletter|new e-?books)\.$/iu.test(terms)
}

/** Narrowly recognize a release with a title page and a fully corroborated table
 * of contents. All intervals point into the original text, including indentation. */
export function tocEdition(text:string):EditionLayout|undefined{
 if(!/^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK /imu.test(text))return
 const lines:Line[]=[],marks:{index:number;kind:string;name:string}[]=[]
 for(const m of text.matchAll(/[^\r\n]+/gu)){
  const value=m[0].trim()
  if(!value)continue
  const match=boundary.exec(value)
  if(match)marks.push({index:lines.length,kind:match[1].toUpperCase(),name:match[2]})
  lines.push({start:m.index,end:m.index+m[0].trimEnd().length,value})
 }
 const [open,close]=marks
 if(marks.length!==2||open.kind!=='START'||close.kind!=='END'||!same(open.name,close.name))return
 const toc=lines.findIndex(l=>contents.test(l.value))
 if(toc<=open.index||toc>=close.index)return
 const page=lines.slice(open.index+1,toc)
 const name=page[0]?.value,byline=page.at(-1)?.value.match(/^by\s+(.+)$/iu)
 if(!name||!same(name,open.name)||!byline||page.length<2||page.length>3)return
 // A stand-alone secondary title is permitted, never an arbitrary preface.
 if(page.length===3&&/^(?:(?:the|a|an)\s+)?(?:preface|prologue|epilogue|appendix|foreword|introduction|afterword|chapter|book|volume|part)\b/iu.test(page[1].value))return
 if(page.length===3&&!/^\p{Lu}[\p{L}’'-]*(?: (?:\p{Lu}[\p{L}’'-]*|and|in|a|of|the|to|or))*$/u.test(page[1].value))return
 if(!releaseHeader(text.slice(0,lines[open.index].start),name,byline[1]))return
 if(!releaseFooter(text.slice(lines[close.index+1]?.start??text.length)))return
 let stop=close.index
 for(let i=toc+1;i<close.index;i++){
  const end=/^End of (?:the |this )?Project Gutenberg E-?Book of (.+)$/iu.exec(lines[i].value)
  if(!end)continue
  if(i!==close.index-1||!same(end[1],name+', by '+byline[1]))return
  stop=i
 }

 if(/^(?:volume|part|book)\s/iu.test(lines[toc+1].value))return volumeContents(lines,toc+1,stop)

 // Use a heading-only copy for the existing canonical Roman order check.
 // Printed spacing between an ordinal and its subtitle may vary.
 const entries:{label:string;title:string}[]=[]
 let index=toc+1
 if(/^prologue$/iu.test(lines[index].value)){
  const label=lines[index++].value
  entries.push({label,title:label})
 }
 while(index<stop){
  const title=lines[index].value,match=/^([IVXLCDM]+) \S/u.exec(title)
  if(!match)break
  if(title.length>300||/[\u0000-\u001f]/u.test(title))return
  entries.push({label:match[1],title})
  index++
 }
 if(index<stop&&/^epilogue$/iu.test(lines[index].value)){
  const label=lines[index++].value
  entries.push({label,title:label})
 }
 if(index>=stop||entries.filter(e=>roman.test(e.label)).length<2||
    detectImportChapterCuts(entries.map(e=>e.label).join('\n\n')).diagnostic)return
 const start=lines[index].start,cuts:EditionLayout['cuts']=[]
 for(const {label,title} of entries){
  if(index>=stop||lines[index].value!==label)return
  cuts.push({start:lines[index++].start-start,title})
  if(roman.test(label)&&(index>=stop||label+' '+lines[index++].value!==title))return
  const first=index
  while(index<stop&&!roman.test(lines[index].value)&&!marker.test(lines[index].value))index++
  if(index===first)return
 }
 if(index!==stop)return
 return {start,end:lines[stop].start,cuts}
}
