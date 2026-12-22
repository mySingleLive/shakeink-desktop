import type {ImportUnit} from '../shared/novel-import'
import {normalizeWizardName} from './novel-import-wizard'
import type {WizardRosterStashEntry} from './novel-import-wizard-roster'

// Require two separate physical cues, including a transfer or actual use. This is
// a supplement for selected body units, never a second roster vote or a source edit.
export function withItemEvidence(entries:readonly WizardRosterStashEntry[],body:readonly ImportUnit[]):WizardRosterStashEntry[]{
 const observations=new Map<string,{name:string;unitId:string;used:boolean;count:number}>()
 for(const unit of body){
  if(unit.kind!=='body')continue
  for(const clause of unit.text.split(/(?<=[。？！?!；;\n])/u)){
   if(/(?:[?？]|传说|据传|猜测|怀疑|如果|假设|万一|莫非|也许|据说|听说|传闻|想象|假如|倘若|似乎|可能|难道|或许|是否|并未|从未|没有|不曾|未曾|未能|并非|没|(?:不|未|勿|别)(?:再|要|会)?(?:收好|接过|出示|交出|取出|拿出|翻开|翻阅|查阅|展开|掏出))/u.test(clause))continue
   // Restrict unquoted names to physical document and token forms. A noun
   // ending by itself (for example the title of a skill) isn't evidence of use.
   for(const m of clause.matchAll(/(一本|一册|一枚|收好|接过|递给他|交出|取出|拿出|递过|翻开|翻阅|查阅|出示|展开|掏出|交给你)(?:了)?(?:这|那)?(?:本|份|枚|张|册)?(?:[《“「]([\p{Script=Han}A-Za-z0-9·]{2,24})[》”」]|([\p{Script=Han}]{2,10}?(?:令牌|印章|钥匙|徽章|信物|手册|名册|地图|图谱|卷轴|录|谱|簿|册|图|经|书|卷|印)))/gu)){
    const name=m[2]||m[3],key=normalizeWizardName(name)
    if(!key||/^(?:自己|他人|别人|我的|他的|她的|你的|一个|一张|一本)|[的这那了]/u.test(name))continue
    if(!m[2]&&/^一/.test(m[1]))continue
    const used=!/^一/.test(m[1]),prior=observations.get(key)
    if(prior){prior.count++;if(used){prior.used=true;prior.unitId=unit.id}}
    else observations.set(key,{name,unitId:unit.id,used,count:1})
   }
  }
 }
 const existing=new Map<string,Set<string>>()
 for(const entry of entries)for(const literal of [entry.name,...entry.aliases]){
  const key=normalizeWizardName(literal),names=existing.get(key)??new Set<string>()
  names.add(normalizeWizardName(entry.name));existing.set(key,names)
 }
 const additions:WizardRosterStashEntry[]=[],promote=new Set<string>()
 for(const [key,hit] of observations){
  if(!hit.used||hit.count<2)continue
  const matches=existing.get(key)
  if(matches){if(matches.size===1)promote.add(key);continue}
  additions.push({name:hit.name,aliases:[],unitId:hit.unitId,important:true,category:'item'})
 }
 return entries.map(e=>(!e.category||e.category==='item')&&[e.name,...e.aliases].some(n=>promote.has(normalizeWizardName(n)))?{...e,important:true}:e).concat(additions)
}
