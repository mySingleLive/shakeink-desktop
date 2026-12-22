import {isGroupDescription,type RelationPerson as Person,type RelationRow as Row} from '../../src/lib/relationship-rules'
import type {ImportArtifact} from '../shared/novel-import'
import {correctReciprocalRole} from './novel-import-relationship-roles'
import {uniqueRelationshipTarget} from './novel-import-relationship-identity'

const escape=(s:string)=>s.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')
const institution='(?:教会|公会|商会|公司|协会|学会|基金会|学院|集团|事务所)'
const speculative=/假如|据说|听说|不曾|从未|据传|并非|否认|如果|传言|谣传|没有|并未|未曾|打算|计划|[?？]/u
const documentRole=/^(书信|手稿|笔记|档案|文稿|遗稿|著作|作品|日记|文献)(持有者|转售者|研究人员|研究者)$/u
const verbs=new Map([['持有',/购得|持有|买下|取得/u],['转售',/卖给|出售|转售/u],['研究',/研究|抄录/u]])

// A unique name answers "who", not "what happened". Keep indirect facts
// distinct from an encounter or an action by a namesake institution.
export function reviewRelationshipContext(people:Person[],cards:Map<string,ImportArtifact>,chapters:readonly string[],
 mixed:ReadonlySet<string>,omit:(label:string,reason:string)=>void){
 if(!chapters.length)return people
 const resolve=uniqueRelationshipTarget(people,[])
 const byId=new Map(people.map(p=>[p.id,p]))
 const usable=(p:Person)=>!p.locked&&!mixed.has(p.id)&&p.name.length>1&&resolve(p.name)?.id===p.id
 const names=(p:Person)=>[p.name,...p.aliases??[]].filter(n=>n.length>1&&resolve(n)?.id===p.id)
 const mention=(p:Person)=>'(?:'+names(p).map(escape).join('|')+')'
 const edits=new Map<Row,Row|null>()
 const additions=new Map<Person,Row[]>()
 function transfer(a:Person,b:Person,r:Row,label:string){
  const added=additions.get(b)??[]
  if(b.rows.length+added.length>=50||a.name.length>100||[a.name,b.name].includes(label)||
     [...b.rows,...added].some(x=>x.item.characterId===a.id&&x.name===label))return
  added.push({name:label,item:{...r.item,target:a.name,characterId:a.id}})
  additions.set(b,added)
  edits.set(r,null)
 }
 const scenes=new Map<Person,string[]>()
 function containing(p:Person){
  if(!scenes.has(p)){
   const labels=names(p)
   scenes.set(p,chapters.filter(t=>labels.some(n=>t.includes(n))))
  }
  return scenes.get(p)!
 }
 for(const a of people){
  if(!usable(a))continue
  for(const r of a.rows){
   if(isGroupDescription(r.item.description))continue
   const {target,description:d,characterId}=r.item
   const b=characterId?byId.get(characterId):undefined
   if(b&&(!usable(b)||b===a||resolve(target)?.id!==b.id)||!b&&resolve(target))continue
   const reject=(reason:string)=>{edits.set(r,null);omit(a.name+' → '+target,reason)}
   const relabel=(name:string)=>{if(name!==a.name&&name!==target)edits.set(r,{...r,name})}
   // Only exclude an institutional attribution if the account names an
   // institution too. A separate personal action takes precedence.
   if(new RegExp(institution,'u').test(d)&&!speculative.test(d)){
    const source=escape(a.name),dest=escape(target),verb=escape(r.name.replace(/者$/u,''))
    const individual=new RegExp(source+'(?:曾|亲自|一直|也)?'+verb+'了?'+dest,'u')
    const org=new RegExp(source+institution+'[^。！？\n]{0,36}'+verb+'[^。！？\n]{0,36}'+dest+institution,'u')
    const substituted=b&&new RegExp('^'+mention(b)+'[^。！？]{0,15}(?:令|让|使)'+source+institution,'u').test(d)&&
      containing(a).some(t=>names(b).some(n=>t.includes(n))&&new RegExp(source+institution,'u').test(t))
    if((containing(a).some(t=>t.split(/(?<=[。！？\n])/u).some(l=>org.test(l)&&!speculative.test(l)))||substituted)&&!containing(a).some(t=>individual.test(t))){
     reject('原文所指为机构，不能将机构行为归给同名个人')
     continue
    }
   }
   if(!b){
    // An institution may seek an individual's estate without the owner
    // reciprocating. Preserve the named target even without a character ID.
    const claim=d.split('，双方')
    if(claim.length===2&&claim[0].startsWith(target)&&claim[0].includes(a.name)&&/追索|搜寻/u.test(claim[0])&&
       /遗物|遗稿/u.test(claim[0])&&/互为追逐对象/u.test(claim[1])&&!speculative.test(d)&&
       containing(a).some(t=>t.includes(target))&&!containing(a).some(t=>t.includes('互相追逐'))){
     edits.set(r,{name:'遗物来源',item:{...r.item,description:claim[0]+'。'}})
    }
    continue
   }
   const reverse=b.rows.filter(back=>back.item.characterId===a.id&&!isGroupDescription(back.item.description))
   const corrected=correctReciprocalRole(a,b,r,reverse,cards.get(a.id)!,cards.get(b.id)!,chapters)
   if(corrected!==r){edits.set(r,corrected);continue}
   const together=(pattern:RegExp)=>containing(a).some(t=>names(b).some(n=>t.includes(n))&&pattern.test(t))
   const describe=(description:string)=>{
    if(description!==d&&description.length<=500)edits.set(r,{...r,item:{...r.item,description}})
   }
   if(r.name==='宿敌'&&/追踪|围捕|交战/u.test(d)&&!/多年|长期|世代|宿敌|世仇|夙敌|宿怨/u.test(d)&&
      together(/围捕|追踪|交战/u)&&!together(/宿敌|世仇|夙敌|宿怨/u))relabel('敌对')
   if(/遗体在[^。；，]{1,12}被杀，死因不明/u.test(d)&&/嫌疑人/u.test(d)&&together(/没有外伤/u)){
    describe(d.replace(/遗体在([^。；，]{1,12})被杀，死因不明/u,'遗体在$1被发现，死因不明'))
   }
   if(/^间接付款(?:对象)?$/u.test(r.name)&&d.includes('转交给'+b.name)&&!d.includes('请')){
    const payee=new RegExp('(?:扔给|交给|递给)([\\p{Script=Han}·]{2,10}?)(?:说|道)?：\\s*“你拿给'+mention(b)+'[，。！]','gu')
    const matches=containing(b).flatMap(t=>Array.from(t.matchAll(payee)))
    const agent=matches[0]?.[1]
    const payer=/由([\p{Script=Han}·]{2,12})转交给/u.exec(d)?.[1]
    if(payer&&matches.length===1&&agent!==b.name&&agent!==a.name&&/报酬|款项|费用/u.test(d)&&
       matches[0].input.slice(Math.max(0,matches[0].index-70),matches[0].index).includes(payer)){
     describe(d.split('转交给')[0]+'请'+agent+'转交给'+b.name+'。')
    }
   }
   if(r.name==='求助'&&reverse.some(x=>x.name==='陪同'&&x.item.description.includes('招呼下'))&&
      d.includes('招呼')&&!/求助|请求|求援/u.test(d)&&
      together(new RegExp('在'+mention(b)+'[^，。！？]{0,6}的招呼下，[^。！？]{0,20}退出了'+mention(a)+'的家','u'))&&
      !together(new RegExp(mention(a)+'[^。！？]{0,12}(?:向|找)'+mention(b)+'[^。！？]{0,8}(?:求助|求援)','u'))){
    reject('原文仅见集体离场，保留对方已有的现场记录')
    continue
   }
   if(/^(?:敌人|宿敌)$/u.test(r.name)&&new RegExp('^'+mention(b)+'[^。！？]{0,16}随队检查'+mention(a)+'(?:父亲|母亲)遗体','u').test(d)&&
      !/敌对|交战|攻击|追杀|冲突|仇恨/u.test(d)&&together(new RegExp(mention(b)+'[^。！？]{0,60}死亡超过[^。！？]{0,14}没有外伤','u'))){
    transfer(a,b,r,'协查')
    continue
   }
   if(/^(?:同伴|同僚|同事|队友)$/u.test(r.name)&&
      /并列回忆|回忆中并列|口中.{0,24}回忆|所说的同伴.{0,20}回忆/u.test(d)&&
      !/两人(?:曾经?|共同|一同|一起)|彼此|互相|共事/u.test(d)&&together(/记得|回忆|梦里/u)){
    reject('共同出现在他人回忆中，未能确认双方实际共事')
    continue
   }
   if(/^(?:聚会主人|东道主|宴会主人)$/u.test(r.name)&&/计划|打算|准备/u.test(d)&&
      together(new RegExp('(?:明天|明晚|下周|将于|即将)[^。！？]{0,25}'+mention(a)+'家[^。！？]{0,16}(?:舞会|聚会|宴会)','u'))&&
      !/招待|亲自邀请|已出席|曾经|曾参加|曾赴宴/u.test(d)&&
      !together(/招待|出席[^。！？]{0,10}(?:宴会|聚会|舞会)|赴宴|应邀|参加了|到场|亲自邀请/u)){
    reject('仅有将来的活动计划，不能确认双方已见面')
    continue
   }
   if(/邻人|邻居/u.test(r.name)&&/巧合|碰巧/u.test(d)&&/未(?:显示|证实|说明).{0,12}(?:知情|往来|相识)/u.test(d)&&
      together(new RegExp(mention(b)+'家(?:的)?对面','u'))){
    reject('只确认地点相邻，无法据此建立人物关系')
    continue
   }
   const document=documentRole.exec(r.name)
   const verb=document?.[2].slice(0,2)
   if(document&&verb&&!speculative.test(d)&&new RegExp('^'+mention(b),'u').test(d)&&verbs.get(verb)!.test(d)&&
      d.includes(document[1])&&together(new RegExp(mention(a)+'(?:家族)?的?'+document[1],'u'))){
    transfer(a,b,r,verb+document[1])
   }else if(r.name==='曾受信仰'&&/自述.{1,18}(?:一脉|族人|祖先)/u.test(d)&&
      together(new RegExp('我们曾经[^。！？]{0,36}信仰的是'+mention(a),'u'))){
    transfer(a,b,r,'提及')
   }else if(r.name==='举办方'&&/邀请/u.test(d)&&/拒绝|婉拒/u.test(d)&&together(/邀请/u))relabel('邀请')
   else if(/^(接头|接头对象|接收者?)$/u.test(r.name)&&/指定|按.{1,12}指示/u.test(d)&&
     /未说明|原文未写/u.test(d)&&together(new RegExp('(?:告诉|交给|给)(?:老板|店主)?'+mention(a),'u'))){
    relabel('代收人')
    // A contact can be reused for different consignments.
    if(d.includes('两次指定')&&containing(a).filter(t=>t.includes(a.name)).length>=2){
     const description=b.name+'指定'+a.name+'为代收人。'
     if(description.length<=500)edits.set(r,{name:'代收人',item:{...r.item,description}})
    }
   }
   else if(r.name==='同侪'&&reverse.some(back=>back.name==='同属贵族')&&d.includes('贵族')&&together(/贵族/u))relabel('同属贵族')
   else if(r.name==='受害方'&&/绑架/u.test(d)&&/索要赎金/u.test(d)&&reverse.some(x=>x.item.description.includes(a.name+'为被勒索方'))&&
     together(/绑架勒索/u))relabel('被勒索')
   else if(/^(?:绑架对象之父|加害)$/u.test(r.name)&&a.rows.some(x=>x.item.characterId===b.id&&x.item.description.includes(b.name+'为被勒索方'))&&
     /绑架/u.test(d)&&/赎金|勒索/u.test(d)&&together(/绑架勒索/u))relabel('勒索')
  }
 }
 if(!edits.size&&!additions.size)return people
 return people.map(p=>({...p,rows:[...p.rows.flatMap(r=>edits.has(r)?edits.get(r)??[]:r),...additions.get(p)??[]]}))
}
