import {CHARACTER_DESCRIPTION_LIMIT,characterProse} from '../../src/lib/ai/character-writing'
import {walkTokens} from 'marked'
import type {CharacterDraft} from '../core/novel-import-character-depth'

const limit=CHARACTER_DESCRIPTION_LIMIT
const closing:Record<string,string>={'“':'”','‘':'’','「':'」','『':'』','（':'）','《':'》','(':')'}
const closers=new Set(Object.values(closing))

/** Only split at complete sentences outside paired punctuation and emphasis.
 * An uncertain boundary makes the paragraph indivisible. */
function sentences(raw:string){
 const parts:string[]=[],stack:string[]=[]
 let start=0
 for(const match of raw.matchAll(/\*\*|[“”‘’「」『』（）《》()]|[。！？!?]+[”’」』）》)]*\s*/gu)){
  const token=match[0]
  if(token==='**'){if(stack.at(-1)==='**')stack.pop();else stack.push(token);continue}
  if(closing[token]){stack.push(closing[token]);continue}
  for(const ch of token)if(closers.has(ch)&&stack.pop()!==ch)return []
  if(!stack.length&&/^[。！？!?]/u.test(token)){
   const end=match.index+token.length
   if(end<raw.length&&closers.has(token.at(-1)!))continue // attribution after direct speech
   parts.push(raw.slice(start,end));start=end
  }
 }
 return start===raw.length?parts:[]
}

function shorten(text:string){
 const parsed=characterProse(text)
 // Protect whole tables, quotes and complex markup. Ordinary prose and
 // single-line list items can be shortened without changing their structure.
 const parts:string[]=[],sections:number[][]=[[]]
 function prose(raw:string){
  const safe=!/["`\\_<>\[\]~*#]/u.test(raw.replaceAll('**',''))
  const units=safe?sentences(raw):[]
  if(!units.length){parts.push(raw);return}
  for(const unit of units){
   sections.at(-1)!.push(parts.length)
   parts.push(unit)
  }
 }
 for(const block of parsed.blocks){
  if(block.type==='heading')sections.push([])
  if(block.type==='paragraph'&&block.tokens?.every(t=>t.type==='text'||t.type==='strong')){
   prose(block.raw);continue
  }
  if(block.type==='list'){
   const lines=block.raw.split(/(?<=\n)/u)
   if(lines.every(line=>/^(?:[-+]|\d+[.)])\s/u.test(line))){
    for(const line of lines){sections.push([]);prose(line)}
    sections.push([]);continue
   }
  }
  parts.push(block.raw)
 }
 if(parts.join('')!==text)return text
 const candidates=sections.map(section=>section.slice(1,-1).filter(i=>!parts[i].includes('**')))
 let length=text.length
 while(length>limit){
  const longest=candidates.reduce((a,b)=>a.length>=b.length?a:b)
  if(!longest.length)return text
  const [index]=longest.splice(Math.floor(longest.length/2),1)
  const space=parts[index].match(/\s*$/u)![0]
  length-=parts[index].length-space.length
  parts[index]=space
 }
 const result=parts.join(''),after=characterProse(result)
 if(parsed.rich&&!after.rich||after.letters<900)return text
 return result
}

const key=(s:string)=>s.replace(/[^\p{L}]/gu,'')
function phrases(s:string){
 const result=new Set<string>()
 for(let i=0;i+4<=s.length;i++)result.add(s.slice(i,i+4))
 return result
}
// Ignore headings, code, link destinations and markup. An obvious loop in a
// single paragraph can otherwise satisfy any minimum based on line length.
export function protagonistProseStats(text:string){
 const {blocks,letters}=characterProse(text)
 const words:string[]=[]
 walkTokens(blocks.filter(t=>t.type!=='heading'),token=>{
  if(token.type==='text'&&!token.tokens)words.push(token.text)
 })
 const seen=phrases(key(words.join('')))
 return {blocks,letters,seen}
}

/** Segment notes have already passed the importer. Only copy contiguous
 * sentences of plain psychology prose. Keep notes explicitly chronological
 * so early beliefs aren't attributed to the character at the end. */
export function fitProtagonistProse(text:string,drafts:readonly CharacterDraft[]):string{
 if(!text.isWellFormed()||text.length>16000)return text
 if(text.length>limit)return shorten(text)
 if(drafts.length<2)return text
 const {letters,blocks,seen}=protagonistProseStats(text)
 if(letters<300||letters>=900||blocks.some(b=>b.type==='code'||b.type==='html'))return text
 if(seen.size<Math.max(200,letters/2))return text
 const rows=[...drafts].sort((a,b)=>a.segment-b.segment).map(({segment,facts})=>{
  const note=facts.personality??''
  const safe=note.isWellFormed()&&!/…|\.{3}|[<>#*_`|~\[\]\\]|^(?: {4}|\t|[-+] )/mu.test(note)
  return {segment,queue:safe?sentences(note.trim()):[],accepted:''}
 })
 const formatted=()=>text+'\n\n## 不同时期的心理变化\n\n'+rows.filter(r=>r.accepted)
  .map(r=>'- '+r.accepted.trim()).join('\n')
 let total=letters
 while(total<950&&rows.some(r=>r.queue.length)){
  for(const row of rows){
   const sentence=row.queue.shift()
   if(!sentence)continue
   const normalized=key(sentence),terms=phrases(normalized)
   if(normalized.length<18||terms.size<normalized.length/2||
    [...terms].filter(term=>seen.has(term)).length>terms.size/2){
    row.queue=[];continue
   }
   const previous=row.accepted
   row.accepted+=sentence
   if(formatted().length>limit){row.accepted=previous;row.queue=[];continue}
   for(const term of terms)seen.add(term)
   total+=normalized.length
  }
 }
 return total===letters?text:formatted()
}
