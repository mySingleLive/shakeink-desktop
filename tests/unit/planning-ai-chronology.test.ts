import assert from 'node:assert/strict'
import {test} from 'node:test'
import {planningSchema,applyPlanningOperations,resolveTime,findEvent,chronologyIssues,assertChronology,timeCollisions,PlanningError,type PlanningData} from '../../src/lib/planning/domain'
import {civilDays} from '../../src/lib/planning/era-calendar'

/* docs/624 AC-01–AC-20: AI relative time input and chronology checks. Synthetic data only. */
const fixed=(calendar:Record<string,unknown>={})=>planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'主世界线',calendar:{kind:'fixed',...calendar}}],events:[{id:'a',line:'w',title:'起点',time:{kind:'exact',value:100}}]})
const put=(value:Record<string,unknown>)=>({kind:'put',collection:'events',value:{line:'w',...value}})
const apply=(data:PlanningData,ops:unknown[])=>applyPlanningOperations(data,ops as never)
const start=(data:PlanningData,id:string,line='w')=>resolveTime(data,findEvent(data,line,id)!).start

test('AC-01: no anchor, years:-5 on a 24/30/12 fixed calendar is -43200 hours and no offset is stored',()=>{
 const d=apply(fixed(),[put({id:'e',title:'五年前',time:{kind:'exact',offset:{years:-5}}})])
 assert.equal(d.events.find(e=>e.id==='e')!.time.value,-43200)
 assert.ok(!('offset' in d.events.find(e=>e.id==='e')!.time))
})
test('AC-02/03: offset counts from the anchor start, or from its end with boundary end',()=>{
 let d=fixed();d.events[0].duration=48
 d=apply(d,[put({id:'b',title:'两个时辰后',time:{kind:'exact',anchor:'a',offset:{hours:4}}}),put({id:'c',title:'十日后',time:{kind:'exact',anchor:'a',boundary:'end',offset:{days:10}}})])
 assert.equal(start(d,'b'),104);assert.equal(start(d,'c'),100+48+240)
})
test('AC-04: custom fixed units multiply through',()=>{
 const d=apply(fixed({hoursPerDay:10,daysPerMonth:20,monthsPerYear:10}),[put({id:'e',title:'t',time:{kind:'exact',offset:{years:1,months:1,days:1,hours:1}}})])
 assert.equal(d.events.find(e=>e.id==='e')!.time.value,2000+200+10+1)
})
const greg=(anchorValue:number)=>planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w',calendar:{kind:'gregorian',eras:[{name:'第五纪',start:0}]}}],events:[{id:'a',line:'w',title:'起点',time:{kind:'exact',value:anchorValue}}]})
const day=(y:number,m:number,dd:number)=>civilDays(y,m,dd)*24
test('AC-05: gregorian civil months clamp to the month end, leap years included',()=>{
 let d=apply(greg(day(1349,1,31)),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{months:1}}})])
 assert.equal(start(d,'e'),day(1349,2,28))
 d=apply(greg(day(1348,2,29)),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{years:1}}})])
 assert.equal(start(d,'e'),day(1349,2,28))
})
test('AC-06: years calendar adds in years',()=>{
 const d=apply(planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w',calendar:{kind:'years'}}]}),[put({id:'e',title:'t',time:{kind:'exact',offset:{years:5,months:6}}})])
 assert.equal(d.events[0].time.value,5.5)
})
test('AC-07: value and offset together are rejected',()=>{
 assert.throws(()=>apply(fixed(),[put({id:'e',title:'t',time:{kind:'exact',value:3,offset:{hours:1}}})]),/只能给一个/)
})
test('AC-08: an anchor created later in the same batch, itself by offset, converts in dependency order',()=>{
 const d=apply(fixed(),[put({id:'c',title:'后',time:{kind:'exact',anchor:'b',offset:{hours:2}}}),put({id:'b',title:'中',time:{kind:'exact',anchor:'a',offset:{days:1}}})])
 assert.equal(start(d,'b'),124);assert.equal(start(d,'c'),126)
})
test('AC-09/10b: a later put without time keeps the pending offset; with time it replaces it; delete drops it',()=>{
 let d=apply(fixed(),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{days:10}}}),put({id:'e',fact:'补充事实'})])
 assert.equal(start(d,'e'),340);assert.equal(d.events.find(e=>e.id==='e')!.fact,'补充事实')
 d=apply(fixed(),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{days:10}}}),put({id:'e',time:{kind:'exact',anchor:'a',value:7}})])
 assert.equal(start(d,'e'),107)
 d=apply(fixed(),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{days:10}}}),{kind:'delete',collection:'events',id:'e'}])
 assert.equal(d.events.length,1)
})
test('AC-10: a put without offset is unchanged',()=>{
 const d=apply(fixed(),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',value:5}})])
 assert.equal(d.events.find(e=>e.id==='e')!.time.value,5)
})
test('AC-10a: offset without kind means exact; unknown or window with offset is rejected',()=>{
 const d=apply(fixed(),[put({id:'e',title:'t',time:{anchor:'a',offset:{hours:3}}})])
 assert.equal(d.events.find(e=>e.id==='e')!.time.kind,'exact');assert.equal(start(d,'e'),103)
 for(const kind of ['unknown','window'])assert.throws(()=>apply(fixed(),[put({id:'e',title:'t',time:{kind,anchor:'a',offset:{hours:3}}})]),/只用于 exact/)
})
test('AC-10c: a fork in the same batch freezes the converted time',async()=>{
 const {forkChangedCount}=await import('../../src/lib/planning/domain')
 const d=apply(fixed(),[put({id:'e',title:'三年后',duration:1,time:{kind:'exact',anchor:'a',offset:{years:3}}}),{kind:'fork',id:'fk',source:'w',event:'e',name:'分支'}])
 const frozen=d.worlds.find(w=>w.id==='fk')!.fork!.events.find(e=>e.id==='e')!
 assert.equal(frozen.time.value,100+3*8640);assert.equal(forkChangedCount(d,'fk'),0)
})
test('AC-10d: a fixed calendar without months rejects a months offset',()=>{
 assert.throws(()=>apply(fixed({daysPerMonth:null}),[put({id:'e',title:'t',time:{kind:'exact',offset:{months:1}}})]),/没有月/)
 const d=apply(fixed({daysPerMonth:null}),[put({id:'e',title:'t',time:{kind:'exact',offset:{days:2}}})])
 assert.equal(d.events.find(e=>e.id==='e')!.time.value,48)
})
test('AC-10e/f: gregorian falls back to mean lengths before the first era or with fractional months',()=>{
 const pre=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w',calendar:{kind:'gregorian',eras:[{name:'第五纪',start:1000}]}}],events:[{id:'a',line:'w',title:'起点',time:{kind:'exact',value:0}}]})
 const d=apply(pre,[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{months:1}}})])
 assert.ok(Math.abs(start(d,'e')!-24*365.2425/12)<1e-9)
 const m=apply(greg(day(1349,3,31)),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{months:-1}}})])
 assert.equal(start(m,'e'),day(1349,2,28))
 const f=apply(greg(day(1349,3,31)),[put({id:'e',title:'t',time:{kind:'exact',anchor:'a',offset:{years:5,months:1.5}}})])
 assert.ok(Math.abs(start(f,'e')!-(day(1349,3,31)+5*24*365.2425+1.5*24*365.2425/12))<1e-6)
})

/* Chronology */
const issues=(before:PlanningData,ops:unknown[])=>chronologyIssues(before,apply(before,ops))
test('AC-11/12: a new unknown event, or one anchored to an unknown event, is not positioned',()=>{
 assert.match(issues(fixed(),[put({id:'e',title:'无时间'})]).issues.join('\n'),/无时间.*没有可定位的时间/)
 assert.match(issues(fixed(),[put({id:'u',title:'待定'}),put({id:'e',title:'跟随',time:{kind:'exact',anchor:'u',value:5}})]).issues.join('\n'),/跟随.*没有可定位的时间/)
})
test('AC-13: siblings at the same moment are reported once; the gap is one hour (one day on years calendars)',()=>{
 const r=issues(fixed(),[put({id:'b',title:'甲',time:{anchor:'a',offset:{hours:1}}}),put({id:'c',title:'乙',time:{anchor:'a',offset:{hours:1}}})])
 assert.equal(r.issues.filter(i=>/时间相同/.test(i)).length,1)
 assert.equal(issues(fixed(),[put({id:'b',title:'甲',time:{anchor:'a',offset:{hours:1}}}),put({id:'c',title:'乙',time:{anchor:'a',offset:{hours:1.5}}})]).total,1)
 assert.equal(issues(fixed(),[put({id:'b',title:'甲',time:{anchor:'a',offset:{hours:1}}}),put({id:'c',title:'乙',time:{anchor:'a',offset:{hours:2}}})]).total,0)
 const y=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w',calendar:{kind:'years'}}],events:[{id:'a',line:'w',title:'起点',time:{kind:'exact',value:10}}]})
 assert.equal(issues(y,[put({id:'b',title:'甲',time:{anchor:'a',offset:{days:1}}})]).total,0)
 assert.equal(issues(y,[put({id:'b',title:'甲',time:{anchor:'a',offset:{hours:1}}})]).total,1)
})
test('AC-13a: frozen fork copies are never compared',()=>{
 let d=apply(fixed(),[put({id:'e',title:'分叉点',duration:1,time:{anchor:'a',offset:{days:1}}}),{kind:'fork',id:'fk',source:'w',event:'e',name:'分支'}])
 assert.equal(chronologyIssues(fixed(),d).total,0)
 assert.deepEqual(timeCollisions(d),[])
})
test('AC-13b: a new child under an unpositioned parent asks to position the parent',()=>{
 const before=apply(fixed(),[put({id:'p',title:'父'})])
 assert.throws(()=>assertChronology(before,()=>apply(before,[put({id:'c',title:'子',parent:'p',time:{anchor:'a',offset:{hours:2}}})])),(e:unknown)=>e instanceof PlanningError&&e.code==='PLANNING_CHRONOLOGY'&&/父.*duration/.test(e.message))
})
test('AC-14: a child at its parent start is not a collision',()=>{
 assert.equal(issues(fixed(),[put({id:'p',title:'父',duration:48,time:{anchor:'a',offset:{days:1}}}),put({id:'c',title:'子',parent:'p',time:{kind:'exact',anchor:'p',value:0}})]).total,0)
})
test('AC-15: an anchored event at the anchor whose label says a relative span is contradictory',()=>{
 assert.match(issues(fixed(),[put({id:'e',title:'猎玉',label:'',time:{kind:'exact',anchor:'a',label:'五年前冬',value:0}})]).issues.join('\n'),/猎玉.*五年前/)
 const same=issues(fixed(),[put({id:'p',title:'覆灭',duration:10,time:{anchor:'a',offset:{days:1}}}),put({id:'e',title:'封印',parent:'p',time:{kind:'exact',anchor:'p',label:'覆灭当夜',value:0}})])
 assert.equal(same.total,0)
 const bare=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}]})
 assert.equal(issues(bare,[put({id:'e',title:'主线开始',time:{kind:'exact',label:'二十年后（主线开始）',value:0}})]).total,0)
})
test('AC-16/18: collisions between untouched old events and text-only edits are not reported',()=>{
 const old=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}],events:[{id:'x',line:'w',title:'旧甲',time:{kind:'exact',value:5}},{id:'y',line:'w',title:'旧乙',time:{kind:'exact',value:5}},{id:'u',line:'w',title:'旧待定'}]})
 assert.equal(issues(old,[put({id:'n',title:'新',time:{kind:'exact',value:50}})]).total,0)
 assert.equal(issues(old,[put({id:'u',fact:'补充'}),put({id:'x',title:'旧甲改名'})]).total,0)
})
test('AC-17: moving an anchor makes its dependants touched',()=>{
 const old=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}],events:[{id:'r',line:'w',title:'根',time:{kind:'exact',value:0}},{id:'d',line:'w',title:'依赖',time:{kind:'exact',anchor:'r',value:10}},{id:'o',line:'w',title:'别处',time:{kind:'exact',value:20}}]})
 assert.match(issues(old,[put({id:'r',time:{kind:'exact',value:10}})]).issues.join('\n'),/依赖.*别处|别处.*依赖/)
})
const lotmLike=()=>{
 const titles=['上古大战','宗门兴起','一夜覆灭','自封元婴','残玉流落','开山立宗','猎得残玉','长老被逐','被灭口','入宗做杂役','后山解围','跌入古冢','夺舍失败','首次抽取','逃出古冢','外门考核','药庐夜谈','外门小比','侵蚀初现','秘境开启','外库碎片','旧敌起疑','肉身夺控','真相','反噬失败','气息败露','假死脱身','熔炼成丹','反向炼化','叩问界门']
 return titles.map((title,i)=>put({id:`e${i}`,title,...(i>=28?{}:{time:{kind:'exact',anchor:i?'e0':null,label:`${i}年后`}})}))
}
test('AC-18a/19: the field structure (anchored, value omitted) is rejected with a count and the offset hint',()=>{
 const base=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}]})
 assert.throws(()=>assertChronology(base,()=>apply(base,lotmLike())),(e:unknown)=>{
  assert.ok(e instanceof PlanningError);assert.equal(e.code,'PLANNING_CHRONOLOGY')
  assert.match(e.message,/共 \d+ 处/);assert.match(e.message,/time\.offset/)
  assert.ok(e.message.split('\n').filter(l=>/^\d+\./.test(l)).length<=10)
  return true
 })
})
test('AC-20: the same events written with anchor+offset pass and sort in story order',()=>{
 const base=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}]})
 const ops=lotmLike().map((op,i)=>({...op,value:{...op.value,time:{anchor:i?`e${i-1}`:null,offset:{days:i?1:0}}}}))
 const d=assertChronology(base,()=>apply(base,ops))
 const order=d.events.map(e=>({id:e.id,t:start(d,e.id)!})).sort((x,y)=>x.t-y.t).map(x=>x.id)
 assert.deepEqual(order,d.events.map(e=>e.id))
})
test('AC-21a/22: timeCollisions lists live same-moment pairs, never ancestors',()=>{
 const d=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}],events:[{id:'p',line:'w',title:'父',time:{kind:'exact',value:0},duration:10},{id:'c',line:'w',title:'子',parent:'p',time:{kind:'exact',value:0}},{id:'x',line:'w',title:'甲',time:{kind:'exact',value:50}},{id:'y',line:'w',title:'乙',time:{kind:'exact',value:50}}]})
 assert.deepEqual(timeCollisions(d).map(p=>p.map(e=>e.title).sort()),[['乙','甲']])
})
test('AC-13c: a new event on a fork line at the frozen fork point is a collision',()=>{
 const forked=apply(fixed(),[put({id:'e',title:'分叉点',time:{anchor:'a',offset:{days:1}}}),{kind:'fork',id:'fk',source:'w',event:'e',name:'分支'}])
 const r=chronologyIssues(forked,apply(forked,[{kind:'put',collection:'events',value:{id:'n',line:'fk',title:'分支新事',time:{kind:'exact',value:124}}}]))
 assert.match(r.issues.join('\n'),/分支新事.*分叉点|分叉点.*分支新事/)
})
test('AC-13d: a window event compares by its lower bound',()=>{
 assert.equal(issues(fixed(),[put({id:'w1',title:'窗口',time:{kind:'window',value:100,end:150}})]).total,1)
 assert.equal(issues(fixed(),[put({id:'w1',title:'窗口',time:{kind:'window',value:110,end:150}})]).total,0)
})
test('AC-13e: a single-point parent range (years calendar, duration 0) rejects separated children and names duration',()=>{
 const y=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w',calendar:{kind:'years'}}],events:[{id:'p',line:'w',title:'父',time:{kind:'exact',value:10}}]})
 assert.throws(()=>assertChronology(y,()=>apply(y,[put({id:'c1',title:'子一',parent:'p',time:{anchor:'p',offset:{days:0}}}),put({id:'c2',title:'子二',parent:'p',time:{anchor:'p',offset:{days:1}}})])),/duration/)
})
test('AC-18a: moving only the root anchor re-times the whole chain and the message counts all of it',()=>{
 const events=[{id:'r',line:'w',title:'根',time:{kind:'exact',value:0}}] as Record<string,unknown>[]
 for(let i=1;i<=22;i++)events.push({id:`d${i}`,line:'w',title:`依赖${i}`,time:{kind:'exact',anchor:'r',value:i*10}},{id:`f${i}`,line:'w',title:`固定${i}`,time:{kind:'exact',value:1000+i*10}})
 const old=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}],events})
 assert.throws(()=>assertChronology(old,()=>apply(old,[put({id:'r',time:{kind:'exact',value:1000}})])),(e:unknown)=>{
  const m=(e as Error).message;assert.match(m,/共 2[2-9] 处/);assert.equal(m.split('\n').filter(l=>/^\d+\./.test(l)).length,10);assert.match(m,/其余/);return true
 })
})
test('AC-18b: a duration-only edit touches events anchored to its end; a label-only edit with distinct times passes',()=>{
 const old=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w'}],events:[{id:'r',line:'w',title:'根',time:{kind:'exact',value:0},duration:10},{id:'d',line:'w',title:'依赖',time:{kind:'exact',anchor:'r',boundary:'end',value:0}},{id:'o',line:'w',title:'别处',time:{kind:'exact',value:20}}]})
 assert.match(issues(old,[put({id:'r',duration:20})]).issues.join('\n'),/依赖.*别处|别处.*依赖/)
 assert.equal(issues(old,[put({id:'o',time:{kind:'exact',value:20,label:'当晚'}})]).total,0)
})
test('AC-18c: relative-span labels',()=>{
 const hit=(label:string)=>issues(fixed(),[put({id:'e',title:'事',time:{kind:'exact',anchor:'a',value:0,label}})]).issues.some(i=>/label/.test(i))
 for(const l of ['五年前冬','外门考核后十日','次年正月','坠入古冢后两个时辰','3天后','半年后'])assert.ok(hit(l),l)
 for(const l of ['覆灭当夜','故事开始 · 三月初一','腊月外门小比',''])assert.ok(!hit(l),l)
})
test('AC-18d: a misspelled offset key is rejected',()=>{
 assert.throws(()=>apply(fixed(),[put({id:'e',title:'t',time:{kind:'exact',offset:{year:1}}})]),/只能包含/)
})
test('AC-10g: gregorian with a plain epoch uses civil months',()=>{
 const g=planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w',calendar:{kind:'gregorian',epoch:'2024-01-31T00:00:00Z'}}],events:[{id:'a',line:'w',title:'起点',time:{kind:'exact',value:0}}]})
 const d=apply(g,[put({id:'e',title:'t',time:{anchor:'a',offset:{months:1}}})])
 assert.equal(start(d,'e'),29*24)
})
test('C1: the same-moment gap holds for far-past values (fixed hours and years calendars)',()=>{
 const far=(kind:'fixed'|'years',t:number)=>planningSchema.parse({schemaVersion:1,worlds:[{id:'w',name:'w',calendar:{kind}}],events:[{id:'a',line:'w',title:'远古',time:{kind:'exact',value:t}}]})
 const h=-100000*8640
 assert.equal(issues(far('fixed',h),[put({id:'b',title:'半小时后',time:{kind:'exact',value:h+0.5}})]).total,1)
 assert.equal(issues(far('fixed',h),[put({id:'b',title:'一小时后',time:{kind:'exact',value:h+1}})]).total,0)
 assert.equal(issues(far('fixed',-1e6*8640),[put({id:'b',title:'同刻',time:{kind:'exact',value:-1e6*8640}})]).total,1)
 assert.equal(issues(far('years',-3e6),[put({id:'b',title:'同刻',time:{kind:'exact',value:-3e6}})]).total,1)
 assert.equal(issues(far('years',-3e6),[put({id:'b',title:'一天后',time:{kind:'exact',value:-3e6+1/365.2425}})]).total,0)
})
