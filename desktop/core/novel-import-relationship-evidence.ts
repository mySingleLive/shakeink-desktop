import type {ImportArtifact,ImportSession} from '../shared/novel-import'
import {groupDescription,isGroupDescription,type RelationPerson as Person,type RelationRow as Row} from '../../src/lib/relationship-rules'

const colleague=(r:Row)=>r.name==='同事'||r.name==='同僚'
const work=/共同任职|共事|一同工作|同在[^。；]{1,16}(?:工作|任职|当值)|同一(?:单位|部门|公司)的?(?:员工|同事)|同为[^。；]{0,12}(?:职员|雇员|员工)/u
const speculative=/(?:听说|据说|据传|传闻|据称|谣言|假如|如果|假设|倘若|可能|否认|猜测|似乎|是否|[？?])/u
const uncertain=(text:string)=>speculative.test(text)||/并非|没有|未曾|不曾|并未|不是/u.test(text)
const desk=/接待员|前台|接待人员/u
const association=/[\p{Script=Han}]{0,10}(?:俱乐部|学会|协会|会馆)/u
const quote=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const line=(s:string)=>s.split(/(?<=[。！？；\n])/u).filter(t=>t.trim()&&!uncertain(t))

// A quotation can be assigned to a third party only if the words and the
// person described occur together in a single directly attributed speech.
function speakerFor(body:string[],subject:string,claim:string,owners:Map<string,Person|null>){
 const statements=body.flatMap(t=>Array.from(t.matchAll(/(?:^|(?<=[\n。！？]))\s*([^。！？：“”\n]{2,40})[：:]\s*(“[^“”]{1,360}”(?:\s*“[^“”]{1,360}”){0,3})/gu)))
  .filter(m=>m[2].includes(claim)&&m[2].includes(subject))
 if(statements.length!==1)return
 const prefix=statements[0][1].trim()
 const speakers=new Set<Person>()
 for(const [name,person] of owners){
  if(person&&name.length>=2&&prefix.startsWith(name)&&
     /^(?:低声|轻声|低沉|平静|缓慢|简洁|认真|严肃|明确|郑重|微笑|笑着){0,3}地?(?:回答|解释|补充|说|道|表示)(?:说|道)?$/u.test(prefix.slice(name.length)))speakers.add(person)
 }
 if(speakers.size===1)return [...speakers][0]
}

// Correct the amount, not the relationship. Do not attribute a payment
// from an unrelated scene, even if it is for exactly the same amount.
function tipDetail(text:string,body:string[],payer:Person,recipient:string,owners:Map<string,Person|null>){
 const paid=/(?:留下|付了|支付)([0-9一二三四五六七八九十百千万]+[\p{Script=Han}]{1,3}?)作(?:为)?小费/u.exec(text)
 if(!paid)return text
 const payment=new RegExp('(?:拿出|递出|支付了?)'+quote(paid[1])+'(?:的纸币|现金)?(?:递|推|交)?给了?'+recipient+'[，。：:！]','u')
 const matches=body.flatMap(t=>t.split(/[。！？]/u).filter(l=>payment.test(l)&&/(?:剩下|余下|多出|余款|余钱)[^。！？]{0,20}小费/u.test(l)&&!uncertain(l)))
 if(matches.length!==1)return text
 const who=matches[0].trim().split(/沉默|拿出|递出|支付/u)[0]
 if(owners.get(who)!==payer){
  // A one-character spelling variant still requires two independent
  // anchors and must not be another known person.
  if(owners.has(who)||who.length<4||who.length!==payer.name.length||
     [...who].filter((ch,i)=>payer.name[i]!==ch).length!==1||
     !body.some(t=>{const at=t.indexOf(who);return at>=0&&t.slice(Math.max(at-200,0),at).includes(payer.name)}))return text
 }
 return text.replace(paid[0],'支付'+paid[1]+'，余款作为小费')
}

// The deceased cannot be the examiner. For an indirect account, require a
// named identification of the body and the examiner's own matching finding.
function inquestWitness(body:string[],subject:string,actor:string,detail:string,child?:string){
 const identified=new RegExp('(?:遗体|死尸|尸体)(?:说|道|表示)[：:]\\s*[“「]'+subject+'(?=[，。！])','u')
 const duration=/死亡已?((?:超过|约|至少)?[0-9一二三四五六七八九十]+(?:小时|天|日))/u.exec(detail)?.[1]
 if(!child&&!duration)return false
 const reporting=new RegExp('(?:^|[，。！”」\\n])\\s*'+actor+
  '(?:(?:直起|起身|转身|收起|放下|抬头)[^，。！？：“”「」\\n]{0,12}，(?:用|拿|将|一边)[^，。！？：“”「」\\n]{0,28})?'+
  '(?:说道|道|说|表示)[：:]\\s*[“「]死亡已?'+quote(duration??'')+'(?=[，。！])','u')
 const family=child&&new RegExp('^[^。！？“”]{0,65}(?:儿子|女儿)'+child+'(?=[，。！的住共])','u')
 const enquiry=child&&new RegExp('[“「][^，。！？“”]{0,10}'+child+'的[^，。！？“”]{1,10}？[”」]'+actor+'(?:望向|看向|询问|问|追问)(?:警员|警察|警官)','u')
 return body.some(t=>{
  const m=identified.exec(t)
  if(!m||speculative.test(t.slice(Math.max(0,m.index-45),m.index).split(/[。！？\n]/u).at(-1)!))return false
  const after=t.slice(m.index+m[0].length,m.index+500)
  if(family&&enquiry){
   const question=enquiry.exec(after)
   if(!question||!family.test(after))return false
   const prior=after.slice(0,question.index)
   return !/(?:次日|翌日|转述|假如|谣言|并非|据说|另案|另一起)/u.test(prior)
  }
  const scene=t.slice(Math.max(0,m.index-900),m.index)
  const speech=reporting.exec(scene)
  return !!speech&&!uncertain(speech[0])&&!/(?:另一具|另一个|次日|第二天|翌日|假如|如果|据说|传言)/u.test(scene.slice(speech.index))
 })
}

// The rescuer's action is against the captor, not a rescue of the captor.
// Require both actions to concern the same independently identified victim.
function rescueWitness(body:string[],captor:string,actor:string,victim:string){
 const end='(?=[，。、；！”」]|$)'
 const abduction=new RegExp('^[”」“「\\s]*'+captor+'(?:等人)?(?:绑架|劫持)了?'+victim+end,'u')
 const target=new RegExp('^[”」“「\\s]*'+captor+'(?:等人(?:[^，。！？：]{1,24}，)?)?以[^，。！？：]{0,30}'+victim+'为目标','u')
 const completed=new RegExp('^[”」“「\\s]*(?:最终，)?(?:他们|她们)(?:成功)?实施了(?:绑架|劫持)，将'+victim+'(?:带|押|关)','u')
 const rescued=new RegExp('^[”」“「\\s]*'+actor+'(?:(?:与|和)[^，。！？：]{1,20}接受了委托，)?'+
  '(?:(?:凭借|借助|依靠)[^，。！？：]{1,20}，)?(?:合力|迅速|及时|成功)?(?:救出|解救|救下|营救)了'+victim+end,'u')
 return body.some(t=>{
  const sentences=t.split(/(?<=[。！？])/u)
  const i=sentences.findIndex((l,j)=>!uncertain(l)&&(abduction.test(l)||
   target.test(l)&&!uncertain(sentences[j+1]??'')&&completed.test(sentences[j+1]??'')))
  if(i<0)return false
  for(const l of sentences.slice(i+1,i+5)){
   if(/脱身|逃脱|获救|另案|另一起|再次|重新|次日|第二天|翌日/u.test(l))return false
   if(!uncertain(l)&&rescued.test(l))return true
  }
  return false
 })
}

// Only the selected body is a witness. Review proposals, even when they
// contain plausible names and IDs, do not grant permission to rewrite a row.
export function repairRelationshipEvidence(s:ImportSession,cards:Map<string,ImportArtifact>,people:Person[],mixed:Set<string>){
 if(!s.chapters?.length||s.publication)return people
 const owners=new Map<string,Person|null>()
 for(const p of people)for(const name of [p.name,...p.aliases??[]]){
  if(name)owners.set(name,owners.has(name)&&owners.get(name)!==p?null:p)
 }
 const unique=(p:Person)=>owners.get(p.name)===p
 const names=(p:Person)=>[p.name,...p.aliases??[]].filter(n=>n.length>1&&owners.get(n)===p)
 const mention=(p:Person)=>'(?:'+names(p).map(quote).join('|')+')'
 const bio=(p:Person)=>cards.get(p.id)!.text
 const job=(p:Person)=>cards.get(p.id)!.facts.occupation??''
 const chapters=s.chapters.map(c=>c.content)
 const resolve=(row:Row)=>{
  const p=owners.get(row.item.target)
  if(p&&!mixed.has(p.id)&&unique(p)&&(!row.item.characterId||p.id===row.item.characterId))return p
 }
 const changed=new Map<Person,Set<Person>>()
 const roles=new Map<Person,Map<Person,'teacher'|'member'>>()
 const corrections=new Map<Row,Row|null>()
 const extra=new Map<Person,Row[]>()
 function add(p:Person,to:Person,name:string,description:string,equivalent?:Row){
  const added=extra.get(p)??[]
  if(p.locked||to.locked||p===to||p.rows.length+added.length>=50||
    [p.name,to.name].includes(name)||to.name.length>100||description.length>500)return false
  const existing=equivalent??[...p.rows,...added].find(r=>resolve(r)===to&&r.name===name)
  if(existing){
   const old=corrections.get(existing)??existing
   const merged=old.item.description.includes(description)?old.item.description:old.item.description+'\n'+description
   if(merged.length>500||added.includes(existing))return false
   corrections.set(existing,{...old,name,item:{...old.item,characterId:to.id,description:merged}})
   return true
  }
  added.push({name,item:{target:to.name,characterId:to.id,description}})
  extra.set(p,added)
  return true
 }
 function direct(p:Person,other:Person){
  return p.rows.filter(r=>resolve(r)===other&&!isGroupDescription(r.item.description))
 }
 function mark(p:Person,q:Person){
  for(const [a,b] of [[p,q],[q,p]]){
   if(!changed.has(a))changed.set(a,new Set())
   changed.get(a)!.add(b)
  }
 }
 const meetings=new Map<Person,string[]>()
 function together(a:Person,b:Person){
  if(!meetings.has(a))meetings.set(a,chapters.filter(t=>t.includes(a.name)))
  return meetings.get(a)!.filter(t=>t.includes(b.name))
 }
 for(const a of people){
  if(a.locked||mixed.has(a.id)||!unique(a)||a.name.length<2)continue
  for(const r of a.rows){
   const b=resolve(r),d=r.item.description
   if(!b||b===a||b.locked||b.name.length<2||isGroupDescription(d))continue
   const reverse=direct(b,a)
   if(/^(?:检验|检查|调查)者?$/u.test(r.name)&&!uncertain(d)&&
     new RegExp(mention(a)+'(?:死于|死亡|遇害|身亡)','u').test(bio(a))&&!uncertain(bio(a))){
    const examiner=new RegExp('^'+mention(b)+'对[她他其]的(?:遗体|尸体)进行(?:现场)?(?:检验|检查)','u')
    const examined=new RegExp('(?:遗体|尸体)由'+mention(b)+'(?:徒手|仔细|详细)?(?:检验|检查)','u')
    const counterpart=reverse.find(row=>/^(?:检验|检查)(?:对象)?$/u.test(row.name)&&
     !uncertain(row.item.description)&&examined.test(row.item.description))
    if(counterpart&&examiner.test(d)&&inquestWitness(together(a,b),mention(a),mention(b),d)&&
     add(b,a,'检验',d,counterpart))corrections.set(r,null)
    if(r.name==='调查'&&new RegExp('^'+mention(b)+'主持(?:现场)?调查','u').test(d)){
     const child=a.rows.filter(row=>/^(?:父亲|母亲)$/u.test(row.name)).map(resolve)
      .find(p=>p&&new RegExp('其(?:子|女)'+mention(p)+'(?=的|，|。)','u').test(d))
     if(child&&child!==a&&child!==b&&inquestWitness(together(a,b),mention(a),mention(b),d,mention(child))&&
        add(b,a,'调查',d))corrections.set(r,null)
    }
   }
   if(/^被(?:解救|营救|救援)/u.test(r.name)&&!uncertain(d)){
    const victim=a.rows.filter(row=>/^(?:绑架|劫持)$/u.test(row.name)).map(resolve).find(p=>p&&p!==a&&p!==b&&
     new RegExp('^'+mention(b)+'[^。！？：]{0,60}(?:解救|救出|救下|营救)了被'+mention(a)+'(?:等人)?(?:绑架|劫持)的'+mention(p)+'[。！]?$','u').test(d))
    if(victim&&rescueWitness(together(a,b),mention(a),mention(b),mention(victim))&&add(b,a,'挫败',d))corrections.set(r,null)
   }
   if(corrections.get(r)===null)continue
   let description=d
   if(d.includes('小费'))description=tipDetail(d,chapters.filter(t=>t.includes(a.name)),a,mention(b),owners)
   const attributed=/([他她])称([他她]是[^，。；]{3,24})(?=[，。；])/u.exec(d)
   if(attributed&&r.name==='雇主'){
    const speaker=speakerFor(together(a,b),a.name,attributed[2],owners)
    if(speaker&&speaker!==a&&speaker!==b){
     const follow=d.slice(attributed.index+attributed[0].length)
     const next=/^，(?:派人|委托|安排|命令)/u.test(follow)?'。'+b.name:''
     description=d.slice(0,attributed.index)+speaker.name+'称'+attributed[2]+next+follow.slice(next?1:0)
    }
   }
   if(description!==d&&description.length<=500)corrections.set(r,{...r,item:{...r.item,description}})
   const replace=(name:string)=>{
    if([a.name,b.name].includes(name))return
    corrections.set(r,{name,item:{...(corrections.get(r)??r).item,characterId:b.id}})
    if(colleague(r))mark(a,b)
   }
   // Two purported employers are not enough. The employee's occupation,
   // both accounts and a matching workplace/pay event must agree.
   if(r.name==='雇主'&&reverse.some(t=>t.name==='雇主')&&job(a).includes(b.name)&&
      /雇员|工人|女工|员工|店员|学徒|佣人|职员/u.test(job(a))&&!uncertain(job(a))){
    const employer=mention(b),worker=mention(a)
    const explicit=new RegExp(worker+'在'+employer+'(?:名下|开设|经营)[^，。]{0,24}(?:工作|做工|上班|任职)','u')
    const site=/名下(?:的)?([\p{Script=Han}]{1,12}?(?:工厂|坊|店|公司|商行|厂))/u.exec(job(a))?.[1]
    if(site&&d.includes(site)&&reverse.some(t=>t.name==='雇主'&&t.item.description.includes(site)&&!uncertain(t.item.description))&&
       together(a,b).some(t=>line(t).some(l=>explicit.test(l))||
        line(t).some(l=>l.includes(site)&&/工人|工资|薪水|雇员/u.test(l))&&
        line(t).some(l=>new RegExp('(?:员工|工人|女工|雇员)(?:叫|是|名为)'+worker,'u').test(l))&&
        new RegExp(worker+'[^。！；\n]{0,38}'+quote(site),'u').test(t)))replace('雇员')
   }
   if(/^(姨妈|姨母|阿姨|舅舅|姑妈)$/u.test(r.name)&&reverse.some(t=>t.name===r.name)&&
      /母亲的[姐妹哥弟]|父亲的[姐妹]|是.{1,16}的(?:姨妈|姨母|舅舅|姑妈)/u.test(d)){
    const kin=/^姑/u.test(r.name)?'侄':'外甥'
    for(const label of [kin+'女',kin==='侄'?'侄子':kin]){
     if(!reverse.some(t=>t.item.description.includes(label)&&!uncertain(t.item.description)))continue
     const introduce=new RegExp(mention(b)+'(?:(?:并未注意到|看了看|指着)[^。！？：]{0,34})?(?<!没|未|不)(?:说|道)：[\\s“「]*'+
      '(?:[^。！？：]{1,24}。[”」]\\s*[他她](?:伸手)?指着[^。！？：]{1,24}(?:说|道)：[\\s“「]*)?'+
      '(?:这是|这位是)我的'+label+mention(a)+'(?=[。！，”」])','u')
     const introductions=together(a,b).flatMap(t=>{
      const m=introduce.exec(t)
      if(!m)return []
      const lead=t.slice(Math.max(0,m.index-60),m.index).split(/[。！？；\n]/u).at(-1)!
      return speculative.test(lead+m[0])?[]:[t.slice(m.index+m[0].length,m.index+m[0].length+24)]
     })
     if(introductions.length!==1)continue
     // The speaker calls the child's parent their older sibling. From the
     // child's perspective the speaker is therefore the younger sibling.
     const order=/^[，,][她他]的母亲是我的(长姐|姐姐|妹妹)(?=[，。！”])/u.exec(introductions[0])?.[1]
     if(order&&/^姨/u.test(r.name)&&reverse.some(t=>t.item.description.includes('母亲是她的'+order))){
      const start=b.name+'是'+a.name+'母亲的'
      const known=order==='妹妹'?'姐姐':'妹妹'
      if(description.startsWith(start+(known==='妹妹'?'姐姐':'妹妹'))){
       description=start+known+description.slice(start.length+2)
       corrections.set(r,{...r,item:{...r.item,description}})
      }
     }
     replace(label)
     break
    }
   }
   // A delegate handling compensation for a family is neither the employer
   // nor the beneficiary. Move the record only when the recipient is named.
   if(/^(?:雇主家?的?)?(?:管家|代理人|经办人)$/u.test(r.name)&&/管家|代理人|经办人/u.test(job(b))&&
     /补偿|赔偿|交给|款项/u.test(d)&&d.includes(b.name)&&/父母|家人|家属|亲属/u.test(d)){
    const payment=new RegExp(mention(b)+'[，, ]?(?:你)?(?:拿|支付|送|交|付)(?:了)?(?:钱|补偿款?|赔偿款?|[0-9一二三四五六七八九十百千万]+[\\p{Script=Han}]{1,3})?给'+mention(a)+'的(?:父母|家人|家属|亲属)','u')
    if(together(a,b).some(t=>line(t).some(l=>payment.test(l)&&/补偿|赔偿/u.test(t.slice(Math.max(0,t.indexOf(l)-260),t.indexOf(l)+l.length))))&&
      add(b,a,'经办补偿',d))corrections.set(r,null)
   }
   if(!colleague(r)||work.test(d))continue
   if(reverse.some(t=>t.name==='同案受害者'&&/投资|受骗|诈骗/u.test(t.item.description))&&
      /同为.{0,24}投资|同案受害|一同受骗/u.test(d)&&!uncertain(d)){
    const sameCase=together(a,b).some(t=>t.split(/(?<=[。！？；\n])/u).some(l=>
      l.includes(a.name)&&l.includes(b.name)&&/受害者|受骗|诈骗/u.test(l)&&!speculative.test(l)&&
      !/(?:分别|不同|另一起|据说|如果|否认|(?:没[有]?|未|不是|并非)(?:投资|损失|受骗|受害者))/u.test(l)&&
      (/(?:两人|二人|一起|共同)(?:都|均)?(?:投资)?受骗/u.test(l)||/损失/u.test(l)&&/投资了/u.test(l))))
    if(sameCase)replace('同案受害者')
   }
   // Staff serving members does not make all visitors coworkers. Require
   // matching institution, roles and a witnessed registration scene.
   const reception=desk.test(job(a))?a:desk.test(job(b))?b:null
   if(!reception)continue
   const guest=reception===a?b:a
   const site=association.exec(job(guest))?.[0]
   if(!site||!job(reception).includes(site)||!d.includes(site)||work.test(d)||uncertain(d))continue
   const kind=/导师|讲师|教员/u.test(job(guest))?'teacher':
    /会员|入会/u.test(job(guest)+bio(guest))||direct(reception,guest).some(t=>/入会登记/u.test(t.item.description))?'member':null
   if(!kind||!together(a,b).some(t=>t.includes(site)&&/会员/u.test(t)&&/登记|入会/u.test(t)))continue
   replace(reception===a?'接待员':kind==='teacher'?'导师':'会员')
   if(!roles.has(reception))roles.set(reception,new Map())
   roles.get(reception)!.set(guest,kind)
  }
 }
 // Withdraw only matching provisional pairs witnessed by a corrected link.
 // An independent transaction or a manually edited description survives.
 for(const [center,peers] of changed)for(const a of peers)for(const row of a.rows){
  if(!colleague(row)||row.item.description!==groupDescription(center.name,row.name))continue
  const b=resolve(row)
  if(!b||b.locked||b===a||![...direct(b,center),...direct(center,b)].some(colleague))continue
  const back=b.rows.find(t=>t.name===row.name&&t.item.description===row.item.description&&resolve(t)===a)
  if(back){corrections.set(row,null);corrections.set(back,null)}
 }
 for(const attendees of roles.values()){
  const pupils=[...attendees.keys()].filter(p=>attendees.get(p)==='member')
  for(const [speaker,kind] of attendees)if(kind==='teacher'){
   const lecture=new RegExp(mention(speaker)+'(?:先生|女士|老师)?(?:正在|在)(?:讲解|讲授)([\\p{Script=Han}]{2,12})','u')
   for(const p of pupils){
    const present=together(speaker,p).some(t=>{
     for(const l of line(t)){
      const m=lecture.exec(l)
      if(!m)continue
      const scene=t.slice(t.indexOf(l),t.indexOf(l)+1800).split(/次日|第二天|翌日|隔天|另一天|另一个教室/u)[0]
      const topic=quote(m[1].slice(0,2))
      const attending=new RegExp(mention(p)+'(?:(?:缓步)?来到[^，。！？]{0,10}门口，听见[^。！？]{0,28}讲解|'+
       '(?:走进|进入)(?:教室|会议室|课堂)听讲|(?:在|正在)?旁听'+mention(speaker)+'讲课)','u')
      const feedback=new RegExp(topic+'[^。！？]{0,18}每次听到[^。！？]{0,24}。[”」]?'+mention(p),'u')
      if(line(scene).some(sentence=>attending.test(sentence))||feedback.test(scene))return true
     }
     return false
    })
    if(present){
     const detail=speaker.name+'讲课，'+p.name+'听讲。'
     add(speaker,p,'授课',detail);add(p,speaker,'听课',detail)
    }
   }
  }
  for(const p of pupils)for(const q of pupils){
   if(p===q)continue
   const intro=new RegExp('你好[，,]我是'+mention(p)+'[。！][”」]?\\s*[“「]?你好[，,]'+mention(q)+'[。！]','u')
   if(together(p,q).some(t=>intro.test(t)))add(p,q,'结识',p.name+'主动向'+q.name+'自我介绍，双方互致问候。')
  }
 }
 if(!corrections.size&&!extra.size)return people
 return people.map(p=>({...p,rows:[...p.rows.flatMap(row=>corrections.has(row)?corrections.get(row)??[]:row),...extra.get(p)??[]]}))
}
