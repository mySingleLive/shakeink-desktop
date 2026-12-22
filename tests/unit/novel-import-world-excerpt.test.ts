import {test} from 'node:test'
import assert from 'node:assert/strict'
import {worldContainerEvidence,worldContainerExcerpt} from '../../desktop/core/novel-import-world-excerpt'
import type {WizardCandidate,WizardTask} from '../../desktop/shared/novel-import-wizard'
import type {ImportUnit} from '../../desktop/shared/novel-import'
const main:WizardCandidate={id:'m',kind:'world',name:'主世界',aliases:[],chapterCount:1,sources:['body'],sourceArtifactIds:[],selected:true,evidenceUnitIds:['u']}
const child:WizardCandidate={...main,id:'s',name:'青湖',kind:'world-setting',settingType:'GEOGRAPHY',parentId:'m'}
const task:WizardTask={kind:'entity',state:'done',candidateId:'s',id:'task',attempts:0}
const text='西岭山脚下有一座青湖，三座驿站沿湖而建。'
const unit:ImportUnit={id:'u',fileId:'f',kind:'body',start:0,end:text.length,text}
test('659 W4 an unnamed world may only cite its own live, unambiguous and directly linked settings',()=>{
 const get=(c:WizardCandidate[],tasks=[task],units=[unit])=>worldContainerExcerpt(main,[main,...c],tasks,units)
 const a=get([child])!
 assert.deepEqual(a.evidence,[{unitId:'u',quote:text}]);assert.ok(a.text.includes(text))
 assert.equal(get([]),undefined)
 assert.equal(get([{...child,selected:false}]),undefined)
 assert.equal(get([{...child,parentId:'other'}]),undefined)
 assert.equal(get([child],[]),undefined)
 assert.equal(get([child],[{...task,state:'skipped'}]),undefined)
 assert.equal(get([child,{...child,id:'t',name:'邻湖',aliases:['青湖'],parentId:'other'}]),undefined)
 assert.equal(get([child],[task],[unit,{...unit,id:'other'}]),undefined)
 assert.equal(get([child],[task],[{...unit,id:'other'}]),undefined)
 assert.equal(get([child],[task],[{...unit,text:'只有三座驿站。'}]),undefined)
})
test('659 W4 a named subworld keeps its parent and literal evidence without executing source Markdown',()=>{
 const target={...main,name:'青湖',parentId:'p'}
 const source='镇上的青湖客栈临街，门牌是 [店名](http://example.invalid)。'
 const a=worldContainerExcerpt(target,[target,{...main,id:'p'}],[],[{...unit,text:source,end:source.length}])!
 assert.equal(a.facts.parentId,'p')
 assert.equal(a.evidence[0].quote,source)
 assert.ok(!a.text.includes('[店名]('))
})

test('659 W4 search past short headings, duplicate sentences and unhelpful aliases',()=>{
 for(const opening of ['第一章 青湖\n\n','青湖。','青湖边曾有三座古老的驿站。'.repeat(2)]){
  const source=opening+text
  const a=worldContainerExcerpt(main,[main,child],[task],[{...unit,text:source,end:source.length}])
  assert.equal(a?.evidence[0].quote,text)
 }
 const alias={...child,name:'绿池',aliases:['青湖']}
 const source='绿池。'+text
 assert.equal(worldContainerExcerpt(main,[main,alias],[task],[{...unit,text:source,end:source.length}])?.evidence[0].quote,text)
})

test('660 numbered introduction options exclude skipped, ambiguous or unverifiable child labels, one per unit',()=>{
 const refs=(c:WizardCandidate[],jobs=[task])=>worldContainerEvidence(main,[main,...c],jobs,[unit],'options')
 assert.deepEqual(refs([child]),[{unitId:'u',quote:text}])
 assert.deepEqual(refs([{...child,name:'远山',aliases:['青湖']}]),[])
 assert.deepEqual(refs([child],[{...task,state:'skipped'}]),[])
 assert.deepEqual(refs([child,{...child,id:'b',name:'沿岸',aliases:['青湖'],parentId:'other'}]),[])
 assert.deepEqual(refs([{...child,selected:false}]),[])
 const units=Array.from({length:10},(_,i)=>({...unit,id:String(i),text:String(i)+text}))
 const named={...main,aliases:['青湖']}
 assert.equal(worldContainerEvidence(named,[named],[],units,'options').length,8)
})

import {worldIntroductionUnits} from '../../desktop/core/novel-import-world-excerpt'
test('663 spread world material across the volume, favor new topics and keep authorized units intact',()=>{
 const hits=Array.from({length:18},(_,i)=>({...unit,id:String(i),start:i*100,text:i===8?'渡船运价和放行规则发生变化。':text}))
 const rows=[child,{...child,id:'n',name:'渡船',settingType:'SOCIETY' as const}]
 const result=worldIntroductionUnits(main,rows,hits)
 assert.ok(result.slice(0,6).includes(hits[8]))
 assert.ok(result.slice(0,6).some(u=>u.start>=1500))
 assert.equal(new Set(result).size,hits.length)
 assert.ok(result.every(u=>hits.includes(u)))
 assert.deepEqual(worldIntroductionUnits(main,rows,[unit]),[unit])
})

test('666 prioritize new names, then cover each unit before adding distinct thematic quotes',()=>{
 const river={...child,id:'r',name:'河港',settingType:'SOCIETY' as const}
 const north={...child,id:'b',name:'北岸'}
 const hits=Array.from({length:12},(_,i)=>({...unit,id:'u'+i,start:i*100,text:i===3?'北岸有一座新修的驿站。':'青湖沿岸有多处古老的客栈。'}))
 const world={...main,evidenceUnitIds:hits.map(u=>u.id)}
 const rows=[world,child,north,river]
 assert.ok(worldIntroductionUnits(world,rows,hits).slice(0,6).includes(hits[3]))
 const jobs=[task,{...task,id:'t2',candidateId:'r'}]
 const material=hits.slice(0,6).map((u,i)=>({...u,text:'青湖沿岸有'+i+'处古老的客栈。河港每年举办第'+i+'次庙会。'}))
 const refs=worldContainerEvidence(world,rows,jobs,material,'options')
 assert.equal(refs.length,8)
 assert.equal(new Set(refs.slice(0,6).map(r=>r.unitId)).size,6)
 assert.ok(refs.slice(0,6).some(r=>r.quote.includes('河港')))
 assert.equal(new Set(refs.map(r=>r.quote)).size,8)
 assert.ok(refs.every(r=>material.find(u=>u.id===r.unitId)?.text.includes(r.quote)))
 const skipped=worldContainerEvidence(world,rows,[task,{...jobs[1],state:'skipped'}],material,'options')
 assert.equal(skipped.length,6)
 assert.ok(skipped.every(e=>!e.quote.includes('河港')))
})
