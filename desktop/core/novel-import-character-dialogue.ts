import type {ImportEvidence,ImportSession,ImportUnit} from '../shared/novel-import'

type Source=Pick<ImportSession,'originalProse'|'workingProse'|'files'|'units'|'chapters'>&{
 wizard?:{structure?:readonly {start:number;end:number}[];grantedChapters?:readonly number[]}
}

// Working units can cover concatenated sources. A shared working file ID does
// not establish physical adjacency. Only allow a single continuous selection.
function continuousSelection(s:Source){
 if(s.workingProse!==s.originalProse)return false
 const selected=s.wizard?.grantedChapters,structure=s.wizard?.structure
 let start=0,end=s.workingProse.length
 if(selected){
  if(!structure||!selected.length||!selected.every((n,i)=>structure[n]&&(!i||
    n===selected[i-1]+1&&structure[n-1].end===structure[n].start)))return false
  start=structure[selected[0]].start
  end=structure[selected.at(-1)!].end
  if(end-start!==s.workingProse.length)return false
 }
 // Structure offsets refer to sourceBody, which is ordered by file then by
 // physical unit. A volume can begin or end partway through either unit.
 let cursor=0,last:ImportUnit|undefined
 for(const file of s.files){
  if(!file.included||file.error)continue
  const units=s.units.filter(u=>u.kind==='body'&&u.fileId===file.id).sort((a,b)=>a.start-b.start)
  for(const u of units){
   const base=cursor
   cursor+=u.text.length
   if(cursor<=start)continue
   if(last&&(u.fileId!==last.fileId||u.start!==last.end))return false
   if(u.end-u.start!==u.text.length)return false
   const from=Math.max(base,start),to=Math.min(cursor,end)
   if(u.text.slice(from-base,to-base)!==s.workingProse.slice(from-start,to-start))return false
   if(cursor>=end)return true
   last=u
  }
 }
 return false
}

// A sentence cut can separate the last line of dialogue from its attribution.
// Do not guess who spoke or displace any unit already selected for this card.
export function dialogueContext(s:Source,body:readonly ImportUnit[],batch:readonly ImportUnit[],names:readonly string[],
 budget:{characters:number;maxUnits:number}){
 const first=batch[0]
 if(!first||first.kind!=='body'||batch.length>=budget.maxUnits)return
 const opening=first.text.match(/^(?:[ \t　]*\r?\n)?[^。！？!?\r\n]{1,100}[。！？!?\r\n]/u)?.[0]
 if(!opening||!names.some(n=>n.length>=2&&opening.trimStart().slice(0,18).includes(n)))return
 const preceding=body[body.findIndex(u=>u.id===first.id)-1]
 if(!preceding||preceding.kind!=='body'||preceding.fileId!==first.fileId||preceding.end!==first.start||
    batch.some(u=>u.id===preceding.id)||names.some(n=>n&&preceding.text.includes(n)))return
 const utterance=preceding.text.match(/(?:“[^“”\r\n]+”|「[^「」\r\n]+」)[ \t　]*(?:\r?\n[ \t　]*)?$/u)?.[0]
 if(utterance?.includes('\n')&&/^[ \t　]*\r?\n/u.test(opening))return
 if(!utterance||batch.reduce((sum,u)=>sum+u.text.length,preceding.text.length)>budget.characters)return
 const start=Math.max(preceding.start,first.start-Math.max(160,utterance.length))
 if(!s.chapters.some(c=>c.start<=start&&first.start+opening.length<=c.end))return
 if(s.workingProse.slice(preceding.start,first.end)!==preceding.text+first.text||!continuousSelection(s))return
 return preceding
}

export function hasNamedEvidence(evidence:readonly ImportEvidence[],batch:readonly ImportUnit[],names:readonly string[]){
 return evidence.some(e=>names.some(n=>n&&e.quote.includes(n))&&batch.some(u=>u.id===e.unitId&&u.text.includes(e.quote)))
}

/** A person may appear under a description before being named in the
 * adjacent unit. A shared referring expression only admits context. It
 * never supplies identity, aliases or evidence on its own. */
export function appearanceContext(s:Source,body:readonly ImportUnit[],batch:readonly ImportUnit[],names:readonly string[],
 budget:{characters:number;maxUnits:number}){
 const first=batch[0]
 if(!first||first.kind!=='body'||batch.length>=budget.maxUnits||!names.some(n=>n.length>=2&&first.text.includes(n)))return
 const preceding=body[body.findIndex(u=>u.id===first.id)-1]
 if(!preceding||preceding.kind!=='body'||preceding.fileId!==first.fileId||preceding.end!==first.start||
  batch.some(u=>u.id===preceding.id)||names.some(n=>n&&preceding.text.includes(n))||
  batch.reduce((sum,u)=>sum+u.text.length,preceding.text.length)>budget.characters)return
 // Require a descriptor in a visual sentence and a local reference near
 // a known name, not two arbitrary shared characters (often a place).
 const bridge=preceding.text.split(/[。！？；\n]/u).some(line=>{
  if(!/(?:面容|五官|脸庞|发色|脸色|长相|身形|身影|眼睛|身着|穿着|披着|头发|双眼|双眸)/u.test(line))return false
  const labels=line.matchAll(/(?:这|那|一)(?:位|名|个|道)?([\p{Script=Han}]{2,6}?)(?=一身|面容|看不清|五官|身着|穿着|披着|头发|双眼|双眸|长着|的(?:面|脸|发|眼|身|衣|头)|[，、])/gu)
  for(const [,label] of labels){
   for(let at=first.text.indexOf(label);at>=0;at=first.text.indexOf(label,at+label.length)){
    const near=first.text.slice(Math.max(0,at-180),at+label.length+180)
    if(names.some(n=>n.length>=2&&near.includes(n)))return true
   }
  }
  return false
 })
 if(!bridge||!s.chapters.some(c=>c.start<=preceding.start&&first.end<=c.end))return
 if(s.workingProse.slice(preceding.start,first.end)!==preceding.text+first.text||!continuousSelection(s))return
 return preceding
}
