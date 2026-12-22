import type {ImportArtifact} from '../shared/novel-import'
import type {RelationPerson} from './novel-import-relationship-identity'

type Chapters=readonly {content:string}[]
type Subject={name:string;knownAs:string[];others:string[]}
const residence=/(?:寄身|暂住|暂居|借宿|寄住|寄居|住在|住进|入住|流落)(?:于|在)?(\p{Script=Han}{0,12}?(?:救济院|济贫院|救助站|收容所|救济所|避难所))/u
const employment=/(?:无业|失业|待业|未就业|被解雇|被辞退|下岗|无事可做|没事可做|(?:失去|丢了|没(?:有)?|无|暂无|找不到)(?:了|固定|正式|稳定|的){0,3}(?:工作|职业|差事|饭碗))/u
const reported=/(?:据说|听说|据传|传闻)/u
const held=/^(?:他|她)?(?:曾经?|以前)?(?:还)?(?:当过|做过|是|担任过|担任|任过|任)$/u
const boundary=/[。！？!?；;\r\n]/u
const key=(s:string)=>s.normalize('NFKC').replace(/[\s·・•]/gu,'').toLowerCase()

// Retain the terminator: a question is not a statement. Do not treat a
// truncated window as an affirmative sentence either.
function sentenceEnd(content:string,start:number){
 const window=content.slice(start,start+160),end=window.search(boundary)
 return end>=0?window.slice(0,end+1):start+window.length===content.length?window:undefined
}

function* positions(content:string,term:string){
 for(let i=content.indexOf(term);i>=0;i=content.indexOf(term,i+term.length))yield i
}

function sameShelter(content:string,pos:number,address:string){
 const scene=content.slice(Math.max(0,pos-1024),pos),anchor=scene.lastIndexOf(address)
 if(anchor<0)return false
 const later=scene.slice(anchor+address.length)
 return !/(?:区|街|镇|村|城|路|东|西|南|北|另一个|另一家)(?:救济院|济贫院|救助站|收容所|救济所|避难所)/u.test(later)
}

// The people calling witnesses need not be staying at the shelter. The
// relative clause must put the owner immediately between the sleeping verb
// and the position of the other residents, without a second possible subject.
function overnightWitness(before:string,after:string,others:string[]){
 const time=/(?:昨晚|昨夜|当晚|当夜|夜里)(?:睡在|宿在|住在)$/u.exec(before)
 if(!time||!/^(?:邻铺|旁边|附近|身旁|隔壁)的(?:[数几多一两三四五六七八九十]+[名位个])?(?:住客|住户|居民|难民|贫民|借宿者|寄宿者|房客)/u.test(after))return false
 const introduction=before.slice(0,time.index)
 if(/(?:没|未|并非|否认|传言|据称)/u.test(introduction))return false
 if(!others.some(n=>introduction.includes(n)))return true
 return /(?:请来|找来|叫来|领来|带来|召来|唤来|询问|走向|见到|采访|找到)(?:了)?$/u.test(introduction)
}

// Bankruptcy and temporary shelter can both be witnessed without establishing
// unemployment. Never infer this distinction just from a lack of search hits.
function bankruptcyOnly(subject:Subject,chapters:Chapters,address:string){
 let witnessed=false
 const present=new Set<number>(),overnight=new Set<number>()
 for(const [index,{content}] of chapters.entries()){
  if(!content.includes('破产')&&!content.includes(address)&&!employment.test(content))continue
  for(const name of subject.knownAs)for(const pos of positions(content,name)){
   const before=content.slice(Math.max(0,pos-48),pos).split(boundary).at(-1)!
   const start=pos+name.length,after=sentenceEnd(content,start)
   if(employment.test(before+(after??''))||employment.test(content.slice(start,start+48)))return false
   if(name!==subject.name||after===undefined)continue
   if(subject.others.some(n=>after.includes(n)))continue
   const sentence=before+after
   if(reported.test(sentence)||/(?:[?？吗]|是否|并未|没有|不是|并非|未曾|假如|假装|假设|如果|要是|一旦|倘若|万一|或许|可能|似乎|据称|谣传)/u.test(sentence))continue
   if(/(?:探访|探视|探望|探亲|来访|拜访|办事|看望|路过|做客|捐赠|仅来|只来)/u.test(sentence))continue
   if(overnightWitness(before,after,subject.others)&&sameShelter(content,pos,address))overnight.add(index)
   if(subject.others.some(n=>before.includes(n)))continue
   // Bind the residence verb to the name. Intervening subjects and relative
   // clauses (e.g. a relative's stay) cannot establish the character's stay.
   const words=/破产的$/u.test(before)?after:after.replace(/^破产后[，,]?/u,'')
   if(words!==after||/破产的$/u.test(before)){
    const stay=residence.exec(words)
    if(stay?.index===0&&stay[1]===address&&/^[。！!；;\r\n]?$/.test(words.slice(stay[0].length)))witnessed=true
   }
   // Mere presence is insufficient. The alternative is independent testimony
   // in another chapter about sleeping beside this person in the same shelter.
   if(before.includes(address)&&/(?:内|里)[，,]?破产的$/u.test(before))present.add(index)
  }
 }
 return witnessed||[...present].some(i=>[...overnight].some(j=>j!==i))
}

function attributedReport(prefix:string,subject:Subject,parts:string[]){
 const nameAt=prefix.lastIndexOf(subject.name)
 if(nameAt<0)return false
 const before=prefix.slice(0,nameAt).split(boundary).at(-1)!
 const after=prefix.slice(nameAt+subject.name.length)
 const words=after.replace(/^[，,]/u,'')
 if(held.test(words)&&/^[“「"\s]*(?:据说|听说|据传|传闻)$/u.test(before))return true
 if(/^[“「"\s]*$/u.test(before)&&words.search(reported)===0&&held.test(words.replace(reported,'')))return true
 // A thought following a self-introduction can omit the subject. Require
 // both the speaker's exact name and a second, matching position as anchors.
 if(!/我是[^，,。！？“”]{0,16}$/u.test(before))return false
 const lines=after.split(/\r?\n/u).filter(line=>line.trim())
 if(lines.length!==2||!/^([。！!，,]|”)/u.test(lines[0])||subject.others.some(n=>lines[0].includes(n)))return false
 const [position,report,...rest]=lines[1].trim().split(/(?:…+|\.{3,})/u)
 return !rest.length&&position.startsWith('前')&&parts.some(p=>p.trim()===position)&&
  !!report&&report.search(reported)===0&&held.test(report.replace(reported,''))
}

function onlyReported(role:string,parts:string[],subject:Subject,chapters:Chapters){
 let witnessed=false
 for(const {content} of chapters)for(const pos of positions(content,role)){
  const prefix=content.slice(Math.max(0,pos-100),pos)
  const suffix=sentenceEnd(content,pos+role.length)
  if(!subject.knownAs.some(n=>prefix.includes(n)||suffix?.includes(n)))continue
  // A competing attribution, unqualified occurrence or longer profession
  // makes the edit unsafe. In particular, check later chapters as well.
  if(suffix===undefined||/[?？吗]|是否/u.test(suffix)||/^[\p{L}\p{N}]/u.test(suffix)||!attributedReport(prefix,subject,parts))return false
  witnessed=true
 }
 return witnessed
}

/** Refine two narrow, independently evidenced claims. No changes to the
 * biography, source passages, references, or the author's confirmed fields. */
export function repairOccupationEvidence(card:ImportArtifact,chapters:Chapters,people:readonly RelationPerson[]):ImportArtifact{
 const raw=card.facts.occupation
 if(card.kind!=='character'||card.origin!=='inferred'||!raw||!card.name.trim())return card
 const parts=raw.split(/([，,、；;])/u)
 const address=raw.includes('破产')?residence.exec(raw)?.[1]:undefined
 const jobless=address?parts.findIndex(p=>p.trim()==='无业'):-1
 const former=reported.test(raw)?[]:parts.flatMap((p,index)=>{
  const match=/^前(\p{Script=Han}{2,16})$/u.exec(p.trim())
  return match?[{index,role:match[1]}]:[]
 })
 if(jobless<0&&!former.length)return card
 const others=people.filter(p=>p.id!==card.id).flatMap(p=>[p.name,...p.aliases??[]]).filter(Boolean)
 const ownerKey=key(card.name)
 if(!ownerKey||others.some(n=>key(n)===ownerKey))return card
 const knownAs=[...new Set([card.name,...people.find(p=>p.id===card.id)?.aliases??[]].filter(n=>n.trim()))]
 const subject={name:card.name,knownAs,others}
 for(const {index,role} of former){
  if(onlyReported(role,parts,subject,chapters))parts[index]=parts[index].replace('前'+role,'据说曾是'+role)
 }
 if(jobless>=0&&address&&bankruptcyOnly(subject,chapters,address))parts.splice(jobless===0?0:jobless-1,2)
 const occupation=parts.join('')
 return occupation===raw?card:{...card,facts:{...card.facts,occupation}}
}
