// Shared by the desktop importer and the character editor. The row owner is
// always the subject. Swap endpoints once, before comparing semantic keys.
export type RelationRow = {
  name: string
  item: {target: string; description: string; characterId?: string | null}
  pair?: string
}
export type RelationPerson = {
  id: string
  name: string
  aliases?: readonly string[]
  rows: RelationRow[]
  locked?: boolean
}

export const RELATIONSHIP_NAMING =
  "同一方向同一含义合为一条，朋友与好友统一写好友。身份明确时用老师、同僚等名词，其他互动优先用主动动词，如利用、求助、交易，不写利用对象、求助对象。"+
  "主语是发起方，被利用应改由利用者指向对方，不能丢失或反置事实。同一群体统一称谓，有交易等不同事实另列，不能顶替同僚关系。"

const canonical = new Map<string,string>()
for (const [name,...variants] of [
  ["好友","朋友","好朋友","挚友","密友","至交","好友关系","亲密朋友"],
  ["同僚","同仁","同僚关系"],["同事","同事关系"],["同门","师兄弟","同门师兄弟","同门弟子"],
  ["师父","师傅"],["合作","合作者","合作方","合作伙伴","合作对象"],["交易","交易方","交易伙伴","交易对象","生意伙伴"],
  ["赠予","赠送","送赠"],["欺骗","欺诈"],["敌人","敌手","仇敌","敌对对象"],["下属","部下"],["哥哥","兄长"],
  ["求助","求助方","求助者","求助对象"],["救助","施救","救助者","施救者","救援","解救","救人者","营救","拯救"],
  ["询问","询问者","问询","问询者"],["加害","加害者"],["帮助","帮助者","帮手"],
  ["参照","参照对象"],["比较","比较对象"],["社交","社交对象"],["敌视","敌视对象"],
  ["利用","利用者","利用方","利用对象","用作载体"],["敌视","敌视者"],["同行","同行者"],
  ["杀害","杀"],["调查","追查","查探"],["照顾","看顾","照管","照看","照料"],["求助","求援","求救"],
  ["雇佣","雇用","雇请"],["邻居","邻人"],["熟人","熟识"],["委托","委托人","案件委托人"],
  ["引荐","引荐人"],["介绍","介绍人"],["报丧","报丧人"],
]) for(const variant of variants)canonical.set(variant,name)

// Use the more precise name only when both descriptions are present.
const generic = new Map([["诈骗","欺骗"],["酬谢","感谢"],["救助","帮助"]])

const inverse = new Map([
  ["被杀","杀害"],["被赠","赠予"],["被查","调查"],["被骗","欺骗"],["被骗者","欺骗"],["被骗投资","诱骗投资"],
  ["获救者","救助"],["被救者","救助"],["被救","救助"],["被解救者","救助"],["受害者","加害"],
  ["被害者","加害"],["被杀者","杀害"],["遇害者","杀害"],["受助者","帮助"],["受教者","教导"],
  ["受助","帮助"],["受骗者","欺骗"],["受骗","欺骗"],["受害方","加害"],["受其求援","求助"],
  ["受委托","委托"],["受委托者","委托"],["受委托人","委托"],["受托","委托"],["受托人","委托"],
  ["受雇","雇佣"],["受雇者","雇佣"],["受盘问","盘问"],["受告知者","告知"],["受庇护","庇护"],
  ["受制于","控制"],["受训者","训练"],["受评","评价"],["受谢者","感谢"],
])
const actor = new Set([
  "利用","求助","合作","交易","协助","救助","保护","调查","追查","追捕",
  "追踪","追杀","击杀","杀害","谋杀","谋害","袭击","攻击","刺杀","监视",
  "观察","询问","问询","接待","雇佣","雇用","欺骗","诈骗","指导","教导",
  "传授","求教","威胁","威逼","委托","收留","引导","推荐","举报","报复",
  "控制","绑架","冒充","伪装","报答","拯救","营救","崇拜","爱慕","暗恋",
  "追求","支持","赞助","资助","怀疑","交涉","研究","组织","介绍","帮助",
  "护送","解救","竞争","袭杀","抢劫","追缉","讨伐","监管","诊断","折服",
  "探望","讲述","运送","祈求","通报","清剿","封印","蛊惑","复活","舍弃",
  "质疑","逮捕","伤害","陷害","阻止","惩罚","命令","指挥","指使","背叛",
  "信任","依赖","接触","照顾","暗杀","监控","雇请","审问","交战","威慑",
  "勒索","暗算","指控","审讯","拘捕","欺诈","救援","请求","教唆","制裁",
  "招募","审查","审判","崇敬","侦查","协作","欺凌","打压","提供情报","通灵",
  "解梦","仲裁","敌视","警戒","惊惧","训斥","收买","拷问","追问","搜查",
  "指点","追索","转交","出卖","怀念","劝阻","唤醒","驱逐","设计","排挤",
  "勒令","试探","接应","托付","背负","宣讲","施救","召集","引荐","处置",
  "训导","敬重","见证","考查","识破","报丧","评估","评价","收购","出售",
  "争取","接纳","同行","引述","赠送","赠予","送赠","指教","受赠",
  "比较","参照","训诫","传话","走访","交谈","侦察","跟踪","施法","治疗",
  "施压","询价","试炼","召唤","掩护","照料","干扰","设伏","守护","求救",
  "对抗","接头","联络","报案","盘查","检验","检查","尸检","复仇","解梦推演","间接付款",
  "求援","盘问","制服","追随","影响","接收","听讲","搭话","看顾","照看","照管","查探",
])
export function relationshipRule(input:string) {
  const label=input.trim()
  const reversed=inverse.get(label)
  if(reversed)return {name:reversed,reverse:true}
  const role=/^被.{1,2}的(同伴|同僚|好友|老师|同事)$/u.exec(label)
  if(role)return {name:role[1],reverse:false}
  const passive=label.startsWith("被")
  const verb=(passive?label.slice(1).replace(/^其/u,""):label).replace(/(?:的?对象|目标|者|方)$/u,"")
  // An explicit 被 + action states its own direction. Keep legal titles
  // and qualified nouns (e.g. 被告人) intact, never strip their first letter.
  const clearPassive=passive&&!/^被(?:迫|动)/u.test(label)&&/^[\p{Script=Han}]{2,4}$/u.test(verb)&&
    !/^(?:告人?|保险人|代理人|继承人|监护人|申请人|执行人|担保人|害人|扶养人|赡养人|委托人|举报人)$|的|方$/u.test(verb)
  const key=actor.has(verb)||clearPassive?verb:label
  return {name:canonical.get(key)??key,reverse:passive&&key!==label}
}

// Only an unequivocal assertion between the two named participants can
// override an imported object label. Never infer direction from a verb alone.
function targetActs(owner:string,target:string,row:RelationRow,aliases:readonly string[]) {
  if(!row.name.endsWith("对象"))return false
  const action=row.name.slice(0,-2)
  if(!actor.has(action))return false
  const statement=row.item.description.trim().replace(/[。.]$/u,"")
  if([action,action+"了"].some(verb=>statement===target+verb+owner||statement===owner+"被"+target+verb))return true
  // The deceased, even if listed first on a card, cannot be the examiner.
  if(!["检查","尸检","检验"].includes(action))return false
  return [target,...aliases].some(n=>{
    if(!n)return false
    const subject=statement.startsWith(n)?statement:statement.replace(/^(?:医师|医生|法医|验尸官|通灵者)/u,"")
    if(action==="尸检"&&[n,n+"在现场"].some(start=>subject===start+"检验了"+owner+"的死因"))return true
    const prefix=n+action+"了"+owner
    return subject.startsWith(prefix)&&/^(?:[与和][\p{Script=Han}·]{1,30})?的尸体(?:，(?:结果|发现|确认|确定)[^。？?]*)?$/u.test(subject.slice(prefix.length))
  })
}

export function groupDescription(center:string,name:string) {
  return "与"+center+"同为"+name+"。"
}
export const isGroupDescription=(description:string)=>/^与.{1,100}同为(?:同事|同僚|同门)。$/u.test(description)
const derived=(row:RelationRow)=>isGroupDescription(row.item.description)
const collective=(label:string)=>label==="同门"||label==="同事"||label==="同僚"
const keyName=(n:string)=>n.normalize("NFKC").trim().replace(/[·•・‧∙⋅\s]/gu,"").toLowerCase()

function merge(a:RelationRow,b:RelationRow) {
  const x=a.item.description,y=b.item.description
  const description=!y||x.includes(y)||derived(b)?x:!x||y.includes(x)||derived(a)?y:x+"\n"+y
  const pair=a.pair||b.pair
  const item=a.item.characterId||!b.item.characterId?a.item:b.item
  return {...a,item:{...item,description},...(pair?{pair}:{})}
}

function workplace(row:RelationRow) {
  return /(?:就职于|受雇于|隶属|任职于|加入|在|同属|同拜|拜入|出自|共事于|效力于|是|拜师于)([\p{Script=Han}]{1,12}?(?:书院|学院|公司|商会|教会|门派|宗门|小队|警局|协会|镖局|事务所|宗|派|堂|阁))/u.exec(row.item.description)?.[1]
}

/** No mutations. Unresolved passive links stay on the original card rather
 * than becoming false active assertions. A focus scopes an editor operation. */
export function normalizeRelationNetwork(people:readonly RelationPerson[],focus?:ReadonlySet<string>,peers?:ReadonlySet<string>,
  overflow:"reject"|"retain"="reject",prior?:readonly RelationPerson[]) {
  // Rebuild only provisional pairs that had both direct witnesses before
  // the importer's evidence pass. A withdrawn witness cannot seed new pairs.
  const before=prior&&new Map(prior.map(p=>[p.id,p]))
  const byId=new Map(people.map(p=>[p.id,p]))
  // Interactive edits follow the graph and transaction’s exact-name resolution.
  const identity=focus?(n:string)=>n.trim():keyName
  const byName=new Map<string,RelationPerson|null>()
  const result=new Map<string,RelationRow[]>()
  const seen=new Map<string,Map<string,number>>()
  for(const p of people) {
    result.set(p.id,[])
    seen.set(p.id,new Map())
    for(const label of focus?[p.name]:[p.name,...p.aliases??[]]){
      const k=identity(label)
      if(k)byName.set(k,byName.has(k)&&byName.get(k)!==p?null:p)
    }
  }
  function conflictingId(r:RelationRow){
    const named=byName.get(identity(r.item.target))
    return !focus&&!!r.item.characterId&&!!named&&named.id!==r.item.characterId
  }
  function resolve(r:RelationRow){
    if(conflictingId(r))return undefined
    // In a settled import, the full candidate list already vetoed ambiguous
    // text targets. Do not guess again from the smaller list of saved cards.
    if(before&&!r.item.characterId)return undefined
    return r.item.characterId?byId.get(r.item.characterId):byName.get(identity(r.item.target))
  }
  // Review can add an evidenced action to an otherwise full card. Rebuild
  // only our own symmetric inferences with a still-present direct witness,
  // after placing all facts. Never reclaim a manual, locked or unpaired row.
  function provisional(p:RelationPerson,to:RelationPerson,r:RelationRow) {
    if(focus||overflow!=="retain"||to.locked||!collective(r.name)||!derived(r))return false
    const center=byName.get(identity(r.item.description.slice(1,-(r.name.length+3))))
    if(!center||center.locked||r.item.description!==groupDescription(center.name,r.name))return false
    if(!to.rows.some(back=>back.name===r.name&&back.item.description===r.item.description&&resolve(back)===p))return false
    const direct=(a:RelationPerson,b:RelationPerson)=>(before?.get(a.id)??a).rows.some(edge=>edge.name===r.name&&!derived(edge)&&resolve(edge)===b)
    return (direct(center,p)||direct(p,center))&&(direct(center,to)||direct(to,center))
  }
  if(peers){
    const expanded=new Set(peers)
    for(const id of peers)if(id.startsWith("text:")){
      const peer=byName.get(identity(id.slice(5)))
      if(peer)expanded.add(peer.id)
    }
    peers=expanded
  }
  const scoped=(a:string,b:string)=>!focus||focus.has(a)&&(!peers||peers.has(b))||focus.has(b)&&(!peers||peers.has(a))
  const collegial=new Set<string>()
  const adjacent=new Map<string,Set<string>>()
  for(const p of people)for(const r of p.rows){
    const name=relationshipRule(r.name).name
    if(derived(r)||!["同僚","同事"].includes(name))continue
    const to=resolve(r)
    if(!to)continue
    if(name==="同僚")collegial.add(p.id)
    for(const [a,b] of [[p.id,to.id],[to.id,p.id]]){
      if(!adjacent.has(a))adjacent.set(a,new Set())
      adjacent.get(a)!.add(b)
    }
  }
  // Propagate vocabulary only. The membership pass below uses direct links.
  for(const id of collegial)for(const neighbor of adjacent.get(id)??[])collegial.add(neighbor)
  const moves:{from:RelationPerson;to:RelationPerson;row:RelationRow;original:RelationRow}[]=[]
  const reserved=new Map<string,number>()
  function put(owner:RelationPerson,key:string,r:RelationRow,moving=false){
    const rows=result.get(owner.id)!,slots=seen.get(owner.id)!
    const k=JSON.stringify([key,generic.get(r.name)??r.name]),i=slots.get(k)
    if(i!==undefined&&r.name){
      const combined=merge(rows[i],r)
      if(generic.has(r.name))combined.name=r.name
      if(combined.item.description.length<=500){rows[i]=combined;return true}
      if(overflow==="reject")throw Error(owner.name+" 合并后的关系介绍超过 500 字，请精简后保存。")
    }
    if(moving&&overflow==="retain"&&rows.length+(reserved.get(owner.id)??0)>=50)return false
    slots.set(k,rows.length)
    rows.push(r)
    return true
  }
  for(const p of people)for(const r of p.rows){
    const to=resolve(r)
    const id=to?.id??(r.item.characterId?"missing:"+r.item.characterId:"text:"+r.item.target.trim())
    if(p.locked||conflictingId(r)||!scoped(p.id,id)||!r.name.trim()||to?.id===p.id){
      result.get(p.id)!.push(r)
      continue
    }
    if(to&&provisional(p,to,r))continue
    const examination=!focus&&/^(?:尸检|检查|检验)对象$/u.test(r.name)
    if(examination&&/[“”「」"？?]|据说|传闻|如果|是否|可能|假设|回忆|^[^，]*没有|并未|否认|并非|怀疑|猜测/u.test(r.item.description)){
      put(p,id,r)
      continue
    }
    const rule=relationshipRule(r.name)
    if(rule.reverse||!focus&&r.name.endsWith("对象")&&to&&byName.get(identity(to.name))===to&&byName.get(identity(p.name))===p&&
       identity(r.item.target)===identity(to.name)&&targetActs(p.name,to.name,r,(to.aliases??[]).filter(n=>byName.get(identity(n))===to))){
      if(!to||to.locked||!p.name||p.name.length>100){put(p,id,r);continue}
      reserved.set(p.id,(reserved.get(p.id)??0)+1)
      moves.push({from:p,to,original:r,row:{...r,name:rule.name,item:{...r.item,characterId:p.id,target:p.name}}})
    }else{
      const deceased=examination&&r.item.description.trim().replace(/[。.]$/u,"").endsWith("检验了"+p.name+"的死因")
      const name=deceased?"死者":rule.name==="同事"&&(collegial.has(p.id)||collegial.has(id))?"同僚":rule.name
      put(p,id,name===r.name?r:{...r,name})
    }
  }
  // A later move may free a slot on a full card. Keep that row's source
  // slot reserved until all successful moves settle, then append retained
  // originals in stable order. Each retry removes at least one pending move.
  let pending=moves
  while(pending.length){
    const blocked:typeof moves=[]
    for(const move of pending){
      const {from,to,row}=move
      if(put(to,from.id,row,true))reserved.set(from.id,reserved.get(from.id)!-1)
      else blocked.push(move)
    }
    if(blocked.length===pending.length){
      for(const {from,to,original} of blocked)put(from,to.id,original)
      break
    }
    pending=blocked
  }

  // Only direct, non-derived group memberships are witnesses. Never infer
  // friendship, family, rank or a second generation of colleague links.
  const links=new Set<string>()
  const groups=new Map<string,Map<string,Map<string,RelationRow>>>()
  const edgeKey=(a:string,b:string,label:string)=>JSON.stringify([...[a,b].sort(),label==="同事"?"同僚":label])
  function member(a:string,b:string,label:string,row:RelationRow) {
    if(focus&&!focus.has(a))return
    if(!groups.has(a))groups.set(a,new Map())
    const kinds=groups.get(a)!
    if(!kinds.has(label))kinds.set(label,new Map())
    kinds.get(label)!.set(b,row)
  }
  for(const p of people)for(const row of result.get(p.id)!){
    if(!collective(row.name))continue
    const to=resolve(row)
    if(!to||to.id===p.id)continue
    links.add(edgeKey(p.id,to.id,row.name))
    if(derived(row)||p.locked||to.locked)continue
    const label=row.name==="同事"&&(collegial.has(p.id)||collegial.has(to.id))?"同僚":row.name
    member(p.id,to.id,label,row)
    member(to.id,p.id,label,row)
  }
  for(const [id,kinds] of groups)for(const [label,members] of kinds){
    const list=[...members.keys()]
    const description=groupDescription(byId.get(id)!.name,label)
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const a=list[i],b=list[j],key=edgeKey(a,b,label)
      if(links.has(key)||peers&&!peers.has(a)&&!peers.has(b))continue
      const pa=byId.get(a)!,pb=byId.get(b)!
      if(result.get(a)!.length>=50||result.get(b)!.length>=50||!pa.name||!pb.name)continue
      const wa=workplace(members.get(a)!),wb=workplace(members.get(b)!)
      if(wa&&wb&&wa!==wb)continue
      for(const [owner,target] of [[pa,pb],[pb,pa]])
        result.get(owner.id)!.push({name:label,item:{target:target.name,characterId:target.id,description}})
      links.add(key)
    }
  }
  return result
}
