import type {ImportArtifact} from '../shared/novel-import'
import type {RelationPerson} from './novel-import-relationship-identity'

type Chapters=readonly {content:string}[]
type Stage={name:string;description?:string;chapterIndex?:number|null}

// Keep a sentence boundary so a question cannot join two otherwise unrelated statements.
function statements(content:string){
 return content.split(/(?<=[。！？!?])/u).map(s=>/[？?]$/u.test(s)?'。':s).join('')
}

// An anchor denotes the event itself, never the chapter which recalls it.
// Require independent confirmation of the old post and of the new title.
function retrospective(chapters:Chapters,start:number,names:string[],previous:string,title:string,description:string){
 let left=false,joined=false
 for(let i=0;i<chapters.length;i++){
  const {content}=chapters[i]
  if(!names.some(name=>content.includes(name)))continue
  for(const raw of statements(content).split(/[，。；：、！？\r\n]/u)){
   const clause=raw.trim().replace(/^[“”‘’「」]+/u,'')
   const name=names.find(n=>clause.startsWith(n))
   if(!name)continue
   const words=clause.slice(name.length)
   if(!words.includes(previous)&&!words.includes(title))continue
   if(/再次|再度|重[返回新]|转回|又转|复任|辞去|复职/u.test(words))return false
   if(i<=start)continue
   const from=/^(?:也|原本|原先|过去|曾经|此前)?(?:是)?[从由]([\p{Script=Han}]{2,20}?)转(?:[来出]|[为成任][的了]?[“‘「]?([\p{Script=Han}]{2,20}?)[”’」]?)[了的]?[”’」]?$/u.exec(words)
   const to=/^(?:早已|已经|曾经|选择了?|曾|已)?(?:成为|转为|转任|就任|担任)[“‘「]([^”’」]+)[”’」]/u.exec(words)
   if(from?.[1]===previous){
    const target=from[2]
    if(left||target&&target!==title&&!['成为','转为','就任','转任'].some(verb=>description.includes(verb+target)))return false
    left=true
   }
   if(to?.[1]===title){
    if(joined)return false
    joined=true
   }
  }
 }
 return left&&joined
}

const transitionTitle=(stage:Stage)=>/^(?:成为|转为|转任|就任|担任)[“‘「]([^”’」]+)[”’」]$/u.exec(stage.name)?.[1]

function repairTransition(before:Stage,after:Stage,chapters:Chapters,names:string[],stages:Stage[]){
 const i=before.chapterIndex,j=after.chapterIndex
 if(i==null||!chapters[i]||j==null||j<=i||!chapters[j])return false
 const leave=/[；。](?:当日|当时|此时|那天|当天)?(?:因故|正在|恰逢|正好)?(轮休|休假|请假|休沐)。?$/u.exec(before.description??'')
 const title=transitionTitle(after)
 if(!title||title===before.name||!leave||!leave.index||stages.some(s=>s!==after&&transitionTitle(s)===title))return false
 if(!before.description?.includes(before.name)||!after.description?.includes(before.name)||!after.description.includes(title))return false
 // Save only the actual source phrase. Do not carry an inferred reason for the absence forward.
 const matches=[...statements(chapters[i].content).matchAll(/(?:^|[，。；：、！？\r\n])\s*(?:另?[一二三四五六七八九十几]?[位名个])?([“‘「]([^”’」\r\n]{1,20})[”’」]([^，。；：、！？\r\n]{1,100}?)(轮休|休假|请假|休沐))(?=[，。；！？\r\n]|$)/gu)]
  .filter(m=>m[2]===title&&names.includes(m[3])&&m[4]===leave[1])
 if(matches.length!==1||!retrospective(chapters,j,names,before.name,title,after.description))return false
 const note=matches[0][1],detail=after.description.includes(note)?after.description:after.description+'\n\n'+note+'。'
 if(detail.length>2000)return false
 before.description=before.description.slice(0,leave.index)+'。'
 after.description=detail
 before.chapterIndex=null
 after.chapterIndex=null
 return true
}

// Resolve an inherited trade only when the child is identified immediately
// before the family account. A new speaker or second child breaks the chain.
function inheritedTrade(previous:string,lead:string,child:string,trade:string,names:string[]){
 const name=names.find(n=>previous.includes(child+n))
 if(!name)return false
 const rest=previous.slice(previous.indexOf(child+name)+child.length+name.length)
 if(rest&&!/^(?:共同|一同|一起|一块|同)?(?:住|生活|居住|租|搬|同住)[^，,：:；;“”‘’「」]*$/u.test(rest))return false
 if((previous.match(/儿子|女儿/gu)?.length??0)!==1||/两个|两名|子女|其他|另[一有]|分别|并非|不是/u.test(previous))return false
 const clauses=lead.split(/[，,]/u)
 const parent=/^(?:[她他]的)?(亡[夫妻父母]|丈夫|妻子|父亲|母亲)(?:生前|原来|原本|曾经|早年)?(?:是|曾是|从事|当|担任)/u.exec(clauses[0])?.[1]
 if(!parent||!clauses[0].includes(trade)||/[未没无非不]/u.test(clauses[0]))return false
 if(/[：:；]|听说|据说|传闻|不是|并非|另一|从未|未曾|绝非/u.test(lead)||!clauses[1]?.replace(/^[她他]的/u,'').startsWith(child))return false
 if((lead.match(/儿子|女儿/gu)?.length??0)!==1||!lead.endsWith('，'))return false
 // Only age or marital status may intervene without introducing a different subject.
 const childClauses=clauses.slice(1,-1)
 childClauses[0]=childClauses[0].replace(/^(?:[她他]的)?(?:儿子|女儿)/u,'')
 const action=childClauses.pop()!
 const age=/^(?:大概|大约|约|今年|年近|现年)?[一二三四五六七八九十百零〇两\d]+[来余多]?岁(?:左右)?$/u
 const status=/^(?:没有|尚未|已|已经|还没|还未)?(?:成年|结婚|成家|婚配|娶妻|出嫁|嫁人|成亲|妻子|丈夫|配偶)$/u
 if(childClauses.some(clause=>!age.test(clause)&&!status.test(clause)))return false
 if(action.includes(/[夫父丈]/u.test(parent)?'母亲':'父亲'))return false
 return /^(?:长大后|成年后|已经|已|后来)?(?:继承|接手|接管)了?(?:[他她]?(?:父亲|母亲|父母|双亲|家族|父辈)的?(?:手艺|事业|职业|生意)|家业|祖业)$/u.test(action)
}

function repairIncome(stage:Stage,chapters:Chapters,names:string[]){
 const i=stage.chapterIndex
 if(i==null||!chapters[i]||!stage.description)return false
 const pay=/([日周月年]薪)(约为?|为)?((?:\d+(?:\.\d+)?[\p{Script=Han}]{1,3}){1,3})的([\p{Script=Han}]{2,10})之([子女])/u.exec(stage.description)
 if(!pay||!names.some(name=>stage.description!.slice(0,pay.index).endsWith(name+'作为')))return false
 const [,period,approx='',amount,trade,gender]=pay
 const source=chapters[i].content.replace(/\s/gu,'')
 if(source.split(amount).length!==2)return false
 const sentences=statements(source).split(/[。！？!?]/u)
 const position=sentences.findIndex(s=>s.includes(amount))
 if(position<0)return false
 const sentence=sentences[position],at=sentence.indexOf(amount)
 if(/谣言|谣传|辟谣|传闻|并不属实|不实|毫无根据|否认|捏造|据传|假设|假如|如果/u.test(sentence))return false
 const prefix=sentence.slice(0,at),suffix=sentence.slice(at+amount.length)
 if(!/^(?:左右|上下|整)?(?:[，,；;”’」]|$)/u.test(suffix))return false
 const actual=/([日周月年]薪)(?:约为?|为|是)?$/u.exec(prefix)
 if(!actual||actual[1]===period)return false
 const previous=sentences[position-1]??''
 // Adjacent quoted paragraphs need an attributed family account, not an anonymous exchange.
 if(/^[”’」][“‘「]/u.test(prefix)&&(!/[：:][“‘「]/u.test(previous)||!/[她他]的/u.test(prefix.slice(2,4))))return false
 const lead=prefix.slice(0,actual.index).replace(/^[”’」]?[“‘「]?/u,'')
 const child=gender==='女'?'女儿':'儿子'
 if(!names.includes(lead)&&!inheritedTrade(previous,lead,child,trade,names))return false
 const corrected=stage.description.replace(pay[0],trade+'之'+gender+'（本人'+actual[1]+approx+amount+'）')
 if(corrected.length>2000)return false
 stage.description=corrected
 return true
}

export function repairArcEvidence(card:ImportArtifact,chapters:Chapters,people:readonly RelationPerson[]):ImportArtifact{
 if(card.kind!=='character'||card.origin!=='inferred'||!card.facts.arcStages)return card
 let stages:Stage[]
 try{stages=JSON.parse(card.facts.arcStages)}catch{return card}
 if(!Array.isArray(stages)||!stages.length||stages.some(s=>typeof s?.name!=='string'||s.description!=null&&typeof s.description!=='string'))return card
 const aliases=people.find(p=>p.id===card.id)?.aliases??[]
 const names=[card.name,...aliases].filter(n=>n&&!people.some(p=>p.id!==card.id&&(p.name===n||p.aliases?.includes(n)))).sort((a,b)=>b.length-a.length)
 if(!names.includes(card.name))return card
 let changed=false
 for(const [index,stage] of stages.entries()){
  if(repairIncome(stage,chapters,names))changed=true
  if(index&&repairTransition(stages[index-1],stage,chapters,names,stages))changed=true
 }
 return changed?{...card,facts:{...card.facts,arcStages:JSON.stringify(stages)}}:card
}
