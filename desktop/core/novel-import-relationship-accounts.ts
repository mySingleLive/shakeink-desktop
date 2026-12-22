import type {RelationPerson as Person,RelationRow as Row} from '../../src/lib/relationship-rules'

const key=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s·•・‧∙⋅]/gu,'')
const escape=(s:string)=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
const uncertain=/假如|如果|倘若|假设|假装|或许|似乎|可能|据说|据传|传闻|并非|否认|不是|并未|未曾|没有|是否|从未|并不|[？?]/u
const action=new Map([['投诉','查问'],['办案','调查'],['求助','求助'],['搭话','咨询']])
const speaker=(who:string)=>who+'(?:(?:愣|按|看|笑|叹|点头|低声|小声|转身|沉默|停顿|皱眉)[^：“”。！？]{0,16})?(?:说|道)：\\s*“'

// Both descriptions must describe the same event. Merely having opposed
// labels (or two genuine requests in opposite directions) proves nothing.
function reconcile(row:Row,back:Row,a:string,b:string,chapters:readonly string[]):Row|undefined{
 const first=row.item.description,second=back.item.description
 const claim=row.name==='办案'?first.replace(/[，。]事后(?:追问|询问)[^。！？]{0,20}是否[^。！？]{1,20}。?$/u,''):first
 if(uncertain.test(claim)||uncertain.test(second))return
 const test=(pattern:string,text:string)=>new RegExp(pattern,'u').test(text)
 const witnessed=(...patterns:string[])=>{
  const proofs=patterns.map(pattern=>new RegExp(pattern,'u'))
  return chapters.some(text=>proofs.every(proof=>{
   const match=proof.exec(text)
   if(!match)return false
   const lead=text.slice(Math.max(0,match.index-60),match.index).split(/[。！？\n]/u).at(-1)!
   const end=match.index+match[0].length
   return !uncertain.test(lead+match[0])&&!/^[吗么呢]?[?？]/u.test(text.slice(end))
  }))
 }
 const contrary=(pattern:string)=>{
  const re=new RegExp(pattern,'u')
  return [first,second,...chapters].some(text=>re.test(text))
 }
 let name=row.name==='搭话者'?'搭话':row.name
 if(name==='投诉'){
  // Discard an unsupported interrogation only when its sole factual
  // detail (the officer's account of the complaint) is already retained.
  const echo=new RegExp(b+'说被[他她]([\\p{Script=Han}]{2,10})(?=[，。；])','u').exec(first)?.[1]
  if(!echo||!/斥责|投诉|控告/u.test(first)||
     !test('^[^。，；]{0,30}负责查问，被[^。，；]{0,8}'+a+'(?:反复)?斥责[、纠缠]*，[^。，；]{0,24}被'+a+echo+'["”]?。?$',second)||
     contrary(b+'(?:曾|又|也|已)?(?:查问|询问|盘问|审问)了?'+a)||
     !witnessed(speaker(b)+'[^“”。！？]{0,28}我被'+a+echo+'[^“”]{0,25}”',
      '我(?:要|会)(?:控告|投诉|举报)你们'))return
  return row
 }
 if(name==='办案'){
  if(!test('负责'+b+'死亡案的(?:现场)?调查',first)||!test('^'+a+'负责'+b+'死亡案的(?:警方)?调查',second)||
     contrary(b+'(?:曾|又|也)?调查了?'+a))return
  const assigned=witnessed(a+'负责调查'+b+'死亡案(?=[。！，；])')
  if(!assigned&&!witnessed(b+'死亡在[^。！？]{1,38}。','这件事(?:情)?也?由'+a+'负责',
      '发现'+b+'尸体的[^。！？]{1,12}。”[^。！？]{0,12}'+a+'停在'))return
  name='调查'
 }else if(name==='求助'){
  if(!test('指定请'+b,first)||!/^(?:求助|求医|求卜|求救)者，/u.test(second)||!test(a+'称|救了'+a,second)||
     contrary(b+'(?:也|又|曾)?(?:向'+a+'求(?:助|救|援)|(?:求助于|恳求|请求)'+a+')|'+speaker(b)+'我也?想?请'+a)||
     !witnessed(speaker(a)+'我(?:想)?请'+b+'(?:先生|女士)?帮我[^“”。！？]{1,14}。”'))return
 }else if(name==='搭话'){
  if(!test('听见'+b+'谈论[^。]{1,30}主动[^。]{0,16}推荐',first)||!test(a+'插话[^。]{1,40}'+b+'[^。]{0,8}放心',second)||
     contrary(b+'(?:又|也|曾)?(?:向|找)'+a+'咨询')||
     !witnessed(a+'[^。！？]{1,12}听见了'+b+'[^。！？]{1,12}。\\s*“[^“”]{0,14}我推荐你[^“”]{1,48}”'+a+'[^。！？”]{1,30}推荐道'))return
  name='推荐'
 }else return
 const description=first.includes(second)?first:second.includes(first)?second:first+'\n'+second
 if(description.length<=500)return {...row,name,item:{...row.item,description}}
}

export function correctRelationshipAccounts(people:Person[],chapters:readonly string[],mixed:ReadonlySet<string>):Person[]{
 const owners=new Map<string,Person|null>()
 const names=(p:Person)=>[p.name,...p.aliases??[]]
 for(const p of people)for(const n of names(p)){
  const k=key(n)
  if(k)owners.set(k,owners.has(k)&&owners.get(k)!==p?null:p)
 }
 const mention=(p:Person)=>'(?:'+names(p).filter(n=>key(n).length>1&&owners.get(key(n))===p).map(escape).join('|')+')'
 const allowed=(p:Person)=>!p.locked&&!mixed.has(p.id)&&key(p.name).length>1&&owners.get(key(p.name))===p
 function only(p:Person,q:Person){
  const rows=p.rows.filter(r=>r.item.characterId===q.id||owners.get(key(r.item.target))===q)
  if(rows.length===1&&!rows[0].pair&&rows[0].item.characterId===q.id&&owners.get(key(rows[0].item.target))===q)return rows[0]
 }
 const edits=new Map<Row,Row|null>()
 for(const p of people)if(allowed(p))for(const row of p.rows){
  const expected=action.get(row.name==='搭话者'?'搭话':row.name)
  if(!expected||edits.has(row))continue
  const q=owners.get(key(row.item.target))
  if(!q||p===q||!allowed(q)||only(p,q)!==row)continue
  const back=only(q,p)
  if(!back||back.name!==expected)continue
  const forward=reconcile(row,back,mention(p),mention(q),chapters)
  if(!forward||[p.name,q.name].includes(forward.name))continue
  edits.set(row,forward)
  edits.set(back,null)
 }
 return edits.size?people.map(p=>({...p,rows:p.rows.flatMap(row=>edits.has(row)?edits.get(row)??[]:row)})):people
}
