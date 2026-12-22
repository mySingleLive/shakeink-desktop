import type {ImportArtifact,ImportSession} from '../shared/novel-import'
import {uniqueRelationshipTarget,type RelationPerson} from './novel-import-relationship-identity'
import {validateImportSemanticArtifact,type ImportRelationship,type ImportNarrativeReference} from './novel-import-semantics'

const escape=(text:string)=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const quoted=/^[ \t]*>[^\n]*|“[^“”]*”|「[^「」]*」|『[^『』]*』|‘[^‘’]*’|"[^"\n]*"|`[^`]*`/gmu
const sentences=/(?<=[。！？；\n])/u
const uncertainty=/莫非|难道|或许|可能|猜想|猜测|推测|怀疑|据说|听说|据传|传闻|相传|传说|似乎|若是|如果|假如|是否|未必/u
const denied=/并非|并未|不是|不曾|未曾|没有|否认|否定|排除|不可能|没能|并不/u
const kin=/^(?:父亲|爸爸|爹爹|母亲|妈妈|娘亲)$/u
const offspring=/^(?:儿子|女儿|孩子|子女|小孩)$/u
const sexed=/男孩|女孩|儿子|女儿|父子|父女|母子|母女|男童|女童/u
const pair=/父子|父女|母子|母女/gu
const listenerLabels=/^(?:故事|传说|传闻|讲述|间接)?(?:听众|听者|听故事者|听闻者)$/u
function reportedListener(row:ImportRelationship){
 const label=row.relation?.trim()??''
 if(!/故事|传说|传闻|讲述|转述/u.test(row.description+label))return false
 return listenerLabels.test(label)||/^(?:间接关系|间接|听闻|间接听闻|听说|传闻)$/u.test(label)&&
  /(?:无|没有|并无|并未|未曾|从未)(?:过|任何)?直接(?:互动|交往|接触|交流|交集|关系|往来)/u.test(row.description)
}
const spellings=(p:RelationPerson)=>[p.name,...p.aliases??[]].filter(Boolean)
const includesPerson=(line:string,p:RelationPerson)=>spellings(p).some(name=>line.includes(name))

// Only a *unique* occurrence of a bounded noun in a marked conjecture
// qualifies. An earlier fact, a later confirmation or a shared name vetoes it.
function uncertainNouns(body:string,people:RelationPerson[]){
 const nouns=new Map<string,{kind:string;claim:RegExp}>()
 const names=new Set(people.flatMap(spellings))
 for(const sentence of body.split(sentences)){
  const cue=uncertainty.exec(sentence)
  if(!cue||denied.test(sentence))continue
  const after=sentence.slice(cue.index+cue[0].length).split(/[”」』]/u,1)[0]
  const pattern=/(?:^|[，,的把将是由用])([\p{Script=Han}]{2,8}?)(?=(给|被|所|使得|引发|引起|导致|造成|触发)了?([\p{Script=Han}]{2}))/gu
  for(const match of after.matchAll(pattern)){
   const noun=match[1].split(/[的把将是由用]/u).at(-1)!
   if(noun.length<2||names.has(noun)||/这个|那个|他们|自己|大家|我们|什么|事情|有人|因为/u.test(noun))continue
   if(body.indexOf(noun)!==body.lastIndexOf(noun))continue
   const modifier=after.slice(0,match.index+match[0].length-noun.length).match(/([\p{Script=Han}]{2})的$/u)?.[1]
   // A name unique to speculation may be used as an instrument in
   // summaries. A plain description or an unrelated noun is not an action.
   const qualified='(?:[\\p{Script=Han}《》]{1,10}(?:的|中|所载))?'+noun
   const claim=match[2].length===1?
    new RegExp([
     noun+'(?:给|被|所)?'+match[3],match[3]+'(?:了)?'+qualified,
     '(?:使用|借助|借|利用|用|以)'+qualified+'(?=[\\p{Script=Han}]{2})(?!的|为名|作为|是否|作比喻|为例|作例|举例|为喻|作喻|比喻|代指)',
     ...(modifier?[noun+'(?:的)?'+modifier]:[]),
    ].join('|'),'u'):
    new RegExp(noun+'(?:所)?(?:使得|引发|引起|导致|造成|触发)了?'+match[3],'u')
   nouns.set(noun,{kind:/传闻|据传|听说|据说|相传|传说/u.test(cue[0])?'传闻':'推测',claim})
  }
 }
 return nouns
}

// A guessed instrument does not make an observed effect uncertain. Qualify
// only its attribution, with the item itself as the immediate antecedent.
function qualifyItemAppearance(text:string,name:string,kind:string){
 const head=new RegExp('^(\\s*(?:'+escape(name)+'(?:本身|自身)?(?:的)?(?:外形|形貌|形态|外观)[^，,。；！？“”「」\\n]{0,16}[。；，,]\\s*)?)(其|它)(?=(?:化出|生成|投射出|显现出|幻化出|变幻出)的)','u')
 return text.replace(head,(all,prefix,pronoun)=>{
  const clause=text.slice(prefix.length).split(/[。；，,！？\n]/u,1)[0]
  if(uncertainty.test(clause)||denied.test(clause)||/[？?]/u.test(text))return all
  return prefix+(kind==='传闻'?'据传由':'推测由')+pronoun
 })
}

const gesture='(?:(?:[双两]手|歪着|托着|捧着|仰着|抬起|眨着|睁着|摇着|点着|皱着|眨了眨|眨巴|挠着)[^。！？“”「」\\n，]{1,10}?，?){0,2}'
const utterance=gesture+'(?:追|再|又|忙|接着|好奇地|轻声|大声|低声|急声|忍不住|笑着|开口){0,3}(?:问|说|喊|答|叫|道|嚷|催|抗议|发问)'
interface Family {child:RelationPerson;parent:RelationPerson;neutral:boolean;hearing:boolean}
interface FamilyAccount {
 child:RelationPerson;parent:RelationPerson;role:string;calls:string[];questions:string[];answers:string[]
}

// Verify contiguous turns within a chapter. A later untagged question is
// admissible only in a conversation already attributed to this child. Limit
// intervening prose to short, attributed tags, never a new scene or witness.
function familyAccount(s:ImportSession,people:RelationPerson[],child:RelationPerson,parent:RelationPerson,role:string,calls:string[]):FamilyAccount|undefined{
 const address=new RegExp('^(?:(?:可是|那么|那|但是|对了)[，, ]?)?('+calls.join('|')+')[，,！？!?。]','u')
 const speaker=new RegExp('^'+escape(child.name)+utterance+'道?[。！]?$', 'u')
 const thinking=new RegExp('^'+escape(child.name)+'(?:听完|听罢|听了|听得|一时|不禁|有些|似乎|愣了|微微|静静地){0,3}[，,]?(?:出神|发呆|沉思|想了|沉默|若有所思|陷入沉思|愣住|愣了)[^。！？\\n]{0,16}[。！]?$','u')
 const bystander=/听到|听着|看见|听见|模仿|假扮|冒充|复述|转述|换个故事|换个话题|几天后|第二天|多年后/u
 const falseIdentity=/(?:并非|不是|不算|并不算|冒充|扮演|扮作|假装|假扮|冒名|假冒|模仿)[^。！？“”「」\n]{0,12}(?:父亲|母亲|爸爸|妈妈|爹爹|娘亲|孩子|家长)|排练|角色扮演/u
 const replies=new RegExp('^(?:'+[...calls,parent.name].map(escape).join('|')+')(?:笑着|接着|继续)?(?:答道?|说道?|讲道?|回应)[。！]?$','u')
 const accounts:FamilyAccount[]=[]
 for(const {content} of s.chapters){
  if(!calls.some(c=>content.includes(c)))continue
  const turns=[...content.matchAll(/[“「]([^“”「」\n]{1,500})[”」]/gu)]
  for(const [i,turn] of turns.entries()){
   const title=address.exec(turn[1])?.[1]
   if(!title)continue
   const tail=content.slice(turn.index+turn[0].length,turns[i+1]?.index).trim()
   if(!speaker.test(tail)||bystander.test(tail)){
    if(/^[^，,。！？\n]{1,18}(?:追问|问道|说道|喊道|问|说)[。！]?$/u.test(tail))return
    continue
   }
   if(!/故事|讲|传说|传闻|后来|然后|结局/u.test(turn[1]))continue
   if(falseIdentity.test(content.slice(Math.max(0,turn.index-140),turn.index+turn[0].length)))return
   const questions=[turn[1]],answers:string[]=[]
   let relatedAnswers=0
   for(let j=i+1;j<turns.length&&j<i+22;j++){
    const t=turns[j]
    if(falseIdentity.test(t[1]))return
    if(t.index-turn.index>2000||bystander.test(t[1]))break
    const next=address.exec(t[1])?.[1]
    const tag=content.slice(t.index+t[0].length,turns[j+1]?.index).trim()
    if(falseIdentity.test(tag.split(sentences,1)[0].slice(0,100)))return
    if(bystander.test(tag)||people.some(p=>p!==child&&p!==parent&&includesPerson(tag,p)))break
    if(next){
     if(next!==title||!answers.length||tag&&!speaker.test(tag)||!/故事|传说|讲|后来|然后|结局|最后|那现在|当年|接着|还有|那么/u.test(t[1])&&
      !people.some(p=>p!==parent&&p!==child&&includesPerson(t[1],p)))break
     questions.push(t[1])
     relatedAnswers=answers.length
    }else{
     if(/^(?:爸爸|爹爹|父亲|妈妈|母亲|娘亲)[，,！!？?。]/u.test(t[1]))break
     if(tag&&!replies.test(tag)&&!thinking.test(tag))break
     answers.push(t[1])
    }
   }
   if(questions.length>1)accounts.push({child,parent,role,calls,questions,answers:answers.slice(0,relatedAnswers)})
  }
 }
 return accounts[0]
}

// Keep the subject local to the listening clause. An unrestricted prefix
// before 的 would also accept a neighbour's or another named child's parent.
function listensToParent(text:string,child:RelationPerson,parent:RelationPerson,calls:string[],people:RelationPerson[]){
 const age='(?:正值|已是|已经)?(?:年轻|年青|青年|中年|老年|年老|年迈|年长|苍老|年过[四五六七八九]十)'
 const look='(?:(?:满头|一头|留着)?(?:灰白|花白|雪白|黑|白|灰|银|金|长|短)发|头发(?:灰白|花白|斑白)|两鬓斑白|白发苍苍|高大|瘦小|健壮)'
 const manner='(?:温柔|温和|温暖|和善|和蔼可亲|和蔼|慈爱|慈祥|亲切|平静|严肃|严厉|耐心|沉稳|面带微笑|笑眯眯|笑容满面)'
 const hearing=new RegExp('^(?:'+escape(child.name)+'|他|她)?(?:正在|坐着|坐|正|在|爱|喜欢|常|聆|认真|静静地|专心地){0,2}听(?:着)?(?:'+[age,look,manner].join('|')+'){0,2}的?(?:'+calls.join('|')+')(?:的)?(?:讲|口述|转述)','u')
 return text.replace(quoted,' ').split(/[，,。；;！!？?\n]/u).some(clause=>{
  const match=hearing.exec(clause.trim())
  return !!match&&!people.some(p=>p!==child&&p!==parent&&includesPerson(match[0],p))
 })
}

// The two inferred profiles corroborate the identity, not the event. Only
// restore missing links when the chapter independently witnesses the exchange.
function restoreFamilyAccounts(s:ImportSession,people:RelationPerson[],cards:Map<string,ImportArtifact>,resolve:(name:string)=>RelationPerson|undefined){
 const selected=new Set(s.wizard?.candidates.character?.filter(c=>c.selected).map(c=>c.id))
 const result:FamilyAccount[]=[]
 if(selected.size<2)return result
 const rows=(a:ImportArtifact)=>JSON.parse(a.facts.relationships||'[]') as ImportRelationship[]
 for(const parent of people){
  const p=cards.get(parent.id)
  if(!p||!selected.has(parent.id)||resolve(parent.name)!==parent)continue
  const intro=/^([\p{L}·]{2,24})的(母亲|妈妈|娘亲|父亲|爸爸|爹爹)(?=[，,。；\s]|$)/u.exec(p.text.trim())
  if(!intro)continue
  const child=resolve(intro[1])
  if(!child||child===parent||child.name!==intro[1]||!selected.has(child.id))continue
  const c=cards.get(child.id)
  if(!c||/子女|两个孩子|几个孩子|另一个孩子|兄妹|姐弟|兄弟|姐妹/u.test(p.text))continue
  const role=/母|妈|娘/u.test(intro[2])?'母亲':'父亲'
  const calls=role==='母亲'?['妈妈','母亲','娘亲']:['爸爸','父亲','爹爹']
  if(!calls.includes(parent.name)&&!s.chapters.some(ch=>ch.content.replace(quoted,'').split(sentences).some(line=>
    line.trim().replace(/[。！]$/u,'')===parent.name+'是'+intro[0])))continue
  if(people.some(person=>person!==parent&&spellings(person).some(n=>calls.includes(n))))continue
  if(!listensToParent(c.text,child,parent,calls,people))continue
  const pc=rows(p),cc=rows(c)
  if(pc.some(r=>kin.test(r.relation??'')&&r.characterId!==child.id)||cc.some(r=>offspring.test(r.relation??'')&&r.characterId!==parent.id))continue
  if(s.artifacts.some(a=>{
   if(a.kind!=='character'||a.id===p.id||a.id===c.id||!a.facts.relationships)return false
   try{return rows(a).some(r=>offspring.test(r.relation??'')&&(r.characterId===p.id||resolve(r.target)===parent))}
   catch{return true} // An undecodable protected card cannot disambiguate siblings.
  }))continue
  const adjacent=(links:ImportRelationship[],target:RelationPerson)=>links.filter(r=>r.characterId===target.id||resolve(r.target)===target)
  const toChild=adjacent(pc,child),toParent=adjacent(cc,parent)
  if(!toChild.length&&pc.length>=50||!toParent.length&&cc.length>=50)continue
  if(toChild.some(r=>!calls.includes(r.relation??''))||toParent.some(r=>!offspring.test(r.relation??'')))continue
  const account=familyAccount(s,people,child,parent,role,calls)
  if(!account)continue
  result.push(account)
 }
 const accepted:FamilyAccount[]=[]
 const groups=new Map<string,FamilyAccount[]>()
 for(const account of result){
  const group=groups.get(account.child.id)??[]
  group.push(account)
  groups.set(account.child.id,group)
 }
 // Parents share the child's remaining capacity. Validate all prospective
 // rows together so neither card order nor a failed update picks one parent.
 for(const group of groups.values()){
  if(new Set(group.map(f=>f.role)).size!==group.length)continue
  const updates=new Map<string,ImportArtifact>()
  for(const {parent,child,role} of group){
   for(const [from,to,relation,description] of [[parent,child,role,'给孩子讲故事，回答孩子的追问。'],[child,parent,'孩子','听'+role+'讲故事，并追问故事细节。']] as const){
    const a=updates.get(from.id)??cards.get(from.id)!,list=rows(a)
    if(list.some(r=>r.characterId===to.id||resolve(r.target)===to))continue
    list.push({target:to.name,characterId:to.id,relation,description})
    updates.set(a.id,{...a,facts:{...a.facts,relationships:JSON.stringify(list)}})
   }
  }
  if([...updates.values()].some(a=>rows(a).length>50))continue
  try{for(const a of updates.values())validateImportSemanticArtifact(a)}catch{continue}
  for(const a of updates.values())cards.get(a.id)!.facts=a.facts
  accepted.push(...group)
 }
 return accepted
}
// A pronoun following a story can also belong to a character in it. Require
// the same tale on the listener's profile and an uninterrupted response to
// that listener. Unnamed stories need no additional character information.
function listenerResponse(line:string,account:FamilyAccount,listenerBio:string,people:RelationPerson[]){
 const action=new RegExp('^(?:坐在[^，,。！？；]{1,16}上|正在|常常|曾经|耐心地)?(?:给|向|对)(?:孩子)?'+escape(account.child.name)+
  '(?:讲述|讲起|讲|说)([^，,。！？；]{0,36}?(?:故事|传说|童话|寓言))[，,]','u').exec(line)
 if(!action)return line
 const topic=action[1]
 if(!/^(?:古老|远古|古代|民间|神话|一个|一段|一则|睡前)?(?:故事|传说|童话|寓言)$/u.test(topic)){
  const subjects=people.filter(p=>includesPerson(topic,p))
  const [subject]=subjects
  if(subjects.length!==1||subject===account.parent||subject===account.child||!topic.startsWith(subject.name)||
    !account.questions.some(q=>q.includes(subject.name)))return line
  // Permit a short omitted modifier between the name and the same action.
  // A bare possessive or a different questioner is not sufficient evidence.
  const rest=topic.slice(subject.name.length)
  if(!/^\p{L}{2,14}的(?:故事|传说|童话|寓言)$/u.test(rest)||/问|担忧|担心|害怕|回答|回应|[他她]/u.test(rest)||
    !new RegExp(escape(subject.name)+'[\\p{L}]{0,6}'+escape(rest),'u').test(listenerBio))return line
 }
 const reply=line.slice(action[0].length)
 return action[0]+reply
  .replace(/^((?:并|并且|又)?(?:回应|解答|回答))[他她](?=关于[^。，,！？；;!?]{1,64}的(?:追问|提问|疑问|问题))/u,'$1孩子')
  .replace(/^((?:让|使)(?:这个|这则)?故事(?:既(?:精彩|有趣|生动)又)?(?:能|能够|可以)?(?:安抚|缓解|消除))[他她](?=对[^。，,！？；;!?]{1,32}的(?:担忧|恐惧|担心|不安))/u,'$1孩子')
}
function families(body:string,people:RelationPerson[],cards:Map<string,ImportArtifact>,resolve:(name:string)=>RelationPerson|undefined){
 const found=new Map<string,Family>()
 const children=new Map<string,Set<string>>()
 for(const owner of people){
  const a=cards.get(owner.id)
  if(!a)continue
  for(const row of JSON.parse(a.facts.relationships||'[]') as ImportRelationship[]){
   const target=resolve(row.target),role=row.relation??''
   if(!target||target.id!==row.characterId||!kin.test(role)&&!offspring.test(role))continue
   const [parent,child]=kin.test(role)?[owner,target]:[target,owner]
   // Even a silent sibling vetoes attributing an unnamed child to this speaker.
   const siblings=children.get(parent.id)??new Set<string>()
   children.set(parent.id,siblings.add(child.id))
   if(!cards.has(target.id)||found.has(child.id)||resolve(child.name)!==child||resolve(parent.name)!==parent)continue
   const names=spellings(child).filter(n=>n.length>=2&&resolve(n)===child).map(escape)
   if(!names.length)continue
   const name='(?:'+names.join('|')+')'
   const call=/父|爸|爹/u.test(parent.name+role)?'爸爸|爹爹|父亲':/母|妈|娘/u.test(parent.name+role)?'妈妈|娘亲|母亲':null
   if(!call)continue
   // Vocative inside the quotation, attributed speaker outside it. Never
   // assign the words to a bystander mentioned elsewhere in the paragraph.
   const speech='[“「](?:'+call+')[，,！!？?。][^“”「」\\n]{0,300}[”」]'
   const speaker=new RegExp(speech+'\\s*'+name+utterance+'|'+name+utterance+'道?[:：]'+speech,'u').exec(body)
   if(!speaker)continue
   const attribution=speaker[0].replace(new RegExp(speech,'u'),'')
   if(people.some(p=>p!==child&&p!==parent&&includesPerson(attribution,p)))continue
   // Err on the side of preserving a known gender, including an apposition
   // ("某某，一个……女孩") or a pronoun immediately resuming the name.
   const gender='(?:儿子|女儿|独生[子女]|男孩|女孩|男童|女童|男生|女生|男娃|女娃|少年|少女|男儿|姑娘|小子|男婴|女婴|父子|父女|母子|母女)'
   const explicit=new RegExp(gender+'(?:叫|名叫|是|，名叫)?'+name+'|'+name+'(?:(?:是|原来是|这个|[，,]一个)[^。！？，“”\\n]{0,14}'+gender+'|[，,][他她]|(?:是|性别[为是：:]?)(?:男性?|女性?)(?:[。！？，“”]|$)|[^。！？，“”\\n]{0,10}。[他她]是[^。！？，“”\\n]{0,10}'+gender+')','u')
   const near=body.slice(Math.max(0,speaker.index-260),speaker.index+speaker[0].length+260)
   found.set(child.id,{child,parent,neutral:!explicit.test(body),hearing:/故事|讲述|讲起|传说|传闻|[跟给对]你讲/u.test(near)})
  }
 }
 return [...found.values()].map(f=>({...f,uniqueChild:children.get(f.parent.id)?.size===1}))
}

// Framing prose is not an identity field. It can have a confirmed
// parent/child exchange even when one speaker has no accepted profile.
function dialogueFrame(body:string,people:RelationPerson[]){
 if(sexed.test(body))return
 const address=/[“「](爸爸|父亲|爹爹|妈妈|母亲|娘亲)[，,！!？?。][^“”「」\n]{1,300}[”」]\s*([^“”「」\n。！？]{2,50})/gu
 const speakers=new Set<string>(),families=new Set<string>()
 const says=new RegExp('^'+utterance,'u')
 for(const [,call,line] of body.matchAll(address)){
  const owners=people.filter(p=>spellings(p).some(n=>n.length>1&&line.startsWith(n)&&says.test(line.slice(n.length))))
  if(owners.length!==1||people.some(p=>p!==owners[0]&&includesPerson(line,p)))return
  const child=owners[0]
  if(spellings(child).some(n=>new RegExp(escape(n)+'[^。！？“”\\n]{0,12}(?:他|她|少年|少女|独生[子女]|男生|女生|姑娘|小子|男儿|男婴|女婴|男娃|女娃|男性|女性)','u').test(body)))return
  speakers.add(child.id);families.add(/爸|父|爹/u.test(call)?'父':'母')
 }
 if(speakers.size===1&&families.size===1)return [...families][0]
}

const fields=new Set(['attribution','temporalScope','sellingPoints','synopsis','targetAudience','personality','appearance','growthArc','backstory','dialogueStyle','habits','abilities','setup','payoff','trigger','limitation','acquisition','exteriorDescription','interiorDescription','text','description','explanation','relations','before','after','worldview','values','outlook'])
const structured=new Set(['content','arcStages','effects','motivations','beliefs'])

/** Operate on the detached, settled wizard snapshot, prior to semantic checks
 * and task digests. Preserve identity fields, provenance and original quotes. */
export function reconcileInferredFacts(s:ImportSession,artifacts:ImportArtifact[],people:RelationPerson[],omit:(label:string,reason:string)=>void){
 if(s.publication||!s.chapters?.length)return
 const body=s.chapters.map(c=>c.content).join('\n')
 const protectedIds=new Set(s.semanticState?.locks.map(l=>l.artifactId))
 for(const c of s.conflicts)for(const side of [c.source,c.candidate])if(side.artifactId)protectedIds.add(side.artifactId)
 for(const candidates of Object.values(s.wizard?.candidates??{}))for(const c of candidates){
  if(c.sourceArtifactIds.length||c.sources.some(source=>source!=='body'))protectedIds.add(c.id)
 }
 const writable=artifacts.filter(a=>a.origin==='inferred'&&!protectedIds.has(a.id))
 const cards=new Map(writable.filter(a=>a.kind==='character').map(a=>[a.id,a]))
 const resolve=uniqueRelationshipTarget(people,s.wizard?.candidates.character??[])
 const accounts=restoreFamilyAccounts(s,people,cards,resolve)
 const familiesFound=families(body,people,cards,resolve)
 const neutral=familiesFound.filter(f=>f.neutral)
 const single=familiesFound.length===1&&familiesFound[0].uniqueChild&&!sexed.test(body)
 const frame=(!familiesFound.length||single&&neutral.length===1)&&writable.some(a=>sexed.test(a.name)||sexed.test(a.text)||Object.values(a.facts).some(t=>sexed.test(t)))?dialogueFrame(body,people):undefined
 const nouns=uncertainNouns(body,people)
 // A speaker need not have a profile. A reported listener relationship
 // still needs a real interaction with the person described in the story.
 if(!frame&&!familiesFound.length&&!nouns.size&&![...cards.values()].some(a=>/听众|听者|听故事者|听闻|听说|间接|传闻/u.test(a.facts.relationships??'')))return
 // Match a named child's utterance and its own subject. A model's description
 // alone cannot establish who spoke, or what story was told.
 const distinctNames=(p:RelationPerson)=>spellings(p).filter(n=>n.length>=2&&resolve(n)===p).map(escape)
 function heardFromOther(child:RelationPerson,subject:RelationPerson,description:string,listener?:Family){
  if(resolve(child.name)!==child||resolve(subject.name)!==subject||kin.test(subject.name)||listener?.parent===subject)return false
  const children=distinctNames(child),subjects=distinctNames(subject)
  if(!children.length||!subjects.length)return false
  const parent=/(?:听|通过|从)(爸爸|父亲|妈妈|母亲|爹爹|娘亲)(?:的)?(?:讲|故事|转述)/u.exec(description)?.[1]??listener?.parent.name
  const call=parent&&(/爸|父|爹/u.test(parent)?'爸爸|父亲|爹爹':/妈|母|娘/u.test(parent)?'妈妈|母亲|娘亲':'')
  if(!call)return false
  const who='(?:'+children.join('|')+')',target=new RegExp(subjects.join('|'),'u')
  const quote='[“「](?:(?:可是|但是|那么|那|对了)[，, ]?)?(?:'+call+')[，,！!？?。][^“”「」\\n]{1,300}[”」]'
  const spoken=who+utterance+'道?'
  const exchange=new RegExp('('+quote+')\\s*('+spoken+')|('+spoken+')[:：]('+quote+')','gu')
  // A reply has to be adjacent and attributed to the addressed parent.
  const response=new RegExp('^[。！？]?\\s*(?:'+call+')(?:笑着|又|便|就|接着|继续|于是|开始){0,2}(?:(?:跟|给|对)(?:孩子|'+who+'))?讲(?:述|起|了|着)?[^。！？，；“”「」\\n]{0,60}','u')
  for(const chapter of s.chapters){
   if(!target.test(chapter.content))continue
   for(const match of chapter.content.matchAll(exchange)){
    const speech=match[1]??match[4],speaker=match[2]??match[3]
    if(/看到|看见|听到|听见|旁听|听着/u.test(speaker)||people.some(p=>p!==child&&includesPerson(speaker,p)))continue
    const telling=/故事|传说|讲|后来|接着|结局|然后/u.test(speech)||/追问/u.test(speaker)
    if(!telling)continue
    const after=chapter.content.slice(match.index+match[0].length)
    // A speaker tag may be dropped in uninterrupted dialogue. Only accept
    // one untagged reply followed immediately by another address to the same
    // parent. Neither intervening prose nor a new named speaker can qualify.
    const nextQuestion=new RegExp('^[。！？]?\\s*[“「][^“”「」\\n]{1,220}[”」]\\s*('+quote+')(?=\\s*(?:[“「]|$))','u')
    const follow=nextQuestion.exec(after)
    const reply=follow?.[0].slice(0,-follow[1].length)??''
    const deniedReply=/(?:没有?|没|不曾|从未|未曾|不是|并未|不再|不想|不会|别|不)(?:给你|跟你|向你|对你)?(?:讲|说|提起|听)|换个故事|换个话题/u.test(reply)
    const answer=response.exec(after)?.[0]??(deniedReply?'':follow?.[1]??'')
    const account=target.test(speech)?speech:answer
    // Negation inside a question about a character does not negate the
    // conversation. A denial of the telling itself still vetoes a change.
    if(!target.test(account)||denied.test(account)&&!/[?？]/u.test(account)||/别讲|不要讲|没(?:有)?讲|不曾讲|不是讲|未讲|没(?:有)?听/u.test(account))continue
    if(people.some(p=>p!==child&&p!==subject&&p!==listener?.parent&&!kin.test(p.name)&&includesPerson(account,p)))continue
    return true
   }
  }
  return false
 }
 let dialogue:string[][]|undefined
 function direct(child:RelationPerson,subject:RelationPerson,account?:FamilyAccount){
  // Co-presence or a plausible direct telling vetoes deletion. Preserve the
  // relation on ambiguous evidence and never join two chapters.
  dialogue??=s.chapters.map(c=>c.content.split(sentences).filter(line=>line.trim()))
  for(const lines of dialogue)for(const [i,line] of lines.entries()){
   if(!includesPerson(line,subject))continue
   // A question addressed to a parent can name a person from the tale.
   // A meeting or a separate, direct telling still takes precedence.
   const contact=/见面|见过|见到|亲自|当面|交谈|相识|拜访|相见|面谈|拥抱|握手|牵手|握住|亲吻|相拥|相遇|重逢|会面|结识|救下|救了|安慰|交手|招呼|交往|告别/u
   // A short adjoining sentence can use a pronoun instead of repeating
   // either name. This can veto deletion only, never create a new link.
   const possibleContact=(part:string)=>contact.test(part)&&/他|她|对方|彼此|两人|二人/u.test(part)&&!denied.test(part)
   if(line.length<=80&&[lines[i-1],lines[i+1]].some(other=>other&&other.length<=80&&includesPerson(other,child)&&
    (possibleContact(other)||possibleContact(line))))return true
   if(account&&child.id===account.parent.id&&!contact.test(line)&&
    (/^[”」]?[“「](?:(?:可是|但是|那么|那|对了)[，, ]?)?(?:爸爸|妈妈|母亲|父亲|爹爹|娘亲)[，,].*[?？]$/u.test(line)||
     account.questions.some(q=>q.includes(line.replace(/^[”」]?[“「]/u,'').trim()))))continue
   // Asking about a meeting or explicitly denying one is not evidence
   // of an encounter. Keep mixed accounts with a second action intact.
   if(!/[，,](?!你|您)|但|却|后来|终于|交谈|当面|亲自|对话|招呼|问候/u.test(line)&&
    (/(?:从未|未曾|不曾|没有|没能|并未|尚未|未能)(?:真正|亲眼)?(?:见面|相见|见过|见到|碰面|谋面|接触|交往)/u.test(line)||
     /[你您](?:是否|曾经|曾)?(?:见过|见到|认识)[^。！？]{1,24}[吗么][？?]/u.test(line)))continue
   if(includesPerson(line,child)&&(contact.test(line)||!/故事|讲述|传说|传闻|追问/u.test(line)))return true
   if(!spellings(subject).some(n=>line.includes(n)&&/^(?:在[^，。！？]{1,10}|亲自|向|给|对|为|讲|说)/u.test(line.slice(line.indexOf(n)+n.length))))continue
   if(!/讲|说/u.test(line))continue
   if(includesPerson(line,child)||includesPerson(lines[i+1]??'',child)&&/听|鼓掌|回应|点头|回答/u.test(lines[i+1]))return true
  }
  return false
 }
 function reverseReport(subject:RelationPerson,target:RelationPerson,row:ImportRelationship){
  if(!/^(?:传说人物|故事人物|故事讲述者|传说讲述者)$/u.test(row.relation??'')||
    !/故事|传说|传闻/u.test(row.description)||!/听|讲|转述/u.test(row.description)||
    /相见|见面|亲自|当面|同伴|朋友|拜访|结识|曾经认识/u.test(row.description))return false
  const names=distinctNames(subject)
  if(!names.length||!s.wizard?.candidates.character?.some(c=>c.id===subject.id&&c.selected))return false
  const named=new RegExp(names.join('|'),'u')
  return accounts.some(account=>{
   const {child,parent,calls,questions,answers}=account
   const adult=target===parent
   if((adult?!row.relation?.endsWith('讲述者'):target!==child||!row.relation?.endsWith('人物'))||
     subject===child||subject===parent||!named.test(row.description)||!named.test(cards.get(child.id)!.text)||
     ![...questions,...answers].some(t=>named.test(t)))return false
   const person=adult?{...parent,aliases:[...parent.aliases??[],...calls]}:child
   return !direct(person,subject,account)
  })
 }
 const qualifiedEvents=new Set<string>()
 // Events precede tellings in this pass even if the source list is unordered.
 for(const a of [...writable.filter(a=>a.kind!=='narrative'),...writable.filter(a=>a.kind==='narrative')]){
  const facts={...a.facts}
  const omitted:string[]=[]
  let attribution=''
  const ownChild=neutral.find(f=>f.uniqueChild&&a.id===f.parent.id)
  const account=ownChild&&accounts.find(f=>f.parent===ownChild.parent&&f.child===ownChild.child)
  const household=ownChild??neutral.find(f=>f.uniqueChild&&a.id===f.child.id)
  const familyTag=(tag:string)=>{
   if(!household||!/^(?:父子|父女|母子|母女)(?:互动|对话|问答|交流|讲述|相处)$/u.test(tag))return tag
   const role=accounts.find(f=>f.parent===household.parent)?.role??household.parent.name
   return (/父|爸|爹/u.test(role)?'父':/母|妈|娘/u.test(role)?'母':null)===tag[0]?'亲子'+tag.slice(2):tag
  }
  const rewrite=(text:string,context?:Family,field='text',container='')=>{
   if(field==='attribution'&&people.some(p=>spellings(p).includes(text.trim())))return text
   // Quoted speech and code are separate, immutable spans. Scope edits to
   // an unambiguous family or a specific uncertain clause within one sentence.
   const chunks=text.split(new RegExp('('+quoted.source+')',quoted.flags))
   return chunks.map((chunk,i)=>i%2?chunk:chunk.split(sentences).map(line=>{
    if(!line.trim())return line
    if(context&&a.id===context.parent.id)line=line.replace(/给[他她](?=讲|说|读)/gu,'给孩子')
    if(frame&&!context&&sexed.test(line)){
     line=line.replace(/(^|[\s：，、；。]|末尾|结尾|后世|切换到|转入|切至|回到|出自|及|框架|为|是|以)([*_]*)(父子|父女|母子|母女)(?=(?:的)?(?:现代|当代|现实|后世)?(?:传说|对话|讲述|转述|叙事|问答|口述|框架))/gu,
      (full,prefix,md,term)=>term.startsWith(frame)?prefix+md+'亲子':full)
     if(field==='attribution')line=line.replace(/^((?:全知|第三人称|第一人称)?(?:叙述者|讲述者|旁白)(?:记录|讲述|转述|呈现|描述))(父子|父女|母子|母女)(?=对话|问答|互动)/u,
      (full,prefix,term)=>term.startsWith(frame)?prefix+'亲子':full)
    }
    // On a parent's own profile the subject can be implicit. Do not
    // extend that assumption to descriptions of someone else's family.
    if(ownChild&&!context&&a.kind==='character'&&/儿子|女儿/u.test(line)&&!people.some(p=>p!==ownChild.child&&p!==ownChild.parent&&includesPerson(line,p))){
     line=line.replace(/(^|[他她])((?:与|和|跟|给|向|对)(?:自己的)?)(?:儿子|女儿)(?=的|相处|讲|说|读|对话|交谈|互动|交流|问答)/gu,'$1$2孩子')
     if(field==='personality')line=line.replace(/^([，,]?(?:在|当))(?:女儿|儿子)(?=(?:追问|发问|询问|问起)(?:时|后))/u,'$1孩子')
      .replace(/^((?:最终|最后)?(?:究竟|到底)?(?:传给|告诉))(?:女儿|儿子)(?=多少|什么|哪些)/u,'$1孩子')
    }
    if(ownChild&&!context&&field==='text'&&accounts.some(account=>account.parent===ownChild.parent)&&
      line.startsWith(ownChild.child.name+'的')&&/讲述|讲故事|讲起|讲给|说故事/u.test(line)){
     line=line.replace(/([，,]并(?:且)?告诉)(?:女儿|儿子)/gu,'$1孩子')
    }
    if(sexed.test(line)){
     const applicable=context?[context]:neutral.filter(f=>includesPerson(line,f.child)||a.id===f.child.id||single)
     if(applicable.length===1){
      const f=applicable[0]
      const other=people.some(p=>p!==f.child&&p!==f.parent&&includesPerson(line,p))
      if(context||!other||single&&/(?:转入|结尾|收尾|尾声|后世|现代|当代|最后).{0,12}(?:父子|父女|母子|母女)/u.test(line)){
       const child='(?:'+spellings(f.child).filter(n=>resolve(n)===f.child).map(escape).join('|')+')'
       line=line.replace(pair,(word,at:number)=>{
        const before=line.slice(0,at).replace(/[*_]+$/u,'')
        const own=new RegExp(child+'(?:和|与)?(?:爸爸|妈妈|父亲|母亲)?$','u').test(before)
        if(own)return '亲子'
        const subject=before.split(/[，,；;。]/u).at(-1)??''
        if(other&&people.some(p=>p!==f.child&&p!==f.parent&&includesPerson(subject,p)))return word
        return (context||single)&&/(?:^|[，、：的以]人?|开头|尾声|结尾|现代|当代|现实|最后|转入|后世|(?:尾声|最后|结尾|收尾)(?:借|以|还有|另有|通过|又有)|年后|转为|切回|切入)$/u.test(before)?'亲子':word
       })
       const relation='(?:儿子|女儿|男孩|女孩|男童|女童)'
       line=line.replace(new RegExp('('+child+'(?:是|作为)(?:(?:爸爸|妈妈|父亲|母亲)的|一个)?)'+relation,'gu'),'$1孩子')
        .replace(new RegExp(relation+'(?='+child+')','gu'),'孩子')
      }
     }
    }
    if(account&&(container==='motivations'&&field==='text'||container==='arcStages'&&field==='description')&&/[他她]/u.test(line)){
     line=listenerResponse(line,account,cards.get(account.child.id)!.text,people)
    }
    if(!nouns.size||field==='name'||/[？?]/u.test(line))return line
    return line.split(/(?<=[，,])/u).map(clause=>{
     if(denied.test(clause)||uncertainty.test(clause))return clause
     for(const [term,{kind,claim}] of nouns){
      if(!clause.includes(term)||!claim.test(clause.replace(/[*_]/gu,'')))continue
      if(text.trim()===clause.trim()&&text===a.text)attribution=kind
      clause=clause.replace(term,term+'（仅为'+kind+'）')
     }
     return clause
    }).join('')
   }).join('')).join('')
  }
  const text=rewrite(a.text)
  const name=a.kind==='narrative'||a.kind==='worldline'?rewrite(a.name,undefined,'name'):a.name
  if(a.kind==='character'&&neutral.some(f=>f.child.id===a.id)&&/^(?:男|女)性?$/u.test(facts.gender??''))delete facts.gender
  for(const [key,value] of Object.entries(facts)){
   if(fields.has(key))facts[key]=rewrite(value,undefined,key)
   if(a.kind==='item'&&key==='appearance'){
    const source=nouns.get(a.name)
    if(source&&!artifacts.some(other=>other!==a&&other.kind==='item'&&other.name===a.name))
     facts[key]=qualifyItemAppearance(facts[key],a.name,source.kind)
   }
   if(value&&(structured.has(key)||key==='refs'&&a.kind==='narrative'||key==='personalityTags'&&a.kind==='character')){
    let changed=false
    const data:unknown=JSON.parse(value,(k:string,v:unknown)=>{
     if((key==='arcStages'&&k==='tags'||key==='personalityTags'&&k==='')&&Array.isArray(v)){
      return v.map(tag=>{
       const next=typeof tag==='string'?familyTag(tag):tag
       if(next!==tag)changed=true
       return next
      })
     }
     if(key==='refs'&&k!=='attribution'&&k!=='temporalScope')return v
     if(typeof v!=='string'||!fields.has(k))return v
     const next=rewrite(v,undefined,k,key)
     if(next!==v)changed=true
     return next
    })
    if(changed)facts[key]=JSON.stringify(data)
   }
  }
  if(attribution&&facts.reliability==='客观事实'&&!facts.attribution){
   facts.reliability=attribution==='传闻'?'可能不可靠':'人物推测'
   facts.attribution='原文中的'+attribution
   if(a.kind==='narrative'&&facts.refs){
    const refs=JSON.parse(facts.refs) as ImportNarrativeReference[]
    for(const ref of refs)if(qualifiedEvents.has(ref.eventId)&&ref.reliability==='客观事实'&&!ref.attribution){
     ref.reliability=attribution==='传闻'?'可能不可靠':'人物推测'
     ref.attribution=facts.attribution
    }
    facts.refs=JSON.stringify(refs)
   }
  }
  if(a.kind==='character'&&facts.relationships){
   const rows=JSON.parse(facts.relationships) as ImportRelationship[]
   let changed=false
   const kept=rows.filter(row=>{
    const target=resolve(row.target)
    if(!target||target.id!==row.characterId||!cards.has(target.id))return true
    const listener=familiesFound.find(f=>f.child.id===a.id&&f.hearing)
    const child=people.find(p=>p.id===a.id)
    if(child&&(reverseReport(child,target,row)||reportedListener(row)&&
     heardFromOther(child,target,row.description,listener)&&!direct(child,target))){
     omitted.push(a.name+' → '+target.name);changed=true;return false
    }
    const family=neutral.find(f=>a.id===f.child.id&&target===f.parent||a.id===f.parent.id&&target===f.child)
    if(family&&a.id===family.child.id&&offspring.test(row.relation??'')&&row.relation!=='孩子'){
     row.relation='孩子'
     changed=true
    }
    const description=rewrite(row.description,family)
    if(description!==row.description){row.description=description;changed=true}
    return true
   })
   if(changed)facts.relationships=JSON.stringify(kept)
  }
  try{validateImportSemanticArtifact({...a,name,text,facts})}catch{continue} // No truncation to fit field limits.
  a.name=name
  a.text=text
  a.facts=facts
  if(a.kind==='worldline'&&attribution&&facts.attribution==='原文中的'+attribution)qualifiedEvents.add(a.id)
  for(const label of omitted)omit(label,'正文只支持听闻故事，未建立直接人物关系')
 }
}
