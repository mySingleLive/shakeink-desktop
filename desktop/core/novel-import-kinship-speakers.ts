import type {ImportChapter,ImportUnit} from '../shared/novel-import'
import {WIZARD_LIMITS,type WizardCandidate} from '../shared/novel-import-wizard'
import {normalizeWizardName,wizardCandidateId} from './novel-import-wizard'
import {buildWizardCandidates} from './novel-import-wizard-roster'

type Chapter=Pick<ImportChapter,'content'|'start'>
const roles=[['爸爸','父亲','爹爹'],['妈妈','母亲','娘亲'],['爷爷','祖父'],['奶奶','祖母'],['外公','姥爷'],['外婆','姥姥']]
const vocative=new RegExp('^(?:(?:可是|但是|不过|那|那么|嗯|可|哎|哦|啊|对了)[，, ]?){0,2}('+roles.flat().join('|')+')[，,！!？?。]','u')
const gesture=/^(?:(?:[左右双两一]只?)?手|坐|站|歪着|托着|捧着|仰着|低着|抬起|眨|睁|扑闪|摇着|点着|皱着|挠着|摸了摸|摆摆手|点点头|抬头|转身|望着|看着|笑了笑|抚摸|一脸|见状|朝|对|向|靠近|走到|走近|来到|俯身|凑到)/u
const speech=/^(?:追|再|又|忙|接着|继续|仰头|低头|好奇地|轻声|大声|低声|急声|忍不住|笑着|开口|轻轻|温柔地){0,3}(?:问|说|回答|应道|喊|答|叫|道|嚷|催|抗议|发问|解释|讲解|讲述|讲起|回应|询问|讲道)/u
const adult='(?:老?[妇女]人|老太太|女士|女子|老?男人|男子|老?先生|老者|老人)'
const descriptor=new RegExp('^(?:[坐站]在[^，。！？]{1,12}的)?(?:一[位个名])?(?:[满一]头|长着|有着|留着)?(?:头发花白|花白头发|白发苍苍|白头发|银发|白发|年长|年迈|年老|中年|苍老|两鬓斑白|鬓角斑白|灰发|头发灰白|灰白头发|灰白色?的?头发)的?(?:中年)?('+adult+')','u')
const later=new RegExp('^(?:那[位个名]?)?('+adult+')','u')
const gender=(actor:string)=>/女|妇|太太/u.test(actor)?'female':/男|先生/u.test(actor)?'male':'unknown'
function speaking(text:string){
 const parts=text.replace(/^[，,]/u,'').split(/[，,]/u)
 for(const part of parts.slice(0,3)){
  if(speech.test(part))return true
  if(!gesture.test(part)||part.length>24||/[听看瞧望][见到]|发现|注意到|旁听|听着|别人|有人|另[一外]|却听/u.test(part))return false
  if(/(?:问|说|答|喊|叫|嚷|讲|解释|回应)(?:道|起|着|了)?(?:$|[：:]|[眼面身前旁向对着])/u.test(part))return true
 }
 return false
}
const conflict=/冒充|冒名|假扮|扮作|假冒|扮演|转述|复述|模仿|另一[位名个]|两个家庭/u
const prefixed=/[：:]\s*$/u
const aliases=(c:WizardCandidate)=>[c.name,...c.aliases].map(normalizeWizardName)
interface Turn {quote:string;start:number;by:string;spoken:boolean;continuedBy?:string}
function turns(content:string){
 const result:Turn[]=[]
 for(const m of content.matchAll(/“([^“”]{1,500})”|「([^「」]{1,500})」|"([^"\n]{1,500})"/gu)){
  const start=m.index
  const before=content.slice(Math.max(0,start-96),start)
  const prefix=prefixed.test(before)
  // A colon between adjacent dialogue turns belongs to the *following*
  // speaker. It cannot identify the questioner who spoke before it.
  const after=content.slice(start+m[0].length,start+m[0].length+50).trimStart().split(/[。！？；\n“”「」"]/u)[0]
  const by=prefix?before.split(/[。！？；\n“”「」"]/u).at(-1)!.trim():prefixed.test(after)?'':after
  // “First part.” speaker and listener attribution: “second part.”
  // Verify the exact intervening span; never jump a sentence or an
  // independently attributed answer in search of a compatible speaker.
  const previous=result.at(-1)
  if(prefix&&previous&&by.startsWith(previous.by.trim())){
   const end=previous.start+previous.quote.length+2
   if(start-end<=96&&content.slice(end,start).trim()===by)previous.continuedBy=by
  }
  result.push({quote:m[1]??m[2]??m[3],start,by,spoken:prefix||/问|说|答|喊|叫|道|嚷|讲|回应/u.test(by)})
 }
 return result
}
const speaks=(t:Turn,name:string)=>t.by.startsWith(name)&&speaking(t.by.slice(name.length))
function witnessedReply(open:Turn|undefined,reply:Turn,title:string,child:WizardCandidate,known:string[],follow?:Turn){
 if(speaks(reply,title))return true
 // Explicit first-person promise, never a statement about someone else's relative.
 if(!reply.by&&!/[？?吗么呢]|是否|会不会|能不能/u.test(reply.quote)&&
   new RegExp('^(?:[^，,。]{1,6}[，,])?'+title+'(?:会[^，。！]{0,8}你|给你|帮你|告诉你|这就|跟你讲|来给你)','u').test(reply.quote))return true
 // A description is not an alias. Require a preceding question directed at
 // this very child, then a reply by the same unopposed described adult.
 if(!open||!/[？?]/u.test(open.quote))return false
 const childNames=aliases(child).filter(n=>n.length>=2&&known.filter(k=>k===n).length===1)
 const address=open.quote.split(/[，,！!]/u).slice(0,-1)
 if(!address.slice(0,3).some(part=>childNames.includes(part.trim())))return false
 const needsFollow=!reply.by
 if(needsFollow){
  // An unlabelled reply alone proves nothing. A later demonstrative
  // referring back to this adult must explicitly address the same child.
  if(!follow)return false
  const by=follow.continuedBy??follow.by
  if(!by.startsWith('那')||!prefixed.test(by)||/听到|听见|听着|转述/u.test(by)||
    !childNames.some(n=>by.includes(n))||known.some(n=>!childNames.includes(n)&&by.includes(n)))return false
  reply={...follow,by}
 }
 const actor=descriptor.exec(open.by)
 const responder=reply.by.replace(/^那[位个名]?/u,'')
 const answer=later.exec(responder)??descriptor.exec(responder)
 if(!actor||!answer||!speaking(open.by.slice(actor[0].length))||!needsFollow&&!speaking(responder.slice(answer[0].length)))return false
 if(actor[1]!==answer[1]&&(gender(actor[1])==='unknown'||gender(actor[1])!==gender(answer[1])))return false
 if(known.some(n=>n.includes(actor[1])||n.includes(answer[1])||actor[0].includes(n)||gender(actor[1])!=='unknown'&&new RegExp(adult+'$','u').test(n)&&gender(n)===gender(actor[1])))return false
 if(/女|妇|太太/u.test(actor[1])&&/爸|父|爹|爷|公/u.test(title)||/男|先生/u.test(actor[1])&&/妈|母|娘|奶|婆|姥/u.test(title))return false
 return true
}

// A relative may already be on the checklist by name, even when the roster
// omitted the title from their aliases. An explicit identity in either
// direction is grounds to abstain, not permission to modify the named card.
function namedRelative(group:string[],known:string[],chapters:readonly Chapter[]){
 const title='(?:'+group.join('|')+')'
 const identity=new RegExp(title+'(?:就|正|便|原来)?(?:是|名叫|叫作|叫做|叫|名为|名是)|(?:就|正|便|原来)?是(?:[\\p{L}·]{1,12}的)?'+title,'gu')
 for(const {content} of chapters)for(const match of content.matchAll(identity)){
  const right=group.some(t=>match[0].startsWith(t))
  const edge=right?match.index+match[0].length:match.index
  if(known.some(n=>right?content.startsWith(n,edge):content.endsWith(n,edge)))return true
 }
 return false
}

/** Only at the initial complete, inferred character checklist. Do not infer a
 * legal name, merge identities, or change any existing author's selections. */
export function supplementKinshipSpeakers(list:WizardCandidate[],chapters:readonly Chapter[],units:readonly ImportUnit[]):WizardCandidate[]{
 if(!list.length||list.some(c=>!c.selected||c.kind!=='character'||c.id!==wizardCandidateId('character',c.name)))return list
 const known=list.flatMap(aliases).filter(n=>n.length>1)
 const additions:WizardCandidate[]=[]
 const proposed=new Map<string,Set<string>>(),ambiguous=new Set<string>()
 for(const chapter of chapters){
  if(!roles.flat().some(name=>chapter.content.includes(name)))continue
  const quotes=turns(chapter.content)
  for(const [i,turn] of quotes.entries()){
   const title=vocative.exec(turn.quote)?.[1]
   if(!title)continue
   const group=roles.find(r=>r.includes(title))!,key=group[0]
   if(known.some(n=>group.some(t=>n.includes(t))))continue
   const callers=list.filter(c=>aliases(c).some(n=>n.length>1&&speaks(turn,n)))
   if(callers.length!==1){if(turn.spoken)ambiguous.add(key);continue}
   const child=callers[0],ids=proposed.get(key)??new Set<string>()
   ids.add(child.id);proposed.set(key,ids)
   // A reply may span consecutive quotation marks. Allow a delayed
   // attribution only while no different speaker has intervened.
   let j=i+1
   while(j<i+3&&quotes[j]&&!quotes[j].by&&!vocative.test(quotes[j].quote)&&!vocative.test(quotes[j+1]?.quote??''))j++
   const reply=quotes[j],next=quotes[j+1]
   if(!reply||!next||vocative.exec(next.quote)?.[1]!==title||next.start-turn.start>900)continue
   if(next.spoken&&!aliases(child).some(n=>speaks(next,n)))continue
   if(conflict.test(chapter.content.slice(Math.max(0,turn.start-150),next.start+next.quote.length+40)))continue
   if(!witnessedReply(quotes[i-1],reply,title,child,known,quotes[j+2]))continue
   const start=chapter.start+turn.start+1+turn.quote.indexOf(title)
   const unit=units.find(u=>u.kind==='body'&&u.start<=start&&start+title.length<=u.end&&u.text.startsWith(title,start-u.start))
   if(!unit||additions.some(c=>group.includes(c.name)))continue
   additions.push(...buildWizardCandidates('character',[{name:title,aliases:[],roleType:'SUPPORTING',unitId:unit.id}],[],chapters))
  }
 }
 const eligible=additions.filter(c=>{
  const group=roles.find(r=>r.includes(c.name))!,key=group[0]
  return !ambiguous.has(key)&&proposed.get(key)?.size===1&&!namedRelative(group,known,chapters)
 })
 return eligible.length&&list.length+eligible.length<=WIZARD_LIMITS.candidates?[...list,...eligible]:list
}
