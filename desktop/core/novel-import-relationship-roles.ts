import type {RelationPerson,RelationRow} from '../../src/lib/relationship-rules'
import type {ImportArtifact} from '../shared/novel-import'

const escapeName=(s:string)=>s.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&')
const uncertain=/(?:不曾|并未|没有|并非|不是|否认|是否|据说|听说|据传|传闻|谣言|可能|好像|似乎|假如|假设|如果|倘若|[？?])/u
const begin='(?:^|[“「，,：:、”])'
const end='(?=[，,。！；、”」]|$)'
const statement=(text:string,pattern:RegExp)=>text.split(/(?<=[。！？!?；：\n])/u).some(s=>!uncertain.test(s)&&pattern.test(s.trim()))
const list='(?:[^，。、！？和与\\s]{2,15}[、和与]){0,15}'

// Short names must also be known aliases. Never use a job title as a name.
function mention(p:RelationPerson){
 const parts=p.name.split(/[·•・]/u).filter(n=>n.length>=2&&p.aliases?.some(a=>a===n||a===n+'先生'||a===n+'女士'))
 return '(?:'+[...new Set([p.name,...parts])].map(escapeName).join('|')+')'
}

// The caller has already resolved both identities. Correct only the label
// on this side, preserving independent layers and all descriptions.
export function correctReciprocalRole(owner:RelationPerson,target:RelationPerson,row:RelationRow,reverse:RelationRow[],card:ImportArtifact,other:ImportArtifact,chapters:readonly string[]):RelationRow{
 const {name,item:{description}}=row
 if(!['后裔','父亲','母亲','上司','岳父','熟客','客户','顾客'].includes(name)||
    owner.locked||target.locked||owner.id===target.id||owner.name.length<2||target.name.length<2||
    card.origin!=='inferred'||other.origin!=='inferred'||uncertain.test(description))return row
 const withName=(label:string)=>({...row,name:label})
 const a=mention(owner),b=mention(target)
 const corroborated=(label:string,fragment:string)=>reverse.some(r=>r.name===label&&
   r.item.description.includes(fragment)&&!uncertain.test(r.item.description))
 const confirmed=(pattern:RegExp)=>chapters.some(t=>statement(t,pattern))
 const parent=(child:string,title:string)=>new RegExp(begin+child+'的'+title+b+'(?=来[了到]|惊愕|开口|说道|笑道|[，。！]|$)','u')
 if(name==='后裔'&&card.text.includes('家族')&&description.includes(owner.name)&&corroborated(name,owner.name)){
  const lineage=new RegExp(begin+b+'是'+a+'(?:家族)?的?后裔'+end,'u')
  if(confirmed(lineage))return withName('先祖')
 }
 if((name==='父亲'||name==='母亲')&&description.includes(owner.name+'的'+name)&&corroborated(name,owner.name+'的'+name)){
  const gender=card.facts.gender
  if((gender==='男'||gender==='女')&&confirmed(parent(a,name)))return withName(gender==='男'?'儿子':'女儿')
 }
 const holds=(p:ImportArtifact,title:RegExp)=>(p.facts.occupation??'').split(/[；。]/u)
  .some(job=>!uncertain.test(job)&&!/前|曾|原任|代理/u.test(job)&&title.test(job))
 if(name==='上司'&&description.includes('队长')&&corroborated('队长','队员')&&holds(other,/队长/u)){
  const roster=new RegExp(begin+'队长'+b+'，队员'+list+a+'(?=[、和与，。]|(?:已|全部|都|已全部)?到齐)','u')
  if(confirmed(roster))return withName('队员')
 }
 if(name==='岳父'){
  // The parent and fiancé must name the very same third party.
  const partners=owner.rows.filter(r=>r.name==='未婚夫'&&r.item.characterId&&
    target.rows.some(t=>t.name==='父亲'&&t.item.characterId===r.item.characterId&&t.item.target===r.item.target))
  if(partners.length===1){
   const partner=escapeName(partners[0].item.target)
   const father=parent(partner,'父亲')
   const testimony=new RegExp(begin+a+'是'+partner+'的未婚夫'+end,'u')
   const fiance=new RegExp(begin+a+'(?:看了眼|看向|望向|拉着|挽着|抱住)(?:他的)?未婚妻'+end,'u')
   if(reverse.some(r=>/^(?:未来|准)岳父$/u.test(r.name)&&statement(r.item.description,testimony))&&
      chapters.some(t=>statement(t,father)&&statement(t,fiance)))return withName('准女婿')
  }
 }
 if(name==='熟客'&&holds(card,/老板|店主/u)&&/(?:经常|常来|常到)/u.test(description)){
  const host=new RegExp('(?:老板|店主)'+a+'(?=[，。！]|起身|疑惑|回答|说道|开口|笑道)','u')
  const visit=new RegExp('“'+b+'(?:是[^。！？，“”]{1,22}，)?经常到我这里来。”'+a+'(?=回忆|果然|说道|笑道|回答)','u')
  if(chapters.some(t=>statement(t,host)&&visit.test(t)))return withName('店主')
 }
 if((name==='客户'||name==='顾客')&&holds(card,/接待(?:员|[^。；]{0,20}职员)/u)&&description.includes(owner.name)){
  const receiving=new RegExp(begin+a+'接待了?'+list+b+'(?=[、和与，。！])','u')
  const tour=new RegExp(begin+a+'打开了?[^，。！？]{1,14}，(?:并[^，。！？]{1,12}，)?让'+list+b+
   '(?:[、和与][^，。、！？和与\\s]{2,15}){0,12}能[^。！？]{0,10}打量','u')
  if(confirmed(receiving)||holds(card,/带看/u)&&confirmed(tour))return withName('接待')
 }
 return row
}
