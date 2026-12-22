import type {ImportArtifact,ImportUnit} from '../shared/novel-import'
import type {RelationPerson} from './novel-import-relationship-identity'
import type {ImportRelationship} from './novel-import-semantics'

// A co-present group is a retrieval hint only. The prose must independently
// identify both the actor (same verb AND object) and the nonparticipant.
const operation=/搜查|检查|调查|盘问|查验|搜寻/u
const detail=/(?:翻看|翻阅|查看|查阅|检视|检查|核对|打开|拿起|搬走|取出)了?[\p{Script=Han}]{2,8}?(?=并|$)/u
const observing=/^(?:(?:这时|此时|这个时候|与此同时)，)?([^，。！？；：“”\n]{2,36}?)(?:都)?(?:只是|只)?在(?:一旁|旁边)看着，(?:没有插言，)?(?:没有|未)(?:协助|参与)(搜查|检查|调查|盘问|查验|搜寻)$/u
const uncertain=/曾|此前|之前|另|过去|后来|先前|当年|次日|没有|[不未否莫无猜想似疑]|据说|或许|仿佛|可能|如果|[“”「」『』"：:]/u
const descriptor=(name:string)=>name.replace(/^(?:年轻|年长|中年)(?:的)?/u,'').replace(/色(?=[发眼眸瞳须眉])/u,'')

function uniqueNames(people:readonly RelationPerson[]){
 const names=new Map<string,string|null>()
 for(const p of people)for(const n of [p.name,...p.aliases??[]]){
  if(n.length>=2)names.set(n,names.has(n)&&names.get(n)!==p.id?null:p.id)
 }
 return new Map([...names].filter((item):item is [string,string]=>!!item[1]))
}

function narration(text:string,at:number){
 for(const [open,close] of ['“”','「」','『』','‘’']){
  if(text.lastIndexOf(open,at)>text.lastIndexOf(close,at))return false
  const tail=text.slice(at),end=tail.indexOf(close),start=tail.indexOf(open)
  if(end>=0&&(start<0||end<start))return false
 }
 return !text.includes('"')
}

function witnessedClause(owner:string,row:ImportRelationship,names:Map<string,string>,people:readonly RelationPerson[],bodies:string[]){
 const target=names.get(row.target)
 if(!target||target===owner||row.characterId&&row.characterId!==target)return
 const before=row.description.split(/[。！？；\r\n]/u,1)[0]
 const task=before.match(operation)?.[0],phrase=before.match(detail)?.[0]
 if(!task||!phrase||before.length>80||uncertain.test(before))return
 // Only a complete leading assertion about the target, not a later sentence
 // about the author, a third party's actions, or an earlier event.
 const named=before.startsWith(row.target)
 const label=named?undefined:before.match(/^同行的((?:年轻|年长|中年)?[金银红紫蓝黑白灰棕褐碧绿]色?[发眼眸瞳须眉]\p{Script=Han}{2})，/u)?.[1]
 if(!named&&!label)return
 if(label&&people.some(p=>p.id!==target&&[p.name,...p.aliases??[]].some(n=>descriptor(n)===descriptor(label))))return
 const rest=before.slice(named?row.target.length:before.indexOf('，')+1).replace(phrase,'')
 if(!/^(?:率先|带头|亲自)?(?:跟着[\p{Script=Han}·]{2,10}(?:进入|进屋|进门|上楼|下楼))?(?:并)?(?:搜查|检查|调查|盘问|查验|搜寻)(?:并)?$/u.test(rest))return
 const sources=bodies.filter(t=>t.includes(phrase))
 if(sources.length!==1)return
 const text=sources[0],at=text.indexOf(phrase)
 if(at!==text.lastIndexOf(phrase)||!narration(text,at))return
 const lead=text.slice(0,at).split(/[。！？；\r\n]/u).at(-1)!.trim()
 const actors=[...names].filter(([name,id])=>id!==owner&&id!==target&&lead.startsWith(name))
 if(actors.length!==1)return
 const [actor]=actors[0],suffix=actor.slice(-2)
 if(label&&!label.endsWith(suffix))return
 if(!/^(?:亲自|开始|正在|继续|(?:对[他她](?:点头|微笑|回以[\p{Script=Han}]{2})，却)?并?没有停止)?$/u.test(lead.slice(actor.length)))return
 const nearby=text.slice(Math.max(0,at-160),at+160)
 const present=[...names].filter(([name])=>nearby.includes(name))
 const roles=present.filter(([name])=>name.length>=3&&name.endsWith(suffix))
 if(new Set(roles.map(([,id])=>id)).size<3||!present.some(([,id])=>id===owner))return
 // Allow a short intervening line of dialogue. Never cross another event.
 const tail=text.slice(at+phrase.length,at+phrase.length+180)
 const link=tail.match(/^(?:[。！]|的动作，[^。！？；\r\n“”]{2,16}(?:说|解释|答)道：[\s　]*“[^“”\r\n]{1,32}”)[\s　]*([^。！？；\r\n]{4,100})[。！]/u)
 if(!link)return
 const after=link[1],match=after.match(observing)
 if(!match||match[2]!==task||!narration(text,at+phrase.length+link[0].indexOf(after)))return
 const subjects=match[1].split(/和|与|及/u)
 if(!subjects.includes(row.target)||subjects.length>2||subjects.some(n=>n!==row.target&&
   !roles.some(([name,id])=>id!==target&&id!==names.get(actor)&&n.replace(/^(?:年长|年轻|威严|年迈)的/u,'')===name)))return
 const description=after+row.description.slice(before.length)
 if(description.length<=500)return description
}

export function repairWitnessedAction(card:ImportArtifact,units:readonly ImportUnit[],people:readonly RelationPerson[]):ImportArtifact{
 if(card.kind!=='character'||card.origin!=='inferred'||!card.facts.relationships)return card
 const rows=JSON.parse(card.facts.relationships) as ImportRelationship[]
 if(!rows.some(r=>operation.test(r.description)&&detail.test(r.description.split(/[。！？；\r\n]/u,1)[0])))return card
 const bodies=units.filter(u=>u.kind==='body').map(u=>u.text)
 const names=uniqueNames(people)
 const next=rows.map(row=>{
  const description=witnessedClause(card.id,row,names,people,bodies)
  return description?{...row,description}:row
 })
 if(next.every((r,i)=>r===rows[i]))return card
 return {...card,facts:{...card.facts,relationships:JSON.stringify(next)}}
}
