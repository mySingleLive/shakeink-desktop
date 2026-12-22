import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {ImportArtifact,ImportUnit} from '../../desktop/shared/novel-import'
import type {ImportSemanticAiRequest} from '../../desktop/core/novel-import-semantics'
import {validateImportSemanticReferences} from '../../desktop/core/novel-import-semantics'
import {serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {wizardLineIds} from '../../desktop/main/novel-import'
import {normalizeLinesReply} from '../../desktop/service/novel-import-ai'
import {linkNarrativeMentions} from '../../desktop/core/novel-import-narrative-mentions'

const left='海边钟楼的铜钟在清晨敲响了十二次',right='码头工人把刚刚卸下的货箱推进了仓库'
const text='⚓️'+left+'。'+right+'。'
const units:ImportUnit[]=[{id:'u',kind:'body',fileId:'f',text,start:20,end:20+text.length}]
const chapters=[{id:'c',title:'清晨',start:20,end:20+text.length}]
const evidence=(quote:string)=>({unitId:'u',quote})
const event=(id:string,quote:string):ImportArtifact=>({kind:'worldline',id,name:'事件'+id,text:'合成事件',facts:{timeKind:'unknown',lineId:'l',lineName:'主线',people:'[]',reliability:'客观事实'},sourceUnitIds:['u'],evidence:[evidence(quote)],origin:'inferred'})
const card=(...quotes:string[]):ImportArtifact=>({kind:'narrative',id:'n',name:'清晨一幕',text:'从码头望向钟楼。',facts:{chapterIndex:'0',order:'0',refs:'[]',reliability:'客观事实'},sourceUnitIds:['u'],evidence:quotes.map(evidence),origin:'inferred'})
const link=(row:ImportArtifact,stored:ImportArtifact[],u=units,c=chapters)=>linkNarrativeMentions([row],stored,u,c,[])[0]
const refs=(row:ImportArtifact)=>JSON.parse(row.facts.refs)
const mention=(eventId:string)=>({eventId,kind:'mention',reliability:'客观事实'})

test('696 narrative wire exposes the renamed event identity and local evidence restores a mention without overwriting a discarded recall',()=>{
 const [stored]=wizardLineIds('worldline',[event('draft',left)],'u',[])
 assert.match(stored.id,/^wl-/)
 const request={phase:'analyze',semanticVersion:1,executionLane:'wizard-lines-v1',kind:'narrative',units,artifacts:[],entities:[{id:stored.id,kind:'worldline',name:stored.name,unitIds:['u']},{id:'elsewhere',kind:'worldline',name:'另一事件',unitIds:['other']}],chapters} as unknown as ImportSemanticAiRequest
 const payload=JSON.parse(serializeImportAiPayload(request))
 assert.deepEqual(payload.entities,[{id:stored.id,kind:'worldline',name:stored.name}])
 const raw=card(left)
 raw.facts.refs=JSON.stringify([{eventId:'draft',kind:'recall',reliability:'客观事实'}])
 const result=normalizeLinesReply(request,JSON.stringify({artifacts:[raw]}),s=>JSON.parse(s))!
 assert.equal(result.counts?.droppedLinks,1)
 const incoming=wizardLineIds('narrative',JSON.parse(result.text).artifacts,'u',[stored])
 const output=link(incoming[0],[stored])
 assert.deepEqual(refs(output),[mention(stored.id)])
 assert.equal(incoming[0].facts.refs,'[]')
 assert.doesNotThrow(()=>validateImportSemanticReferences([stored,output]))
})
test('696 each unambiguous leaf appears once, ordered by actual source location, with containment and overlap',()=>{
 const early=event('early',left),late=event('late',right.slice(0,-2))
 const parent=event('parent',left);early.facts.parentId=parent.id
 const original=card(right.slice(2),left.slice(2),left)
 const linked=link(original,[parent,late,early])
 assert.deepEqual(refs(linked),[mention('early'),mention('late')])
 assert.equal(link(linked,[early,late]),linked)
 assert.equal(original.facts.refs,'[]')
})
test('696 no name, unit-only, ambiguous, short, repeated, foreign-chapter or edited match',()=>{
 const a=event('a',left),same=event('b',left)
 for(const [row,events] of [[card(left),[a,same]],[card(right),[a]],[card(left.slice(0,11)),[a]],
  [card(left.slice(5)),[event('e',left.slice(0,-4))]],[card(left+'错字'),[a]],[card(left),[{...a,evidence:[{unitId:'absent',quote:left}]}]]] as [ImportArtifact,ImportArtifact[]][]){
  assert.equal(link(row,events),row)
 }
 const r=card(left)
 assert.equal(link(r,[a],[{...units[0],text:left+left}]),r)
 assert.equal(link(r,[a],units,[{...chapters[0],end:26},{...chapters[0],id:'b',start:26}]),r)
 assert.equal(link(r,[a],units,[{...chapters[0],end:21},{...chapters[0],id:'b',start:21}]),r)
})
test('696 preserve reliable attribution, locks, existing cards, valid recalls, source and confirmed entries',()=>{
 const row=card(left),a=event('a',left)
 for(const origin of ['confirmed','source'] as const){const other={...row,origin};assert.equal(link(other,[a]),other)}
 assert.equal(linkNarrativeMentions([row],[a],units,chapters,[{artifactId:row.id,field:'refs',value:'[]'}])[0],row)
 assert.equal(link(row,[row,a]),row)
 const recalled=card(left);recalled.facts.refs=JSON.stringify([{eventId:'earlier',kind:'recall',reliability:'客观事实'}])
 assert.equal(link(recalled,[a]),recalled)
 const limited={reliability:'人物推测',attribution:'值班员',temporalScope:'当日清晨'}
 Object.assign(row.facts,limited)
 assert.equal(link(row,[a]),row)
 Object.assign(a.facts,limited,{attribution:'其他人'})
 assert.equal(link(row,[a]),row)
 Object.assign(a.facts,limited)
 assert.deepEqual(refs(link(row,[a])),[{eventId:a.id,kind:'mention',...limited}])
})
test('696 inferred mentions never make a previously savable card exceed the planning limit',()=>{
 const lines=Array.from({length:101},(_,i)=>'合成旅客携行李进入站台检票排队'+String(i).padStart(3,'0'))
 const text=lines.join('。')
 const u={...units[0],text,end:units[0].start+text.length},c={...chapters[0],end:u.end}
 const original=card(...lines)
 assert.equal(refs(link(original,lines.map((line,i)=>event('e'+i,line)),[u],[c])).length,0)
})
test('696 objective mentions keep each event’s own attribution and time without rewriting the card',()=>{
 const row=card(right,left),early=event('early',left),late=event('late',right)
 row.facts.temporalScope='叙述当天'
 const before=structuredClone(row)
 Object.assign(early.facts,{attribution:'车站广播',temporalScope:'第一声钟响时'})
 Object.assign(late.facts,{attribution:'码头记录',temporalScope:'当日稍后'})
 const result=link(row,[late,early])
 assert.deepEqual(refs(result),[
  {...mention('early'),attribution:'车站广播',temporalScope:'第一声钟响时'},
  {...mention('late'),attribution:'码头记录',temporalScope:'当日稍后'}
 ])
 assert.deepEqual(row,before)
 assert.equal(result.facts.temporalScope,row.facts.temporalScope)
 assert.equal(result.facts.attribution,undefined)
 for(const a of [early,late,row])Object.assign(a.facts,{reliability:'人物推测',attribution:'乘客'})
 assert.equal(link(row,[early,late]),row)
})
