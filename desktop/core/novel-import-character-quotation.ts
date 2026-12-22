import type {ImportArtifact,ImportUnit} from '../shared/novel-import'
import type {ImportRelationship} from './novel-import-semantics'

type Person={id:string;name:string;aliases?:readonly string[]}

const prose=['personality','appearance','clothing','tastes','habits','catchphrase','dialogueStyle',
 'sampleDialogue','desires','fears','abilities','backstory','growthArc']

// This malformed tag is a model note only as a separate final line. Avoid
// rewriting HTML examples, indented code, or the contents of fenced blocks.
function stripNote(text:string){
 if(!text.includes('</br>')||/^ {0,3}(?:`{3,}|~{3,})/mu.test(text))return text
 return text.replace(/\r?\n {0,3}<\/br>（省略标签）[ \t]*(?:\r?\n)?$/u,'')
}

function uniquePerson(name:string,people:readonly Person[]){
 const matches=people.filter(p=>p.name===name||p.aliases?.includes(name))
 return matches.length===1?matches[0]:undefined
}

// Recognize only direct speech and a narrow set of modifiers. An arbitrary
// span ending in “说” could instead mean “林舟的父亲说” or “林舟从未说”.
const directSpeech=/^(?:[轻低大小高沉朗急厉冷柔]声|(?:[\p{Script=Han}]{1,6}般)?喘了[几一两三四五六七八九十]口气)?(?:说|问|答|喊|叫|笑|应|回答|开口|回应|叹)?[说道问答喊叫]$/u

// Require every occurrence to be in this one speaker's direct speech. Look
// immediately before the opening quote, not at other actors later in the unit.
function onlySpeaker(quote:string,speaker:Person,units:readonly ImportUnit[],people:readonly Person[]){
 const names=[speaker.name,...speaker.aliases??[]].filter(Boolean).sort((a,b)=>b.length-a.length)
 let found=false
 for(const {kind,text} of units){
  if(kind!=='body')continue
  let at=text.indexOf(quote)
  while(at>=0){
   const open=text.lastIndexOf('“',at),close=text.indexOf('”',at)
   if(open<0||close<0||/[“”‘’\r\n]/u.test(text.slice(open+1,close)))return false
   const lead=text.slice(Math.max(0,open-160),open).match(/(?:^|[。！？!?\r\n”])[ \t　]{0,8}([^。！？!?\r\n“”：:]{1,128})[：:][ \t　]{0,8}(?:\r?\n[ \t　]{0,8})?$/u)?.[1]
   const name=names.find(n=>lead?.startsWith(n))
   if(!lead||!name||!directSpeech.test(lead.slice(name.length)))return false
   if(people.some(p=>p.id!==speaker.id&&[p.name,...p.aliases??[]].some(n=>n&&lead.startsWith(n))))return false
   found=true
   at=text.indexOf(quote,close+1)
  }
 }
 return found
}

function ownDialogue(value:string,id:string,units:readonly ImportUnit[],people:readonly Person[]){
 // Only an entire, explicitly attributed correction. Never remove a quotation
 // embedded in a scene, an explanation, or an ordinary dialogue sample.
 const parts=/^“([^“”\r\n]+)”——此处为([^；;“”\r\n]+)语[；;]([^：:“”\r\n]+)本人如[：:]((?:“[^“”\r\n]+”)+)$/u.exec(value)
 if(!parts)return value
 const [,quote,other,owner,remaining]=parts
 const speaker=uniquePerson(other,people)
 if(!speaker||speaker.id===id||uniquePerson(owner,people)?.id!==id)return value
 return onlySpeaker(quote,speaker,units,people)?remaining:value
}

type Chapters=readonly {content:string}[]
const withoutPunctuation=(value:string)=>value.normalize('NFKC').replace(/[\p{P}\s\u200b]+/gu,'')

// A missing literal can disprove a verbatim attribution, not the underlying
// relationship. Only consider an isolated final claim by a known third party.
function cleanAttributions(a:ImportArtifact,people:readonly Person[],chapters:Chapters){
 const raw=a.facts.relationships
 if(!raw?.includes('明确称其为')||uniquePerson(a.name,people)?.id!==a.id)return raw
 let rows:ImportRelationship[]
 try{rows=JSON.parse(raw)}catch{return raw}
 if(!Array.isArray(rows))return raw
 let corpus:string|undefined,changed=false
 for(const row of rows){
  if(typeof row?.description!=='string'||typeof row.target!=='string'||typeof row.relation!=='string'||!row.relation.trim())continue
  const claim=/[；。][ \t　]*([^，。！？；：“”\r\n]{1,100})明确称其为“([^“”‘’…\r\n]+)”。$/u.exec(row.description)
  if(!claim||!claim[2].includes(row.relation))continue
  const remainder=row.description.slice(0,claim.index)
  if((remainder.match(/\p{L}/gu)?.length??0)<6||/转述|传闻|据说|`|~~~/u.test(remainder))continue
  const speaker=uniquePerson(claim[1],people),target=uniquePerson(row.target,people)
  if(!speaker||!target||target.id===a.id||speaker.id===a.id||speaker.id===target.id)continue
  if(row.characterId&&target.id!==row.characterId)continue
  // Search the entire selected text once per affected card, including across
  // chapter boundaries. An excerpt, or empty source, cannot prove absence.
  corpus??=withoutPunctuation(chapters.map(c=>c.content).join(''))
  if(!/\p{L}/u.test(corpus)||corpus.includes(withoutPunctuation(claim[2])))continue
  row.description=remainder+'。'
  changed=true
 }
 return changed?JSON.stringify(rows):raw
}

export function cleanCharacterQuotation(a:ImportArtifact,units:readonly ImportUnit[],people:readonly Person[],chapters?:Chapters):ImportArtifact{
 if(a.kind!=='character'||a.origin!=='inferred')return a
 const text=stripNote(a.text)
 let facts=a.facts
 for(const key of prose){
  const original=a.facts[key]
  if(!original)continue
  const cleaned=stripNote(original)
  const value=key==='sampleDialogue'?ownDialogue(cleaned,a.id,units,people):cleaned
  if(value===original)continue
  if(facts===a.facts)facts={...a.facts}
  facts[key]=value
 }
 if(chapters?.length&&facts.relationships){
  const relationships=cleanAttributions(a,people,chapters)
  if(relationships!==facts.relationships)facts={...facts,relationships}
 }
 return text===a.text&&facts===a.facts?a:{...a,text,facts}
}
