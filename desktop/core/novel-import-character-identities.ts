import {normalizeWizardName,WIZARD_ALIAS_LIMIT,wizardCandidateId,wizardChapterCount,type WizardCandidate} from './novel-import-wizard'

type Chapter={content:string}
type Pair=[WizardCandidate,WizardCandidate]
const translated=/^(\p{Script=Han}{2,10})·(\p{Script=Han}{1,10})$/u
const distinctive=/^(?:[金银红紫蓝黑白灰棕褐碧绿]色?(?:发|眼|眸|瞳|须|眉)|独眼|鹰钩鼻)(?:的)?(?:探员|警官|侦探|巡警|警察|警长|骑士|牧师|神父|修女|军官|卫兵)$/u
const generic=/(?:主教|神父|教皇|牧师|修女|先生|女士|小姐|大人|阁下|警官|探员|队长|会长|老师|教授|医生|长老|总督|指挥官|骑士|陛下|殿下|部长|局长|主任|同事)$/u
const disputed=/(?:冒充|冒名|假冒|假扮|伪装成|自称|顶替|取代|扮作|冒牌|接任|接替|继任|转任|退位|同名|不是同一|并非同一|双胞胎)/u
const qualifier=/(?:前任|新任|上一任|下一任|第二任|另(?:外)?一[个位名])(?:的)?$/u
const kinship=/(?:哥哥|姐姐|弟弟|妹妹|兄弟|姐妹|兄长|兄妹|姊妹|父亲|母亲|儿子|女儿|丈夫|妻子|叔叔|伯父|堂兄|表兄)/u
const precedingKinship=new RegExp(kinship.source+'$','u')
const followingKinship=new RegExp('^(?:正|就|也|却|才|竟然|原来)?(?:是|为|乃)(?:他|她|其|对方)的?(?:(?:同父异母|同母异父)的?)?(?:亲生?|表|堂|继|养)?'+kinship.source,'u')
function disputedIdentity(text:string,at:number,after:number){
 // Scope succession and impersonation to this mention. An unrelated officer
 // later in a list, or the speaker's quoted words, do not modify the name.
 const boundary=/[，,。！？!?；;：:、“”「」"\r\n]/u
 const before=text.slice(Math.max(0,at-16),at).split(boundary).at(-1)!.trim()
 const following=text.slice(after,after+26).replace(/^[，,][ \t]*/u,'').split(boundary,1)[0]
 return disputed.test(before)||qualifier.test(before)||precedingKinship.test(before)||disputed.test(following)||followingKinship.test(following)||
  /^(?:他|她|此人)?(?:其实|原来)?(?:才是|原是|是|为|担任|作为)(?:前任|新任|上一任|下一任|第二任|另(?:外)?一[个位名])/u.test(following)
}
const dotted=/^\p{Script=Han}{1,10}·\p{Script=Han}/u
// Chinese prose has no spaces delimiting a transliterated surname. Require a
// visible boundary or a recognizable grammatical continuation. An unknown
// suffix may extend the surname and must not count as a matching full name.
const nameEnd=/^(?:$|[^\p{L}\p{N}·•・]|[的了也又是和与或及等在正已不没将向从对被把让为就却而才仍还很并则说问答道]|当即|立刻|突然|随即|来到|来了|来访|回到|返回|离开|走[进出向来]|站[在起]|到[场达]|提供|出现|起身|低声|抬起|看着|望着|\p{Script=Han}性的)/u
const endsName=(text:string,end:number)=>nameEnd.test(text.slice(end,end+8))
const occurrences=(text:string,name:string)=>{
 const positions:number[]=[]
 for(let i=text.indexOf(name);i>=0;i=text.indexOf(name,i+name.length))positions.push(i)
 return positions
}

// A nearby speaker answering the other name is counterevidence even across
// a paragraph break. Two mentions in the same sentence are never collapsed.
function separateActors(text:string,first:string,second:string){
 if(!text.includes(first)||!text.includes(second))return false
 for(const i of occurrences(text,second)){
  const before=text.lastIndexOf(first,i),after=text.indexOf(first,i+second.length)
  for(const j of [before,after]){
   if(j<0)continue
   const start=Math.min(i,j),end=Math.max(i,j)
   const gap=text.slice(start,end)
   if(!/[。！？!?\r\n]/u.test(gap))return true
   if(end-start>=160)continue
   const early=text.slice(start+(i<j?second:first).length,end)
   const late=text.slice(end+(i<j?first:second).length,end+32)
   const speaks=/^(?:[：:]\s*[“「"]|[^。！？!?\r\n“”「」"：:]{0,16}(?:回答|答道|问道|回应|应声|说|问|答|道|开口|反驳)[：:，“「"。！])/u
   if(speaks.test(early)&&speaks.test(late))return true
   if(/^[^。！？!?\r\n“”「」"：:]{0,12}(?:对视|互相|彼此|两人|二人|向他|向她|对他|对她|回应他|回应她)/u.test(late))return true
  }
 }
 return false
}

function combine(keep:WizardCandidate,other:WizardCandidate,chapters:Chapter[]){
 const aliases=[...new Set([...keep.aliases,other.name,...other.aliases])].filter(a=>a!==keep.name)
 const evidenceUnitIds=[...new Set([...(keep.evidenceUnitIds??[]),...(other.evidenceUnitIds??[])])]
 // A conservative no-op is preferable to losing a name or evidence reference.
 if(aliases.length>WIZARD_ALIAS_LIMIT||evidenceUnitIds.length>200)return
 return {...keep,aliases,...(evidenceUnitIds.length?{evidenceUnitIds}:{}),chapterCount:wizardChapterCount({name:keep.name,aliases},chapters)}
}

/** Initial, complete character checklist only. Never use alias similarity to
 * merge a pair without literal, independent witnesses in the selected text. */
export function mergeWitnessedCharacterNames(list:WizardCandidate[],chapters:Chapter[]):WizardCandidate[]{
 const characters=list.filter(c=>c.kind==='character')
 if(characters.length<2||characters.some(c=>!c.selected||c.id!==wizardCandidateId('character',c.name)))return list
 const names=new Map<string,Set<WizardCandidate>>()
 for(const c of characters)for(const n of [c.name,...c.aliases]){
  const key=normalizeWizardName(n)
  if(!key)continue
  if(!names.has(key))names.set(key,new Set())
  names.get(key)!.add(c)
 }
 const eligible=characters.filter(c=>c.sources.length===1&&c.sources[0]==='body'&&!c.sourceArtifactIds.length&&names.get(normalizeWizardName(c.name))?.size===1)
 const full=new Set(eligible.filter(c=>translated.test(c.name)))
 if(!full.size)return list
 const pairs:Pair[]=[]
 const byFirst=new Map<string,WizardCandidate[]>()
 for(const c of characters){
  const key=c.name[0]
  if(!byFirst.has(key))byFirst.set(key,[])
  byFirst.get(key)!.push(c)
 }
 const matching=(suffix:string)=>(byFirst.get(suffix[0])??[]).filter(c=>suffix.startsWith(c.name)&&endsName(suffix,c.name.length))

 // Both *full names* must immediately follow the same quoted title in one
 // chapter. Unknown or additional bearers veto the whole title across chapters.
 type Holders=Map<WizardCandidate,{chapters:Set<number>;count:number}>
 const titles=new Map<string,Holders>(),blocked=new Set<string>()
 for(const [index,{content}] of chapters.entries()){
  for(const hit of content.matchAll(/(?:“([^“”\r\n]{3,20})”|「([^「」\r\n]{3,20})」|"([^"\r\n]{3,20})"|‘([^‘’\r\n]{3,20})’)[ \t　]*(?=\p{Script=Han})/gu)){
   const title=normalizeWizardName(hit[1]??hit[2]??hit[3]??hit[4])
   if(!/^\p{Script=Han}{3,12}$/u.test(title)||generic.test(title)||blocked.has(title))continue
   const start=hit.index+hit[0].length,suffix=content.slice(start,start+40)
   const matches=matching(suffix)
   if(disputedIdentity(content,hit.index,start+(matches[0]?.name.length??0))){blocked.add(title);continue}
   if(!matches.length&&!dotted.test(suffix))continue
   if(matches.length!==1||!full.has(matches[0])){blocked.add(title);continue}
   const c=matches[0],holders:Holders=titles.get(title)??new Map()
   const witness=holders.get(c)??{chapters:new Set<number>(),count:0}
   witness.chapters.add(index)
   witness.count++
   holders.set(c,witness)
   titles.set(title,holders)
  }
 }
 for(const [title,holders] of titles){
  if(blocked.has(title)||holders.size!==2)continue
  const [a,b]=holders.keys()
  if(![...holders.get(a)!.chapters].some(index=>holders.get(b)!.chapters.has(index)))continue
  if([...(names.get(title)??[])].some(c=>c!==a&&c!==b))continue
  const [,left,surname]=a.name.match(translated)!,[,right,last]=b.name.match(translated)!
  const x=[...left],y=[...right]
  if(surname!==last||x.length!==y.length||x.filter((ch,i)=>ch!==y[i]).length!==1)continue
  // A shared surname or a bare job title is not a corroborating alias.
  const corroborated=a.aliases.some(n=>{
   const key=normalizeWizardName(n),owners=names.get(key)
   return key.startsWith(surname)&&key!==surname&&owners?.size===2&&owners.has(b)
  })
  if(!corroborated&&a.aliases.some(n=>names.get(normalizeWizardName(n))?.has(b)))continue
  let countA=0,countB=0,blockedPair=false
  for(const {content} of chapters){
   if(separateActors(content,a.name,b.name)){blockedPair=true;break}
   const count=(name:string)=>occurrences(content,name).filter(i=>content[i-1]!=='·'&&endsName(content,i+name.length)).length
   countA+=count(a.name)
   countB+=count(b.name)
  }
  if(blockedPair)continue
  const pair:Pair|undefined=countA>1&&countB===1?[a,b]:countB>1&&countA===1?[b,a]:undefined
  if(!pair)continue
  const [keeper,rare]=pair,attested=holders.get(keeper)!
  if(!corroborated&&(!names.get(title)?.has(keeper)||attested.count<3||attested.chapters.size<2))continue
  if(chapters.reduce((total,c)=>total+occurrences(c.content,rare.name).length,0)===1)pairs.push(pair)
 }

 // A visual descriptor and profession must directly prefix the same full
 // name at least twice. Short forms never count towards those two witnesses.
 for(const label of eligible.filter(c=>distinctive.test(c.name))){
  const holders=new Set<WizardCandidate>()
  let count=0,uncertain=false
  for(const {content} of chapters)for(const pos of occurrences(content,label.name)){
   const start=pos+label.name.length,suffix=content.slice(start,start+40)
   const matches=matching(suffix)
   if(disputedIdentity(content,pos,start+(matches[0]?.name.length??0)))uncertain=true
   if(!matches.length&&!dotted.test(suffix))continue
   if(matches.length!==1||!full.has(matches[0])){uncertain=true;continue}
   holders.add(matches[0]);count++
  }
  if(uncertain||count<2||holders.size!==1)continue
  const [owner]=holders,short=owner.name.split('·')[0]
  if(characters.some(c=>c!==owner&&(c.name.startsWith(short+'·')||names.get(short)?.has(c))))continue
  const evidence=label.name+owner.name,abbreviated=label.name+short
  if(chapters.some(({content})=>{
   if(!content.includes(label.name))return false
   const rest=content.replaceAll(evidence,owner.name).replaceAll(abbreviated,short)
   return separateActors(rest,label.name,owner.name)||separateActors(rest,label.name,short)
  }))continue
  pairs.push([owner,label])
 }

 // Decide simultaneously. A competing pair or a transitive chain leaves
 // every participant unchanged rather than picking the first proposal.
 const partners=new Map<WizardCandidate,Set<WizardCandidate>>()
 for(const pair of pairs)for(const c of pair){
  if(!partners.has(c))partners.set(c,new Set())
  partners.get(c)!.add(c===pair[0]?pair[1]:pair[0])
 }
 const merged=new Map<WizardCandidate,WizardCandidate>(),removed=new Set<WizardCandidate>()
 for(const [keep,other] of pairs){
  if(partners.get(keep)!.size!==1||partners.get(other)!.size!==1)continue
  const result=combine(keep,other,chapters)
  if(result){merged.set(keep,result);removed.add(other)}
 }
 return removed.size?list.filter(c=>!removed.has(c)).map(c=>merged.get(c)??c):list
}
